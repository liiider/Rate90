"""Validate the production sitemap and optionally notify IndexNow of changed pages.

Run manually after deployment. No search account, access token or private data
is required. The public validation file proves control of the production host.
"""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

from check_search import urls_in_sitemaps
from search_site import BASE, ROOT

HOST = urlsplit(BASE).hostname
KEY = '711bd4aa13e29c8a58d57b13db9b2d79'
KEY_URL = BASE + '/' + KEY + '.txt'
ENDPOINT = 'https://www.bing.com/indexnow'
HEADERS = {'User-Agent': 'Rate90-Sitemap-Check/1.0', 'Cache-Control': 'no-cache'}


def fetch(url):
    if not url.startswith(BASE + '/'):
        raise ValueError('Unexpected host')
    with urlopen(Request(url, headers=HEADERS), timeout=25) as resp:
        if resp.status != 200 or resp.geturl() != url:
            raise RuntimeError(f'Unexpected HTTP response for {url}')
        if 'noindex' in resp.headers.get('X-Robots-Tag', '').lower() and not url.endswith('.txt'):
            raise RuntimeError(f'Blocked URL {url}')
        return resp.read()


class PageContent(HTMLParser):
    """Track the title, snippet and main content, ignoring UI and asset churn."""

    def __init__(self):
        super().__init__()
        self.parts = []
        self.region = None

    def handle_starttag(self, tag, attrs):
        if tag in ('main', 'title'):
            self.region = tag
        if tag == 'meta' and dict(attrs).get('name') == 'description':
            self.parts.append(dict(attrs).get('content') or '')
        if self.region == 'main' and tag in ('time', 'article'):
            self.parts.extend(v for k, v in attrs if v and k in ('datetime', 'data-windows', 'data-xg'))

    def handle_endtag(self, tag):
        if tag == self.region:
            self.region = None

    def handle_data(self, data):
        if self.region and data.strip():
            self.parts.append(' '.join(data.split()))

    def digest(self):
        if not self.parts:
            raise ValueError('No indexable page content')
        return sha256('\n'.join(self.parts).encode()).hexdigest()


def published(site):
    if fetch(KEY_URL).strip() != KEY.encode():
        raise ValueError('The public IndexNow key does not match')
    index_url = BASE + '/sitemap-index.xml'
    if index_url.encode() not in fetch(BASE + '/robots.txt'):
        raise ValueError('Sitemap not advertised by production robots.txt')
    index = ET.fromstring(fetch(index_url))
    if not index.tag.endswith('}sitemapindex'):
        raise ValueError('Unexpected sitemap index')
    live = set()
    for entry in index:
        url = entry.findtext('{*}loc') or ''
        if not url.startswith(BASE + '/') or not re.fullmatch(r'/sitemap[a-z-]*\.xml', url[len(BASE):]):
            raise ValueError('Unexpected sitemap URL')
        for item in ET.fromstring(fetch(url)):
            loc = item.findtext('{*}loc') or ''
            if not loc.startswith(BASE + '/') or not re.fullmatch(r'/(?:world-cup-2022\.html|(?:[a-z0-9-]+/)*)', loc[len(BASE):]):
                raise ValueError('Unexpected page URL')
            if loc in live:
                raise ValueError(f'Duplicate page {loc}')
            live.add(loc)
    if not live or live != urls_in_sitemaps(site):
        raise ValueError('Production URLs do not match this build. Check the latest snapshot.')
    for suffix in ('/', '/zh/method/', '/en/'):
        html = fetch(BASE + suffix)
        if html != (site / suffix[1:] / 'index.html').read_bytes():
            raise ValueError('Production content does not match the local build: ' + suffix)
        if b'name="rate90-render"' not in html or f'rel="canonical" href="{BASE}{suffix}"'.encode() not in html:
            raise ValueError('Unexpected production page ' + suffix)
    return sorted(live)


def fingerprints(site, urls, *, raw=False):
    result = {}
    for url in urls:
        filename = site / url[len(BASE)+1:]
        if url.endswith('/'):
            filename /= 'index.html'
        if raw:
            result[url] = sha256(filename.read_bytes()).hexdigest()
        else:
            page = PageContent()
            page.feed(filename.read_text(encoding='utf-8'))
            page.close()
            result[url] = page.digest()
    return result


def prior_pages(receipt, reference=None):
    if not receipt.is_file():
        return {}
    record = json.loads(receipt.read_text())
    previous = record['pages']
    if record.get('fingerprint') == 'content-v1':
        return previous
    # Only migrate a byte-for-byte reproduction of the previous deployment.
    if not reference or urls_in_sitemaps(reference) != set(previous) or fingerprints(reference, previous, raw=True) != previous:
        raise ValueError('Use --previous-build with the matching site to upgrade an old receipt.')
    return fingerprints(reference, previous)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site', type=Path, default=ROOT / 'dist/search-site')
    parser.add_argument('--receipt', type=Path, default=ROOT / 'dist/indexnow-receipt.json')
    parser.add_argument('--send', action='store_true', help='Perform one real POST after all checks pass')
    parser.add_argument('--initial', action='store_true', help='Allow first submission if there is no previous receipt')
    parser.add_argument('--previous-build', type=Path, help='Previous site, for one-time migration of byte hash receipts')
    args = parser.parse_args()
    receipt = args.receipt.resolve()
    if any(receipt.is_relative_to(folder.resolve()) for folder in (args.site, ROOT / 'public')):
        parser.error('Store the receipt outside the published website')
    previous = prior_pages(receipt, args.previous_build)
    if not previous and args.send and not args.initial:
        parser.error('No prior receipt. For the first submission, use --initial with --send.')
    pages = fingerprints(args.site, published(args.site))
    changed = [url for url, digest in pages.items() if previous.get(url) != digest]
    print(f'{len(pages)} verified production URLs, {len(changed)} new or changed.', flush=True)
    if not args.send:
        for url in changed[:50]:
            print('Updated' if url in previous else 'New', url)
        if len(changed) > 50:
            print(f'... and {len(changed) - 50} more.')
    if not args.send or not changed:
        return
    if len(changed) > 10000:
        parser.error('More than 10,000 changes. Split the submission before sending.')
    # The key is at the standard root location /{key}.txt. A custom
    # keyLocation is only needed for proofs hosted elsewhere.
    body = json.dumps({'host': HOST, 'key': KEY, 'urlList': changed}, separators=(',', ':')).encode()
    req = Request(ENDPOINT, data=body, headers={**HEADERS, 'Content-Type': 'application/json; charset=utf-8'})
    try:
        with urlopen(req, timeout=45) as response:
            status = response.status
            if status not in (200, 202) or response.geturl() != ENDPOINT:
                raise RuntimeError(f'Unexpected IndexNow response {status}')
            record = {'submittedAt': datetime.now(timezone.utc).isoformat(), 'status': status,
                      'endpoint': ENDPOINT, 'submitted': len(changed), 'submittedUrls': changed,
                      'fingerprint': 'content-v1', 'pages': pages}
            reference = re.search('Ref A: ([0-9A-F]+)', response.headers.get('X-MSEdge-Ref', ''))
            if reference:
                record['requestId'] = reference[1]
            print(status, 'received' if status == 200 else 'received, key validation pending', flush=True)
    except HTTPError as exc:
        raise RuntimeError(f'IndexNow HTTP {exc.code}, receipt not updated') from exc
    receipt.parent.mkdir(parents=True, exist_ok=True)
    tmp = receipt.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(record, indent=2) + '\n')
    tmp.replace(receipt)


if __name__ == '__main__':
    main()
