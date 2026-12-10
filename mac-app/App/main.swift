// 만지지 마시오 전시 — 서버를 켜고 모니터 화면(stage)을 창 하나에 띄우는 앱
import AppKit

setvbuf(stdout, nil, _IOLBF, 0)

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
