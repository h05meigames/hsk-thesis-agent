#!/bin/bash
# Rekam video demo Thesis: Xvfb + Chromium + ffmpeg x11grab + driver CDP.
# Usage: TX_HASH=0x<hash trade pertama> bash video/record-demo.sh
# Output: video/thesis-demo.mp4 (2-3 menit, 1280x800, 30fps)
# Prasyarat: Xvfb :99 jalan, UI server jalan (node ui/server.js), agen loop jalan.
set -e
cd "$(dirname "$0")/.."
CHROME=~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome
export DISPLAY=:99

# Pastikan Xvfb jalan
pgrep -f "Xvfb :99" >/dev/null || (Xvfb :99 -screen 0 1280x800x24 > video/xvfb.log 2>&1 & sleep 2)
# Pastikan Chromium jalan di :99 dengan remote debugging
if ! curl -s -m 3 http://localhost:9223/json/version >/dev/null; then
  "$CHROME" --no-sandbox --disable-gpu --disable-features=Translate \
    --window-size=1280,800 --remote-debugging-port=9223 --app=http://localhost:8080 \
    > video/chrome-demo.log 2>&1 &
  sleep 5
fi

ffmpeg -y -v error -f x11grab -video_size 1280x800 -i :99 -r 30 \
  -c:v libx264 -pix_fmt yuv420p video/thesis-demo-raw.mp4 &
FFPID=$!
sleep 2
TX_HASH="$TX_HASH" node video/cdp-drive.js
kill -INT $FFPID
wait $FFPID || true

# Title card 4 detik + rekaman + end card 4 detik -> thesis-demo.mp4
ffmpeg -y -v error -f lavfi -i color=c=0x0d1117:s=1280x800:d=4 \
  -vf "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='THESIS':fontcolor=#3fb950:fontsize=72:x=(w-text_w)/2:y=300,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='agen trading yang membaca berita sebelum trading':fontcolor=#e6edf3:fontsize=28:x=(w-text_w)/2:y=400" \
  -c:v libx264 -pix_fmt yuv420p -r 30 video/title.mp4
ffmpeg -y -v error -f lavfi -i color=c=0x0d1117:s=1280x800:d=4 \
  -vf "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='Thesis — github.com/h05meigames/hsk-thesis-agent':fontcolor=#e6edf3:fontsize=30:x=(w-text_w)/2:y=360,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='HSK Chain Horizon Hackathon — Track 1 AI Agent Trading':fontcolor=#8b949e:fontsize=24:x=(w-text_w)/2:y=420" \
  -c:v libx264 -pix_fmt yuv420p -r 30 video/endcard.mp4
ffmpeg -y -v error -i video/title.mp4 -i video/thesis-demo-raw.mp4 -i video/endcard.mp4 \
  -filter_complex "[0:v][1:v][2:v]concat=n=3:v=1:a=0[outv]" -map "[outv]" \
  -c:v libx264 -pix_fmt yuv420p -r 30 video/thesis-demo.mp4
ffprobe -v error -show_entries format=duration,size -of default=noprint_wrappers=1 video/thesis-demo.mp4
echo "SELESAI: video/thesis-demo.mp4"
