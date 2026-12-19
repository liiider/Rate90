"""Render crawlable, spoiler-free English guides sharing Rate90's exact visual design system."""
import argparse
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
import json
import math
from pathlib import Path
import posixpath
import re
import unicodedata
from urllib.parse import urlencode

BASE = 'https://r90.liderrr.cc'
PREFIX = 'document.currentScript.rate90Data = '
LEAGUES = {
    'cl': ('Champions League', 'champions-league', 'cl.svg'),
    'pl': ('Premier League', 'premier-league', 'pl.svg'),
    'll': ('La Liga', 'la-liga', 'll.svg'),
    'sa': ('Serie A', 'serie-a', 'sa.svg'),
    'bl': ('Bundesliga', 'bundesliga', 'bl.svg'),
    'l1': ('Ligue 1', 'ligue-1', 'l1.png'),
}
DOMESTIC = ('pl', 'll', 'sa', 'bl', 'l1')
TAGS = {
    'heavyweights': ('Heavyweight Clash', 'duel', '<path d="M12 3.5 20 8v5.5c0 4-3.3 6.5-8 7.8-4.7-1.3-8-3.8-8-7.8V8l8-4.5Z"/><path d="M12 3.5v17.8M8.2 11.2 12 8.5l3.8 2.7"/>'),
    'rivalry': ('Rivalry', 'duel', '<path d="M5 5v14M19 5v14M13.5 5.5 9.8 12h4.4l-3.7 6.5"/>'),
    'talisman': ('Matchwinner', 'attack', '<path d="M12 3.2 14.3 9.7 20.8 12l-6.5 2.3L12 20.8l-2.3-6.5L3.2 12l6.5-2.3L12 3.2Z"/>'),
    'flashpoint-player': ('Flashpoint Player', 'duel', '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.8"/><path d="M12 2.8v2.7M12 18.5v2.7M2.8 12h2.7M18.5 12h2.7"/>'),
    'contested-call': ('Contested Call', 'duel', '<rect x="7" y="4.2" width="10" height="15.6" rx="1.8" transform="rotate(-11 12 12)"/><path d="m5 19 14-14"/>'),
    'var-spotlight': ('VAR Spotlight', 'duel', '<rect x="3.5" y="5" width="17" height="11.5" rx="2"/><path d="M8.5 20h7M12 16.5V20M8 9.2l1.8 3.6 1.8-3.6M14.2 12.8V9.2h1.6a1.1 1.1 0 0 1 0 2.2h-1.6"/>'),
    'end-to-end': ('End-to-end', 'rhythm', '<path d="M4.5 8.5h15m-3.6-3.5 3.6 3.5-3.6 3.5M19.5 15.5h-15m3.6-3.5-3.6 3.5 3.6 3.5"/>'),
    'team-move': ('Team Move', 'attack', '<circle cx="5.5" cy="17.5" r="2"/><circle cx="12" cy="6.2" r="2"/><circle cx="18.5" cy="15.5" r="2"/><path d="m6.6 15.7 4.2-7.6m2.4.1 4.1 5.6M7.5 17.2l9-1.4"/>'),
    'keeper-show': ('Keeper Show', 'defense', '<path d="M4 19V7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V19"/><path d="M7.5 17c1.2-4.2 4.3-6.8 8.8-7.4M13.5 7.7l3 1.9-2 2.9"/>'),
    'late-drama': ('Late Drama', 'rhythm', '<circle cx="12" cy="13" r="7.5"/><path d="M9.5 3h5M12 5.5V3M12 13V8.2M12 13l4.2 2.4"/>'),
    'highlight-reel': ('Highlight Reel', 'attack', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3Z"/>'),
}
GRID_SVG = '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>'
LEFT_SVG = '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6.5 9 12l5.5 5.5"/></svg>'
SUN_PATH = 'M12 2.75v2M12 19.25v2M5.46 5.46l1.41 1.41M17.13 17.13l1.41 1.41M2.75 12h2M19.25 12h2M5.46 18.54l1.41-1.41M17.13 6.87l1.41-1.41'
MOON_PATH = 'M20.2 14.3A8.1 8.1 0 1 1 9.7 3.8a6.6 6.6 0 0 0 10.5 10.5Z'
SHIELD_SVG = '<svg class="crest-fallback-svg" aria-hidden="true" viewBox="0 0 24 24" fill="none"><path class="shield-fill" d="M12 2.4 19.6 5.6v6.2c0 4.8-3.2 8-7.6 9.8-4.4-1.8-7.6-5-7.6-9.8V5.6L12 2.4Z"/><path class="shield-half" d="M12 2.4 19.6 5.6v6.2c0 4.8-3.2 8-7.6 9.8V2.4Z"/><path class="shield-stroke" d="M12 2.4 19.6 5.6v6.2c0 4.8-3.2 8-7.6 9.8-4.4-1.8-7.6-5-7.6-9.8V5.6L12 2.4Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle class="shield-core" cx="12" cy="11.2" r="2.7" stroke="currentColor" stroke-width="1.3"/></svg>'
CHINA = timezone(timedelta(hours=8))


def read_asset(path):
    text = path.read_text(encoding='utf-8').strip()
    if not text.startswith(PREFIX) or not text.endswith(';'):
        raise ValueError('Invalid public data asset: ' + path.name)
    return json.loads(text[len(PREFIX):-1])


def file_path(path):
    return 'public/' + path.lstrip('/') + ('index.html' if path.endswith('/') else '')


def relative(page, dest):
    path = posixpath.relpath(file_path(dest), posixpath.dirname(file_path(page)))
    return (path[:-len('index.html')] or './') if dest.endswith('/') else path


def slug(name):
    plain = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', plain).strip('-') or 'team'


def sort_name(name):
    plain = ''.join(c for c in unicodedata.normalize('NFKD', name.casefold()) if not unicodedata.combining(c))
    return plain.replace('ø', 'o').replace('ł', 'l')


def page_revision(data):
    class RevisionParser(HTMLParser):
        revision = None

        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            if tag == 'meta' and attrs.get('name') == 'rate90-content':
                value = attrs.get('content', '')
                if re.fullmatch(r'[a-f0-9]{64}', value):
                    self.revision = value

    parser = RevisionParser()
    parser.feed(data.decode('utf-8', errors='replace'))
    return parser.revision


def team_url(key, name):
    suffix = key if re.fullmatch(r'[0-9]+', key) else sha256(key.encode()).hexdigest()[:10]
    return f'/en/teams/{slug(name)}-{suffix}/'


def league_url(code):
    return f'/en/leagues/{LEAGUES[code][1]}/'


def app_url(page, params):
    return escape(relative(page, '/index.html') + '?' + urlencode(params), quote=True)


def score_tier(rating):
    if rating >= 9.0:
        return 'tier-inferno'
    if rating >= 8.0:
        return 'tier-great'
    if rating >= 6.5:
        return 'tier-good'
    if rating >= 4.5:
        return 'tier-mid'
    return 'tier-low'


def card_tier(rating, is_hero):
    if rating >= 9.0:
        return ' tier-inferno'
    if rating >= 8.0:
        return ' tier-focus'
    if is_hero:
        return ' tier-highlights'
    if rating < 4.5:
        return ' is-low'
    return ''


def league_icon(page, code, size=''):
    image = LEAGUES[code][2]
    src = escape(relative(page, '/ui/leagues/' + image), quote=True)
    return f'<span class="league-ic {size}" aria-hidden="true"><img src="{src}" alt=""></span>'


def crest_html(page, team, size='card'):
    crest = team.get('crest') if isinstance(team, dict) else None
    if crest:
        src = escape(relative(page, '/ui/crests/' + crest), quote=True)
        return f'<span class="crest {size} has-img" aria-hidden="true"><img src="{src}" alt="" loading="lazy"></span>'
    return f'<span class="crest {size} is-fallback" aria-hidden="true">{SHIELD_SVG}</span>'


def style_tags_html(style_ids):
    pills = []
    for sid in style_ids or []:
        if sid not in TAGS:
            continue
        label, tone, svg_body = TAGS[sid]
        esc_label = escape(label, quote=True)
        pills.append(
            f'<span class="style-tag style-{tone}" role="img" aria-label="{esc_label}" data-tip="{esc_label}">'
            f'<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">{svg_body}</svg>'
            f'</span>'
        )
    if not pills:
        return ''
    return '<span class="card-tags-inline"><span class="style-tags icon-tags">' + ''.join(pills) + '</span></span>'


def kickoff(match):
    try:
        return datetime.fromisoformat(match['date'] + 'T' + (match.get('time') or '12:00')).replace(tzinfo=CHINA).astimezone(timezone.utc)
    except (TypeError, ValueError, KeyError):
        return None


def rated_season(index):
    as_of = datetime.fromisoformat(index['updatedAt'].replace('Z', '+00:00')).astimezone(timezone.utc)
    start_year = as_of.year - (as_of.month < 7)
    start, end = date(start_year, 7, 1), date(start_year + 1, 7, 1)
    matches = {}
    for f in index.get('fixtures', []):
        at = kickoff(f)
        rating = f.get('rating')
        if (f.get('status') != 'finished' or f.get('replacedBy') or f.get('league') not in LEAGUES or
                isinstance(rating, bool) or not isinstance(rating, (int, float)) or not 0 <= rating <= 10 or
                not at or not start <= date.fromisoformat(f['date']) < end or at > as_of or not f.get('home') or not f.get('away') or not f.get('id')):
            continue
        matches[str(f['id'])] = {**f, 'id': str(f['id']), 'home': str(f['home']), 'away': str(f['away']), 'at': at}
    return as_of, f'{start_year}/{str(start_year + 1)[-2:]}', list(matches.values())


def ranking(rows):
    return sorted(rows, key=lambda m: (-m['rating'], -m['at'].timestamp(), m['id']))


def display_name(key, teams):
    return str(teams.get(key, {}).get('en') or key)


def round_label(league, rnd):
    if isinstance(rnd, int) and rnd > 0:
        return ('League MD ' if league == 'cl' else 'Matchday ') + str(rnd)
    return str(rnd or '')


RADAR_SHORT_EN = ('Threat', 'Nonstop', 'Drama', 'End-to-End', 'Tempo', 'Moments')


def match_verdict_en(match):
    rating = match['rating']
    if rating >= 9.0:
        return 'Instant Classic · Watch Full'
    if rating >= 8.0:
        return 'Watch Full'
    if rating >= 4.5 or 'highlight-reel' in (match.get('styleIds') or ()):
        return 'Highlights'
    return 'Skip'


def radar_popover_html(match):
    vals = match.get('radar')
    if not isinstance(vals, list) or len(vals) != 6 or not all(isinstance(v, (int, float)) for v in vals):
        return ''
    w, h, r = 224, 164, 50
    cx, cy = w / 2, h / 2 + 2
    ranked = sorted(range(6), key=lambda i: (-vals[i], i))
    top2 = set(ranked[:2])
    is_inferno = match['rating'] >= 9.0

    def pt(i, ratio):
        ang = math.radians(-90 + i * 60)
        return cx + math.cos(ang) * r * ratio, cy + math.sin(ang) * r * ratio

    def hex_pts(ratio):
        return ' '.join(f'{pt(i, ratio)[0]:.1f},{pt(i, ratio)[1]:.1f}' for i in range(6))

    data_pts = [pt(i, max(0.12, min(1.0, vals[i] / 100.0))) for i in range(6)]
    poly = ' '.join(f'{x:.1f},{y:.1f}' for x, y in data_pts)
    rings = ''.join(
        f'<polygon class="radar-ring{" is-outer" if idx == 2 else ""}" points="{hex_pts(ratio)}"/>'
        for idx, ratio in enumerate((0.34, 0.67, 1.0))
    )
    spokes = ''.join(
        f'<line class="radar-spoke" x1="{cx:.1f}" y1="{cy:.1f}" x2="{pt(i, 1.0)[0]:.1f}" y2="{pt(i, 1.0)[1]:.1f}"/>'
        for i in range(6)
    )
    dots = ''.join(
        f'<circle class="radar-dot{" is-top" if i in top2 else ""}" cx="{x:.1f}" cy="{y:.1f}" r="{3.2 if i in top2 else 2.2}"/>'
        for i, (x, y) in enumerate(data_pts)
    )
    labels = []
    for i, label in enumerate(RADAR_SHORT_EN):
        ang = math.radians(-90 + i * 60)
        lx = cx + math.cos(ang) * (r + 15)
        ly = cy + math.sin(ang) * (r + 15)
        anchor = 'middle' if i in (0, 3) else ('start' if i in (1, 2) else 'end')
        dy = '-2' if i == 0 else ('10' if i == 3 else '4')
        top_cls = ' is-top' if i in top2 else ''
        labels.append(
            f'<text class="radar-label{top_cls}" x="{lx:.1f}" y="{ly:.1f}" dy="{dy}" text-anchor="{anchor}" font-size="10">{escape(label)}</text>'
        )
    inferno_cls = ' is-inferno' if is_inferno else ''
    svg = (
        f'<svg class="radar-svg{inferno_cls}" viewBox="0 0 {w} {h}" style="max-width:{w}px" aria-hidden="true">'
        f'{rings}{spokes}<polygon class="radar-area" points="{poly}"/>{dots}{"".join(labels)}</svg>'
    )
    return (
        '<span class="score-popover" aria-hidden="true">'
        '<span class="popover-head">'
        f'<span class="popover-verdict">{escape(match_verdict_en(match))}</span>'
        f'<span class="popover-score">{match["rating"]:.1f}</span>'
        f'</span>{svg}</span>'
    )


def match_cards(page, rows, teams, limit=20, show_league=True):
    if not rows:
        return '<p class="state-card">No rated completed matches in this period yet.</p>'
    ordered = ranking(rows)[:limit]
    top_rating = ordered[0]['rating']
    hero_ids = {m['id'] for m in ordered[:2] if m['rating'] >= 8.0 and (m['rating'] == top_rating or m['rating'] >= 8.8)}
    if not hero_ids and top_rating >= 8.0:
        hero_ids.add(ordered[0]['id'])

    cards = []
    for m in ordered:
        is_hero = m['id'] in hero_ids
        crest_size = 'hero' if is_hero else 'card'
        home_obj = teams.get(m['home'], {'en': m['home']})
        away_obj = teams.get(m['away'], {'en': m['away']})
        home = display_name(m['home'], teams)
        away = display_name(m['away'], teams)
        tags = style_tags_html(m.get('styleIds'))
        tier = score_tier(m['rating'])
        popover = radar_popover_html(m)
        radar_cls = ' has-radar' if popover else ''
        glow = '<span class="card-glow" aria-hidden="true"></span>' if (m['rating'] >= 8.0 or is_hero) else ''
        when = m['at'].strftime('%b %d, %H:%M UTC') if m.get('time') else m['date']
        comp_parts = [LEAGUES[m['league']][0]]
        rl = round_label(m['league'], m.get('round'))
        if rl:
            comp_parts.append(rl)
        comp = ' · '.join(comp_parts)
        href = app_url(page, {'lang': 'en', 'league': m['league'], 'round': m.get('round') or '', 'match': m['id']})
        cards.append(
            f'<article class="match-card{" is-hero" if is_hero else ""}{" has-tags" if tags else ""}{card_tier(m["rating"], is_hero)}">'
            f'{glow}'
            f'<a class="card-details" href="{href}">'
            f'<span class="card-main">'
            f'<span class="card-time">{league_icon(page, m["league"], "card-ic") if show_league else ""}'
            f'<span class="card-meta"><span class="competition">{escape(comp)}</span>'
            f'<span class="time-val">{escape(when)}</span>{tags}</span></span>'
            f'<span class="side home"><span class="team-name">{escape(home)}</span>{crest_html(page, home_obj, crest_size)}</span>'
            f'<span class="vs">vs</span>'
            f'<span class="side away">{crest_html(page, away_obj, crest_size)}<span class="team-name">{escape(away)}</span></span>'
            f'<span class="card-score{radar_cls}"><span class="score-block {tier}" aria-label="Rating {m["rating"]:.1f}">{m["rating"]:.1f}</span>{popover}</span>'
            f'</span></a></article>'
        )
    return '<section class="round-group is-merged-group"><div class="card-stack">' + ''.join(cards) + '</div></section>'


def today_fixtures(index, prematch, now, *, lang='en', zone=timezone.utc, days=1):
    """Keep the publisher's one-day default. Count dates in the reader's zone."""
    start = now.astimezone(zone).date()
    end = start + timedelta(days=days)
    scheduled = {}
    by_id = {str(f['id']): f for f in index.get('fixtures', []) if f.get('id')}
    for key, f in by_id.items():
        at = kickoff(f)
        if (f.get('status') == 'notstarted' and not f.get('replacedBy') and
                f.get('league') in LEAGUES and at and at > now and f.get('home') and f.get('away')):
            scheduled[key] = {**f, 'id': key, 'home': str(f['home']), 'away': str(f['away']), 'at': at, 'timeKnown': bool(f.get('time'))}
    feed_games = {}
    for game in [g for rnd in prematch.get('rounds', []) for g in rnd.get('games', [])] + prematch.get('extra', []):
        key = str(game['id'])
        f = by_id.get(key)
        at = datetime.fromtimestamp(game['kickoff'] / 1000, timezone.utc)
        if game.get('league') not in LEAGUES or at <= now or (f and
                (f.get('status') != 'notstarted' or f.get('replacedBy'))):
            continue
        row = {**game, 'id': key, 'at': at, 'home': str(game['home']['id']), 'away': str(game['away']['id'])}
        feed_games[key] = row
        scheduled[key] = row
    scoped = defaultdict(set)
    for key, g in feed_games.items():
        day = g['at'].astimezone(CHINA).date().isoformat()
        scoped[f'date/{day}'].add(key)
    reasons = {}
    for scope, keys in scoped.items():
        record = prematch.get('picks', {}).get(scope, {})
        ids = record.get('ids', [])
        if len(ids) != len(keys) or set(ids) != keys:
            continue
        for item in record.get('items', []):
            reason = item.get('reasonEn' if lang == 'en' else 'reason')
            if item.get('id') in keys and isinstance(reason, str) and reason.strip():
                reasons[item['id']] = reason.strip()
    return sorted(
        (dict(g, reason=reasons.get(key, '')) for key, g in scheduled.items()
         if start <= g['at'].astimezone(zone).date() < end),
        key=lambda g: (not bool(g['reason']), g['at'], g['id']),
    )


def today_cards(page, games, teams):
    if not games:
        return '<p class="state-card">No upcoming matches in the published schedule for this UTC date.</p>'
    cards = []
    for g in games:
        home, away = g['home'], g['away']
        when = g['at'].strftime('%H:%M UTC') if g.get('timeKnown') else 'Time TBD'
        reason = g['reason']
        badge = '<span class="ai-plaque is-secondary"><b>Recommended</b><small>✦ AI</small></span>' if reason else '<span class="preview-upcoming-tag">Upcoming</span>'
        rationale = f'<p class="preview-reason"><span class="preview-reason-tag">✦ AI</span><span class="pick-reason">{escape(reason)}</span></p>' if reason else ''
        cards.append(
            f'<article class="preview-row{" pick-card is-pick-secondary" if reason else ""}"><div class="preview-main">'
            f'<div class="preview-time">{league_icon(page, g["league"], "card-ic")}<time class="time-val">{escape(when)}</time></div>'
            f'<span class="side home"><span class="team-name">{escape(display_name(home, teams))}</span>{crest_html(page, teams.get(home, {}))}</span>'
            '<span class="vs">vs</span>'
            f'<span class="side away">{crest_html(page, teams.get(away, {}))}<span class="team-name">{escape(display_name(away, teams))}</span></span>'
            f'<div class="preview-status">{badge}</div></div>{rationale}</article>'
        )
    return '<section class="round-group preview-group"><div class="preview-list card-stack">' + ''.join(cards) + '</div></section>'


def guide_periods(page):
    links = []
    for path, label in (('/en/', 'Last 7 Days'), ('/en/weekend/', 'Latest Weekend'), ('/en/today/', 'Today')):
        active = ' active' if page == path else ''
        current = ' aria-current="page"' if page == path else ''
        links.append(f'<a class="seg-btn{active}" href="{escape(relative(page, path), quote=True)}"{current}>{label}</a>')
    return '<div class="dock-controls"><div class="seg-control" role="group">' + ''.join(links) + '</div></div>'


def league_rail_html(page, active_league='all'):
    items = [
        f'<a class="rail-item{" active" if active_league == "all" else ""}" href="{escape(relative(page, "/en/"), quote=True)}" title="All Competitions">'
        f'<span class="rail-all-ic" aria-hidden="true">{GRID_SVG}</span><span class="rail-label">All Leagues</span></a>'
    ]
    for code, (name, _, _) in LEAGUES.items():
        active = ' active' if active_league == code else ''
        items.append(
            f'<a class="rail-item{active}" href="{escape(relative(page, league_url(code)), quote=True)}" title="{escape(name, quote=True)}">'
            f'{league_icon(page, code, "rail-ic")}<span class="rail-label">{escape(name)}</span></a>'
        )
    return '<aside class="league-rail" aria-label="Competition filter"><nav class="rail-nav" aria-label="Competitions">' + ''.join(items) + '</nav></aside>'


PROMO_RAIL_HTML = (
    '<aside class="promo-rail" aria-label="About Rate90">'
    '<div class="promo-card">'
    '<div class="promo-kicker">NO SPOILERS · NO DULL 90S</div>'
    '<h2 class="promo-title">90 minutes of pure classics!</h2>'
    '<ul class="promo-pillars">'
    '<li><span class="promo-dot" aria-hidden="true"></span><span>Thrillers picked in a second</span></li>'
    '<li><span class="promo-dot" aria-hidden="true"></span><span>Staying up late? Lock in the one worth watching</span></li>'
    '<li><span class="promo-dot" aria-hidden="true"></span><span>Want more? Step into the dugout for the tactical chess</span></li>'
    '</ul>'
    '<div class="promo-foot">'
    '<span class="promo-scope">UCL · Top 5</span>'
    '<button type="button" class="promo-how" id="open-method">How we rate →</button>'
    '</div></div></aside>'
)


METHOD_DIALOG_HTML = (
    '<dialog id="method-dialog" aria-modal="true" aria-labelledby="method-title">'
    '<div class="dialog-inner">'
    '<div class="dialog-head"><div><h2 id="method-title">Rating Method</h2></div>'
    '<button type="button" class="icon-btn" id="close-method" aria-label="Close">'
    '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m7 7 10 10M7 17 17 7"/></svg>'
    '</button></div>'
    '<div class="dialog-scroll method-sheet">'
    '<p class="method-lead">Rate90 never rates by final scoreline or club reputation. Every match is scored out of 10 from six weighted quantitative dimensions measured across the full 90 minutes.</p>'
    '<p class="method-example">A gripping 0–0 full of chances and top saves can outscore an early-settled rout.</p>'
    '<h3 class="method-sub">Reading the Score</h3>'
    '<div class="method-tiers">'
    '<div class="method-tier"><span class="score-block tier-great" aria-hidden="true">8.0+</span><div><b>9.0+ Classic · 8.0–8.9 Watch Full</b><small>Sustained quality, threat, and tension — worth the full 90 minutes.</small></div></div>'
    '<div class="method-tier"><span class="score-block tier-good" aria-hidden="true">4.5+</span><div><b>4.5–7.9 Highlights</b><small>Memorable spells without full-match rhythm; low-rated games with a Highlight Reel burst also qualify.</small></div></div>'
    '<div class="method-tier"><span class="score-block tier-low" aria-hidden="true">&lt;4.5</span><div><b>Below 4.5 Skip</b><small>Sparse chances or settled too early — save your time for better fixtures.</small></div></div>'
    '</div>'
    '<h3 class="method-sub">Six Quantitative Dimensions (rate90-1.2.0)</h3>'
    '<ul class="method-dims">'
    '<li class="method-dim"><div class="method-dim-head"><b>Goal Threat</b><span>25%</span></div><div class="method-dim-bar" aria-hidden="true"><i style="width:25%"></i></div><small>Non-penalty effective xG volume and per-shot chance quality</small></li>'
    '<li class="method-dim"><div class="method-dim-head"><b>Nonstop Action</b><span>20%</span></div><div class="method-dim-bar" aria-hidden="true"><i style="width:20%"></i></div><small>Share of minutes covered by chances and longest quiet spell</small></li>'
    '<li class="method-dim"><div class="method-dim-head"><b>Match Drama</b><span>15%</span></div><div class="method-dim-bar" aria-hidden="true"><i style="width:15%"></i></div><small>Time spent level or within one goal, comebacks and late chances</small></li>'
    '<li class="method-dim"><div class="method-dim-head"><b>End-to-End</b><span>15%</span></div><div class="method-dim-bar" aria-hidden="true"><i style="width:15%"></i></div><small>Balance of threat between both sides and momentum swings</small></li>'
    '<li class="method-dim"><div class="method-dim-head"><b>Match Tempo</b><span>15%</span></div><div class="method-dim-bar" aria-hidden="true"><i style="width:15%"></i></div><small>Shot pace and total key chances created</small></li>'
    '<li class="method-dim"><div class="method-dim-head"><b>Big Moments</b><span>10%</span></div><div class="method-dim-bar" aria-hidden="true"><i style="width:10%"></i></div><small>Screamer shot quality, woodwork hits and top-drawer saves (xGOT)</small></li>'
    '</ul></div></div></dialog>'
)


def page_html(page, title, description, body, *, active_tab='highlights', active_league='all', zh_params=None):
    canonical = BASE + page
    matches_href = app_url(page, {'lang': 'en'})
    highlights_href = escape(relative(page, '/en/'), quote=True)
    weekend_href = escape(relative(page, '/en/weekend/'), quote=True)
    today_href = escape(relative(page, '/en/today/'), quote=True)
    rankings_href = escape(relative(page, '/en/rankings/'), quote=True)
    zh_href = app_url(page, {'lang': 'zh', **(zh_params or {})})

    theme_init = (
        "<script>try{if(JSON.parse(localStorage.getItem('rate90.v2.theme'))==='light'){"
        "document.documentElement.dataset.theme='light';"
        "document.querySelector('meta[name=\"theme-color\"]')?.setAttribute('content','#F4F6FA');"
        "}}catch{}</script>"
    )
    client_script = (
        "<script>"
        "if(location.protocol==='file:')for(const a of document.querySelectorAll('a[href$=\"/\"]'))a.setAttribute('href',a.getAttribute('href')+'index.html');"
        "const tb=document.getElementById('theme-toggle');"
        "const syncTheme=()=>{const d=document.documentElement.dataset.theme==='dark';"
        "if(tb){tb.title=d?'Switch to light theme':'Switch to dark theme';tb.setAttribute('aria-label','Toggle color theme');"
        "tb.innerHTML=d?'<svg class=\"ico\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"3.8\"/><path d=\"" + SUN_PATH + "\"/></svg>'"
        ":'<svg class=\"ico\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"" + MOON_PATH + "\"/></svg>';}};"
        "syncTheme();"
        "tb?.addEventListener('click',()=>{const next=document.documentElement.dataset.theme==='dark'?'light':'dark';"
        "document.documentElement.dataset.theme=next;try{localStorage.setItem('rate90.v2.theme',JSON.stringify(next));}catch{}"
        "document.querySelector('meta[name=\"theme-color\"]')?.setAttribute('content',next==='dark'?'#050506':'#F4F6FA');syncTheme();});"
        "const md=document.getElementById('method-dialog');"
        "document.getElementById('open-method')?.addEventListener('click',()=>md?.showModal?.());"
        "document.getElementById('close-method')?.addEventListener('click',()=>md?.close?.());"
        "md?.addEventListener('click',e=>{if(e.target===md)md.close();});"
        "</script>"
    )

    hl_cls = ' active' if active_tab == 'highlights' else ''
    hl_aria = ' aria-current="page"' if active_tab == 'highlights' else ''
    rk_cls = ' active' if active_tab == 'rankings' else ''
    rk_aria = ' aria-current="page"' if active_tab == 'rankings' else ''

    markup = f'''<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#050506">
  {theme_init}
  <title>{escape(title)} | Rate90</title>
  <meta name="description" content="{escape(description, quote=True)}">
  <link rel="canonical" href="{canonical}">
  <meta property="og:title" content="{escape(title, quote=True)} | Rate90">
  <meta property="og:description" content="{escape(description, quote=True)}">
  <meta property="og:url" content="{canonical}">
  <link rel="icon" href="{relative(page, '/ui/mark.svg')}" type="image/svg+xml">
  <link rel="stylesheet" href="{relative(page, '/ui/site.css')}">
</head>
<body>
  <a class="skip" href="#main">Skip to matches</a>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="{matches_href}" aria-label="Rate90 Home">
        <span class="brand-mark" aria-hidden="true">90</span>
        <span class="brand-word">
          <span class="brand-name">Rate<strong>90</strong></span>
          <span class="brand-tag">We don’t care about the score, so it’s not here</span>
        </span>
      </a>
      <nav class="top-nav" aria-label="Primary navigation">
        <a class="top-nav-item" href="{matches_href}">Matches</a>
        <a class="top-nav-item{hl_cls}" href="{highlights_href}"{hl_aria}>Highlights</a>
        <a class="top-nav-item{rk_cls}" href="{rankings_href}"{rk_aria}>Rankings</a>
      </nav>
      <div class="top-actions">
        <a class="icon-btn lang-btn" href="{zh_href}" title="切换为中文" aria-label="Switch to Chinese">中文</a>
        <button type="button" class="icon-btn" id="theme-toggle" aria-label="Toggle color theme"></button>
      </div>
    </div>
  </header>
  <div class="page-shell">
    {league_rail_html(page, active_league)}
    <main id="main" class="main-col" tabindex="-1">{body}</main>
    {PROMO_RAIL_HTML}
  </div>
  <footer class="site-footer">
    <span>© 2026 Rate90</span>
    <nav class="footer-links" aria-label="Footer">
      <a class="text-btn" href="{matches_href}">Match Browser</a>
      <a class="text-btn" href="{weekend_href}">Latest Weekend</a>
      <a class="text-btn" href="{today_href}">Today's Matches</a>
      <a class="text-btn" href="{rankings_href}">Team Rankings</a>
    </nav>
  </footer>
  {METHOD_DIALOG_HTML}
  {client_script}
  <script defer src="{relative(page, '/ui/analytics.js')}"></script>
</body>
</html>
'''
    revision = sha256(markup.encode()).hexdigest()
    return markup.replace('</head>', f'  <meta name="rate90-content" content="{revision}">\n</head>', 1)


def generate_pages(index, team_rows, prematch=None, *, today_as_of=None):
    as_of, season, matches = rated_season(index)
    today_as_of = today_as_of or as_of
    updated = as_of.strftime('%d %b %Y')
    teams = {str(t['id']): t for t in team_rows if 'id' in t}
    by_league, by_team = defaultdict(list), defaultdict(list)
    for m in matches:
        by_league[m['league']].append(m)
        for side in ('home', 'away'):
            by_team[m[side]].append(m)
    team_paths = {key: team_url(key, display_name(key, teams)) for key in by_team}
    pages = {}

    def add(path, title, description, body, **kwargs):
        pages[path] = page_html(path, title, description, body, **kwargs).encode()

    # The current weekend starts Friday UTC, or the most recent Friday during the week.
    friday = as_of.date() - timedelta(days=(as_of.weekday() - 4) % 7)
    weekend_end = friday + timedelta(days=3)
    weekend = [m for m in matches if friday <= m['at'].date() < weekend_end]
    recent = [m for m in matches if as_of - timedelta(days=7) <= m['at']]

    # 1. Highlights Hub (/en/)
    hub = '/en/'
    hub_dock = (
        '<div class="filter-dock round-dock">'
        '<div class="dock-title"><div class="dock-heading">'
        '<h1>Best Football Matches to Watch</h1>'
        f'<span class="dock-span">Last 7 days · {escape(season)} season · Updated {escape(updated)}</span>'
        '</div></div>'
        + guide_periods(hub) + '</div>'
    )
    add(
        hub,
        'Best Football Matches to Watch – Spoiler-Free Ratings',
        'Discover the best football matches to watch with spoiler-free match ratings and replay recommendations from the Champions League and Europe’s top five leagues.',
        hub_dock + '<p class="rank-note">Spoiler-free football match ratings help you choose a full 90-minute replay or highlights by how entertaining the match was.</p>' + match_cards(hub, recent, teams, 16, show_league=True),
        active_tab='highlights',
        active_league='all',
        zh_params={'view': 'highlights'},
    )

    # 2. Latest Weekend (/en/weekend/)
    w = '/en/weekend/'
    w_span = f'{friday:%d %b} – {(weekend_end - timedelta(days=1)):%d %b %Y} (UTC)'
    w_dock = (
        '<div class="filter-dock round-dock">'
        '<div class="dock-title"><div class="dock-heading">'
        '<h1>Weekend Football Replay Recommendations</h1>'
        f'<span class="dock-span">{escape(w_span)} · Updated {escape(updated)}</span>'
        '</div></div>'
        + guide_periods(w) + '</div>'
    )
    add(
        w,
        'Weekend Football Replay Recommendations – Best Matches',
        'Find the best football matches from the latest weekend. Spoiler-free replay recommendations across six competitions, ranked by match watchability.',
        w_dock + match_cards(w, weekend, teams, 20, show_league=True),
        active_tab='highlights',
        active_league='all',
        zh_params={'view': 'highlights', 'period': 'weekend'},
    )

    today = '/en/today/'
    today_day = today_as_of.date()
    today_games = today_fixtures(index, prematch or {}, today_as_of)
    today_replays = [m for m in matches if m['at'].date() == today_day]
    replay_rows = today_replays or recent
    replay_title = "Today's Rated Replays" if today_replays else 'Best Recent Replays'
    today_dock = (
        '<div class="filter-dock round-dock"><div class="dock-title"><div class="dock-heading">'
        '<h1>Which Football Matches to Watch Today?</h1>'
        f'<span class="dock-span">{today_day:%d %b %Y} (UTC) · Published schedule</span>'
        '</div></div>' + guide_periods(today) + '</div>'
    )
    add(
        today,
        'Which Football Matches to Watch Today?',
        'Find today’s football matches to watch, upcoming fixtures and available prematch recommendations, plus spoiler-free ratings for recent replays.',
        today_dock + '<header class="round-heading"><h2>Upcoming Matches</h2></header>'
        + today_cards(today, today_games, teams)
        + f'<header class="round-heading"><h2>{replay_title}</h2></header>'
        + match_cards(today, replay_rows, teams, 12, show_league=True),
        zh_params={'view': 'future', 'date': today_as_of.astimezone(CHINA).date().isoformat()},
    )

    # 3. League Guide Pages (/en/leagues/<slug>/)
    for code, (name, _, _) in LEAGUES.items():
        path = league_url(code)
        rows = by_league[code]
        keys = {m[side] for m in rows for side in ('home', 'away')}
        chips = ''.join(
            f'<a class="team-chip" href="{escape(relative(path, team_paths[key]), quote=True)}">'
            f'{crest_html(path, teams.get(key, {"en": key}), "card")}<span>{escape(display_name(key, teams))}</span></a>'
            for key in sorted(keys, key=lambda k: (sort_name(display_name(k, teams)), k))
        )
        dock = (
            '<div class="filter-dock round-dock">'
            f'<div class="dock-title">{league_icon(path, code, "dock-ic")}<div class="dock-heading">'
            f'<h1>Best {escape(name)} Matches to Watch</h1>'
            f'<span class="dock-span">{escape(season)} season · {len(rows)} rated matches · Updated {escape(updated)}</span>'
            '</div></div>'
            '<div class="dock-controls">'
            f'<a class="seg-btn active" href="{app_url(path, {"lang": "en", "league": code})}">Browse Rounds →</a>'
            '</div></div>'
        )
        teams_block = (
            '<section class="rank-section"><header class="round-heading"><h2>Clubs</h2><span>Season archives</span></header>'
            f'<nav class="team-chip-grid" aria-label="Teams">{chips}</nav></section>'
        ) if keys else ''
        add(
            path,
            f'Best {name} matches to watch in {season}',
            f'Explore {name} match recommendations for the {season} season, ranked by spoiler-free match ratings. Choose full-match replays or highlights.',
            dock + match_cards(path, rows, teams, 20, show_league=False) + teams_block,
            active_tab='highlights',
            active_league=code,
            zh_params={'league': code},
        )

    # 4. Team Archive Pages (/en/teams/<slug>-<id>/)
    for key, rows in by_team.items():
        name, path = display_name(key, teams), team_paths[key]
        team_obj = teams.get(key, {'en': name})
        mean = sum(m['rating'] for m in rows) / len(rows)
        count = sum(m['rating'] >= 8 for m in rows)
        back_btn = f'<a class="team-back-btn" href="{escape(relative(path, "/en/rankings/"), quote=True)}">{LEFT_SVG}<span>Back to Rankings</span></a>'
        hero = (
            '<div class="team-hero-card">'
            f'<div class="team-hero-id">{crest_html(path, team_obj, "lg")}'
            f'<div class="team-hero-meta"><h1>Best {escape(name)} Matches to Watch</h1>'
            f'<p class="team-hero-sub">{escape(season)} season spoiler-free replay archive · Updated {escape(updated)}</p></div></div>'
            '<div class="team-kpi-strip">'
            f'<div class="team-kpi"><strong>{len(rows)}</strong><span>Rated</span></div>'
            f'<div class="team-kpi"><strong>{mean:.1f}</strong><span>Avg. Rating</span></div>'
            f'<div class="team-kpi"><strong>{count}</strong><span>8.0+ Picks</span></div>'
            '</div></div>'
        )
        add(
            path,
            f'Best {name} matches to watch in {season}',
            f'Find {name}’s best football matches to watch in {season}, ranked by spoiler-free watchability ratings and match style.',
            back_btn + hero + match_cards(path, rows, teams, 30, show_league=True),
            active_tab='rankings',
            active_league='',
            zh_params={'view': 'team', 'team': key},
        )

    # 5. Season Team Watchability Rankings (/en/rankings/)
    path = '/en/rankings/'
    r_dock = (
        '<div class="filter-dock round-dock">'
        '<div class="dock-title"><div class="dock-heading">'
        f'<h1>Watchability Rankings<span class="dock-sep" aria-hidden="true">·</span><span class="dock-round">{escape(season)} Season</span></h1>'
        f'<span class="dock-span">Ranked by 8.0+ full-match pick share and average rating · Min. 5 rated league games · Updated {escape(updated)}</span>'
        '</div></div></div>'
    )
    tables = []
    for code in DOMESTIC:
        name = LEAGUES[code][0]
        grouped = defaultdict(list)
        for m in by_league[code]:
            for side in ('home', 'away'):
                grouped[m[side]].append(m['rating'])
        standings = [
            (key, len(scores), sum(s >= 8 for s in scores) / len(scores), sum(scores) / len(scores))
            for key, scores in grouped.items() if len(scores) >= 5
        ]
        standings.sort(key=lambda r: (-r[2], -r[3], sort_name(display_name(r[0], teams)), r[0]))
        heading = f'<header class="round-heading">{league_icon(path, code, "heading-ic")}<h2>{escape(name)}</h2><span>{escape(season)}</span></header>'
        if standings:
            tr_html = []
            for idx, (key, n, share, avg) in enumerate(standings, 1):
                pct = round(share * 100)
                display_avg = round(avg, 1)
                tier = score_tier(display_avg)
                top_cls = ' class="is-top-rank"' if idx <= 3 else ''
                tr_html.append(
                    f'<tr{top_cls}><td class="col-pos">{idx}</td>'
                    f'<td class="col-team"><a class="rank-team-link" href="{escape(relative(path, team_paths[key]), quote=True)}">'
                    f'{crest_html(path, teams.get(key, {"en": key}), "card")}<span>{escape(display_name(key, teams))}</span></a></td>'
                    f'<td>{n}</td>'
                    f'<td><span class="rank-share-cell"><span class="rank-bar-track" aria-hidden="true"><span class="rank-bar-fill" style="width:{pct}%"></span></span>'
                    f'<span class="rank-share-val">{pct}%</span></span></td>'
                    f'<td><span class="rank-avg-pill {tier}">{display_avg:.1f}</span></td></tr>'
                )
            card = (
                '<div class="rank-card"><div class="rank-table-wrap"><table class="rank-table">'
                '<thead><tr><th class="col-pos" scope="col">#</th><th class="col-team" scope="col">Team</th>'
                '<th scope="col">Rated</th><th scope="col">8.0+ Picks</th><th scope="col">Avg.</th></tr></thead>'
                '<tbody>' + ''.join(tr_html) + '</tbody></table></div></div>'
            )
        else:
            card = '<p class="state-card">More rated matches are needed for this table.</p>'
        tables.append(f'<section class="rank-section" id="{code}">{heading}{card}</section>')
    add(
        path,
        'Football team watchability rankings',
        'Which teams play the most entertaining matches? Compare top-five league teams by the share of rated games scoring at least 8.0 and average replay rating. Minimum five rated league matches.',
        r_dock + ''.join(tables) + '<p class="rank-note">Select any club to browse its full season of spoiler-free replays.</p>',
        active_tab='rankings',
        active_league='all',
        zh_params={'view': 'rankings'},
    )

    files = {file_path(p): data for p, data in pages.items()}
    urls = ''.join(f'<url><loc>{escape(BASE + p)}</loc></url>' for p in sorted(pages))
    files['public/sitemap.xml'] = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f'<url><loc>{BASE}/</loc></url>{urls}</urlset>\n'
    ).encode()
    files['public/robots.txt'] = f'User-agent: *\nAllow: /\nSitemap: {BASE}/sitemap.xml\n'.encode()
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    data = args.root / 'public/ui/data'
    index = read_asset(data / 'collected-index.js')
    prematch_path = data / (index['prematchFile'] + '.js') if index.get('prematchFile') else None
    prematch = read_asset(prematch_path) if prematch_path else {}
    files = generate_pages(index, read_asset(data / 'teams.js'), prematch)
    for path, contents in files.items():
        file = args.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(contents)
    print(f'Generated {len(files) - 2} guide pages and sitemap.')


if __name__ == '__main__':
    main()
