"""Audit every canonical page, local link and preview in a built Rate90 site."""
import argparse
from collections import Counter, defaultdict, deque
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import struct
from urllib.parse import urljoin, urlsplit
import xml.etree.ElementTree as ET

from search_site import BASE, FEEDS, LANG, ROOT, localized


class Page(HTMLParser):
    def __init__(self, raw):
        super().__init__()
        self.fields = defaultdict(list)
        self.urls = []
        self.current = None
        self.feed(raw)
        self.close()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'html':
            self.fields['lang'].append(a.get('lang'))
        if tag in ('title', 'h1'):
            self.current = tag
            self.fields[tag].append('')
        if tag == 'meta':
            self.fields[a.get('name') or a.get('property')].append(a.get('content', ''))
        if tag == 'link':
            if a.get('rel') == 'canonical':
                self.fields['canonical'].append(a['href'])
            elif a.get('rel') == 'alternate' and a.get('hreflang'):
                self.fields[a['hreflang']].append(a['href'])
            else:
                self.urls.append((tag, a['href']))
        if tag == 'script' and a.get('type') == 'application/ld+json':
            self.current = 'ld'
            self.fields['ld'].append('')
        if tag == 'a' and a.get('href'):
            self.urls.append((tag, a['href']))
        if tag in ('img', 'script') and a.get('src'):
            self.urls.append((tag, a['src']))

    def handle_data(self, data):
        if self.current:
            self.fields[self.current][-1] += data

    def handle_endtag(self, tag):
        if tag in ('title', 'h1', 'script'):
            self.current = None


def require(condition, *message):
    if not condition:
        raise ValueError(' '.join(map(str, message)))


def urls_in_sitemaps(out):
    index = ET.parse(out / 'sitemap-index.xml').getroot()
    require(index.tag.endswith('}sitemapindex'), 'Invalid sitemap index')
    seen = set()
    for child in index:
        name = child.findtext('{*}loc')
        require(name and name.startswith(BASE + '/sitemap') and name.endswith('.xml'), 'Invalid child map', name)
        tree = ET.parse(out / name[len(BASE)+1:]).getroot()
        require(tree.tag.endswith('}urlset') and 0 < len(tree) <= 50000, 'Invalid URL set', name)
        for record in tree:
            url = record.findtext('{*}loc')
            require(url and url.startswith(BASE + '/') and url == BASE + urlsplit(url).path, 'Invalid URL', url)
            require(url not in seen, 'Repeated URL', url)
            stamp = record.findtext('{*}lastmod')
            if stamp:
                require(date.fromisoformat(stamp) <= datetime.now(timezone.utc).date(), 'Future lastmod', url)
            seen.add(url)
    return seen


def check_feeds(out, urls):
    both = []
    for lang, path in FEEDS.items():
        rss = ET.parse(out / path[1:]).getroot()
        channel = rss.find('channel')
        require(rss.tag == 'rss' and rss.get('version') == '2.0' and channel is not None, 'Invalid feed', path)
        self_link = channel.find('{http://www.w3.org/2005/Atom}link')
        require(self_link is not None and self_link.get('href') == BASE+path, 'Wrong self URL', path)
        require(channel.findtext('title') and channel.findtext('description') and
                channel.findtext('link') == BASE+localized('/', lang), 'Invalid feed metadata', path)
        items = channel.findall('item')
        prefix = BASE + '/' + lang + '/matches/'
        count = sum(url.startswith(prefix) for url in urls)
        require(len(items) == min(60, count), 'Wrong feed size', path)
        links = []
        for item in items:
            link = item.findtext('link')
            require(link in urls and link.startswith(prefix) and link == item.findtext('guid'),
                    'Bad feed permalink', link)
            require(item.findtext('title') and item.findtext('description'), 'Missing feed detail', link)
            if item.findtext('pubDate'):
                stamp = parsedate_to_datetime(item.findtext('pubDate'))
                require(stamp <= datetime.now(timezone.utc), 'Future publication date', link)
            links.append(link[len(prefix):])
        require(len(links) == len(set(links)), 'Repeated feed item', path)
        both.append(links)
    require(both[0] == both[1], 'Feed translations have different matches')
    print(f'{len(both)} valid RSS feeds with {len(both[0])} matches each.')


def audit(out):
    urls = urls_in_sitemaps(out)
    check_feeds(out, urls)
    require((BASE + '/sitemap-index.xml') in (out / 'robots.txt').read_text(), 'Missing sitemap declaration')
    expected = {BASE + '/' + p.relative_to(out).as_posix()[:-10] for p in out.rglob('index.html')}
    if (out / 'world-cup-2022.html').exists():
        expected.add(BASE + '/world-cup-2022.html')
    require(expected == urls, 'Unlisted or missing pages', sorted(expected ^ urls)[:8])
    edges = defaultdict(set)
    titles, descriptions = {}, {}
    files = set()
    for url in sorted(urls):
        path = urlsplit(url).path
        dest = out / path[1:]
        if path.endswith('/'):
            dest /= 'index.html'
        raw = dest.read_text(encoding='utf-8')
        if path != '/world-cup-2022.html':
            tag = re.search(r'  <meta name="rate90-render" content="([a-f0-9]{64})">\n', raw)
            require(tag and sha256(raw.replace(tag[0], '', 1).encode()).hexdigest() == tag[1],
                    'Incorrect render revision', url)
        page = Page(raw)
        data = page.fields
        for key in ('title', 'description', 'canonical', 'h1', 'lang', 'og:title', 'og:description',
                    'og:url', 'og:image', 'twitter:card'):
            require(len(data[key]) == 1 and data[key][0].strip(), url, 'missing or repeated', key)
        require(data['canonical'] == [url] == data['og:url'], 'Wrong canonical', url)
        require('noindex' not in ' '.join(data['robots']), 'Blocked page', url)
        for key, seen in [('title', titles), ('description', descriptions)]:
            value = data[key][0]
            require(value not in seen, 'Duplicate', key, url, seen.get(value))
            seen[value] = url
        for tag, href in page.urls + [('image', data['og:image'][0])]:
            if href.startswith(('data:', '#')):
                continue
            dest_url = urlsplit(urljoin(url, href))
            if dest_url.netloc != urlsplit(BASE).netloc:
                continue
            target = BASE + dest_url.path
            if tag == 'a' and dest_url.path not in FEEDS.values():
                require(target in urls, 'Unlisted internal link', href, 'on', url)
                if not dest_url.query:
                    edges[url].add(target)
            else:
                files.add(dest_url.path)
        if path == '/world-cup-2022.html':
            continue
        if path in ('/', '/en/') or path.endswith(('/last-night/', '/weekend/', '/today/', '/method/')):
            lang = 'en' if path.startswith('/en/') else 'zh'
            require(('link', BASE + FEEDS[lang]) in page.urls, 'Missing RSS discovery', url)
        require(data['lang'] == [LANG['en' if path.startswith('/en/') else 'zh']], 'Wrong language', url)
        for tag, lang in [('zh-Hans', 'zh'), ('en', 'en'), ('x-default', 'zh')]:
            other = BASE + localized(path, lang)
            require(data[tag] == [other] and other in urls, 'Wrong alternate', tag, url)
        require(len(data['ld']) == 1, 'Missing structured data', url)
        graph = json.loads(data['ld'][0])['@graph']
        require(any(obj.get('url') == url and obj.get('name') == data['title'][0] for obj in graph), 'Schema mismatch', url)
        for obj in graph:
            if obj.get('@type') == 'BreadcrumbList':
                elements = obj['itemListElement']
                require(elements[-1]['item'] == url and len(elements) >= 2, 'Breadcrumb mismatch', url)
                require(all(el['item'] in urls and el['position'] == i for i, el in enumerate(elements, 1)),
                        'Bad breadcrumb link', url)
            for item in obj.get('mainEntity', {}).get('itemListElement', []):
                require(item['url'] in edges[url], 'Schema item missing from visible list', item['url'])
        require(not re.search(r'"(?:home_score|away_score|score90|winner|events|stats|tactics)"\s*:', raw),
                'Private match details leaked', url)
        if '/matches/' in path:
            require(raw.count('class="g-metric"') == 6 and 'data-share' in raw, 'Incomplete replay', url)
    for css in [p for p in files if p.endswith('.css')]:
        for parts in re.findall(r'''url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)''', (out / css[1:]).read_text()):
            item = ''.join(parts)
            url = urlsplit(urljoin(BASE + css, item))
            if url.netloc == urlsplit(BASE).netloc and not item.startswith('#'):
                files.add(url.path)
    for path in sorted(files):
        require((out / path[1:]).is_file(), 'Missing site asset', path)
    for lang in LANG:
        png = (out / 'ui' / f'share-{lang}.png').read_bytes()
        require(struct.unpack('>II', png[16:24]) == (1200, 630), 'Wrong share card dimensions', lang)
    depth = {BASE + '/': 0}
    queue = deque(depth)
    while queue:
        origin = queue.popleft()
        for target in edges[origin]:
            if target not in depth:
                depth[target] = depth[origin] + 1
                queue.append(target)
    require(urls == depth.keys(), 'Orphan pages', sorted(urls - depth.keys())[:10])
    print(f'{len(urls)} unique canonical URLs, {sum(map(len, edges.values()))} internal links, '
          f'{len(files)} referenced assets, maximum depth {max(depth.values())}.')
    print('Pages by click depth:', dict(sorted(Counter(depth.values()).items())))
    return urls


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', nargs='?', type=Path, default=ROOT / 'dist/search-site')
    audit(parser.parse_args().site.resolve())
