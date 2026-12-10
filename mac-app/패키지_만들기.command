#!/bin/zsh
# 더블클릭: 「만지지 마시오 전시」 앱을 Release(유니버설: Apple 실리콘 + Intel)로 빌드하고
#           dist/만지지마시오/ (앱 + public 사본 + 사용법.txt)와 dist/만지지마시오.zip 을 만든다.
# 필요: Xcode, xcodegen(brew install xcodegen). 다른 Mac에서는 이 스크립트가 필요 없다(만들어진 폴더만 옮김).
# 앱 안(Contents/Resources/public)에도 콘텐츠를 넣으려면: EMBED_PUBLIC=YES ./패키지_만들기.command
set -e
set -o pipefail
cd "${0:A:h}" || exit 1
HERE=$PWD
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

APP_NAME="만지지 마시오 전시"
DIST_NAME="만지지마시오"
DIST_DIR="$HERE/dist/$DIST_NAME"
ZIP="$HERE/dist/$DIST_NAME.zip"
SRC_PUBLIC="$HERE/../exhibit/public"
EMBED_PUBLIC=${EMBED_PUBLIC:-NO}
LOG="$HERE/build/package_build.log"

fail() {
  print -u2 "\n[실패] $1"
  [[ -t 0 ]] && read -r '?Return 키를 누르면 닫힙니다'
  exit 1
}

[[ -d "$SRC_PUBLIC" ]] || fail "콘텐츠 폴더가 없습니다: $SRC_PUBLIC"
command -v xcodebuild >/dev/null || fail "Xcode가 필요합니다."
mkdir -p "$HERE/build" "$HERE/dist"

if command -v xcodegen >/dev/null; then
  xcodegen generate --quiet || fail "xcodegen generate 실패"
elif [[ ! -d "$HERE/ExhibitMac.xcodeproj" ]]; then
  fail "xcodegen이 필요합니다 (brew install xcodegen)."
fi

print "1/4 빌드 중 (Release, arm64 + x86_64) … 몇 분 걸릴 수 있습니다"
if ! xcodebuild -project ExhibitMac.xcodeproj -scheme ExhibitMac -configuration Release \
      -derivedDataPath "$HERE/build" ARCHS="arm64 x86_64" ONLY_ACTIVE_ARCH=NO EMBED_PUBLIC="$EMBED_PUBLIC" \
      clean build > "$LOG" 2>&1; then
  grep -E "error:|BUILD FAILED" "$LOG" | tail -20
  fail "빌드 실패 — 자세한 기록: $LOG"
fi
BUILT="$HERE/build/Build/Products/Release/ExhibitMac.app"
[[ -d "$BUILT" ]] || fail "빌드 결과가 없습니다: $BUILT"
ARCHS_FOUND=$(lipo -archs "$BUILT/Contents/MacOS/ExhibitMac")
print "   아키텍처: $ARCHS_FOUND"
[[ "$ARCHS_FOUND" == *x86_64* && "$ARCHS_FOUND" == *arm64* ]] || print "   [주의] 유니버설이 아닙니다 — Intel 맥에서는 열리지 않을 수 있습니다."

print "2/4 배포 폴더 만들기: $DIST_DIR"
rm -rf "$DIST_DIR"
mkdir -p "$DIST_DIR"
ditto "$BUILT" "$DIST_DIR/$APP_NAME.app"
codesign --verify --deep --strict "$DIST_DIR/$APP_NAME.app" || fail "서명 확인 실패"

print "3/4 콘텐츠 복사 (../exhibit/public → public)"
rsync -a --delete --exclude '.DS_Store' "$SRC_PUBLIC/" "$DIST_DIR/public/"
cp "$HERE/Package/사용법.txt" "$DIST_DIR/사용법.txt"

print "4/4 zip 만들기"
rm -f "$ZIP"
( cd "$HERE/dist" && ditto -c -k --sequesterRsrc --keepParent "$DIST_NAME" "$DIST_NAME.zip" )

print "\n완료"
print "  폴더: $DIST_DIR  ($(du -sh "$DIST_DIR" | cut -f1))"
print "  zip : $ZIP  ($(du -sh "$ZIP" | cut -f1))"
print "  다른 Mac에는 zip(또는 폴더)을 옮긴 뒤 사용법.txt를 따라 여세요."
[[ -t 1 ]] && open -R "$ZIP"
exit 0
