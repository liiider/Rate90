"""Report changes between persisted successful preview evaluations, without calling AI."""
import collections
import datetime
import json
import pathlib
import sqlite3
import statistics
import sys

path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'data/collector/rate90.sqlite')
db = sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)
rows = db.execute('SELECT scope, created, model, context, result FROM preview_predictions ORDER BY scope, created').fetchall()

def without_timestamps(value):
    if isinstance(value, dict):
        return {k: without_timestamps(v) for k, v in value.items() if k != 'asOf'}
    if isinstance(value, list):
        return [without_timestamps(v) for v in value]
    return value

def fields(context):
    context = without_timestamps(context)
    games = context.get('games', [])
    teams = context.get('teams', {})
    return {
        '候选比赛及时间': [{k: v for k, v in g.items() if k not in ('calendar', 'firstLeg', 'unavailable')} for g in games],
        '近期表现': {k: [v.get('recent'), v.get('pattern')] for k, v in teams.items()},
        '积分及排名': {k: v.get('table') for k, v in teams.items()},
        '赛程负荷': {g['id']: g.get('calendar') for g in games},
        '伤停': {g['id']: g.get('unavailable') for g in games},
        '首回合': {g['id']: g.get('firstLeg') for g in games},
        '提示词版本': context.get('promptVersion'),
    }

changes = collections.Counter()
models = collections.Counter()
scope_runs = collections.Counter()
daily = collections.Counter()
intervals = []
unchanged = 0
changed_picks = 0
previous = {}
for scope, created, model, raw, result in rows:
    context = json.loads(raw)
    current = fields(context)
    picks = sorted(p['id'] for p in json.loads(result))
    models[model] += 1
    scope_runs[scope] += 1
    day = datetime.datetime.fromtimestamp(created / 1000, datetime.timezone(datetime.timedelta(hours=8))).date().isoformat()
    daily[day] += 1
    if scope in previous:
        old_at, old_model, old, old_picks = previous[scope]
        intervals.append((created - old_at) / 3600000)
        changed = [k for k in current if old[k] != current[k]]
        changes.update(changed)
        if model != old_model:
            changes['模型切换'] += 1
        elif not changed:
            unchanged += 1
        if picks != old_picks:
            changed_picks += 1
    previous[scope] = (created, model, current, picks)

report = {
    '成功推荐评估次数': len(rows),
    '模型分布': dict(models),
    '每日评估次数（北京时间）': dict(sorted(daily.items())),
    '独立推荐组数': len(scope_runs),
    '重复评估次数': len(intervals),
    '重复评估间隔小时（中位数）': round(statistics.median(intervals), 2) if intervals else None,
    '输入业务字段变化次数（排除asOf时间戳）': dict(changes),
    '相同模型且业务字段未变化的重复评估': unchanged,
    '推荐比赛名单变化次数': changed_picks,
    '评估最频繁的组': scope_runs.most_common(10),
}
print(json.dumps(report, ensure_ascii=False, indent=2))
