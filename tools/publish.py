#!/usr/bin/env python3
"""radwatch publisher: runs next to the counter's reader.

Every minute it reads the reader's /json (latest value only) into a small
SQLite history; every PUSH_EVERY seconds it builds the five JSON files of the
data format (see README.md) and force-pushes them to the repo's `data` branch
as one orphan commit. Python 3 standard library plus the git command.

  publish.py                      run forever (systemd unit)
  publish.py --once --no-push --out DIR   build the files once, no git

Config by environment (systemd EnvironmentFile):
  RADWATCH_SOURCE   reader URL           default http://127.0.0.1:9111/json
  RADWATCH_DB       history database     default /var/lib/radwatch/readings.db
  RADWATCH_WORK     work tree (tmpfs)    default /run/radwatch/site
  RADWATCH_REMOTE   git@github.com:OWNER/REPO.git
  RADWATCH_KEY      deploy key           default /etc/radwatch/deploy_key
  RADWATCH_HOSTS    pinned known_hosts   default /etc/radwatch/known_hosts
  RADWATCH_FACTOR   µSv/h per CPM        default 0.006502 (the counter's own GETCFG calibration, 153.8 CPM per µSv/h)
  RADWATCH_PUSH_EVERY seconds            default 300

Nothing about the place goes into the files: no names, hosts or addresses.
"""
import argparse, json, os, shutil, sqlite3, statistics, subprocess, sys, time, urllib.request

E = os.environ.get
SOURCE = E('RADWATCH_SOURCE', 'http://127.0.0.1:9111/json')
DB = E('RADWATCH_DB', '/var/lib/radwatch/readings.db')
WORK = E('RADWATCH_WORK', '/run/radwatch/site')
REMOTE = E('RADWATCH_REMOTE', '')
KEY = E('RADWATCH_KEY', '/etc/radwatch/deploy_key')
HOSTS = E('RADWATCH_HOSTS', '/etc/radwatch/known_hosts')
FACTOR = float(E('RADWATCH_FACTOR', '0.006502'))
PUSH_EVERY = int(E('RADWATCH_PUSH_EVERY', '300'))
SAMPLE_EVERY = 60
STALE_S = 15 * 60
ALERT_MIN_CPM = 45      # same rule as the Prometheus alert: > 3x the 7-day median and > 45 CPM
AUTHOR = 'geiger-bot <fsaritome@users.noreply.github.com>'


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def db_open(path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    c = sqlite3.connect(path)
    c.execute('CREATE TABLE IF NOT EXISTS r (ts INTEGER PRIMARY KEY, cpm INTEGER, cps INTEGER)')
    c.execute('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)')
    return c


def sample(c):
    """Reads the reader once; stores one row per minute (the minute's latest)."""
    with urllib.request.urlopen(SOURCE, timeout=10) as f:
        j = json.load(f)
    if not j.get('ok') or j.get('cpm') is None:
        log('reader not ok:', {k: j.get(k) for k in ('ok', 'errors')})
        return
    ts = int(j['ts']) // 60 * 60
    c.execute('INSERT OR REPLACE INTO r VALUES (?,?,?)', (ts, int(j['cpm']), j.get('cps')))
    c.execute('INSERT OR REPLACE INTO kv VALUES (?,?)', ('version', str(j.get('version') or '')))
    if j.get('volt') is not None:
        c.execute('INSERT OR REPLACE INTO kv VALUES (?,?)', ('volt', str(j['volt'])))
    c.commit()


def series(c, start, step, n, agg):
    """Buckets [start, start+n*step) of the minute rows; agg(list) -> value, None for empty."""
    out = [[] for _ in range(n)]
    for ts, cpm in c.execute('SELECT ts, cpm FROM r WHERE ts >= ? AND ts < ?', (start, start + n * step)):
        out[(ts - start) // step].append(cpm)
    return [agg(v) if v else None for v in out]


def build(c, now=None):
    """Returns {filename: object} in the README's data format."""
    now = (now or int(time.time())) // 60 * 60
    last = c.execute('SELECT ts, cpm, cps FROM r ORDER BY ts DESC LIMIT 1').fetchone()
    first = c.execute('SELECT MIN(ts) FROM r').fetchone()[0]
    if not last:
        return {}
    kv = dict(c.execute('SELECT k, v FROM kv'))

    d0 = now - 1439 * 60
    day = series(c, d0, 60, 1440, lambda v: v[-1])

    m0 = now // 900 * 900 - (30 * 96 - 1) * 900
    mean = series(c, m0, 900, 30 * 96, lambda v: round(sum(v) / len(v), 2))
    mx = series(c, m0, 900, 30 * 96, max)

    y0 = first // 86400 * 86400
    ny = (now // 86400 * 86400 - y0) // 86400 + 1
    ydata = series(c, y0, 86400, ny, lambda v: (round(sum(v) / len(v), 2), min(v), max(v)))
    ym = [t and t[0] for t in ydata]; yn = [t and t[1] for t in ydata]; yx = [t and t[2] for t in ydata]

    week = [r[0] for r in c.execute('SELECT cpm FROM r WHERE ts >= ?', (now - 7 * 86400,))]
    base = round(statistics.median(week), 1) if week else None
    alert = max(ALERT_MIN_CPM, round(3 * base)) if base else ALERT_MIN_CPM

    ts, cpm, dcps = last
    status = 'stale' if now - ts > STALE_S else ('alert' if cpm > alert else 'ok')
    ver = kv.get('version', '')
    model, fw = (ver[:7], ver[7:]) if ver.startswith('GMC-') else (ver or 'GMC', '')
    day_vals = [v for v in day if v is not None]
    extra = {'now_cps': dcps, 'cpm_max_24h': max(day_vals) if day_vals else None,
             'cpm_min_24h': min(day_vals) if day_vals else None}
    if 'volt' in kv:
        extra['battery_v'] = float(kv['volt'])
    return {
        'latest.json': {'ts': ts, 'cpm': cpm, 'cps': round(cpm / 60, 2), 'usvh': round(cpm * FACTOR, 4),
                        'factor': FACTOR, 'device': {'model': model, 'fw': fw}, 'extra': extra, 'status': status},
        'day.json': {'step': 60, 'start': d0, 'cpm': day},
        'month.json': {'step': 900, 'start': m0, 'mean': mean, 'max': mx},
        'year.json': {'step': 86400, 'start': y0, 'mean': ym, 'min': yn, 'max': yx},
        'meta.json': {'baseline_cpm': base, 'baseline_days': min(7, max(1, (now - first) // 86400)),
                      'alert_cpm': alert, 'updated': now, 'interval_s': SAMPLE_EVERY},
    }


def write(files, out):
    os.makedirs(out, exist_ok=True)
    for name, obj in files.items():
        with open(os.path.join(out, name), 'w') as f:
            json.dump(obj, f, separators=(',', ':'))


def push(files):
    """One orphan commit on `data`, force-pushed: no history, no Pages rebuild."""
    if not REMOTE:
        raise SystemExit('RADWATCH_REMOTE is not set')
    shutil.rmtree(WORK, ignore_errors=True)
    write(files, WORK)
    name, mail = AUTHOR[:-1].split(' <')
    env = dict(os.environ, GIT_AUTHOR_NAME=name, GIT_AUTHOR_EMAIL=mail, GIT_COMMITTER_NAME=name,
               GIT_COMMITTER_EMAIL=mail, GIT_SSH_COMMAND=f'ssh -i {KEY} -o IdentitiesOnly=yes '
               f'-o StrictHostKeyChecking=yes -o UserKnownHostsFile={HOSTS} -o ConnectTimeout=20')
    for cmd in (['init', '-q', '-b', 'data'], ['add', '-A'], ['commit', '-q', '-m', 'data'],
                ['push', '-q', '--force', REMOTE, 'data']):
        subprocess.run(['git', '-C', WORK, *cmd], env=env, check=True, timeout=120)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--once', action='store_true', help='build (and push) once, no sampling')
    ap.add_argument('--no-push', action='store_true')
    ap.add_argument('--out', help='also write the files to this folder')
    a = ap.parse_args()
    c = db_open(DB)
    if a.once:
        files = build(c)
        if a.out:
            write(files, a.out)
        if not a.no_push:
            push(files)
        return
    next_push = 0
    while True:
        t = time.time()
        try:
            sample(c)
        except Exception as e:  # reader down: the page shows "stale" after 15 min
            log('sample failed:', e)
        if t >= next_push:
            try:
                files = build(c)
                if files and not a.no_push:
                    push(files)
                    log('pushed', files['latest.json']['cpm'], 'cpm')
                next_push = t + PUSH_EVERY
            except Exception as e:  # GitHub down: retry in a minute, the history keeps filling
                log('push failed:', e)
        time.sleep(max(1, SAMPLE_EVERY - (time.time() - t)))


if __name__ == '__main__':
    sys.exit(main())
