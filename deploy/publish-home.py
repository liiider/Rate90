#!/usr/bin/env python3
"""Publish a completed Rate90 snapshot to the site's existing production branch."""
import argparse
from datetime import datetime, timedelta, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import time
import tempfile
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from seo_pages import generate_pages, page_revision, read_asset

ASSET = 'public/ui/data/'
INDEX = 'collected-index.js'
REMOTE = 'git@github.com:liiider/Rate90.git'
SITE = 'https://r90.liderrr.cc/ui/data/collected-index.js'
PREFIX = b'document.currentScript.rate90Data = '
DAY_FILE = re.compile(r'collected/(\d{4}-\d{2}-\d{2})-([0-9a-f]{20})')
GENERATED_FILE = re.compile(r'(?:collected/\d{4}-\d{2}-\d{2}-[0-9a-f]{20}(?:-preview)?|prematch-[0-9a-f]{20})\.js')
CHINA = timezone(timedelta(hours=8))
PUBLISH_HOURS = (10, 18)


def git_blob(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()


def parse_asset(data):
    payload = data.strip()
    if not payload.startswith(PREFIX) or not payload.endswith(b';'):
        raise ValueError('无效的公开数据文件')
    return json.loads(payload[len(PREFIX):-1])


def parse_index(data):
    result = parse_asset(data)
    if not result.get('fixtures') or not result.get('days') or not result.get('updatedAt'):
        raise ValueError('评分快照不完整')
    return result


def publish_slot(now=None):
    now = datetime.now(CHINA) if now is None else now.astimezone(CHINA)
    slots = [now.replace(hour=hour, minute=30, second=0, microsecond=0) for hour in PUBLISH_HOURS]
    return max([slots[-1] - timedelta(days=1), *(slot for slot in slots if slot <= now)]).isoformat()


def business_data(value):
    if isinstance(value, dict):
        return {key: business_data(item) for key, item in value.items()
                if key not in ('revision', 'updatedAt', 'observedAt', 'capturedAt', 'stylesCapturedAt')}
    if isinstance(value, list):
        return [business_data(item) for item in value]
    return value


def active_files(index):
    if 'prematchFile' in index:
        stem = index['prematchFile']
        if not re.fullmatch(r'prematch-[0-9a-f]{20}', stem):
            raise ValueError('无效的赛前快照文件名')
        yield stem + '.js'
    for day, entry in sorted(index['days'].items()):
        stem = entry['file']
        match = DAY_FILE.fullmatch(stem)
        if not match or match[1] != day or entry['previewFile'] != stem + '-preview':
            raise ValueError('无效的比赛日文件名')
        yield stem + '.js'
        yield stem + '-preview.js'


class Publisher:
    def __init__(self, app, state, remote=REMOTE, site=SITE):
        self.data = app / ASSET
        self.state = state
        self.cache = state / 'git'
        self.remote = remote
        self.site = site
        self.receipt = state / 'receipt.json'
        self.schedule = state / 'schedule.json'
        self.env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GIT_AUTHOR_NAME='liiider',
                        GIT_AUTHOR_EMAIL='223864697+liiider@users.noreply.github.com',
                        GIT_COMMITTER_NAME='Rate90 publisher',
                        GIT_COMMITTER_EMAIL='223864697+liiider@users.noreply.github.com')
        self.env['GIT_SSH_COMMAND'] = shlex.join(['ssh', '-i', str(state / 'id_ed25519'),
            '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
            '-o', 'ConnectTimeout=12', '-o', 'UserKnownHostsFile=' + str(state / 'known_hosts')])

    def git(self, *args, data=None):
        p = subprocess.run(['git', '--git-dir', str(self.cache), *args], input=data,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=self.env, timeout=150)
        if p.returncode:
            raise RuntimeError(p.stderr.decode(errors='replace').strip() or 'Git 发布失败')
        return p.stdout

    def head(self):
        if not self.cache.exists():
            self.git('init', '--bare', '--quiet')
        # Fetch trees and only materialize blobs actually used by the publisher.
        self.git('config', 'remote.origin.url', self.remote)
        self.git('config', 'remote.origin.promisor', 'true')
        self.git('config', 'remote.origin.partialclonefilter', 'blob:none')
        self.git('fetch', '--quiet', '--depth=1', '--filter=blob:none', 'origin', 'refs/heads/main')
        return self.git('rev-parse', 'FETCH_HEAD').decode().strip()

    def check_access(self):
        head = self.head()
        self.git('push', '--dry-run', 'origin', head + ':refs/heads/main')

    def record(self, value):
        tmp = self.receipt.with_suffix('.tmp')
        tmp.write_text(json.dumps(value))
        tmp.replace(self.receipt)

    def mark_slot(self, slot):
        tmp = self.schedule.with_suffix('.tmp')
        tmp.write_text(json.dumps({'slot': slot}))
        tmp.replace(self.schedule)

    def scheduled(self, now=None):
        slot = publish_slot(now)
        if not self.schedule.exists():
            # Start the new cadence at the next scheduled window.
            self.mark_slot(slot)
            return True
        if json.loads(self.schedule.read_text())['slot'] >= slot:
            return True
        if self.deploy():
            self.mark_slot(slot)
            return True
        return False

    def same_business_snapshot(self, current, previous, existing):
        fields = ('days', 'prematchFile')
        if business_data({k:v for k,v in current.items() if k not in fields}) != business_data(
                {k:v for k,v in previous.items() if k not in fields}):
            return False
        if current['days'].keys() != previous['days'].keys():
            return False
        active = list(active_files(current))
        former = list(active_files(previous))
        if len(active) != len(former):
            return False
        for name, old_name in zip(active, former):
            if name == old_name:
                continue
            old_sha = existing.get(ASSET + old_name)
            if not old_sha:
                return False
            if business_data(parse_asset((self.data / name).read_bytes())) != business_data(
                    parse_asset(self.git('cat-file', 'blob', old_sha))):
                return False
        return True

    def online(self, digest, seo_files):
        return self.online_checks(digest, git_blob(seo_files['public/sitemap.xml']),
                                  page_revision(seo_files['public/en/index.html']),
                                  page_revision(seo_files['public/en/today/index.html']))

    def online_checks(self, digest, sitemap, page, today=None):
        base = self.site.rsplit('/ui/data/', 1)[0]
        checks = [(self.site, digest, git_blob), (base + '/sitemap.xml', sitemap, git_blob),
                  (base + '/en/', page, page_revision)]
        if today:
            checks.append((base + '/en/today/', today, page_revision))
        for url, expected, identity in checks:
            if not expected:
                return False
            request = Request(url + '?r=' + expected[:14], headers={'Cache-Control': 'no-cache'})
            try:
                with urlopen(request, timeout=20) as response:
                    if identity(response.read()) != expected:
                        return False
            except HTTPError as e:
                if e.code == 404:
                    return False
                raise
        return True

    def verify_pending(self):
        last = json.loads(self.receipt.read_text()) if self.receipt.exists() else {}
        if not all(last.get(key) for key in ('pending', 'sitemap', 'page')):
            return
        if time.time() < last.get('checkAfter', 0):
            return
        if self.online_checks(last['pending'], last['sitemap'], last['page'], last.get('today')):
            self.record({'live': last['pending'], 'seo': last['seo']})
            print('RATE90_LIVE', last['pending'][:12], flush=True)
        else:
            self.record({**last, 'checkAfter': time.time() + 300})

    def deploy(self):
        data = (self.data / INDEX).read_bytes()
        digest = git_blob(data)
        index = parse_index(data)
        today_as_of = datetime.fromisoformat(index['updatedAt'].replace('Z', '+00:00')).astimezone(timezone.utc)
        head = self.head()
        entries = self.git('ls-tree', '-r', head, '--', ASSET, 'public/en/', 'public/sitemap.xml', 'public/robots.txt').splitlines()
        existing = {}
        for entry in entries:
            metadata, name = entry.split(b'\t', 1)
            existing[name.decode()] = metadata.split()[2].decode()
        remote_digest = existing.get(ASSET + INDEX)
        previous_data = self.git('cat-file', 'blob', remote_digest) if remote_digest else None
        previous = parse_index(previous_data) if previous_data else None
        if previous and remote_digest != digest:
            old_rule, new_rule = previous.get('ruleVersion'), index.get('ruleVersion')
            if (index['updatedAt'] < previous['updatedAt'] or
                (old_rule != new_rule and (old_rule, new_rule) != ('rate90-1.1.0', 'rate90-1.2.0')) or
                not {f['id'] for f in previous['fixtures']}.issubset(f['id'] for f in index['fixtures'])):
                raise ValueError('服务器快照未追上正式站的版本、赛程或采集时间，等待下一次采集')
            if self.same_business_snapshot(index, previous, existing):
                index, digest = previous, remote_digest
        prematch = {}
        if 'prematchFile' in index:
            name = index['prematchFile'] + '.js'
            if not re.fullmatch(r'prematch-[0-9a-f]{20}\.js', name):
                raise ValueError('无效的赛前快照文件名')
            remote_sha = existing.get(ASSET + name)
            content = (self.git('cat-file', 'blob', remote_sha) if digest == remote_digest and remote_sha
                       else (self.data / name).read_bytes())
            if (not content.startswith(PREFIX) or not content.endswith(b';\n') or
                    hashlib.sha256(content[len(PREFIX):-2]).hexdigest()[:20] != name[9:-3]):
                raise ValueError('赛前快照校验失败')
            prematch = parse_asset(content)
        seo_files = generate_pages(index, read_asset(self.data / 'teams.js'), prematch, today_as_of=today_as_of)
        seo = hashlib.sha256(''.join(path + git_blob(contents) for path, contents in sorted(seo_files.items())).encode()).hexdigest()
        last = json.loads(self.receipt.read_text()) if self.receipt.exists() else {}
        changes = []
        def stage_file(path, content):
            sha = git_blob(content)
            if existing.get(path) == sha:
                return
            stored = self.git('hash-object', '-w', '--stdin', data=content).decode().strip()
            if stored != sha:
                raise ValueError('快照传输校验失败')
            changes.append(f'100644 {sha}\t{path}\n')

        if remote_digest != digest:
            for name in [*active_files(index), INDEX]:
                content = data if name == INDEX else (self.data / name).read_bytes()
                path = ASSET + name
                if name.startswith('prematch-') and (not content.startswith(PREFIX) or not content.endswith(b';\n') or
                        hashlib.sha256(content[len(PREFIX):-2]).hexdigest()[:20] != name[9:-3]):
                    raise ValueError('赛前快照校验失败')
                stage_file(path, content)
        for path, content in seo_files.items():
            stage_file(path, content)
        retained = set(active_files(index))
        if previous:
            retained.update(active_files(previous))
        for path in existing:
            if re.fullmatch(r'public/en/teams/[^/]+/index\.html', path) and path not in seo_files:
                changes.append(f'0 {"0" * 40}\t{path}\n')
            elif path.startswith(ASSET):
                name = path[len(ASSET):]
                if GENERATED_FILE.fullmatch(name) and name not in retained:
                    # Keep the prior published version and recently retired files for open clients.
                    local = self.data / name
                    if not local.exists() or time.time() - local.stat().st_mtime >= 86400:
                        changes.append(f'0 {"0" * 40}\t{path}\n')
        if changes:
            self.git('read-tree', head)
            self.git('update-index', '--index-info', data=''.join(changes).encode())
            tree = self.git('write-tree').decode().strip()
            commit = self.git('commit-tree', tree, '-p', head, '-m',
                              'Publish batched Rate90 match data ' + digest[:12]).decode().strip()
            if (self.data / INDEX).read_bytes() != data:
                return False
            self.git('push', '--quiet', self.remote, commit + ':refs/heads/main')
            print('RATE90_PUSHED', commit[:12], flush=True)
            self.record({'pending': digest, 'seo': seo, 'sitemap': git_blob(seo_files['public/sitemap.xml']),
                         'page': page_revision(seo_files['public/en/index.html']),
                         'today': page_revision(seo_files['public/en/today/index.html'])})
            return True
        if last.get('live') == digest and last.get('seo') == seo:
            return True
        if self.online(digest, seo_files):
            self.record({'live': digest, 'seo': seo})
            print('RATE90_LIVE', digest[:12], flush=True)
        else:
            self.record({'pending': digest, 'seo': seo, 'sitemap': git_blob(seo_files['public/sitemap.xml']),
                         'page': page_revision(seo_files['public/en/index.html']),
                         'today': page_revision(seo_files['public/en/today/index.html'])})
        # A pending deployment must never trigger an empty Git commit.
        return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--watch', action='store_true')
    parser.add_argument('--check-access', action='store_true')
    args = parser.parse_args()
    state = Path.home() / '.local/share/rate90-publish'
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    publisher = Publisher(Path.home() / 'Rate90', state)
    if args.check_access:
        with tempfile.TemporaryDirectory(dir=state) as check:
            publisher.cache = Path(check) / 'git'
            publisher.check_access()
        return
    script_revision = Path(__file__).stat().st_ino
    while True:
        with (state / 'lock').open('a') as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | (fcntl.LOCK_NB if args.watch else 0))
                if args.watch:
                    publisher.scheduled()
                    publisher.verify_pending()
                elif not publisher.deploy():
                    raise RuntimeError('采集快照正在变化，请稍后重试')
            except BlockingIOError:
                pass
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as e:
                if not args.watch:
                    raise
                print('RATE90_PUBLISH_RETRY', e, file=sys.stderr, flush=True)
        if not args.watch:
            return
        time.sleep(30)
        if Path(__file__).stat().st_ino != script_revision:
            return


if __name__ == '__main__':
    main()
