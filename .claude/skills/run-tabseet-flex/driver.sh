#!/usr/bin/env bash
# Agent driver for tabseet-flex. Runs the real Docker image (ffmpeg inside) on the CURRENT
# docker context with a generated sample library - never touches mounts.txt, the
# tabseet-flex Colima profile, or the real data/ and cache/ folders.
#   driver.sh up      build image + web/dist, generate sample videos (first time), run on :4401,
#                     register library roots. web/dist is bind-mounted: after a UI edit just
#                     `npm --prefix web run build` and reload. Server edits need `up` again.
#   driver.sh smoke   curl the API: roots, library, consolidated, video meta, thumb, ranged stream
#   driver.sh logs    container logs
#   driver.sh down    remove container (sample media/data kept in .run/ ; rm -rf it to reset)
set -euo pipefail
cd "$(dirname "$0")/../../.."   # unit root (tabseet-flex/)
IMG=tabseet-flex-skill; C=tabseet-flex-skill; PORT=${PORT:-4401}; BASE=http://localhost:$PORT
RUN=$PWD/.claude/skills/run-tabseet-flex/.run
MEDIA=$RUN/media/Volumes/SampleDrive

case "${1:-}" in
up)
  docker build -q -t $IMG . >/dev/null
  npm --prefix web run build --silent >/dev/null
  if [ ! -d "$MEDIA" ]; then
    mkdir -p "$MEDIA/Movies" "$MEDIA/Shows/Season 1" "$RUN/data" "$RUN/cache"
    gen() { docker run --rm -v "$RUN/media:/media" --entrypoint ffmpeg $IMG -loglevel error -y \
      -f lavfi -i "$1" -f lavfi -i "sine=frequency=$2:duration=$3" -t "$3" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "/media/Volumes/SampleDrive/$4"; }
    gen "testsrc2=size=1280x720:rate=30" 440 20 "Movies/Test Pattern.mp4"
    gen "smptebars=size=1280x720:rate=30" 660 12 "Movies/Color Bars.mp4"
    gen "mandelbrot=size=640x360:rate=25" 330 15 "Shows/Season 1/Episode 01.mp4"
    gen "life=size=640x360:rate=25:mold=10" 550 10 "Shows/Season 1/Episode 02.mp4"
    cp "$MEDIA/Movies/Color Bars.mp4" "$MEDIA/Shows/Color Bars.mp4"   # duplicate for /api/duplicates
  fi
  docker rm -f $C >/dev/null 2>&1 || true
  docker run -d --name $C -p 127.0.0.1:$PORT:4400 \
    -v "$RUN/media:/media:rw" -v "$RUN/data:/app/data" -v "$RUN/cache:/app/cache" \
    -v "$PWD/web/dist:/app/web/dist:ro" $IMG >/dev/null
  until curl -sf $BASE/api/directories >/dev/null; do sleep 1; done
  for d in Movies Shows; do
    curl -s -X POST -H 'Content-Type: application/json' -d "{\"path\":\"/media/Volumes/SampleDrive/$d\"}" $BASE/api/directories >/dev/null
  done
  echo "up: $BASE" ;;
smoke)
  echo "-- roots";        curl -s $BASE/api/directories; echo
  echo "-- library";      curl -s $BASE/api/library | head -c 400; echo
  ID=$(curl -s $BASE/api/library/consolidated | python3 -c 'import sys,json;d=json.load(sys.stdin);v=d if isinstance(d,list) else d.get("videos",d.get("items",[]));print(v[0]["id"])')
  echo "-- video $ID";    curl -s $BASE/api/video/$ID | head -c 300; echo
  echo "-- thumb";        curl -s -o /dev/null -w '%{http_code} %{content_type} %{size_download}B\n' $BASE/api/video/$ID/thumb
  echo "-- range stream"; curl -s -o /dev/null -w '%{http_code} %{size_download}B\n' -H 'Range: bytes=0-1023' $BASE/api/video/$ID/stream
  echo "-- duplicates";   curl -s $BASE/api/duplicates | head -c 300; echo ;;
logs) docker logs --tail "${2:-60}" $C ;;
down) docker rm -f $C >/dev/null 2>&1 || true; echo down ;;
*) sed -n 2,9p "$0"; exit 1 ;;
esac
