# radwatch

Live background radiation from a hobby Geiger counter (GQ GMC-800), as a
static page on GitHub Pages. No server, no inbound port: a small computer
next to the counter pushes the numbers to this repo's `data` branch, and the
page reads them from there.

## How it fits together

- `main` branch: the page (`index.html`, `style.css`, `app.js`, `config.js`).
  GitHub Pages serves it.
- `data` branch: JSON only. It is force-pushed as one orphan commit every few
  minutes, so the history doesn't grow and Pages doesn't rebuild. The page
  fetches `https://raw.githubusercontent.com/<owner>/<repo>/data/<file>`.
- `demo/` plus `tools/demo-data.py`: made-up data for local previews
  (`python -m http.server` in this folder, then open http://127.0.0.1:8000/).

## Data format (branch `data`)

Times are UTC epoch seconds, and gaps are `null`.

| file | content |
|---|---|
| `latest.json` | `{"ts","cpm","cps","usvh","factor","device":{"model","fw"},"extra":{...},"status":"ok\|stale\|alert"}` |
| `day.json` | `{"step":60,"start","cpm":[1440]}`: the last 24 h, per minute |
| `month.json` | `{"step":900,"start","mean":[...],"max":[...]}`: the last 30 days, per 15 min |
| `year.json` | `{"step":86400,"start","mean":[...],"min":[...],"max":[...]}`: daily since the start |
| `meta.json` | `{"baseline_cpm","baseline_days","alert_cpm","updated","interval_s"}` |

Each key in `extra` is any further value the counter reports, in snake_case,
with a unit suffix the page understands: `_v`, `_c`, `_pct`, `_s`, `_cpm`,
`_cps`, `_usvh`. The page lists every key it finds under "device".

## Rules for anything pushed here

This repo is public. No location, no hostnames, no network addresses, no
names. The commit author is `fsaritome <fsaritome@users.noreply.github.com>`.
The data commits are by `geiger-bot` with the same noreply address.
