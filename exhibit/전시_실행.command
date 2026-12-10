#!/bin/zsh
# 더블클릭: 전시 서버를 켜고 모니터 화면을 Chrome 전체화면(키오스크)으로 연다.
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then print 'Node.js가 없습니다.'; read -r '?Return'; exit 1; fi
IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
print "모니터: http://localhost:8800/stage/"
print "iPad 렌즈 주소: http://${IP}:8800/lens/   (iPad 앱 「렌즈」에서 두 손가락 세 번 탭 → 주소 입력)"
# 이미 떠 있으면 재사용
if ! lsof -iTCP:8800 -sTCP:LISTEN >/dev/null 2>&1; then
  node server.mjs --port 8800 &
  SERVER_PID=$!
  sleep 1
fi
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [ -x "$CHROME" ]; then
  "$CHROME" --kiosk --autoplay-policy=no-user-gesture-required --user-data-dir="$HOME/Library/Application Support/DoNotTouchKiosk" --no-first-run "http://localhost:8800/stage/" >/dev/null 2>&1 &
else
  open "http://localhost:8800/stage/"
fi
print "종료하려면 이 창에서 Control-C"
wait
