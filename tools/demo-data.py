"""Writes plausible demo data to demo/ in the format the publisher produces
(see README.md). Only for local previews; never published as real data."""
import json, math, os, random, time

random.seed(4)
out = os.path.join(os.path.dirname(__file__), '..', 'demo')
os.makedirs(out, exist_ok=True)
now = int(time.time()) // 60 * 60
F = 0.006502  # the GMC-800's calibration (GETCFG)
BASE = 14.0


def rate(t):
    r = BASE * (1 + 0.04 * math.sin(t / 86400 * 2 * math.pi))
    # a rain bump 30 h ago and 9 days ago
    for c, w, a in ((now - 30 * 3600, 3 * 3600, 0.6), (now - 9 * 86400, 4 * 3600, 0.4)):
        r *= 1 + a * math.exp(-((t - c) / w) ** 2)
    return r


def poisson(lam):
    L, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= random.random()
        if p <= L:
            return k
        k += 1


def dump(name, obj):
    with open(os.path.join(out, name), 'w') as f:
        json.dump(obj, f, separators=(',', ':'))


start = now - 1439 * 60
day = [poisson(rate(start + i * 60)) for i in range(1440)]
day[700:706] = [None] * 6  # a short gap
dump('day.json', {'step': 60, 'start': start, 'cpm': day})

ms = now - (30 * 96 - 1) * 900
mean, mx = [], []
for i in range(30 * 96):
    v = [poisson(rate(ms + i * 900 + j * 60)) for j in range(15)]
    mean.append(round(sum(v) / 15, 2)); mx.append(max(v))
dump('month.json', {'step': 900, 'start': ms, 'mean': mean, 'max': mx})

ys = now // 86400 * 86400 - 40 * 86400
ym, yn, yx = [], [], []
for d in range(41):
    v = [poisson(rate(ys + d * 86400 + h * 3600)) for h in range(24)]
    ym.append(round(sum(v) / 24, 2)); yn.append(min(v) - 2); yx.append(max(v) + 6)
dump('year.json', {'step': 86400, 'start': ys, 'mean': ym, 'min': yn, 'max': yx})

cpm = day[-1]
dump('latest.json', {'ts': now, 'cpm': cpm, 'cps': round(cpm / 60, 2), 'usvh': round(cpm * F, 4), 'factor': F,
                     'device': {'model': 'GMC-800', 'fw': 'Re1.09'},
                     'extra': {'now_cps': round(cpm / 60), 'cpm_max_24h': max(v for v in day if v is not None), 'cpm_min_24h': min(v for v in day if v is not None)},
                     'status': 'ok'})
dump('meta.json', {'baseline_cpm': BASE, 'baseline_days': 7, 'alert_cpm': 40, 'updated': now, 'interval_s': 60})
print('demo data written to', os.path.abspath(out))
