import hashlib
import importlib.util
import json
from io import BytesIO
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
module = importlib.util.spec_from_file_location('publisher', Path(__file__).with_name('publish-home.py'))
pub = importlib.util.module_from_spec(module)
module.loader.exec_module(pub)


def cmd(*args, cwd=None):
    return subprocess.check_output(['git', *args], cwd=cwd, stderr=subprocess.PIPE).decode().strip()


class PublicationTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.app = self.root / 'app'
        self.app.mkdir()
        self.remote = self.root / 'remote.git'
        cmd('init', '-q', '--bare', '-b', 'main', str(self.remote))
        cmd('init', '-q', '-b', 'main', str(self.app))
        cmd('config', 'user.email', 'test@example.invalid', cwd=self.app)
        cmd('config', 'user.name', 'test', cwd=self.app)
        (self.app / 'README').write_text('keep')
        cmd('add', 'README', cwd=self.app)
        cmd('commit', '-qm', 'Initial site', cwd=self.app)
        cmd('push', '-q', str(self.remote), 'main', cwd=self.app)
        self.state = self.root / 'state'
        self.state.mkdir()
        self.publisher = pub.Publisher(self.app, self.state, self.remote.as_uri())
        self.live = ''
        self.publisher.online = lambda digest, seo: digest == self.live
        self.data = self.app / pub.ASSET
        (self.data / 'collected').mkdir(parents=True)
        (self.data / 'teams.js').write_bytes(pub.PREFIX + b'[];\n')
        self.stem = 'collected/2026-11-23-' + '1' * 20
        self.write(1)
        (self.data / (self.stem+'.js')).write_text('day detail')
        (self.data / (self.stem+'-preview.js')).write_text('day preview')
        (self.app / '.env.local').write_text('private')
        (self.data / 'collected/stale.js').write_text('unused')
        self.head = lambda: cmd('--git-dir', str(self.remote), 'rev-parse', 'main')

    def write(self, generation, rule='1'):
        index = dict(ruleVersion=rule, updatedAt=f'2026-11-{generation:02}T00:00:00Z',
                     fixtures=[{'id':'1', 'rating':generation}], days={'2026-11-23':dict(file=self.stem, previewFile=self.stem+'-preview')})
        raw = pub.PREFIX + json.dumps(index).encode() + b';\n'
        (self.data/pub.INDEX).write_bytes(raw)
        return pub.git_blob(raw)

    def test_atomic_push_receipt_and_retry(self):
        self.publisher.check_access()
        old = self.head()
        self.assertTrue(self.publisher.deploy())
        published = self.head()
        self.assertNotEqual(old, published)
        tree = cmd('--git-dir', str(self.remote), 'ls-tree', '-r', '--name-only', 'main').splitlines()
        seo = pub.generate_pages(pub.parse_index((self.data/pub.INDEX).read_bytes()), [])
        self.assertEqual(set(tree), {'README', pub.ASSET+pub.INDEX, pub.ASSET+self.stem+'.js',
                                      pub.ASSET+self.stem+'-preview.js', *seo})
        self.assertTrue(self.publisher.deploy())
        self.assertEqual(self.head(), published)
        receipt = json.loads(self.publisher.receipt.read_text())
        self.publisher.record({**receipt, 'retryAfter': 0})
        self.assertTrue(self.publisher.deploy())
        self.assertEqual(self.head(), published)
        self.live = self.write(1)
        self.assertTrue(self.publisher.deploy())
        self.assertEqual(self.head(), published)
        self.publisher.online = lambda *_: self.fail('unchanged snapshot contacted production')
        self.assertTrue(self.publisher.deploy())

    def test_metadata_only_index_does_not_publish(self):
        self.publisher.deploy()
        head = self.head()
        index = pub.parse_index((self.data / pub.INDEX).read_bytes())
        index['revision'] = 'new scan'
        index['updatedAt'] = '2026-11-01T01:00:00Z'
        index['fixtures'][0]['observedAt'] = index['updatedAt']
        (self.data/pub.INDEX).write_bytes(pub.PREFIX + json.dumps(index).encode() + b';\n')
        self.assertTrue(self.publisher.deploy())
        self.assertEqual(head, self.head())

    def test_daily_guide_advances_when_a_new_utc_day_has_no_business_changes(self):
        self.publisher.deploy()
        head = self.head()
        index = pub.parse_index((self.data / pub.INDEX).read_bytes())
        index['updatedAt'] = '2026-11-02T00:00:00Z'
        (self.data/pub.INDEX).write_bytes(pub.PREFIX + json.dumps(index).encode() + b';\n')
        self.assertTrue(self.publisher.deploy())
        self.assertNotEqual(head, self.head())
        self.assertEqual(cmd('--git-dir', str(self.remote), 'diff', '--name-only', head, self.head()),
                         'public/en/today/index.html')

    def test_expired_snapshots_are_removed_from_the_next_deployment(self):
        self.publisher.deploy()
        obsolete = pub.ASSET + 'collected/2026-11-22-' + '2' * 20 + '.js'
        self.publisher.head()
        head = self.head()
        self.publisher.git('read-tree', head)
        blob = self.publisher.git('hash-object', '-w', '--stdin', data=b'obsolete').decode().strip()
        self.publisher.git('update-index', '--index-info', data=f'100644 {blob}\t{obsolete}\n'.encode())
        tree = self.publisher.git('write-tree').decode().strip()
        commit = self.publisher.git('commit-tree', tree, '-p', head, '-m', 'Historical snapshot').decode().strip()
        self.publisher.git('push', self.remote.as_uri(), commit + ':refs/heads/main')
        self.assertTrue(self.publisher.deploy())
        paths = cmd('--git-dir', str(self.remote), 'ls-tree', '-r', '--name-only', 'main').splitlines()
        self.assertNotIn(obsolete, paths)
        self.assertIn(pub.ASSET + self.stem + '.js', paths)

    def test_scheduled_publishing_is_limited_to_two_windows(self):
        from datetime import datetime
        at = lambda value: datetime.fromisoformat('2026-11-29T' + value + '+08:00')
        self.publisher.deploy = lambda: True
        self.assertTrue(self.publisher.scheduled(at('10:00:00')))
        self.assertEqual(json.loads(self.publisher.schedule.read_text())['slot'],
                         pub.publish_slot(at('10:00:00')))
        with patch.object(self.publisher, 'deploy', return_value=True) as deploy:
            for value in ['10:29:59', '10:30:00', '10:31:00', '18:29:59', '18:30:00', '18:45:00']:
                self.assertTrue(self.publisher.scheduled(at(value)))
            self.assertEqual(deploy.call_count, 2)

    def test_guides_include_only_rated_completed_matches_and_generate_stable_links(self):
        index = {'updatedAt':'2026-11-25T10:00:00Z','fixtures':[
            {'id':str(i),'league':'pl','home':'1','away':'2','status':'finished','date':'2026-11-22',
             'time':'18:00','rating':8.5,'round':11,'home_score':99,'away_score':88,
             'styleIds':['end-to-end']} for i in range(5)] + [
            {'id':'future','league':'pl','home':'1','away':'2','status':'scheduled','date':'2026-11-22','rating':10},
            {'id':'old','league':'pl','home':'1','away':'2','status':'finished','date':'2026-11-22','rating':9,'replacedBy':'2'}]}
        teams=[{'id':'1','en':'Team & One'},{'id':'2','en':'Team Two'}]
        pages=pub.generate_pages(index,teams)
        self.assertIn(b'Team &amp; One', pages['public/en/weekend/index.html'])
        self.assertIn(b'End-to-end', pages['public/en/weekend/index.html'])
        self.assertIn(b'100%', pages['public/en/rankings/index.html'])
        self.assertIn(b'lang=en', pages['public/en/teams/team-one-1/index.html'])
        self.assertIn(b'https://r90.liderrr.cc/en/teams/team-one-1/', pages['public/sitemap.xml'])
        self.assertIn(b'href="../weekend/"', pages['public/en/rankings/index.html'])
        self.assertNotIn(b'href="../weekend/index.html"', pages['public/en/rankings/index.html'])
        for contents in pages.values():
            self.assertNotIn(b'99-88',contents)
            self.assertNotIn(b'match=future',contents)
            self.assertNotIn(b'match=old',contents)

    def test_online_accepts_transformed_html_but_rejects_an_old_guide(self):
        publisher=pub.Publisher(self.app,self.state,self.remote.as_uri())
        raw=(self.data/pub.INDEX).read_bytes()
        pages=pub.generate_pages(pub.parse_index(raw),[])
        hub=pages['public/en/index.html']
        today=pages['public/en/today/index.html']
        transformed=hub.replace(b'\n', b'').replace(b'</head>',b'<script src="cdn.js"></script></head>')
        with patch.object(pub,'urlopen',side_effect=[BytesIO(raw),BytesIO(pages['public/sitemap.xml']),BytesIO(transformed),BytesIO(today)]):
            self.assertTrue(publisher.online(pub.git_blob(raw),pages))
        with patch.object(pub,'urlopen',side_effect=[BytesIO(raw),BytesIO(pages['public/sitemap.xml']),BytesIO(b'<html>Old page</html>')]):
            self.assertFalse(publisher.online(pub.git_blob(raw),pages))
        with patch.object(pub,'urlopen',side_effect=[BytesIO(raw),BytesIO(pages['public/sitemap.xml']),BytesIO(transformed),BytesIO(b'<html>Old daily guide</html>')]):
            self.assertFalse(publisher.online(pub.git_blob(raw),pages))

    def test_today_guide_uses_current_schedule_and_available_daily_picks(self):
        index = {'updatedAt': '2026-11-25T10:00:00Z', 'fixtures': [
            {'id': 'a', 'league': 'pl', 'home': '1', 'away': '2', 'status': 'notstarted',
             'date': '2026-11-26', 'time': '01:00'},
            {'id': 'b', 'league': 'pl', 'home': '2', 'away': '1', 'status': 'finished',
             'date': '2026-11-25', 'time': '09:00', 'rating': 8.4},
            {'id': 'c', 'league': 'pl', 'home': '1', 'away': '2', 'status': 'postponed',
             'date': '2026-11-26', 'time': '01:30'},
        ]}
        teams = [{'id': '1', 'en': 'Team One'}, {'id': '2', 'en': 'Team Two'}]
        game = {'id': 'a', 'league': 'pl', 'home': {'id': '1'}, 'away': {'id': '2'}, 'timeKnown': True,
                'kickoff': int(pub.datetime.fromisoformat('2026-11-25T17:00:00+00:00').timestamp() * 1000)}
        prematch = {'rounds': [{'games': [game]}], 'picks': {'date/2026-11-26': {
            'ids': ['a'], 'items': [{'id': 'a', 'reasonEn': 'Both teams create chances & pressure.'}]}}}
        pages = pub.generate_pages(index, teams, prematch)
        today = pages['public/en/today/index.html']
        self.assertIn(b'17:00 UTC', today)
        self.assertIn(b'Both teams create chances &amp; pressure.', today)
        self.assertIn(b'Rating 8.4', today)
        self.assertNotIn(b'17:30 UTC', today)
        self.assertIn(b'https://r90.liderrr.cc/en/today/', pages['public/sitemap.xml'])
        no_ai = pub.generate_pages(index, teams)['public/en/today/index.html']
        self.assertIn(b'17:00 UTC', no_ai)
        self.assertNotIn(b'Both teams create chances', no_ai)

    def test_prematch_only_update(self):
        self.publisher.deploy()
        head = self.head()
        index = pub.parse_index((self.data / pub.INDEX).read_bytes())
        payload = b'{"rounds":[],"picks":{}}'
        name = 'prematch-' + hashlib.sha256(payload).hexdigest()[:20]
        index['prematchFile'] = name
        (self.data / pub.INDEX).write_bytes(pub.PREFIX + json.dumps(index).encode() + b';\n')
        asset = self.data / (name + '.js')
        asset.write_bytes(pub.PREFIX + b'{};\n')
        with self.assertRaises(ValueError):
            self.publisher.deploy()
        self.assertEqual(self.head(), head)
        asset.write_bytes(pub.PREFIX + payload + b';\n')
        self.publisher.deploy()
        self.assertEqual(cmd('--git-dir', str(self.remote), 'show', 'main:' + pub.ASSET + asset.name),
                         asset.read_text().strip())

    def test_missing_data_and_stale_seed_do_not_replace_main(self):
        self.write(3)
        self.publisher.deploy()
        head = self.head()
        self.write(2)
        with self.assertRaises(ValueError):
            self.publisher.deploy()
        self.write(4)
        (self.data/(self.stem+'.js')).unlink()
        with self.assertRaises(FileNotFoundError):
            self.publisher.deploy()
        self.assertEqual(self.head(), head)
        (self.data/(self.stem+'.js')).write_text('day detail')
        self.publisher.deploy()
        self.assertNotEqual(self.head(), head)

    def test_scoring_upgrade_accepts_current_data_and_rejects_rollback(self):
        self.write(3, 'rate90-1.1.0')
        self.publisher.deploy()
        self.write(2, 'rate90-1.2.0')
        with self.assertRaises(ValueError):
            self.publisher.deploy()
        self.write(3, 'rate90-1.2.0')
        self.publisher.deploy()
        head = self.head()
        self.write(4, 'rate90-1.1.0')
        with self.assertRaises(ValueError):
            self.publisher.deploy()
        self.assertEqual(self.head(), head)

    def test_non_fast_forward_keeps_the_other_commit_and_retries(self):
        old = self.head()
        original = self.publisher.git
        def race(*args, **kwargs):
            if args[0] == 'push' and self.head() == old:
                (self.app/'README').write_text('concurrent edit')
                cmd('commit', '-qam', 'Concurrent change', cwd=self.app)
                cmd('push', '-q', str(self.remote), 'main', cwd=self.app)
            return original(*args, **kwargs)
        self.publisher.git = race
        with self.assertRaises(RuntimeError):
            self.publisher.deploy()
        self.assertFalse(self.publisher.receipt.exists())
        self.assertTrue(self.publisher.deploy())
        self.assertEqual(cmd('--git-dir', str(self.remote), 'show', 'main:README'), 'concurrent edit')


if __name__ == '__main__':
    unittest.main()
