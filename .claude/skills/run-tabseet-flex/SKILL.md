---
name: run-tabseet-flex
description: Run, start, drive, screenshot or smoke-test Tabseet Flex (local media library + video player, Express + React) with a generated sample video library. Use when asked to run flex, play a video, test the player/shortcuts, browse/consolidated/duplicates views, or verify a UI or server change.
---

# Run tabseet-flex

Express server (ffmpeg thumbnails, ranged streaming) + Vite/React UI, shipped as one Docker
image. Agents use `driver.sh`: it runs the real image on the **current** Docker context on
`:4401`, with a generated sample library under `.claude/skills/run-tabseet-flex/.run/` — it never
reads `mounts.txt`, never starts the `tabseet-flex` Colima profile, and never touches the real
`data/` / `cache/`. UI is driven with `browse.mjs` (puppeteer-core + system Chrome). Paths are
relative to `tabseet-flex/`.

## Prerequisites (one time)

- Docker running (no host ffmpeg needed — it runs inside the image), Node,
  `/Applications/Google Chrome.app`. `web/node_modules` present (`npm --prefix web install`).
- `npm i --prefix .claude/skills/run-tabseet-flex`

## Run (agent path)

```bash
D=.claude/skills/run-tabseet-flex/driver.sh
$D up       # first run ~1 min (image build + 4 ffmpeg test videos); later ~3s
$D smoke    # roots, library, video meta, thumb (jpeg), Range stream (206), duplicates
$D logs
$D down     # rm -rf .claude/skills/run-tabseet-flex/.run to reset library/progress/cache
```

Sample library: root `SampleDrive/Movies` (`Test Pattern` 20s, `Color Bars` 12s) and
`SampleDrive/Shows` (`Episode 01/02` in `Season 1/`, plus a second `Color Bars` → one duplicate group).

Drive the UI (screenshots → `.claude/skills/run-tabseet-flex/shots/`):

```bash
B="node .claude/skills/run-tabseet-flex/browse.mjs"
V="eval:(()=>{const v=document.querySelector('video');return {t:+v.currentTime.toFixed(2),paused:v.paused}})()"
$B goto:http://localhost:4401/ wait:800 clicktext:Movies wait:1000 'clicktext:Test Pattern' wait:1500 \
   key:k wait:2500 "$V" key:ArrowRight wait:300 "$V" key:k ss:playing
$B goto:http://localhost:4401/ wait:1000 clicktext:Consolidated wait:1000 ss:consolidated
```

Steps include `key:<Key>` (puppeteer key names) for the player's shortcut layer — list in
`web/src/components/Player.jsx`. Full step list in the header of `browse.mjs`.

**UI change loop:** `web/dist` is bind-mounted into the container, so
`npm --prefix web run build` + reload is enough. **Server change:** `$D up` (rebuilds image).

## Run (human path)

`cp mounts.txt.example mounts.txt` (edit), `./start.sh` → http://localhost:4400, `./stop.sh`.
On macOS this creates/starts a dedicated Colima VM (`--profile tabseet-flex`, 4 CPU/4 GB) and
mounts real drives — not used by agents.

## Gotchas

- `ArrowRight` seeks **+10s** (2.7 → 13.2 in the run above), not 5s.
- Opening the player logs `[requestfailed] …/stream net::ERR_ABORTED` — normal: the browser
  aborts the initial range request and reissues it. Not an error.
- The player opens as an overlay; `location.pathname` stays `/`.
- `/api/library` is the folder browser rooted at `MEDIA_BASE=/media/Volumes`; per-root video lists
  come from `/api/library/consolidated`.
- Everything served must live under `/media/Volumes` inside the container
  (`server/lib/paths.js`); that's why samples sit at `.run/media/Volumes/SampleDrive`.
- `Browserslist: caniuse-lite is 6 months old` during `up` is noise.
- No test suite in this repo.
