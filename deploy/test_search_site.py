"""Unit checks for the interfaces shared by the publisher, website and crawlers."""
from datetime import datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from xml.etree import ElementTree

from search_site import (BASE, CHINA, UTC, Catalogue, Guide, attrs_json, change_date,
                         last_night, localized, retire_pages, section, sitemap, today_fixtures, valid_radar)


class SearchTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 18, 15, tzinfo=UTC)
        self.teams = [{'id': 1, 'zh': '甲队', 'en': 'A & B'},
                      {'id': 2, 'zh': '乙队', 'en': 'Málaga'}]
        self.game = dict(id=774, home=1, away=2, date='2026-12-11', time='22:30', round=5,
                         league='pl', rating=8.1, status='finished', radar=[75, 60, 80, 96, 73, 62])
        self.index = {'updatedAt': self.now.isoformat(), 'fixtures': [self.game]}

    def test_local_days_use_kickoff_in_beijing(self):
        late = dict(self.game, status='notstarted', date='2026-12-19', time='01:00')
        self.index['fixtures'] = [late]
        self.assertEqual(today_fixtures(self.index, {}, self.now, zone=CHINA), [])
        en = today_fixtures(self.index, {}, self.now)
        self.assertEqual([(g['home'], g['at'].hour) for g in en], [('1', 17)])
        self.assertEqual(today_fixtures(self.index, {}, self.now + timedelta(hours=3)), [])

    def test_preview_language_and_scope(self):
        game = dict(id='774', kickoff=int((self.now + timedelta(minutes=5)).timestamp()*1000),
                    home={'id': 1}, away={'id': 2}, league='pl')
        picks = {'ids': ['774'], 'items': [{'id': '774', 'reason': '看边路', 'reasonEn': 'Watch the wings'}]}
        feed = {'extra': [game], 'picks': {'date/2026-12-18': picks}}
        self.assertEqual(today_fixtures({}, feed, self.now)[0]['reason'], 'Watch the wings')
        self.assertEqual(today_fixtures({}, feed, self.now, lang='zh', zone=CHINA)[0]['reason'], '看边路')
        picks['ids'].append('777')
        self.assertEqual(today_fixtures({}, feed, self.now)[0]['reason'], '')
        self.assertEqual(today_fixtures(self.index, feed, self.now), [])

    def test_eligible_matches_only_and_weekend_fallback(self):
        for i, overrides in enumerate([{'date': '2026-12-24'}, {'rating': True}, {'replacedBy': '122'},
                                        {'status': 'notstarted'}, {'rating': 99}, {'home': 8000},
                                        {'date': '2025-09-01'}, {'radar': [1, 2]}]):
            self.index['fixtures'].append(dict(self.game, id=800 + i, **overrides))
        cat = Catalogue(self.index, self.teams, {})
        self.assertEqual(cat.links, {'774': 'a-b-vs-malaga-774'})
        self.assertEqual(cat.friday.isoformat(), '2026-12-11')
        self.assertFalse(valid_radar({'radar': [99, 10, 20, True, 5, 4]}))
        self.assertFalse(valid_radar({'radar': [99, 10, 20, 101, 5, 4]}))

    def test_overnight_window_joins_both_dates_without_showing_future_games(self):
        fixtures = self.index['fixtures']
        for i, (day, clock) in enumerate([('17','17:59'), ('17','18:00'), ('18','01:30'),
                                           ('18','09:59'), ('18','10:00'), ('18','18:30')]):
            fixtures.append(dict(self.game, id=100+i, date='2026-12-'+day, time=clock))
        cat = Catalogue(self.index, self.teams, {})
        start, end, rows, current = last_night(cat)
        self.assertTrue(current)
        self.assertEqual(end-start, timedelta(hours=16))
        self.assertEqual([m['id'] for m in rows], ['103','102','101'])
        cat.now = self.now + timedelta(days=3)
        start, end, rows, current = last_night(cat)
        self.assertFalse(current)
        self.assertEqual([m['id'] for m in rows], ['105'])

    def test_pairing_and_public_match_content(self):
        self.game['winner'] = 'do-not-expose'
        cat = Catalogue(self.index, self.teams, {})
        self.assertFalse(cat.round_links)
        path = '/en/matches/a-b-vs-malaga-774/'
        self.assertEqual(localized('/en/', 'zh'), '/')
        self.assertEqual(localized('/', 'en'), '/en/')
        for lang in ('en', 'zh'):
            guide = Guide(cat, lang, '', {})
            guide.match_page(cat.matches[0])
            html = guide.pages[localized(path, lang)]
            self.assertIn('href="' + BASE + path + '"', html)
            self.assertIn('href="' + BASE + localized(path, 'zh') + '"', html)
            self.assertEqual(html.count('class="g-metric"'), 6)
            self.assertNotIn('do-not-expose', html)
            self.assertNotIn('matchday-5/', html)

    def test_inline_data_is_not_html(self):
        text = {'name': '</script><img src=x> & "你好"'}
        encoded = attrs_json(text)
        self.assertNotIn('<', encoded)
        self.assertEqual(json.loads(encoded), text)
        html = '<!-- home -->one<!-- /home -->'
        replaced = section(html, 'home', 'two')
        self.assertEqual(replaced, section(replaced, 'home', 'two'))
        with self.assertRaises(ValueError):
            section(html + html, 'home', 'three')

    def test_stable_sitemap_and_genuine_change_dates(self):
        first = change_date([{'capturedAt': '2026-12-05T03:00:00+08:00',
                              'observedAt': '2026-12-16T14:30:00Z'}])
        self.assertEqual(first, '2026-12-04')
        self.assertIsNone(change_date([{'observedAt': '2026-12-16T14:30:00Z'}]))
        feed = sitemap(['/en/', '/'], {'/en/': first})
        self.assertEqual(feed, sitemap(['/', '/en/'], {'/en/': first}))
        self.assertEqual(len(ElementTree.fromstring(feed).findall('{*}url/{*}lastmod')), 1)

    def test_rss_links_are_recent_localized_and_stable(self):
        self.game.update(capturedAt='2026-12-11T18:00:00Z', winner='should-not-leak')
        self.index['fixtures'].append(dict(self.game, id=821, date='2026-12-14', away=1, home=2))
        cat = Catalogue(self.index, self.teams, {})
        for lang in ('zh', 'en'):
            guide = Guide(cat, lang, '', {})
            xml = guide.feed()
            self.assertEqual(xml, guide.feed())
            self.assertNotIn(b'should-not-leak', xml)
            ch = ElementTree.fromstring(xml).find('channel')
            items = ch.findall('item')
            self.assertEqual(len(items), 2)
            self.assertEqual(items[0].findtext('link'), BASE + '/' + lang + '/matches/malaga-vs-a-b-821/')
            self.assertEqual(items[0].findtext('guid'), items[0].findtext('link'))
            self.assertEqual(items[0].findtext('pubDate'), 'Fri, 11 Dec 2026 18:00:00 GMT')
            self.assertIn('8.1/10', items[0].findtext('description'))
            self.assertNotIn('<script', items[0].findtext('description'))

    def test_retire_only_unmodified_generated_pages(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            sample = '<head></head>'
            digest = sha256(sample.encode()).hexdigest()
            content = sample.replace('</head>', f'  <meta name="rate90-render" content="{digest}">\n</head>')
            for name in ('old', 'current', 'edited', 'manual'):
                dest = root / 'zh' / name / 'index.html'
                dest.parent.mkdir(parents=True)
                dest.write_text({'edited': content + 'updated', 'manual': sample}.get(name, content))
            retire_pages(root, {'/zh/current/'})
            self.assertEqual({p.parent.name for p in root.rglob('index.html')}, {'current', 'edited', 'manual'})


if __name__ == '__main__':
    unittest.main()
