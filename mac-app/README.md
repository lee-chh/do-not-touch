# ExhibitMac — 「만지지 마시오」 전시 맥 앱 (개발자용)

다른 MacBook에서 **더블클릭 한 번**으로 전시를 돌리기 위한 앱. Node·Safari·Chrome·터미널 없이
앱 하나가 `exhibit/server.mjs`의 역할(정적 파일 + WebSocket 중계 + Bonjour)과 모니터 화면(stage)을 함께 맡는다.
iPad는 그대로 렌즈 앱(`../ipad-lens`)이 `http://<mac>:<port>/lens/?device=ipad`를 연다.

운영자용 설명은 `Package/사용법.txt`(배포 폴더에 `사용법.txt`로 들어감).

## 구조

```
mac-app/
  project.yml              XcodeGen 설정 (macOS 13+, Swift 5 모드, ad-hoc 서명, Release는 arm64+x86_64)
  Shared/                  앱과 CLI가 같이 쓰는 서버 (Apple 프레임워크만: Network, CryptoKit, Foundation)
    ExhibitServer.swift    NWListener, 포트 고르기(8800→8810), Bonjour(_dnt-exhibit._tcp, TXT port=, path=/lens/)
    HTTPConnection.swift   연결 하나: HTTP/1.1 정적 파일(keep-alive·파이프라인·Range·304) 또는 /ws 업그레이드
    WebSocket.swift        RFC 6455: 인사(SHA-1+base64), 프레임 해석(마스킹 해제, 7/16/64비트 길이), 조각 이어 붙이기, ping/pong/close
    Hub.swift              공유 상태 기계 (server.mjs의 state / primaryStage / clients 그대로)
    JSValue.swift          JS의 JSON.parse/stringify와 같은 결과를 내는 JSON 값(키 순서·숫자 표기 동일)
    MIME.swift, NetInfo.swift
  App/                     「만지지 마시오 전시」 앱 (AppKit + WKWebView)
    AppDelegate.swift      서버 시작 → 창 하나 → 전체 화면, 메뉴, 화면 꺼짐 방지(IOPMAssertion), App Nap 끔
    StageWebView.swift     WKWebView 설정(자동 재생 허용, 오른쪽 클릭 메뉴 제거, 웹 콘솔 오류 → 앱 기록)
    ContentLocator.swift   public 폴더 찾기 (앱 옆 → ~/Documents/만지지마시오/public → 앱 안 사본), App Translocation 대응
    Resources/AppIcon.icns public/promo/icon.png로 만든 아이콘
  CLI/main.swift           ExhibitServer 명령줄 도구 (창 없이 서버만 — 시험용)
  Package/사용법.txt        배포 폴더에 들어가는 한국어 사용법
  패키지_만들기.command      Release 유니버설 빌드 → dist/만지지마시오/ (앱 + public + 사용법.txt) → zip
```

앱 흐름: `ContentLocator`로 public 폴더 결정 → `ExhibitServer.start` (포트·Bonjour) → 준비되면
`NSWindow` 하나에 `WKWebView`로 `http://127.0.0.1:<port>/stage/` → 0.2초 뒤 전체 화면(`--windowed`면 생략).

- 창은 언제나 하나: `window.open`/`target=_blank`는 `createWebViewWith`에서 nil, 바깥 주소·새 창 이동은 취소,
  창 탭 끔, 같은 번들 ID가 이미 떠 있으면 그 앱을 앞으로 보내고 새 실행은 종료.
- 웹 콘텐츠 프로세스가 죽으면 자동으로 다시 불러오고, 첫 불러오기 실패는 3초마다 다시 시도.
- 기록: 표준 출력 + `os.Logger`(subsystem `kr.bongani.ExhibitMac`). 웹의 `console.error`·예외·리소스 실패도 `[웹]`으로 남는다.
  콘솔 앱에서 `kr.bongani.ExhibitMac`로 검색. 불러온 뒤 `AudioContext`가 클릭 없이 `running`이 되는지도 기록한다.
- 실행 인자(개발용): `--windowed`(전체 화면 안 함) `--port N` `--root <public 경로>` `--no-bonjour`
  예: `open -n ExhibitMac.app --args --windowed --port 8822 --root ../exhibit/public`
- 메뉴: 앱 메뉴(관하여 · iPad 연결 주소 보기… ⌘I · 콘텐츠 폴더 열기 ⇧⌘O · 가리기 ⌘H · 종료 ⌘Q),
  보기(다시 불러오기 ⌘R · 전체 화면 ⌃⌘F · 다른 화면으로 옮기기). 첫 창은 외부 모니터(가장 큰 것)가 있으면 그쪽에 뜬다.

## 빌드

```sh
cd ExhibitMac
xcodegen generate                                   # project.yml → ExhibitMac.xcodeproj
xcodebuild -scheme ExhibitServer -configuration Debug -derivedDataPath build build   # CLI
xcodebuild -scheme ExhibitMac    -configuration Debug -derivedDataPath build build   # 앱(현재 아키텍처)
./패키지_만들기.command                               # Release 유니버설 + dist 폴더 + zip
```

- 결과: `build/Build/Products/<구성>/ExhibitMac.app`, `.../ExhibitServer`.
  번들·실행 파일 이름은 ASCII(`ExhibitMac`)다. 한글 실행 파일 이름은 codesign이 주 실행 파일로 알아보지 못해
  서명이 실패했다. 화면에 보이는 이름은 `CFBundleName/CFBundleDisplayName` = 「만지지 마시오 전시」이고,
  배포 폴더에서는 패키지 스크립트가 `만지지 마시오 전시.app`으로 이름을 바꾼다(서명은 그대로 유효).
- 서명: ad-hoc(`CODE_SIGN_IDENTITY "-"`), 샌드박스·Hardened Runtime 없음, 공증 없음 → 다른 Mac에서 처음 열 때
  Gatekeeper 확인이 필요하다(사용법.txt 1번).
- 앱 안에도 콘텐츠를 넣으려면 `EMBED_PUBLIC=YES ./패키지_만들기.command` (빌드 단계 스크립트가
  `../exhibit/public`을 `Contents/Resources/public`으로 rsync). 기본은 넣지 않는다(앱 옆 public을 쓰므로 zip이 두 배가 됨).
  앱 안 사본을 고치면 서명이 깨지므로, 고칠 콘텐츠는 앱 옆 public에 둔다.

## 시험 (CLI)

```sh
build/Build/Products/Debug/ExhibitServer --port 8821 --root ../exhibit/public [--no-bonjour] [--verbose]
```

시험에 쓴 확인 항목: `/stage/` 200 HTML · `/scenes/crown.js` `text/javascript` · `crown.glb` SHA-256 일치 ·
Range 206/416 · `/api/info` · 경로 탈출 403 · keep-alive/파이프라인/304 · 포트가 차 있으면 다음 포트 ·
WebSocket 두 클라이언트(hello/view/event/ping/끊김) 메시지를 `node server.mjs`와 **바이트 단위로 비교해 같음** ·
조각난 프레임 사이 ping, 64비트 길이, 마스크 없는 프레임 1002, close 에코 · `dns-sd -B _dnt-exhibit._tcp` ·
헤드리스 Chrome으로 `/stage/?silent=1`, `/lens/?room=crown&debug=1` 오류 없음.

## server.mjs와 같은 점 / 다른 점

같음 (그대로 옮김)
- 정적 파일: 같은 MIME 표(ES 모듈 `text/javascript; charset=utf-8`), `/` → `/stage/`, `…/` → `…/index.html`,
  `decodeURIComponent` 후 루트 밖이면 403, 없는 파일은 404 `text/plain` 본문 `not found: <경로>`,
  `Cache-Control: no-cache`, `Access-Control-Allow-Origin: *`.
- `/api/info`: `{ips, host, port, lens, lensLocal}` 같은 키·순서·값(IPv4, 루프백·169.254 제외, `gethostname()`), `Cache-Control: no-store`.
- `/ws`: ws 라이브러리와 같은 업그레이드 검사(GET, `Upgrade: websocket`, 키 형식, 버전 13/8, 경로 `/ws`), 압축 없음, 최대 100MB.
- 상태 기계: `hello`(role, welcome→state), `view`(user면 주 화면, 주 화면이 아닌 창의 자동 알림 무시, 값 검사 규칙 동일),
  `event`(보낸 쪽 포함 전원, `from`, `ts`), `ping`→`pong`, 끊기면 primary 해제·숫자 갱신·state. id는 `c1, c2, …`.
  JSON 출력은 JS `JSON.stringify`와 키 순서·숫자 표기(예: `1e-7`, `123456789012345680000`)까지 같다.
- Bonjour: 이름 「만지지 마시오」, `_dnt-exhibit._tcp`, TXT `port=<포트>` `path=/lens/` (server.mjs의 `dns-sd -R`과 같음). `--no-bonjour`.

더하거나 고친 것 (클라이언트 동작에 영향 없음)
- 큰 파일은 512KB씩 읽어 보내고(메모리 일정), 단일 `Range`(206/416), `ETag`/`Last-Modified` + `If-None-Match`→304,
  `HEAD`, keep-alive(30초 유휴 시 닫음)·파이프라인, HTTP/1.0·`Connection: close` 처리.
- 폴더 주소에 `/`가 빠지면 301로 `/`를 붙인다(server.mjs는 404). 잘못된 `%` 인코딩은 400(server.mjs는 예외로 프로세스가 죽음).
  `startsWith(PUBLIC)` 접두어 버그(`public-x` 같은 형제 폴더) 없이 경로 성분 단위로 검사.
- MIME 표에 wasm·mp4·woff2 등 몇 가지를 덧붙임(server.mjs는 octet-stream).
- 포트가 차 있으면 8801…8810으로 넘어간다(BSD `bind`로 먼저 확인해 다른 서버와 포트를 나눠 쓰지 않음).
  Bonjour 등록이 막히면(로컬 네트워크 권한 등) Bonjour 없이 같은 포트로 연다.
- TCP keepalive(10초+5초×3)로 사라진 iPad 연결을 30초 안에 정리 → 렌즈 수가 남아 있지 않다.
- 연결 기록 `[+] c1 stage 127.0.0.1` / `[-] c1 stage`는 server.mjs와 같은 형식.

## 콘텐츠 폴더 찾기

1. `.app` 옆 `public` (내려받은 앱이 App Translocation으로 임시 위치에서 실행되면 `SecTranslocateCreateOriginalPathForURL`로 원래 위치를 찾음)
2. `~/Documents/만지지마시오/public`
3. `Contents/Resources/public` (EMBED_PUBLIC=YES로 넣은 경우)

`stage/index.html`을 실제로 열 수 있어야 맞는 폴더로 본다. 데스크탑·문서·다운로드에 두면 macOS가 폴더 접근을 묻는다.
지금 쓰는 폴더는 「iPad 연결 주소 보기」 창에 나온다.
