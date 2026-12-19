"""Build the public, bilingual Rate90 guides from the same snapshots as the app.

Linux publishes match data and an English catalogue. This second, network-free
step runs on each deployment. Never feed private match details into a guide.
"""
import argparse
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from hashlib import sha256
from html import escape
import json
from math import cos, radians, sin
from pathlib import Path
import re
from shutil import copytree
from statistics import mean
from urllib.parse import urlencode
import xml.etree.ElementTree as ET

from seo_pages import (BASE, CHINA, DOMESTIC, LEAGUES, TAGS, file_path, league_url,
                       page_revision, ranking, rated_season, read_asset, relative,
                       slug, sort_name, team_url, today_fixtures)


UTC = timezone.utc
FEEDS = {'zh': '/feed-zh.xml', 'en': '/feed-en.xml'}
ROOT = Path(__file__).resolve().parents[1]
LANG = {'zh': 'zh-Hans', 'en': 'en'}
COMPETITIONS = {'cl': '欧冠', 'pl': '英超', 'll': '西甲', 'sa': '意甲', 'bl': '德甲', 'l1': '法甲'}
FULL = {'cl': '欧洲冠军联赛', 'pl': '英格兰足球超级联赛', 'll': '西班牙足球甲级联赛',
        'sa': '意大利足球甲级联赛', 'bl': '德国足球甲级联赛', 'l1': '法国足球甲级联赛'}
NICKNAMES = {'44': '巴萨', '57': '皇马', '54': '马竞', '79': '拜仁', '92': '多特',
             '114': '大巴黎', '77': '国米', '73': '尤文', '9': '热刺'}
STYLE = {'heavyweights': '强强对话', 'rivalry': '宿敌对决', 'talisman': '球星闪耀',
         'flashpoint-player': '焦点人物', 'contested-call': '争议判罚', 'var-spotlight': 'VAR 介入',
         'end-to-end': '对攻大战', 'team-move': '团队配合', 'keeper-show': '门将高光',
         'late-drama': '尾声悬念', 'highlight-reel': '精彩片段密集'}
# Keep order and weights aligned with server/recommend.mjs.
AXES = (
    ('进攻威胁', 'Goal threat', 25, '看双方创造了多少好机会。综合预期进球总量和单次射门质量，点球的预期进球按一半计入。', 'Combines the volume and quality of shots using expected goals. Penalty xG counts at half weight.'),
    ('场面连贯', 'Sustained action', 20, '看机会分布是否均匀，以及两次威胁之间最长要等多久。', 'Rewards chances spread throughout the match and shorter stretches without a threat.'),
    ('比赛悬念', 'Suspense', 15, '看有多少时间局面仍然胶着，以及关键时段的机会能否维持悬念。', 'Measures how long the game stays in the balance and whether chances keep it in doubt.'),
    ('攻防往返', 'End-to-end play', 15, '看两队是否都能制造威胁，以及场上主动权是否来回转换。', 'Looks for chances at both ends and changes in which team is applying pressure.'),
    ('比赛节奏', 'Tempo', 15, '依据射门频率和关键机会数量，衡量比赛推进的速度。', 'Uses shot frequency and the number of key chances to measure the pace of play.'),
    ('精彩瞬间', 'Big moments', 10, '记录高质量射门、门框和高难度扑救。同一次射门和扑救只算一个瞬间。', 'Counts standout attempts, efforts off the woodwork and difficult saves. A shot and its save count once.'),
)
# Short viewing cues explain why the shape of the rating matters, even at low scores.
CUES = (
    ('留意每次推进最后一传的选择，射门机会的质量是这场的看点。', 'Watch the choices on the final pass and the quality of the looks at goal.'),
    ('值得看两次机会之间的衔接，连续几轮进攻比单个镜头更有意思。', 'Follow the sequences between chances. A short cut can miss how the pressure builds.'),
    ('如果在意悬念，适合按时间顺序看，别先把进度条拖到最后。', 'Watch in order if suspense matters to you. Avoid jumping straight to the end.'),
    ('多看球权转换后的第一脚传球，感受两边怎样交替施压。', 'Watch the first pass after each turnover and how the play switches ends.'),
    ('可以从中场抢回球权时看起，留意双方从推进到射门有多快。', 'Follow how quickly a midfield recovery turns into an attempt on goal.'),
    ('重点看射门的处理和门前反应，回放镜头尤其值得留意。', 'Look for the technique on the attempts and reactions around the goalmouth.'),
)


def localized(path, lang):
    """The existing Chinese app owns /. There is no duplicate /zh/ homepage."""
    if path in ('/', '/en/', '/zh/'):
        return '/' if lang == 'zh' else '/en/'
    return '/' + lang + '/' + path.split('/', 2)[2]


def attrs_json(value):
    # JSON in a script is raw HTML text, so escaping '<' prevents a closing tag.
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False).replace('<', r'\u003c').replace('>', r'\u003e').replace('&', r'\u0026')


def section(html, name, content):
    begin, end = f'<!-- {name} -->', f'<!-- /{name} -->'
    if html.count(begin) != 1 or html.count(end) != 1:
        raise ValueError('Missing or duplicated homepage template marker: ' + name)
    return html[:html.index(begin) + len(begin)] + '\n' + content + '\n' + html[html.index(end):]


def changed_at(game):
    # Only public rating or style updates count. A routine scan has no effect.
    stamps = []
    for key in ('capturedAt', 'stylesCapturedAt'):
        value = game.get(key)
        if not isinstance(value, str):
            continue
        try:
            stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
        except ValueError:
            continue
        if stamp.tzinfo is not None:
            stamps.append(stamp.astimezone(UTC))
    return max(stamps, default=None)


def change_date(rows):
    stamps = [stamp for m in rows if (stamp := changed_at(m))]
    return max(stamps).date().isoformat() if stamps else None


def valid_radar(m):
    values = m.get('radar')
    return isinstance(values, list) and len(values) == 6 and all(
        type(v) in (int, float) and 0 <= v <= 100 for v in values)


def level(rating):
    return 'classic' if rating >= 9 else 'full' if rating >= 8 else 'good' if rating >= 6.5 else 'brief'


def match_slug(m, teams):
    home, away = (slug(teams[m[k]]['en']) for k in ('home', 'away'))
    return f'{home}-vs-{away}-{m["id"]}'


def brand():
    return '<span class="g-mark" aria-hidden="true">90</span><span>Rate<b>90</b></span>'


def small_badges(ui):
    """Use a thumbnail only while the corresponding original still matches."""
    files = {}
    for folder in ('crests', 'leagues'):
        for source in sorted((ui / folder).glob('*')):
            if folder == 'crests' and not re.fullmatch(r'\d+\.(png|webp)', source.name):
                continue
            if folder == 'leagues' and source.name not in ('ll.svg', 'l1.png'):
                continue
            revision = sha256(source.read_bytes()).hexdigest()[:12]
            thumb = f'{source.stem}-{revision}.webp'
            if (ui / 'small' / thumb).is_file():
                files[f'{folder}/{source.name}'] = 'small/' + thumb
    return files


def badge(src, size=24, lazy=False):
    loading = ' loading="lazy"' if lazy else ''
    return f'<img src="{escape(src)}" width="{size}" height="{size}" alt=""{loading} decoding="async">'


def spectrum(values, label, axes):
    """A small inline chart. The adjacent list supplies the exact readable values."""
    def coords(i, r):
        a = radians(i * 60 - 90)
        return (110 + r * cos(a), 110 + r * sin(a))

    def poly(data):
        return ' '.join('%.1f,%.1f' % coords(i, 94 * v / 100) for i, v in enumerate(data))

    grid = ''.join(f'<polygon points="{poly([v]*6)}"/>' for v in (25, 50, 75, 100))
    rays = ''.join('<path d="M110 110L%.1f %.1f"/>' % coords(i, 94) for i in range(6))
    dots = ''.join('<circle cx="%.1f" cy="%.1f" r="3.6"/>' % coords(i, 94 * v / 100) for i, v in enumerate(values))
    tags = ''.join('<text x="%.1f" y="%.1f" text-anchor="%s" dominant-baseline="middle">%s</text>' %
                   (*coords(i, 114), 'middle' if i in (0, 3) else 'start' if i in (1, 2) else 'end', escape(axis))
                   for i, axis in enumerate(axes))
    return (f'<svg class="g-radar" viewBox="-65 -20 350 260" role="img" aria-label="{escape(label)}">'
            f'<g class="g-grid">{grid}{rays}</g><polygon class="g-area" points="{poly(values)}"/>{dots}{tags}</svg>')


class Catalogue:
    """Only scored matches with known clubs are candidates for permanent links."""

    def __init__(self, index, team_rows, prematch, now=None, *, badges=None):
        self.badges = badges or {}
        self.as_of, self.season, matches = rated_season(index)
        self.now = now or self.as_of
        self.teams = {str(t['id']): t for t in team_rows if t.get('id') and t.get('en')}
        self.index, self.prematch = index, prematch
        self.matches = [m for m in matches if all(m[k] in self.teams for k in ('home', 'away'))]
        self.by_league, self.by_team, self.rounds = defaultdict(list), defaultdict(list), defaultdict(list)
        self.links = {}
        for m in self.matches:
            self.by_league[m['league']].append(m)
            for side in ('home', 'away'):
                self.by_team[m[side]].append(m)
            if type(m.get('round')) is int and m['round'] > 0:
                self.rounds[m['league'], m['round']].append(m)
            if valid_radar(m) and re.fullmatch(r'[0-9]+', m['id']):
                self.links[m['id']] = match_slug(m, self.teams)
        self.club_links = {key: team_url(key, self.teams[key]['en']) for key in self.by_team}
        self.round_links = {
            key: f'{league_url(key[0])}{self.season.replace("/", "-")}/matchday-{key[1]}/'
            for key, rows in self.rounds.items() if len(rows) >= 2}
        self.league_mean = {code: mean(m['rating'] for m in rows) for code, rows in self.by_league.items()}
        self.round_stats = {key: [mean(m['radar'][i] for m in rows if valid_radar(m)) for i in range(6)]
                            for key, rows in self.rounds.items() if any(valid_radar(m) for m in rows)}
        self.recent = [m for m in self.matches if m['at'] >= self.as_of - timedelta(days=7)]
        # A new Friday before the first final whistle must not erase the last weekend.
        weekends = [m for m in self.matches if m['at'].weekday() in (4, 5, 6)]
        anchor = max((m['at'] for m in weekends), default=self.as_of)
        self.friday = anchor.date() - timedelta(days=(anchor.weekday() - 4) % 7)
        self.weekend = [m for m in weekends if self.friday <= m['at'].date() <= self.friday + timedelta(days=2)]


def last_night(catalogue):
    """Return the latest completed 18:00–10:00 Beijing window with real ratings."""
    now = catalogue.now.astimezone(CHINA)
    cutoff = now.replace(hour=10, minute=0, second=0, microsecond=0)
    if cutoff > now:
        cutoff -= timedelta(days=1)
    nights = defaultdict(list)
    for game in catalogue.matches:
        kickoff = game['at'].astimezone(CHINA)
        if not game.get('time') or game['id'] not in catalogue.links or 10 <= kickoff.hour < 18:
            continue
        end = kickoff.replace(hour=10, minute=0, second=0, microsecond=0)
        if kickoff.hour >= 18:
            end += timedelta(days=1)
        if end <= cutoff:
            nights[end].append(game)
    end = max(nights, default=cutoff)
    rows = ranking(nights[end])
    return end - timedelta(hours=16), end, rows, bool(rows) and end == cutoff


class Guide:
    def __init__(self, catalogue, lang, source, revisions):
        self.c, self.lang, self.source, self.revisions = catalogue, lang, source, revisions
        self.en = lang == 'en'
        self.zone = UTC if self.en else CHINA
        self.home = localized('/', lang)
        self.pages = {}
        self.dates = {}

    def t(self, zh, en):
        return en if self.en else zh

    def local(self, dest):
        return localized(dest, self.lang)

    def link(self, dest, text, cls=''):
        attr = f' class="{cls}"' if cls else ''
        return f'<a{attr} href="{escape(relative(self.path, dest))}">{text}</a>'

    def app(self, text, **params):
        href = relative(self.path, '/') + '?' + urlencode({'lang': self.lang, **params})
        return f'<a class="g-action" data-app href="{escape(href)}">{escape(text)}<span aria-hidden="true"> →</span></a>'

    def name(self, key):
        team = self.c.teams.get(str(key), {})
        return str(team.get(self.lang) or team.get('en') or key)

    def team(self, key):
        return self.local(self.c.club_links[key])

    def club(self, key, size=24, lazy=False):
        crest = self.c.teams.get(str(key), {}).get('crest') or ''
        if not re.fullmatch(r'[a-zA-Z0-9_-]+\.(?:png|svg|webp|jpg)', crest):
            return ''
        asset = 'crests/' + crest
        if size <= 38:
            asset = self.c.badges.get(asset, asset)
        image = badge(relative(self.path, '/ui/' + asset), size, lazy)
        # The interactive home replaces the static eight picks. Only request
        # their decorative crests when the static list will stay on screen.
        return f'<noscript>{image}</noscript>' if self.path == '/' else image

    def league(self, code):
        return self.t(COMPETITIONS[code], LEAGUES[code][0])

    def icon(self, code, size=22):
        asset = 'leagues/' + LEAGUES[code][2]
        return badge(relative(self.path, '/ui/' + self.c.badges.get(asset, asset)), size)

    def day(self, dt, year=True):
        d = dt.astimezone(self.zone) if isinstance(dt, datetime) else dt
        if self.en:
            return f'{d.day} {d:%b}' + (f' {d.year}' if year else '')
        return (f'{d.year}年' if year else '') + f'{d.month}月{d.day}日'

    def round(self, m):
        n = m.get('round')
        if type(n) is not int:
            return ''
        return self.t(f'第{n}轮', f'Matchday {n}')

    def duel(self, m):
        return self.name(m['home']) + ' vs ' + self.name(m['away'])

    def decision(self, m):
        if m['rating'] >= 9:
            return self.t('经典全场', 'Instant classic')
        if m['rating'] >= 8:
            return self.t('看全场', 'Full match')
        if m['rating'] >= 4.5 or 'highlight-reel' in (m.get('styleIds') or []):
            return self.t('看集锦', 'Highlights')
        return self.t('可跳过', 'Skip')

    def match_path(self, m):
        return self.local('/en/matches/' + self.c.links[m['id']] + '/')

    def style(self, m):
        return [self.t(STYLE[s], TAGS[s][0]) for s in m.get('styleIds') or [] if s in STYLE and s in TAGS]

    def league_nav(self, active=None):
        items = []
        for code in LEAGUES:
            if not self.c.by_league.get(code):
                continue
            url = self.local(league_url(code))
            if self.path == '/':
                label = (f'<span class="league-ic rail-ic" aria-hidden="true">{self.icon(code)}</span>'
                         f'<span class="rail-label">{escape(self.league(code))}</span>')
                items.append(self.link(url, label, 'rail-item'))
            else:
                items.append(self.link(url, self.icon(code) + escape(self.league(code)),
                                       'g-comp active' if active == code else 'g-comp'))
        if self.path == '/':
            return '<nav class="rail-nav" aria-label="赛事列表">' + ''.join(items) + '</nav>'
        return '<nav class="g-leagues" aria-label="' + self.t('按赛事选比赛', 'Competitions') + '">' + ''.join(items) + '</nav>'

    def title_block(self, h1, intro, meta='', icon=''):
        return ('<header class="g-intro">' + (f'<div class="g-meta">{meta}</div>' if meta else '')
                + f'<h1>{icon}{escape(h1)}</h1><p>{escape(intro)}</p></header>')

    def heading(self, text, hint=''):
        return (f'<div class="g-heading"><h2>{escape(text)}</h2>'
                + (f'<span>{escape(hint)}</span>' if hint else '') + '</div>')

    def cards(self, rows, limit=20, *, by_rating=True):
        games = (ranking(rows) if by_rating else rows)[:limit]
        if not games:
            return '<p class="g-note">' + self.t('这个时段暂时没有已评分的比赛。', 'No rated matches in this period yet.') + '</p>'
        items = []
        for i, m in enumerate(games):
            teams = (f'<span class="g-home">{escape(self.name(m["home"]))}{self.club(m["home"], 30, i > 3)}</span>'
                     f'<span class="g-vs">vs</span>'
                     f'<span class="g-away">{self.club(m["away"], 30, i > 3)}{escape(self.name(m["away"]))}</span>')
            meta = escape(self.league(m['league']) + ' · ' + self.round(m))
            style = ' · '.join(self.style(m)[:2])
            label = self.t('观赏分', 'Rating')
            content = (f'<span class="g-game-meta"><b>{meta}</b><time datetime="{m["at"].isoformat()}">{self.day(m["at"], False)}</time></span>'
                       f'<span class="g-teams">{teams}</span><span class="g-style">{escape(style)}</span>'
                       f'<span class="g-verdict {level(m["rating"])}"><strong aria-label="{label} {m["rating"]:.1f}">{m["rating"]:.1f}</strong>'
                       f'<span>{self.decision(m)}</span></span>')
            if m['id'] in self.c.links:
                row = self.link(self.match_path(m), content, 'g-row')
            else:
                href = relative(self.path, '/') + '?' + urlencode({'lang': self.lang, 'match': m['id']})
                row = f'<a class="g-row" data-app href="{escape(href)}">{content}</a>'
            items.append('<li>' + row + '</li>')
        return '<ol class="g-list">' + ''.join(items) + '</ol>'


    def feed_title(self):
        return self.t('Rate90 足球无剧透观赏评分', 'Rate90 — Spoiler-free football ratings')

    def feed(self):
        """A score-free RSS 2.0 feed. Item dates come from real rating updates."""
        rss = ET.Element('rss', {'version': '2.0', 'xmlns:atom': 'http://www.w3.org/2005/Atom'})
        channel = ET.SubElement(rss, 'channel')
        ET.SubElement(channel, 'title').text = self.feed_title()
        ET.SubElement(channel, 'link').text = BASE + self.home
        ET.SubElement(channel, 'atom:link', href=BASE + FEEDS[self.lang], rel='self', type='application/rss+xml')
        ET.SubElement(channel, 'language').text = self.t('zh-cn', 'en-gb')
        ET.SubElement(channel, 'description').text = self.t(
            '欧冠与五大联赛最新 60 场比赛的回看建议和观赏分，不含比分或赛果。',
            'Full match or highlights? The 60 latest rated games from the Champions League and Europe’s top five leagues, without results.')
        games = sorted((m for m in self.c.matches if m['id'] in self.c.links),
                       key=lambda m: (m['at'], m['id']), reverse=True)[:60]
        dates = {m['id']: changed_at(m) for m in games}
        stamps = [date for date in dates.values() if date is not None]
        if stamps:
            ET.SubElement(channel, 'lastBuildDate').text = format_datetime(max(stamps), usegmt=True)
        ET.SubElement(channel, 'ttl').text = '240'
        for game in games:
            node = ET.SubElement(channel, 'item')
            link = BASE + self.match_path(game)
            competition = self.league(game['league'])
            ET.SubElement(node, 'title').text = f'{self.duel(game)} · {competition} · {self.day(game["at"])}'
            ET.SubElement(node, 'link').text = link
            ET.SubElement(node, 'guid', isPermaLink='true').text = link
            ET.SubElement(node, 'category').text = competition
            date = dates[game['id']]
            if date:
                ET.SubElement(node, 'pubDate').text = format_datetime(date, usegmt=True)
            axis = max(range(6), key=game['radar'].__getitem__)
            measure = self.t(*AXES[axis][:2])
            score = game['radar'][axis]
            rating = f'{game["rating"]:.1f}/10'
            choice = self.decision(game)
            ET.SubElement(node, 'description').text = self.t(
                f'观赏分 {rating}，{choice}。单项最高是{measure}，{score:g}/100。{CUES[axis][0]}',
                f'Watchability {rating}. {choice}. The strongest measure is {measure.lower()} at {score:g}/100. {CUES[axis][1]}')
        return ET.tostring(rss, encoding='utf-8', xml_declaration=True) + b'\n'


    def head(self, title, description, crumbs, games, kind):
        path = self.path
        canonical = BASE + path
        image = BASE + '/ui/share-' + self.lang + '.png'
        image_alt = self.t('Rate90 无剧透足球回看指南', 'Rate90 spoiler-free football replay guide')
        title += ' | Rate90'
        home_id = BASE + '/#website'
        doc = {'@type': kind, '@id': canonical + '#page', 'url': canonical, 'name': title,
               'inLanguage': LANG[self.lang], 'description': description,
               'isPartOf': {'@id': home_id}}
        graph = [doc]
        if path == '/':
            graph.insert(0, {'@type': 'WebSite', '@id': home_id, 'name': 'Rate90',
                             'url': BASE + '/', 'inLanguage': list(LANG.values())})
        if crumbs:
            doc['breadcrumb'] = {'@id': canonical + '#breadcrumb'}
            graph.append({'@type': 'BreadcrumbList', '@id': canonical + '#breadcrumb',
                          'itemListElement': [{'@type': 'ListItem', 'position': i,
                                               'name': name, 'item': BASE + link}
                                              for i, (name, link) in enumerate(crumbs, 1)]})
        listed = [m for m in games if m['id'] in self.c.links]
        if listed and kind == 'CollectionPage' and path != '/':
            doc['mainEntity'] = {'@type': 'ItemList', 'itemListElement': [
                {'@type': 'ListItem', 'position': i, 'url': BASE + self.match_path(m), 'name': self.duel(m)}
                for i, m in enumerate(listed, 1)]}
        meta = [('name', 'description', description), ('name', 'robots', 'index,follow,max-image-preview:large'),
                ('property', 'og:type', 'website'), ('property', 'og:site_name', 'Rate90'),
                ('property', 'og:locale', self.t('zh_CN', 'en_GB')),
                ('property', 'og:locale:alternate', self.t('en_GB', 'zh_CN')),
                ('property', 'og:title', title), ('property', 'og:description', description),
                ('property', 'og:url', canonical), ('property', 'og:image', image),
                ('property', 'og:image:width', '1200'), ('property', 'og:image:height', '630'),
                ('property', 'og:image:type', 'image/png'), ('property', 'og:image:alt', image_alt),
                ('name', 'twitter:card', 'summary_large_image'), ('name', 'twitter:title', title),
                ('name', 'twitter:description', description), ('name', 'twitter:image', image),
                ('name', 'twitter:image:alt', image_alt)]
        if self.revisions.get(path):
            # Input revision used by the Linux publisher to confirm its snapshot arrived.
            meta.append(('name', 'rate90-content', self.revisions[path]))
        tags = [f'<title>{escape(title)}</title>', f'<link rel="canonical" href="{canonical}">']
        for lang, tag in [('zh', 'zh-Hans'), ('en', 'en'), ('zh', 'x-default')]:
            tags.append(f'<link rel="alternate" hreflang="{tag}" href="{BASE + localized(path, lang)}">')
        tags.extend(f'<meta {attr}="{key}" content="{escape(value)}">' for attr, key, value in meta)
        tags.append('<script type="application/ld+json">' + attrs_json({'@context': 'https://schema.org', '@graph': graph}) + '</script>')
        return '\n  '.join(tags)

    def nav(self):
        main = [('', '精选', 'Latest'), ('today/', '今日赛程', 'Today'), ('weekend/', '周末', 'Weekend'),
                ('rankings/', '榜单', 'Rankings'), ('method/', '评分方法', 'How we rate')]
        links = []
        for route, zh, en in main:
            path = self.local('/en/' + route)
            link = self.link(path, self.t(zh, en))
            links.append(link.replace('<a ', '<a aria-current="page" ', 1) if self.path == path else link)
        return '<nav class="g-nav" aria-label="' + self.t('回看指南', 'Replay guides') + '">' + ''.join(links) + '</nav>'

    def add(self, title, description, body, *, crumbs=(), games=(), active='', kind='CollectionPage', modified=None):
        path = self.path
        trail = [(self.t('回看首页', 'Home'), self.home), *crumbs] if crumbs else []
        head = self.head(title, description, trail, games, kind)
        subscribe = ''
        if path == self.home or path.endswith(('/last-night/', '/weekend/', '/today/', '/method/')):
            head += (f'\n  <link rel="alternate" type="application/rss+xml" title="{escape(self.feed_title())}"'
                     f' href="{BASE + FEEDS[self.lang]}">')
            subscribe = ' ' + self.link(FEEDS[self.lang], self.t('订阅评分 RSS', 'Ratings RSS'))
        if path == '/':
            markup = section(self.source, 'search-meta', head)
            markup = markup.replace('id="replay-guides" hidden>', 'id="replay-guides">')
            markup = section(markup, 'search-rail', self.league_nav())
            markup = section(markup, 'search-preview', f'<div class="g-preview">{body}</div>')
            routes = {'matches': self.c.links,
                      'badges': self.c.badges,
                      'teams': {k: value.split('/teams/')[1].strip('/') for k, value in self.c.club_links.items()},
                      'leagues': {k: LEAGUES[k][1] for k in self.c.by_league},
                      'rounds': {f'{code}/{rnd}': dest.removeprefix('/en/') for (code, rnd), dest in self.c.round_links.items()}}
            markup = section(markup, 'search-routes', '<script type="application/json" id="guide-routes">' + attrs_json(routes) + '</script>')
        else:
            alt = 'zh' if self.en else 'en'
            jump = self.link(localized(path, alt), self.t('English', '中文'), 'g-language')
            jump = jump.replace('<a ', f'<a lang="{LANG[alt]}" hreflang="{LANG[alt]}" ', 1)
            crumb_html = ''
            if trail:
                parts = [self.link(url, escape(name)) for name, url in trail[:-1]] + [f'<span aria-current="page">{escape(trail[-1][0])}</span>']
                crumb_html = f'<nav class="g-crumbs" aria-label="{self.t("当前位置", "Breadcrumb")}">' + '<i aria-hidden="true">/</i>'.join(parts) + '</nav>'
            theme = self.t('切换明暗主题', 'Toggle theme')
            sub = self.t('不看比分，先选比赛', 'Spoiler-free match ratings')
            markup = f'''<!doctype html>
<html lang="{LANG[self.lang]}" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#050506">
  {head}
  <link rel="icon" href="{relative(path, '/ui/mark.svg')}" type="image/svg+xml">
  <link rel="apple-touch-icon" href="{relative(path, '/ui/mark-180.png')}">
  <link rel="stylesheet" href="{relative(path, '/ui/guides.css')}">
  <script>try{{if(JSON.parse(localStorage.getItem('rate90.v2.theme'))==='light')document.documentElement.dataset.theme='light'}}catch{{}}</script>
  <script defer src="{relative(path, '/ui/guides.js')}"></script>
  <script defer src="{relative(path, '/ui/analytics.js')}"></script>
</head>
<body class="guide-page">
  <a class="g-skip" href="#main">{self.t("跳到正文", "Skip to content")}</a>
  <header class="g-header"><div class="g-top g-wrap">
    {self.link(self.home, brand(), 'g-brand')}
    {self.nav()}
    <div class="g-tools">{jump}<button type="button" data-theme-toggle hidden aria-label="{theme}" title="{theme}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg></button></div>
  </div></header>
  <div class="g-wrap">{self.league_nav(active)}</div>
  <main class="g-wrap" id="main" tabindex="-1">{crumb_html}{body}</main>
  <footer class="g-footer g-wrap"><span>© Rate90 · {sub}</span>
    {self.link(self.local('/en/method/'), self.t('评分方法与数据来源', 'Method & sources'))}{subscribe}
    {self.app(self.t('打开互动赛程', 'Open match browser'), view='matches')}
  </footer>
</body>
</html>
'''
        render_id = sha256(markup.encode()).hexdigest()
        markup = markup.replace('</head>', f'  <meta name="rate90-render" content="{render_id}">\n</head>', 1)
        self.pages[path] = markup
        self.dates[path] = modified

    def summary(self, rows):
        if not rows:
            return self.t('暂时没有已评分的比赛。', 'No match ratings yet.')
        top = ranking(rows)[0]
        count = sum(m['rating'] >= 8 for m in rows)
        first = self.t(f'{len(rows)} 场已评分，{count} 场达到全场推荐标准。',
                       f'{count} of {len(rows)} rated matches earned a full-match recommendation. ')
        best = self.t(f'最高观赏分为 {top["rating"]:.1f}，来自{self.duel(top)}。',
                      f'{self.duel(top)} earned the highest rating at {top["rating"]:.1f}/10.')
        return first + best

    def home_page(self):
        self.path = self.home
        rows = ranking(self.c.recent or self.c.matches)[:8 if not self.en else 16]
        title = self.t('足球回看推荐｜欧冠与五大联赛无剧透评分', 'Best Football Matches to Watch – Spoiler-Free Ratings')
        about = self.t('昨晚哪场球值得补？按观赏分选欧冠、英超、西甲、意甲、德甲和法甲比赛。先看全场或集锦建议，再决定是否查看阵容、数据和战术复盘，全程可隐藏比分。',
                       'Missed a game? Find the best football matches to watch on replay across the Champions League and Europe’s top five leagues. Get full-match or highlights picks without scores.')
        label = self.t('足球回看推荐', 'Best football matches to watch')
        message = self.t('先看观赏分，决定看全场还是集锦。比分和赛果保持隐藏。',
                         'Choose a full replay or highlights without seeing the score. Each rating measures how entertaining the match was.')
        date = self.t('最近七天', 'Last 7 days') if self.c.recent else self.t('赛季精选', 'Season picks')
        intro = self.title_block(label, message, f'{date} · {self.c.season} · {self.day(self.c.as_of)}')
        more = ('<div class="g-actions">' + self.season_link() + self.app('Browse all fixtures', view='matches') + '</div>') if self.en else ''
        self.add(title, about, intro + self.night_link() + self.cards(rows) + more, games=rows, modified=change_date(rows))

    def night_link(self):
        label = self.t('昨晚哪场球值得补？', 'Which game from last night is worth watching?')
        return self.link(self.local('/en/last-night/'), label + ' →', 'g-text g-night-link')

    def night_page(self):
        self.path = self.local('/en/last-night/')
        start, end, rows, latest = last_night(self.c)
        def span(dt):
            local = dt.astimezone(self.zone)
            return f'{self.day(local, False)} {local:%H:%M}'
        window = span(start) + ' – ' + span(end) + self.t(' 北京时间', ' UTC')
        night = self.t('昨晚', 'last night') if latest else self.t('最近比赛夜', 'the latest match night')
        title = self.t(f'{night}足球回看推荐｜哪些比赛值得补全场？',
                       'Best Football Matches From Last Night – No Spoilers' if latest else 'Football Replays From the Latest Match Night')
        h1 = self.t('昨晚哪场球值得补？' if latest else '最近一个比赛夜，先看哪场？',
                    f'What to watch from {night}')
        if rows:
            lead = rows[0]
            desc = self.t(f'{self.day(start)}晚间起的 {len(rows)} 场足球比赛，{self.duel(lead)}观赏分 {lead["rating"]:.1f}。比较悬念、攻防往返和节奏，选全场或集锦，不显示比分。',
                          f'Find the best football replays from {self.day(start)}. {self.duel(lead)} rated {lead["rating"]:.1f}/10. Compare suspense, tempo and end-to-end play without scores.')
        else:
            desc = self.t('按北京时间整理前一晚到次日上午的赛后评分，比较比赛的悬念、攻防往返和节奏，决定回看全场还是集锦。',
                          'Compare last night’s football replays by suspense, tempo and end-to-end play without seeing the scores.')
        body = self.title_block(h1, self.summary(rows), window)
        if not latest:
            body += '<p class="g-note">' + self.t('昨晚还没有符合条件的评分。上方日期对应最近一次有评分的比赛夜。' if rows else '暂时没有夜间评分，可以先查最近的周末推荐。',
                'No new ratings for last night yet. These are the latest available picks.' if rows else 'No nighttime ratings yet. Try the weekend picks.') + '</p>'
        if len(rows) >= 2:
            body += self.heading(self.t('按口味挑一场', 'Pick a game by style'),
                                 self.t('单项满分 100', 'Each measure out of 100'))
            body += '<div class="g-night-picks">'
            for i, zh, en in [(2, '想看悬念', 'Suspense'), (3, '想看对攻', 'End-to-end play'), (4, '喜欢快节奏', 'Tempo')]:
                best = max(rows, key=lambda m: m['radar'][i])
                value = best['radar'][i]
                average = mean(m['radar'][i] for m in rows)
                detail = self.t(f'当晚平均 {average:.1f}', f'Night average {average:.1f}')
                card = (f'<span>{self.t(zh, en)}<b>{value:g}</b></span>'
                        f'<strong>{escape(self.duel(best))}</strong><small>{detail}</small>')
                body += self.link(self.match_path(best), card)
            body += '</div>'
            body += '<p class="g-note">' + self.t('每项选出单项得分最高的比赛，同分时优先看总观赏分。三项可以指向同一场。', 'Each pick leads that measure. The overall rating breaks ties, and one match can lead several measures.') + '</p>'
        if rows:
            body += self.heading(self.t('当晚全部比赛', 'All rated matches'), self.t('按观赏分排序', 'Highest rated first'))
            body += self.cards(rows, len(rows))
        body += self.heading(self.t('换个时间看球', 'More ways to choose'))
        body += '<nav class="g-chips">' + ''.join(
            self.link(self.local('/en/' + tail + '/'), self.t(zh, en))
            for tail, zh, en in [('today', '今日赛程', 'Today’s fixtures'), ('weekend', '周末推荐', 'Weekend picks'),
                                 ('method', '六维评分方法', 'How we rate')]) + '</nav>'
        self.add(title, desc, body, crumbs=[(self.t('昨晚的球', 'Last night'), self.path)], games=rows,
                 modified=change_date(rows))

    def season_link(self):
        label = self.t('本赛季最精彩的比赛', 'Best matches of the season')
        return self.link(self.local('/en/best-matches/'), label + ' →', 'g-text')

    def season_page(self):
        self.path = self.local('/en/best-matches/')
        season = self.c.season
        rows = ranking([m for m in self.c.matches if m['id'] in self.c.links])
        picks = rows[:10]
        label = self.t('赛季精选', 'Season picks')
        title = self.t(f'{season} 赛季最精彩的足球比赛｜无剧透回看榜',
                       f'Best Football Matches of {season} – No Spoilers')
        h1 = self.t(f'{season} 赛季回看榜',
                    f'Best football matches of the {season} season')
        total = len(rows)
        full = sum(m['rating'] >= 8 for m in rows)
        desc = self.t(f'欧冠与五大联赛已评 {total} 场，其中 {full} 场达到全场推荐标准。查看赛季回看榜，按全场推荐占比、悬念、对攻或节奏比较各项赛事，不显示赛果。',
                      f'{full} of {total} games rated 8.0 or higher. Find top replays from the Champions League and Europe’s top five leagues. Compare suspense, tempo and more without scores.')
        through = self.day(max(m['at'] for m in rows)) if rows else self.day(self.c.as_of)
        lead = self.t(f'只补一场？推荐{self.duel(rows[0])}，观赏分 {rows[0]["rating"]:.1f}/10。',
                      f'Time for one replay? Start with {self.duel(rows[0])} at {rows[0]["rating"]:.1f}/10. ') if rows else ''
        intro = lead + self.t(f'在已评的 {total} 场比赛中，{full} 场达到 8.0 分，值得看全场。全页隐藏赛果。',
                              f'{full} of {total} games met our 8.0 threshold for a full replay. No scores or results.')
        stamp = self.t(f'欧冠与五大联赛 · 比赛日期截至 {through}', f'Champions League & top five leagues · Through {through}')
        body = self.title_block(h1, intro, stamp)
        if len(rows) > 1:
            body += '<nav class="g-chips">' + self.link(self.local('/en/rankings/'), self.t('球队观赏榜', 'Team rankings'))
            body += self.link(self.local('/en/method/'), self.t('评分方法', 'How we rate'))
            body += '<a href="#top-picks">' + self.t('跳到赛季回看榜', 'Jump to top replays') + '</a></nav>'
        body += self.heading(self.t('哪项赛事更值得看全场？', 'How do the competitions compare?'))
        measures = [('全场推荐占比', 'Full-match share'), ('平均观赏分', 'Mean rating'),
                    ('平均悬念', 'Suspense'), ('平均攻防往返', 'End-to-end play'), ('平均节奏', 'Tempo')]
        body += ('<label class="g-sort" hidden>' + self.t('比较指标', 'Compare by')
                 + '<select data-compare aria-controls="league-rates">'
                 + ''.join(f'<option value="{i}">{self.t(*terms)}</option>' for i, terms in enumerate(measures))
                 + '</select></label>')
        stats = []
        for code in LEAGUES:
            group = [m for m in rows if m['league'] == code]
            if not group:
                continue
            hits = sum(m['rating'] >= 8 for m in group)
            metrics = [100 * hits / len(group), mean(m['rating'] for m in group)]
            metrics.extend(mean(m['radar'][i] for m in group) for i in (2, 3, 4))
            stats.append((code, group, hits, metrics))
        stats.sort(key=lambda item: (-item[3][0], -item[3][1]))
        body += '<ol class="g-comparison" id="league-rates">'
        for code, group, hits, metrics in stats:
            name = self.league(code)
            champ = group[0]
            link = self.link(self.local(league_url(code)), self.icon(code, 22) + escape(name), 'g-comp')
            count = self.t(f'{len(group)} 场中 {hits} 场推荐全场', f'{hits} of {len(group)} worth a full replay')
            best = self.link(self.match_path(champ), escape(self.duel(champ)) + f' · {champ["rating"]:.1f}')
            body += (f'<li data-values="{escape(attrs_json([round(v, 6) for v in metrics]))}">'
                     f'<div>{link}<small>{count}</small></div>'
                     f'<div class="g-gauge"><strong>{metrics[0]:.1f}%</strong>'
                     f'<span aria-hidden="true"><i style="width:{metrics[0]:.3f}%"></i></span></div>'
                     f'<div><small>{self.t("赛事最高分", "Top replay")}</small>{best}</div></li>')
        body += '</ol><span class="g-update" role="status"></span>'
        body += '<p class="g-note">' + self.t(
            '全场推荐占比按观赏分达到 8.0 的场数除以已评分场数计算。仅统计六项数据完整的比赛，样本量和赛制不同，排名会随赛季变化。',
            'Full-match share is the percentage rated 8.0 or higher. Only games with all six measures count. Sample sizes and formats differ, and rankings will change as the season unfolds.') + '</p>'
        body += '<section id="top-picks">' + self.heading(
            self.t(f'赛季回看榜 · 前 {len(picks)} 场' if picks else '赛季回看榜', 'Top replays of the season'),
            self.t('观赏分相同时，近期比赛优先', 'Higher ratings first, then most recent'))
        body += self.cards(picks) + '</section>'
        body += ('<div class="g-actions"><button type="button" data-share hidden>'
                 + self.t('复制赛季回看榜链接', 'Copy season guide link')
                 + '</button><span class="g-copied" role="status"></span>' + self.night_link() + '</div>')
        self.add(title, desc, body, games=picks, crumbs=[(label, self.path)], modified=change_date(rows))


    def weekend_page(self):
        self.path = self.local('/en/weekend/')
        rows = ranking(self.c.weekend)
        span = self.day(self.c.friday, False) + ' – ' + self.day(self.c.friday + timedelta(days=2)) + ' UTC'
        h1 = self.t('周末足球回看推荐', 'Best matches of the weekend')
        title = self.t('周末足球回看推荐，哪些比赛值得看全场？', 'Best Weekend Football Matches to Watch Without Spoilers')
        desc = self.t('周末错过了哪场好球？按观赏分比较欧冠和五大联赛比赛，挑一场看全场，或只补精彩集锦。全程隐藏比分。',
                      'Catch up on weekend football. Compare full-match and highlights picks from Friday through Sunday without seeing results.')
        body = self.title_block(h1, self.summary(rows), span)
        if not self.en:
            body += '<p class="g-note">按世界时周五至周日选场，以下开球日期均为北京时间。</p>'
        body += self.night_link() + self.cards(rows, 50) + self.season_link()
        self.add(title, desc, body, crumbs=[(h1, self.path)], games=rows[:50], modified=change_date(rows))

    def fixture_card(self, game, anchor):
        """Use the match time as published, even when this HTML is read after midnight."""
        start = game['at'].astimezone(self.zone)
        if game.get('timeKnown'):
            stamp = f'{self.day(start, False)} {start:%H:%M}'
            clock = f'<time datetime="{start.isoformat()}" data-start="{stamp}">{start:%H:%M}</time>'
        else:
            clock = '<span class="g-tbd">' + self.t('待定', 'TBD') + '</span>'
        code = game['league']
        league = self.link(self.local(league_url(code)), self.league(code)) if code in self.c.by_league else f'<span>{self.league(code)}</span>'

        def side(key):
            name = escape(self.name(key))
            return self.link(self.team(key), name) if key in self.c.club_links else name

        teams = side(game['home']) + ' vs ' + side(game['away'])
        note = ('<p><b>' + self.t('AI 赛前看点', 'AI preview') + '</b> ' + escape(game['reason']) + '</p>') if game['reason'] else ''
        return f'<article class="g-fixture" id="{anchor}"><div>{clock}{league}<h3>{teams}</h3></div>{note}</article>'

    def today_page(self):
        self.path = self.local('/en/today/')
        day = self.c.now.astimezone(self.zone).date()
        dates = [day, day + timedelta(days=1)]
        schedule = {d: [] for d in dates}
        # A single cut-off preserves the scope of the prematch picks. Upcoming
        # Chinese fixtures after midnight must survive the evening deployment.
        for g in today_fixtures(self.c.index, self.c.prematch, self.c.now, lang=self.lang, zone=self.zone, days=2):
            if g['home'] in self.c.teams and g['away'] in self.c.teams:
                schedule[g['at'].astimezone(self.zone).date()].append(g)
        replays = [m for m in self.c.matches if m['at'].astimezone(self.zone).date() == day]
        zone = self.t('北京时间', 'UTC')
        span = (f'{self.day(day, day.year != dates[1].year)} – {self.day(dates[1])}' if self.en
                else f'{self.day(day)} – {self.day(dates[1], day.year != dates[1].year)}')
        h1 = self.t('今日足球赛程与赛前看点', 'Football fixtures today and tomorrow')
        title = self.t('今日足球赛程｜今晚和明天的开球时间与看点', 'Football Today & Tomorrow – Kick-off Times and Picks')
        desc = self.t(f'查看{span}的足球赛程和赛前看点。按北京时间查开球时间、两队近期比赛和无剧透评分，跨过午夜也能找到下一场。',
                      f'Football fixtures for {span} UTC. Check kick-off times, read pre-match picks and compare recent games for both teams without seeing the score.')
        intro = self.t('按开球时间排列。点击球队名，查看近期比赛的无剧透评分。开球时间以赛事方最新安排为准。',
                       'Listed by kick-off time. Select a team for spoiler-free ratings of its recent games. Scheduled times may change.')
        body = self.title_block(h1, intro, f'{span} · {zone}')
        jumps, groups, first = [], [], ''
        for d, fixtures in schedule.items():
            fixtures.sort(key=lambda g: (not g.get('timeKnown'), g['at'], g['id']))
            label = self.day(d, False)
            target = 'schedule-' + d.isoformat()
            jumps.append(f'<a href="#{target}">{label}</a>')
            count = len(fixtures)
            detail = self.t(f'{count} 场 · {zone}', f'{count} {"fixture" if count == 1 else "fixtures"} · {zone}')
            listing = self.heading(label, detail)
            if not fixtures:
                listing += '<p class="g-note">' + self.t('本次更新未列出这一天尚未开球的比赛。', 'No further kick-offs for this date in the published schedule.') + '</p>'
            for i, g in enumerate(fixtures, 1):
                anchor = f'{target}-{i}'
                if not first and g.get('timeKnown'):
                    start = g['at'].astimezone(self.zone)
                    text = self.t('首场开球', 'First kick-off')
                    first = f'<a class="g-text" data-next-kickoff href="#{anchor}">{text} · {label} {start:%H:%M} ↓</a>'
                listing += self.fixture_card(g, anchor)
            groups.append(f'<section id="{target}">{listing}</section>')
        jumps.append('<a href="#replays">' + self.t('赛后评分', 'Replay picks') + '</a>')
        body += ('<nav class="g-chips" aria-label="' + self.t('按日期查看赛程', 'Jump to a date') + '">'
                 + ''.join(jumps) + '</nav>' + first + ''.join(groups))
        rows = ranking(replays or self.c.recent or self.c.matches)[:10]
        rated = self.t(f'{self.day(day, False)}已评分', f'Rated on {self.day(day, False)}') if replays else self.t('近期值得回看', 'Recent replay picks')
        body += '<section id="replays">' + self.heading(rated) + self.night_link() + self.cards(rows) + '</section>'
        self.add(title, desc, body, games=rows, crumbs=[(self.t('今日赛程', 'Today'), self.path)], modified=self.c.now.astimezone(UTC).date().isoformat())

    def league_page(self, code, rows):
        self.path = self.local(league_url(code))
        name = self.league(code)
        season = self.c.season
        title = self.t(f'{name}回看推荐与无剧透评分｜{season} 赛季', f'Best {name} Matches to Watch in {season}')
        h1 = self.t(f'{name}比赛回看推荐', f'{name} replay picks')
        desc = self.t(f'{season} 赛季{FULL[code]}哪场值得看全场？{self.summary(rows)}按轮次或球队查看无剧透评分。',
                      f'Compare {len(rows)} {name} games by entertainment rating. Find the best {season} replays by matchday or club without seeing scores.')
        body = self.title_block(h1, self.summary(rows), f'{season} · ' + self.t(FULL[code], 'Spoiler-free match ratings'), self.icon(code, 38))
        keys = sorted((key for key in self.c.round_links if key[0] == code), reverse=True)
        if keys:
            body += self.heading(self.t('按轮次选场', 'Browse by matchday'))
            body += '<nav class="g-chips">' + ''.join(
                self.link(self.local(self.c.round_links[key]), self.t(f'第{key[1]}轮', f'MD {key[1]}')) for key in keys) + '</nav>'
        recent = max(rows, key=lambda m: m['at'])
        group = self.c.rounds.get((code, recent.get('round')), [])
        if group:
            body += self.heading(self.t('最近比赛', 'Latest games'), self.round(recent)) + self.cards(group, 18)
        best = ranking(rows)[:12]
        body += self.heading(self.t('赛季精选', 'Season picks'), self.t('按观赏分排序', 'Highest ratings first')) + self.cards(best)
        clubs = {m[side] for m in rows for side in ('home', 'away')}
        body += self.heading(self.t('按球队查找', 'Club archives'))
        body += '<nav class="g-clubs">' + ''.join(
            self.link(self.team(key), self.club(key, 26, True) + escape(self.name(key)))
            for key in sorted(clubs, key=lambda k: (sort_name(self.name(k)), k))) + '</nav>'
        body += self.app(self.t(f'查看{name}完整赛程', f'All {name} fixtures'), view='matches', league=code)
        self.add(title, desc, body, active=code, games=best, crumbs=[(name, self.path)], modified=change_date(rows))

    def round_page(self, key, dest):
        self.path = self.local(dest)
        code, num = key
        rows = ranking(self.c.rounds[key])
        name = self.league(code)
        rnd = self.round(rows[0])
        label = self.t(f'{name}{rnd}', f'{name} {rnd}')
        title = self.t(f'{label}回看推荐与观赏评分｜{self.c.season}', f'{label} – Best Replays, {self.c.season}')
        desc = self.t(f'{self.c.season} 赛季{label}有哪些比赛值得回看？{self.summary(rows)}不含比分和赛果。',
                      f'Watch {label} without spoilers. {self.summary(rows)}')
        dates = sorted({m['at'].astimezone(self.zone).date() for m in rows})
        span = self.day(dates[0], False) + ' – ' + self.day(dates[-1]) if len(dates) > 1 else self.day(dates[0])
        body = self.title_block(self.t(f'{label}回看推荐', f'{label} replays'), self.summary(rows),
                                f'{self.c.season} · {span} · ' + self.t('北京时间', 'UTC'))
        body += self.cards(rows, len(rows))
        body += self.heading(self.t('继续浏览', 'More matchdays'))
        links = [self.link(self.local(league_url(code)), self.t(f'{name}全部轮次', f'All {name} matchdays'))]
        for n in (num - 1, num + 1):
            near = self.c.round_links.get((code, n))
            if near:
                links.append(self.link(self.local(near), self.t(f'第{n}轮', f'Matchday {n}')))
        body += '<nav class="g-chips">' + ''.join(links) + '</nav>'
        self.add(title, desc, body, active=code, games=rows, modified=change_date(rows),
                 crumbs=[(name, self.local(league_url(code))), (rnd, self.path)])

    def team_page(self, key, rows):
        self.path = self.team(key)
        name = self.name(key)
        other_name = self.c.teams[key]['en']
        alias = NICKNAMES.get(key)
        if not self.en and alias and alias != name:
            other_name = f'{alias} · {other_name}'
        season = self.c.season
        title = self.t(f'{name}比赛回看推荐与无剧透评分｜{season}', f'Best {name} Matches to Watch in {season}')
        count = sum(m['rating'] >= 8 for m in rows)
        avg = mean(m['rating'] for m in rows)
        top = ranking(rows)[0]
        desc = self.t(f'{name}哪场球值得补？{season} 赛季已评 {len(rows)} 场，{count} 场推荐看全场。按观赏分和比赛风格选择回看或集锦，不显示赛果。',
                      f'{len(rows)} {name} matches rated in {season}, with {count} full-match picks. Compare the most entertaining games and recent replays without seeing results.')
        h1 = self.t(f'{name}比赛回看', f'{name} replays')
        text = self.t(f'本赛季观赏分最高的一场是{self.duel(top)}，评分 {top["rating"]:.1f}。下方同时收录近期和赛季精选场次。',
                      f'The highest-rated game so far is {self.duel(top)} at {top["rating"]:.1f}/10. Start with recent games or browse by rating.')
        body = self.title_block(h1, text, f'{season} · {escape(self.t(other_name, "Spoiler-free match archive"))}', self.club(key, 48))
        stats = [(len(rows), self.t('已评分', 'Rated games')), (f'{avg:.1f}', self.t('平均观赏分', 'Average rating')),
                 (count, self.t('推荐看全场', 'Full-match picks'))]
        body += '<dl class="g-stats">' + ''.join(f'<div><dt>{label}</dt><dd>{value}</dd></div>' for value, label in stats) + '</dl>'
        if len(rows) > 5:
            last = sorted(rows, key=lambda m: m['at'], reverse=True)[:3]
            body += self.heading(self.t('最近三场', 'Latest three'), self.t('按开球时间', 'Newest first')) + self.cards(last, by_rating=False)
        games = ranking(rows)
        body += self.heading(self.t('赛季回看榜', 'Season ratings'), self.t('按观赏分排序', 'Highest ratings first')) + self.cards(games, len(games))
        body += self.app(self.t('在互动版按日期筛选', 'Sort by date in the match browser'), view='team', team=key, sort='date')
        self.add(title, desc, body, games=games, modified=change_date(rows),
                 crumbs=[(self.t('球队榜单', 'Rankings'), self.local('/en/rankings/')), (name, self.path)])

    def rankings_page(self):
        self.path = self.local('/en/rankings/')
        season = self.c.season
        title = self.t(f'五大联赛观赏性排行榜｜{season} 哪支球队最值得看？',
                       f'Most Entertaining Football Teams – {season} Rankings')
        h1 = self.t('五大联赛球队观赏榜', 'Football team watchability rankings')
        desc = self.t('按观赏分达到 8.0 的比赛占比排序，占比相同时比较平均分。每队至少需要 5 场已评分的联赛比赛。点击球队可查看本赛季回看推荐。',
                      'Teams are ranked by their share of matches rated 8.0 or higher, then by average rating. Each team needs at least five rated league games.')
        body = self.title_block(h1, desc, self.t(f'{season} 赛季', f'{season} season'))
        body += self.season_link()
        for code in DOMESTIC:
            if not self.c.by_league.get(code):
                continue
            grouped = defaultdict(list)
            for m in self.c.by_league[code]:
                for side in ('home', 'away'):
                    grouped[m[side]].append(m['rating'])
            stats = [(k, len(vals), sum(s >= 8 for s in vals), mean(vals)) for k, vals in grouped.items() if len(vals) >= 5]
            stats.sort(key=lambda t: (-t[2] / t[1], -t[3], sort_name(self.name(t[0])), t[0]))
            body += self.heading(self.league(code))
            if not stats:
                body += '<p class="g-note">' + self.t('本赛季的样本量还不够。', 'More rated games are needed.') + '</p>'
                continue
            headers = [self.t('球队', 'Team'), self.t('场次', 'Games'), self.t('全场占比', '8.0+'), self.t('均分', 'Avg.')]
            body += '<table class="g-table"><thead><tr>' + ''.join(f'<th scope="col">{s}</th>' for s in headers) + '</tr></thead><tbody>'
            for pos, (key, n, full, avg) in enumerate(stats, 1):
                team = self.link(self.team(key), f'<span>{pos}</span>' + self.club(key, 22, True) + escape(self.name(key)))
                body += (f'<tr><th scope="row">{team}</th><td>{n}</td><td title="{full}/{n}">{full / n:.0%}</td>'
                         f'<td>{avg:.1f}</td></tr>')
            body += '</tbody></table>'
        self.add(title, desc, body, crumbs=[(h1, self.path)], modified=change_date(self.c.matches))


    def match_page(self, m):
        self.path = self.match_path(m)
        code = m['league']
        key = (code, m.get('round'))
        league, rnd = self.league(code), self.round(m)
        rows = self.c.rounds.get(key, [m])
        peers = [other for other in rows if other['id'] != m['id']]
        duel = self.duel(m)
        stamp = self.day(m['at'])
        clock = (m['at'].astimezone(self.zone).strftime('%H:%M') + self.t(' 北京时间', ' UTC')) if m.get('time') else ''
        decision = self.decision(m)
        rating = f'{m["rating"]:.1f}'
        title = self.t(f'{duel} 值得回看吗？{league}无剧透评分 · {stamp}',
                       f'{duel} – Replay Rating, {stamp}')
        values = m['radar']
        axes = [self.t(zh, en) for zh, en, *_ in AXES]
        first, second = sorted(range(6), key=lambda i: -values[i])[:2]
        left, right = (f'{axes[i]} {values[i]:g}' for i in (first, second))
        desc = self.t(f'{stamp}{league}{rnd}，{duel}的观赏分为 {rating}/10，{decision}。{left}，{right}。查看六维评分和同轮选场建议，不显示比分或胜负。',
                      f'{league} {rnd}, {stamp}. {duel} rated {rating}/10. {decision}. Compare {left.lower()} and {right.lower()} with the rest of the round. No spoilers.')
        crumbs = [(league, self.local(league_url(code)))]
        if key in self.c.round_links:
            crumbs.append((rnd, self.local(self.c.round_links[key])))
        crumbs.append((duel, self.path))
        place = 1 + sum(g['rating'] > m['rating'] for g in peers)
        rank_note = ''
        if peers:
            tied = any(g['rating'] == m['rating'] for g in peers)
            rank_note = self.t(f'本轮共评 {len(rows)} 场，观赏分{"并列" if tied else ""}第 {place}。',
                               f'{"Tied for rank" if tied else "Ranked"} {place} of {len(rows)} rated games this matchday.')
        guide = self.t('看全场，别跳过铺垫', 'Watch the full match') if m['rating'] >= 8 else (
                self.t('时间有限，选集锦', 'Go for the highlights') if m['rating'] >= 4.5 or 'highlight-reel' in (m.get('styleIds') or [])
                else self.t('可以把时间留给别场', 'You can skip this one'))
        if m['rating'] >= 9:
            guide = self.t('经典之战，值得看全场', 'An instant classic. Watch it in full.')
        if values[first] >= 65:
            cue = self.t(*CUES[first])
        else:
            cue = self.t('六项指标均低于 65 分。如果只想补一场，可以先比较同轮其他比赛。',
                         'All six measures are below 65. Compare other games from the same matchday if you only have time for one.')
        styles = self.style(m)
        tags = '<div class="g-tags">' + ''.join(f'<span>{escape(s)}</span>' for s in styles) + '</div>' if styles else ''
        info = ('<span>' + ' · '.join(filter(None, (self.c.season, league, rnd)))
                + '</span><span>' + escape(stamp + ' ' + clock) + '</span>')
        title_html = (f'<h1><span>{self.club(m["home"], 62)}{escape(self.name(m["home"]))}</span>'
                      f' <small>vs</small> <span>{self.club(m["away"], 62)}{escape(self.name(m["away"]))}</span></h1>')
        detail = self.app(self.t('查看阵容与比赛详情', 'Explore lineups and match details'),
                          league=code, round=m.get('round') or '', match=m['id'])
        rating_label = self.t('观赏分', 'Watchability')
        copy = self.t('复制无剧透链接', 'Copy spoiler-free link')
        body = (f'<section class="g-match {level(m["rating"])}"><div class="g-meta">{self.icon(code)}{info}</div>'
                + title_html + f'<div class="g-judgment"><div class="g-number"><b>{rating}</b><span>/10</span>'
                + f'<small>{rating_label}</small></div><div><h2>{guide}</h2><p>{rank_note}</p></div></div>'
                + f'<p class="g-cue">{escape(cue)}</p>{tags}<div class="g-actions">{detail}'
                + f'<button type="button" data-share hidden>{copy}</button><span role="status" class="g-copied"></span></div></section>')
        body += self.heading(self.t('这场球好看在哪？', 'What shapes this rating?'), self.t('各项满分 100', 'Each measure is out of 100'))
        average = self.c.round_stats.get(key) if peers else None
        labels = self.t('六维观赏评分', 'Watchability by dimension')
        body += '<div class="g-analysis">' + spectrum(values, labels, ['Threat', 'Action', 'Drama', 'Exchanges', 'Tempo', 'Moments'] if self.en else axes) + '<div class="g-metrics">'
        if average:
            body += '<div class="g-key">' + self.t('竖线标出本轮均值', 'Markers show the matchday average') + '</div>'
        for i, (label, v) in enumerate(zip(axes, values)):
            marker = f'<i style="left:{average[i]:.2f}%" title="{average[i]:.1f}"></i>' if average else ''
            body += (f'<div class="g-metric"><span>{label}</span><span class="g-bar" aria-hidden="true">'
                     f'<b style="width:{v:g}%"></b>{marker}</span><strong>{v:g}</strong></div>')
        body += '</div></div>'
        if average:
            diff = max(range(6), key=lambda i: abs(values[i] - average[i]))
            above = values[diff] >= average[diff]
            if abs(values[diff] - average[diff]) > 0.5:
                delta = abs(values[diff] - average[diff])
                note = self.t(f'和同轮比赛相比，差异最大的是{axes[diff]}。本场 {values[diff]:g}，本轮平均 {average[diff]:.1f}，相差 {delta:.1f} 分。',
                              f'{axes[diff]} stands out at {values[diff]:g}, {delta:.1f} points {"above" if above else "below"} the matchday average of {average[diff]:.1f}.')
                body += f'<p class="g-note">{escape(note)}</p>'
        body += self.link(self.local('/en/method/'), self.t('观赏分怎么算？', 'How the rating works') + ' →', 'g-text')
        if peers:
            body += self.heading(self.t('同轮还有哪些选择？', 'Other matches this round'))
            body += self.cards(peers, 3)
        body += self.heading(self.t('继续看这两支球队', 'More from these teams'))
        body += '<nav class="g-clubs">' + ''.join(self.link(self.team(k), self.club(k) + escape(self.name(k))) for k in (m['home'], m['away'])) + '</nav>'
        self.add(title, desc, body, crumbs=crumbs, kind='WebPage', active=code, modified=change_date(rows))

    def method_page(self):
        self.path = self.local('/en/method/')
        title = self.t('足球观赏分怎么算？六维评分与无剧透回看指南', 'How Rate90 Rates Football Matches Without Spoilers')
        desc = self.t('看懂 Rate90 的观赏分。六个维度解释为什么有的比赛值得从头看，有的适合看集锦。附评分阈值、数据来源和防剧透方法。',
                      'How we use chances, pressure and suspense to rate football matches out of 10. Read the weights, replay thresholds and data limitations.')
        body = self.title_block(self.t('一场球值得看满 90 分钟吗？', 'Is a match worth 90 minutes?'),
                                self.t('要是只剩一个晚上，先看观赏分。再读六维图，就能判断这场球合不合你的口味。', 'Start with the rating to budget your time. Use the six measures to find a game that suits your taste.'))
        body += '<article class="g-reading">'
        for h, p in [
            (self.t('先决定看多久', 'Decide how much to watch'),
             self.t('9.0 分起是经典场次，8.0 分起推荐看全场。4.5 到 7.9 分适合看集锦。低于 4.5 分一般可跳过，如果短时间内精彩镜头密集，仍会推荐看集锦。',
                    'A rating of 9.0 or more signals an instant classic. From 8.0, watch in full. For 4.5 to 7.9, try highlights. Below 4.5, skip unless a concentrated burst of action earns a highlights pick.')),
            (self.t('同为 7 分，怎么选？', 'Two games rated 7.0. Which one?'),
             self.t('喜欢双方来回冲击，就选攻防往返更高的一场。想看防守组织怎么被一点点拆开，先比较场面连贯和进攻威胁。只剩十分钟，优先看精彩瞬间更高的那场集锦。',
                    'For a game that swings between the two ends, compare end-to-end play. To see attacks develop, look at sustained action and goal threat. If you have ten minutes, pick the highlights with the higher big moments rating.')),
            (self.t('六项指标如何合成总分', 'Six measures and their weights'),
             self.t('计算以常规时间及其补时为范围。先按各项权重累计得分，再换算成 10 分制、保留一位小数。图中单项分按百分制取整，直接用图上数值复算时可能有舍入差异。',
                    'We use regulation time including stoppage time. The weighted total is converted to a rating out of 10 with one decimal place. Each chart value is rounded separately, so working backwards from the chart may give a slightly different total.'))]:
            body += f'<h2>{h}</h2><p>{p}</p>'
        body += '<dl>' + ''.join(f'<div><dt>{self.t(z, n)} <b>{weight}%</b></dt><dd>{self.t(zh, en)}</dd></div>'
                                 for z, n, weight, zh, en in AXES) + '</dl>'
        body += self.heading(self.t('怎样避开剧透？', 'How do I avoid spoilers?'))
        body += '<p>' + self.t('从本页进入联赛或球队，先选一场并记下对阵和日期。打开互动版可以直接看首发；比赛数据、动态和战术分析分别需要确认才会展开。转发时用“复制无剧透链接”，对方会先看到回看建议。',
                              'Choose a game by club and date. Lineups are visible in the interactive view. Stats, events and tactical reviews open only when you confirm each tab. Share the replay guide link so friends see the recommendation first.') + '</p>'
        body += self.heading(self.t('去哪里看录像？', 'Where can I watch the replay?'))
        body += '<p>' + self.t('Rate90 提供选场建议，不托管视频。打开你所在地区已获授权的转播平台，从赛程或回看栏目按日期找这场比赛。提前关闭比分通知，避开新闻页和评论区。', 'Rate90 helps you choose a game and does not host video. Use the schedule or replay library on your local licensed broadcaster’s service. Turn off score notifications and go straight to the match date to avoid headlines.') + '</p>'
        body += self.heading(self.t('数据从哪里来？', 'Sources and limitations'))
        src = '<a href="https://sports.bzzoiro.com/docs/football/events/">BSD Football</a>'
        formula = '<a href="https://github.com/liiider/Rate90/blob/main/server/recommend.mjs">' + self.t('评分代码', 'rating code') + '</a>'
        body += '<p>' + self.t(f'赛程和事件主要来自 {src}。已完赛且资料齐全后才会评分，数据更正可能改变分数。阵容强弱、球迷投票和赛前 AI 看点都不直接计入观赏分。你可以查阅公开的{formula}。', f'Fixtures and events come primarily from {src}. Ratings require enough data after the final whistle and can change after corrections. Club reputation, fan votes and AI previews do not add points. See the open-source {formula}.') + '</p></article>'
        address = BASE + FEEDS[self.lang]
        body += '<section class="g-reading" id="subscribe"><h2>' + self.t('怎样订阅最新观赏分？', 'Subscribe to new ratings') + '</h2>'
        body += '<p>' + self.t('把下方网址添加到 RSS 阅读器，就能收到最新 60 场已评分比赛的选场建议。订阅里没有比分、胜负和赛后新闻。',
                               'Add this URL to an RSS reader for the 60 latest rated matches, with replay tips and no scores or results.') + '</p>'
        feed_label = self.t('打开中文观赏分 RSS 订阅源', 'Open the English ratings RSS feed')
        body += (f'<p><a data-feed-url href="{address}">{feed_label}</a><br>'
                 f'<code class="g-feed-address">{address}</code></p><div class="g-actions">'
                 '<button type="button" data-share hidden>' + self.t('复制订阅地址', 'Copy feed URL')
                 + '</button><span role="status"></span></div></section>')
        self.add(title, desc, body, kind='AboutPage', crumbs=[(self.t('评分方法', 'How we rate'), self.path)])

    def generate(self):
        self.home_page()
        self.weekend_page()
        self.night_page()
        self.season_page()
        self.today_page()
        self.rankings_page()
        self.method_page()
        for code, rows in self.c.by_league.items():
            if rows:
                self.league_page(code, rows)
        for key, dest in self.c.round_links.items():
            self.round_page(key, dest)
        for key, rows in self.c.by_team.items():
            self.team_page(key, rows)
        for m in self.c.matches:
            if m['id'] in self.c.links:
                self.match_page(m)
        return self.pages, self.dates


def sitemap(urls, dates=None):
    root = ET.Element('sitemapindex' if dates is None else 'urlset',
                      xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
    for path in sorted(urls):
        entry = ET.SubElement(root, 'sitemap' if dates is None else 'url')
        ET.SubElement(entry, 'loc').text = BASE + path
        if dates and dates.get(path):
            ET.SubElement(entry, 'lastmod').text = dates[path]
    return ET.tostring(root, encoding='utf-8', xml_declaration=True) + b'\n'


def retire_pages(out, active):
    # Only retire our own signed HTML in the two guide directories. The source
    # tree may also contain a user's own pages and hand-edited offline copies.
    for lang in LANG:
        for old in (out / lang).rglob('index.html'):
            url = '/' + old.relative_to(out).as_posix().removesuffix('index.html')
            if url in active or not old.resolve().is_relative_to(out.resolve()) or old.is_symlink():
                continue
            data = old.read_bytes()
            tag = re.search(rb'  <meta name="rate90-render" content="([a-f0-9]{64})">\n', data)
            if tag and sha256(data.replace(tag[0], b'', 1)).hexdigest().encode() == tag[1]:
                old.unlink()


def build(root, out, now=None):
    """Emit a fresh directory, or update only generated assets in a local public/."""
    source = root / 'public'
    data = source / 'ui/data'
    index = read_asset(data / 'collected-index.js')
    prematch = {}
    if index.get('prematchFile'):
        if not re.fullmatch(r'prematch-[a-f0-9]{20}', index['prematchFile']):
            raise ValueError('Invalid preview asset')
        prematch = read_asset(data / (index['prematchFile'] + '.js'))
    catalogue = Catalogue(index, read_asset(data / 'teams.js'), prematch, now, badges=small_badges(source / 'ui'))
    if not catalogue.matches:
        raise ValueError('No valid rated fixtures. Refusing to replace the published site.')
    template = (source / 'index.html').read_text(encoding='utf-8')
    template = re.sub(r'  <meta name="rate90-render" content="[0-9a-f]+">\n', '', template)
    # Linux verifies the original catalogue and the input revisions on /en/ and /en/today/.
    # Preserve those exact inputs. Add disjoint maps under a separate sitemap index.
    base_map = (source / 'sitemap.xml').read_bytes()
    existing = {node.text[len(BASE):] for node in ET.fromstring(base_map).findall('{*}url/{*}loc')
                if node.text.startswith(BASE + '/')}
    snapshots = {}
    for path in ('/en/', '/en/today/'):
        filename = root / file_path(path)
        if filename.exists():
            snapshots[path] = page_revision(filename.read_bytes())
    pages, dates, feeds = {}, {}, {}
    for lang in LANG:
        guide = Guide(catalogue, lang, template, snapshots)
        feeds[FEEDS[lang]] = guide.feed()
        group, changed = guide.generate()
        pages.update(group)
        dates.update(changed)
    if out != source:
        if source in out.parents or out in source.parents:
            raise ValueError('Output directory overlaps public/')
        # On a deployment the output directory is new. A repeated local build
        # can reuse an output directory without importing stale generated pages.
        copytree(source, out, dirs_exist_ok=True,
                 ignore=lambda directory, names: {n for n in names if n.startswith('.') or
                         (Path(directory) == source and n in ('en', 'zh'))})
    if not existing or not existing.issubset(pages):
        # An offline snapshot can lag the checked-in English catalogue.
        # Keep the live receipt intact when the input set is consistent.
        existing = {p for p in pages if p == '/' or (p.startswith('/en/') and
                    '/matches/' not in p and '/matchday-' not in p and p not in ('/en/method/', '/en/last-night/', '/en/best-matches/'))}
        base_map = sitemap(existing, {})
    maps = {'/sitemap.xml': base_map}
    groups = defaultdict(list)
    for url in pages.keys() - existing:
        lang = url.split('/')[1]
        group = 'matches' if '/matches/' in url else 'guides'
        groups[f'/sitemap-{group}-{lang}.xml'].append(url)
    if (source / 'world-cup-2022.html').is_file():
        groups['/sitemap-guides-zh.xml'].append('/world-cup-2022.html')
    maps.update({path: sitemap(urls, dates) for path, urls in groups.items()})
    maps['/sitemap-index.xml'] = sitemap(maps)
    robots = f'User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap-index.xml\n'
    for url, html in pages.items():
        target = out / url.lstrip('/') / 'index.html'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(html, encoding='utf-8')
    for url, content in {**maps, **feeds}.items():
        (out / url.lstrip('/')).write_bytes(content)
    (out / 'robots.txt').write_text(robots, encoding='utf-8')
    retire_pages(out, pages)
    print(f'Built {len(pages)} bilingual pages, {len(catalogue.links)} rated games, '
          f'{len(catalogue.round_links)} matchdays, {len(catalogue.by_team)} clubs. '
          f'{len(maps)-1} sitemaps and {len(feeds)} RSS feeds at {out}.')
    return pages


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--out', type=Path, help='Default: dist/search-site under the project root')
    parser.add_argument('--live', action='store_true', help='Use deployment time for today’s schedule')
    args = parser.parse_args()
    root = args.root.resolve()
    build(root, args.out.resolve() if args.out else root / 'dist/search-site',
          datetime.now(UTC) if args.live else None)


if __name__ == '__main__':
    main()
