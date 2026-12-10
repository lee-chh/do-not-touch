# ipad-lens — iPad 렌즈 앱 「만지지 마시오」

전시 맥의 렌즈 웹 화면(`exhibit/public/lens/`)을 투명한 WKWebView로 띄우고, iPad 센서를 웹에 넘기는 얇은 껍데기 앱이다.

- **연결**: 같은 Wi-Fi의 전시 맥을 Bonjour(`_dnt-exhibit._tcp`)로 찾는다. 못 찾으면 `LensViewController.candidates`의 주소를 차례로 시도하고, 두 손가락 세 번 탭으로 주소를 직접 입력할 수 있다. 서버와 8초 끊기면 다시 불러온다.
- **센서**(`SensorBridge.swift`): CoreMotion 기울기 30Hz, 마이크 세기 20Hz(입김).
- **카메라**: 기본은 카메라를 끄고 어두운 배경. 금관 체험에서 웹이 요청하면 ARKit 얼굴 추적(TrueDepth)과 Vision 손 자세 추적을 켜고, 매 프레임 카메라 행렬과 손 위치를 웹으로 보낸다.
- **화면 검출**(`ScreenDetector.swift`): 모니터 화면 사각형을 찾아 겹쳐 그리는 실험 기능. 전시에서는 꺼 두었다(`?quad=1`로 켬).
- 영상·얼굴·소리는 저장하거나 전송하지 않는다.

## 빌드

1. `project.yml`의 `DEVELOPMENT_TEAM`에 본인 Apple 개발자 팀 ID를 넣는다.
2. `xcodegen generate` → `Lens.xcodeproj`를 열어 iPad에 설치한다(iPadOS 17 이상, ARKit 필요).
