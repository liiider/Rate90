"""Unit checks for the interfaces shared by the publisher, website and crawlers."""
from datetime import datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from xml.etree import ElementTree

from submit_indexnow import PageContent
from search_site import (BASE, CHINA, UTC, Catalogue, Guide, attrs_json, change_date,
                         last_night, localized, retire_pages, section, sitemap, small_badges, today_fixtures, valid_radar)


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

    def test_two_date_schedule_keeps_overnight_matches_in_order(self):
        for i, (day, clock, status) in enumerate([
            ('19', '03:15', 'notstarted'), ('18', '23:45', 'notstarted'),
            ('19', '00:00', 'notstarted'), ('20', '00:00', 'notstarted'),
            ('19', '01:45', 'postponed'), ('19', '', 'notstarted'),
            ('18', '22:30', 'notstarted'), ('19', '03:15', 'notstarted')
        ]):
            self.index['fixtures'].append(dict(self.game, id=880+i, date='2026-12-'+day, time=clock, status=status))
        self.assertEqual([g['id'] for g in today_fixtures(self.index, {}, self.now, zone=CHINA)], ['881'])
        cat = Catalogue(self.index, self.teams, {})
        zh = Guide(cat, 'zh', '', {})
        zh.today_page()
        page = zh.pages['/zh/today/']
        self.assertIn('data-next-kickoff href="#schedule-2026-12-18-1"', page)
        self.assertIn('href="../teams/a-b-1/"', page)
        self.assertEqual(page.count('class="g-fixture"'), 5)
        self.assertEqual(page.count('data-start="12月19日 03:15"'), 2)
        self.assertNotIn('01:45', page)
        self.assertIn('>待定</span>', page)
        self.assertNotIn('data-start="12月19日 12:00"', page)
        self.assertLess(page.index('>23:45</time>'), page.index('>00:00</time>'))
        self.assertLess(page.index('>00:00</time>'), page.index('>03:15</time>'))
        self.assertNotIn('id="schedule-2026-12-20"', page)
        en = Guide(cat, 'en', '', {})
        en.today_page()
        english = en.pages['/en/today/']
        self.assertIn('data-start="19 Dec 16:00"', english)
        self.assertIn('data-start="18 Dec 16:00"', english)
        self.assertIn('>TBD</span>', english)

    def test_schedule_hides_the_kickoff_jump_if_there_is_no_time(self):
        for lang in ('en', 'zh'):
            cat = Catalogue(self.index, self.teams, {})
            guide = Guide(cat, lang, '', {})
            guide.today_page()
            page = guide.pages[f'/{lang}/today/']
            self.assertNotIn('data-next-kickoff', page)
            self.assertIn('id="replays"', page)
            self.assertNotIn('class="g-fixture"', page)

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

    def test_season_comparison_counts_only_complete_graded_matches(self):
        self.index['fixtures'].extend([
            dict(self.game, id=895, rating=7.9, home=2, away=1, date='2026-12-13'),
            dict(self.game, id=896, rating=9.9, radar=None),
            dict(self.game, id=897, rating=8, league='cl', round=2)
        ])
        cat = Catalogue(self.index, self.teams, {})
        for lang in ('zh', 'en'):
            guide = Guide(cat, lang, '', {})
            guide.season_page()
            html = guide.pages[f'/{lang}/best-matches/']
            self.assertEqual(html.count('data-values='), 2)
            self.assertLess(html.index('100.0%'), html.index('50.0%'))
            self.assertEqual(html.count('class="g-row"'), 3)
            self.assertIn('2 of 3' if lang == 'en' else '3 场比赛中，2 场', html)
            self.assertNotIn('9.9/10', html)

    def test_notifications_ignore_thumbnail_and_menu_changes(self):
        def digest(raw):
            parser = PageContent()
            parser.feed(raw)
            parser.close()
            return parser.digest()

        page = ('<head><title>Replay</title><meta name="description" content="New ratings"></head>'
                '<nav>Schedule</nav><main><h1>Full match</h1><img src="large.png" alt="">'
                '<time datetime="2026-12-17">17 Dec</time><b>8.5</b></main><footer>RSS</footer>')
        self.assertEqual(digest(page), digest(page.replace('large.png', 'small.webp')
                                               .replace('Schedule', 'Latest').replace('RSS', 'Subscribe')))
        for text in ('Replay', 'New ratings', 'Full match', '2026-12-17', '8.5'):
            self.assertNotEqual(digest(page), digest(page.replace(text, 'updated')))

    def test_home_loads_preview_badges_only_without_scripts(self):
        self.teams[0]['crest'] = '1.png'
        cat = Catalogue(self.index, self.teams, {})
        guide = Guide(cat, 'zh', '', {})
        guide.path = '/'
        rows = guide.cards(cat.matches)
        self.assertIn('<noscript><img src="ui/crests/1.png"', rows)
        self.assertIn('甲队<noscript>', rows)
        self.assertIn('href="zh/matches/a-b-vs-malaga-774/"', rows)
        nav = guide.league_nav()
        self.assertIn('class="rail-item" href="zh/leagues/premier-league/"', nav)
        self.assertNotIn('la-liga', nav)
        guide.path = '/zh/weekend/'
        self.assertIn('src="../../ui/crests/1.png"', guide.cards(cat.matches))
        self.assertNotIn('<noscript>', guide.cards(cat.matches))
        self.assertNotIn('rail-item', guide.league_nav())

    def test_small_badges_are_optional_and_must_match_the_source(self):
        with TemporaryDirectory() as folder:
            ui = Path(folder)
            (ui / 'crests').mkdir()
            (ui / 'small').mkdir()
            crest = ui / 'crests' / '1.png'
            crest.write_bytes(b'original')
            self.assertFalse(small_badges(ui))
            name = '1-' + sha256(crest.read_bytes()).hexdigest()[:12] + '.webp'
            (ui / 'small' / name).write_bytes(b'small')
            self.teams[0]['crest'] = '1.png'
            cat = Catalogue(self.index, self.teams, {}, badges=small_badges(ui))
            guide = Guide(cat, 'zh', '', {})
            guide.path = '/'
            self.assertIn('small/'+name, guide.club('1', 30))
            self.assertIn('crests/1.png', guide.club('1', 62))
            crest.write_bytes(b'new crest')
            self.assertFalse(small_badges(ui))

    def test_subscription_links_describe_the_feed_and_expose_a_selectable_address(self):
        cat = Catalogue(self.index, self.teams, {})
        for lang, title in [('zh', '打开中文观赏分 RSS 订阅源'), ('en', 'Open the English ratings RSS feed')]:
            guide = Guide(cat, lang, '', {})
            guide.method_page()
            page = guide.pages[f'/{lang}/method/']
            url = BASE + f'/feed-{lang}.xml'
            self.assertIn(f'<a data-feed-url href="{url}">{title}</a>', page)
            self.assertIn(f'<code class="g-feed-address">{url}</code>', page)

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
