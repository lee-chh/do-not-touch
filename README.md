<div align="center">

<img src="docs/images/hero.jpg" width="100%" alt="모니터 갤러리: 어두운 전시실에 유물 9점이 둥글게 놓여 있다">

# 만지지 마시오 · Do Not Touch

**실제 유물 3D 스캔 9점을 모니터와 iPad로 만지는 인터랙티브 전시**

2026 ATC 《레시피 바꾸지 말 것 *》 출품작 · 서강대학교 X관 · 2026.11.26 – 11.29

[![Three.js](https://img.shields.io/badge/Three.js-r180-000000?logo=threedotjs&logoColor=white)](https://threejs.org)
[![Swift](https://img.shields.io/badge/Swift-macOS%20%7C%20iPadOS-F05138?logo=swift&logoColor=white)](https://developer.apple.com/swift/)
[![ARKit](https://img.shields.io/badge/ARKit-face%20%7C%20hand-0A84FF?logo=apple&logoColor=white)](https://developer.apple.com/augmented-reality/arkit/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Visits](https://img.shields.io/badge/%EA%B4%80%EB%9E%8C-107%ED%9A%8C-8C6A3F)](docs/exhibition-report.pdf)

[작품 소개](https://2026atc.com/works/3) · [홍보 영상](https://vimeo.com/1245834247) · [전시 결과 보고서](docs/exhibition-report.pdf) · [실행해 보기](#실행해-보기) · [English](#english)

</div>

---

> 박물관에는 오래된 감상의 레시피가 있습니다. 조용히, 한 걸음 떨어져, 유리 너머로 볼 것.
> 그리고 유물 앞에는 늘 같은 문장이 놓여 있습니다. **만지지 마시오.**
>
> 하지만 종은 울리라고, 향로는 피우라고, 해시계는 그림자를 읽으라고 만들어졌습니다.
> 「만지지 마시오」는 잠들어 있던 쓰임을 꺼내 다시 손끝 위에 올려 둡니다.

## 목차

- [영상](#영상)
- [9점의 유물](#9점의-유물)
- [어떻게 동작하나](#어떻게-동작하나)
- [전시 기록](#전시-기록)
- [저장소 구성](#저장소-구성)
- [실행해 보기](#실행해-보기)
- [기술](#기술)
- [출처와 이용 조건](#출처와-이용-조건)

## 영상

<p align="center">
  <a href="https://vimeo.com/1245834247"><img src="docs/images/promo-video.jpg" width="720" alt="홍보 영상 보기(Vimeo, 1분)"></a><br>
  <sub>그림을 누르면 Vimeo에서 홍보 영상(1분)이 열린다. 개막 전에 만들어 유물이 7점으로 나온다.</sub>
</p>

<p align="center">
  <img src="docs/images/exhibit-intro.gif" width="720" alt="전시장에서 입장 직후 틀었던 19초 영상"><br>
  <sub>전시장에서 관람객이 입장하면 튜토리얼 바로 앞에 나오던 영상(19초). 원본 파일 받기: <a href="exhibit/public/assets/promo_video/landscape.mp4?raw=true">가로판</a> · <a href="exhibit/public/assets/promo_video/portrait.mp4?raw=true">세로판</a></sub>
</p>

## 9점의 유물

<p align="center">
  <img src="docs/images/artifacts.jpg" width="640" alt="유물 9점: 왼쪽 위부터 앙부일구, 기마 인물형 토기, 성덕대왕신종, 청자 투각 향로, 연가7년명 금동여래입상, 천상열차분야지도 각석, 금동 반가사유상, 천마총 금관, 창경궁 자격루"><br>
  <sub>왼쪽 위부터 1–9번. 유물마다 그 유물에서 하면 안 되는 일이 금지 문구로 걸려 있다.</sub>
</p>

| # | 유물 | 금지 문구 | iPad에서 하는 일 |
|:-:|---|---|---|
| 1 | 앙부일구 (동제 일시계) | 플래시 비추지 마시오 | 빛을 옮겨 그림자 끝으로 시각을 맞힌다. 시각선·절기선은 실제 스캔 곡면 위에서 계산했다 |
| 2 | 기마 인물형 토기 | 기울이지 마시오 | iPad를 말 머리 쪽으로 기울여 잔에 따른다 |
| 3 | 성덕대왕신종 | 치지 마시오 | 당목을 당겼다 놓아 종을 친다 |
| 4 | 청자 투각 칠보무늬 향로 | 불지 마시오 | 입김을 불면 뚜껑의 투각 구멍에서 연기가 피어오른다 |
| 5 | 연가7년명 금동여래입상 | 돌리지 마시오 | 뒤로 돌리면 광배 뒷면의 명문 47자가 떠오른다 |
| 6 | 천상열차분야지도 각석 | 만지지 마시오 | 손가락으로 넓히면 돌에 새긴 별자리와 탁본 선이 빛난다 |
| 7 | 금동 반가사유상 | 만지지 마시오 | 문지른 자리에 손길의 흔적처럼 광이 난다 |
| 8 | 천마총 금관 | 쓰지 마시오 | 얼굴을 비추면 금관이 씌워지고, 고개를 흔들면 달개들이 부딪혀 소리를 낸다 |
| 9 | 창경궁 자격루 | 물 부어보지 마시오 | 물이 흘러 잣대가 뜨고, 구슬이 굴러 인형이 시각을 알리는 원리를 열어 본다 |

자격루의 시보 장치·인형, 반가사유상의 광택, 향로의 연기처럼 스캔에 없는 부분은 기록을 바탕으로 한 가상 복원이나 연출이며, 장면마다 화면에 그렇게 밝혀 두었습니다.

## 어떻게 동작하나

세로 모니터에는 국립중앙박물관과 국가유산청이 공개한 실제 유물 3D 스캔 9점이 박물관처럼 가만히 놓여 있습니다. 관람객은 트랙패드로 작품을 고르고, iPad를 들면 같은 유물이 손안에 나타납니다. iPad 속 유물은 얼마든지 만져도 되고, iPad에서 한 행동은 모니터 속 유물에도 그대로 일어납니다.

<table>
  <tr>
    <td width="58%"><img src="docs/images/setup.jpg" alt="설치 시험: 세로 모니터, 키보드, iPad"></td>
    <td width="42%"><img src="docs/images/thumbnail.jpg" alt="전시 포스터"></td>
  </tr>
  <tr>
    <td><sub>설치 시험. 세로 모니터 한 대, 트랙패드·키보드, iPad 한 대.</sub></td>
    <td><sub>전시 포스터.</sub></td>
  </tr>
</table>

```mermaid
flowchart LR
  T[트랙패드] --> M
  subgraph M[전시 맥 · mac-app]
    S[정적 파일 + WebSocket 서버<br>Bonjour 알림] --- W[모니터 화면<br>exhibit/public/stage]
  end
  S <-->|WebSocket| L[iPad 렌즈 앱 · ipad-lens<br>exhibit/public/lens]
  P[iPad 센서<br>기울기·마이크·얼굴·손] -.-> L
  M -->|익명 관람 기록| DB[(Supabase)] --> C[원격 콘솔 · console]
```

관람은 화면 보호기 → 입장 → 짧은 홍보 영상 → 4단계 튜토리얼 → 갤러리 순서로 이어집니다. 9점을 다 보거나 「관람 마치기」를 누르면 방명록으로 끝나고, 2분 동안 아무 조작이 없으면 처음 화면으로 돌아갑니다.

## 전시 기록

<p align="center">
  <img src="docs/images/exhibition-summary.png" width="860" alt="전시 기록 요약: 관람 107회, 시간대별 관람, 작품별 들어간 횟수와 머문 시간">
</p>

- 나흘 동안 **관람 107회**(튜토리얼을 마친 횟수)가 기록됐고, 가장 붐빈 날은 11월 27일(금, 39회), 가장 붐빈 시간은 오후 2시대였습니다.
- 한 관람에서 실제로 조작한 시간은 중앙값 **1분 47초**, 본 작품은 평균 **3.2점**이었습니다.
- 가장 많이 들어간 작품은 첫 작품인 앙부일구(76회), 가장 오래 머문 작품은 청자 투각 향로와 천마총 금관이었습니다.
- 카메라 영상·얼굴·목소리는 저장하지 않았고, 관람 기록은 무작위 번호로만 남겼습니다.

자세한 내용은 [전시 결과 보고서(PDF)](docs/exhibition-report.pdf)에 있습니다.

## 저장소 구성

| 폴더 | 내용 |
|---|---|
| [`exhibit/`](exhibit/README.md) | 웹 전시(Node 서버 + Three.js). 모니터 화면 `stage`, iPad 화면 `lens`, 체험 9종 `scenes`, 변환한 에셋 `assets` |
| [`mac-app/`](mac-app/README.md) | 전시 맥 앱(Swift, XcodeGen). 서버와 모니터 창을 앱 하나로, Bonjour 알림, 관람 기록·방명록 저장 |
| [`ipad-lens/`](ipad-lens/README.md) | iPad 렌즈 앱(UIKit + ARKit + WKWebView, XcodeGen). 기울기·마이크·얼굴·손 추적을 웹 화면에 넘김 |
| [`console/`](console/README.md) | 원격 콘솔(정적 HTML + Supabase). 관람 기록·방명록 보기, 전시가 끝난 뒤 정지 |
| [`docs/`](docs) | README 이미지, 전시 결과 보고서 |

폴더 이름을 누르면 폴더마다 자세한 설명(README)이 열립니다.

## 실행해 보기

맥 한 대로 화면을 확인하려면:

```bash
cd exhibit && npm install && node server.mjs
```

- 모니터 화면: `http://localhost:8800/stage/`
- iPad 화면을 맥 브라우저에서 시험: `http://localhost:8800/lens/?room=bell&debug=1` (마우스 휠 = 기울기, `m` = 입김)

> [!NOTE]
> 관람 시간표(`exhibit/public/shared/schedule.js`)가 전시 기간에 맞춰져 있어, 지금 열면 「전시가 끝났습니다」 화면이 나옵니다. 모니터 화면에서 `Shift + Ctrl + O`를 누르면 운영자 모드로 잠깐 열 수 있습니다.

전시 구성 그대로 돌리려면:

1. **맥 앱**: `brew install xcodegen` 후 `mac-app/패키지_만들기.command`를 실행하면 `mac-app/dist/만지지마시오/`(앱 + 콘텐츠 + 사용법)가 만들어집니다. 운영 방법은 [`mac-app/Package/사용법.txt`](mac-app/Package/사용법.txt).
2. **iPad 앱**: [`ipad-lens/project.yml`](ipad-lens/project.yml)의 `DEVELOPMENT_TEAM`에 본인 Apple 개발자 팀 ID를 넣고 `xcodegen generate` → Xcode로 iPad에 설치합니다. 같은 Wi-Fi에 있으면 전시 맥을 Bonjour로 찾아 붙습니다.

macOS 13 이상, Node 20 이상, iPadOS 17 이상(ARKit)이 필요하고, 금관의 얼굴 추적은 TrueDepth 카메라가 있는 iPad에서만 됩니다.

## 기술

- **화면**: Three.js r180(빌드 도구 없이 ES 모듈 + importmap), 장면 하나가 모니터와 iPad 양쪽 역할을 함께 가진다([`exhibit/public/scenes/CONTRACT.md`](exhibit/public/scenes/CONTRACT.md))
- **연결**: WebSocket 상태 중계, Bonjour(`_dnt-exhibit._tcp`) 자동 연결. 서버는 Node(`ws` 하나)와 Swift(Apple 프레임워크만) 두 가지로 같은 동작
- **iPad 센서**: CoreMotion 기울기, 마이크 세기(입김), ARKit 얼굴 추적(금관), Vision 손 자세(금관 드리개 치기·집기)
- **유물 데이터**: 국립중앙박물관 3D(PLY·OBJ)와 국가유산청 glTF를 Blender 스크립트로 변환. 색 없는 기마 인물형 토기는 사진을 투영해 구웠고, 각석의 별자리는 스캔 노멀맵의 새김 자국에서 뽑았다
- **고증 맞춤**: 앙부일구는 태양 광선과 스캔 곡면의 교차로 시각선·절기선을 그리고 실물 새김에 맞춰 보정(오차 시각 ±0.5분, 절기 ±0.15°)
- **소리**: 성덕대왕신종은 국립경주박물관 음원을 원본 그대로, 금관 달개 소리는 조각별 충돌 계산으로 합성

## 출처와 이용 조건

- 국립중앙박물관 3D 데이터(공공누리 제1유형): 금동 반가사유상(본관2789), 동제 일시계(3D 데이터 jub000694), 기마 인물형 토기(본관9705, 국가유산청 사진 투영), 청자 투각 칠보무늬 향로(덕수2990), 연가7년명 금동여래입상(신수853)
- 국가유산청 Sketchfab [@KHS_Asset](https://sketchfab.com/KHS_Asset) (CC BY 4.0): 성덕대왕신종·당목, 천상열차분야지도 각석, 천마총 금관, 창경궁 자격루
- 교토대학 귀중자료 디지털아카이브: 천상열차분야지도 태조본 탁본(출처표시, 각석에 맞춰 정렬·가공)
- 국립경주박물관 성덕대왕신종 음원(출처표시·변경금지, 원본 그대로 재생)
- 유물 설명 사진: 국가유산포털·국립중앙박물관·국립고궁박물관·국립경주박물관(공공누리 제1유형)
- three.js 예제 텍스처 `waternormals.jpg`(MIT)
- 글꼴: 청도읍성체, 간이벽온방체(눈누 웹폰트로 불러옴, 저장소에 포함하지 않음)

에셋의 저작권과 이용 조건은 각 제공 기관에 있으며 위 조건을 따릅니다. 코드 © 2026 이창현 · 봉가니(Bongani).

## 만든 사람

**이창현 (Lee Changhyun)** · 팀 봉가니(Bongani) — [GitHub](https://github.com/lee-chh) · [LinkedIn](https://www.linkedin.com/in/leechh)

---

## English

**Do Not Touch** is an interactive exhibition shown at 2026 ATC (Sogang University, Seoul, Nov 26–29, 2026).
Nine real 3D scans of Korean artifacts — a sundial, a bronze bell, a gold crown, a water clock and more — stand still on a portrait monitor like museum pieces, each labelled with what you must *not* do to it.
Pick one with the trackpad, raise the iPad, and the same artifact appears in your hands: strike the bell, blow incense through the censer lid, wear the crown with face tracking. Whatever you do on the iPad happens on the monitor too. [Watch the one-minute promo on Vimeo](https://vimeo.com/1245834247), made before the opening, when the piece had seven artifacts.

Built with Three.js (no build step), a Node/Swift WebSocket relay with Bonjour discovery, and an iPad app (UIKit + ARKit + WKWebView) that passes motion, microphone, face and hand tracking to the web scene. Over four days the piece logged 107 visits (median 1 min 47 s of active play). Scan data come from the National Museum of Korea and the Korea Heritage Service under their open licenses listed above.
