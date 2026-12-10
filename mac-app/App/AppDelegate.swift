// AppDelegate.swift — 서버 시작 → 창 하나(WKWebView) → 전체 화면, 화면 꺼짐 방지, 메뉴
import AppKit
import WebKit
import IOKit.pwr_mgt

/// 실행 인자: --windowed(전체 화면 안 함) --port N --root PATH --no-bonjour
struct LaunchOptions {
    var windowed = false
    var port: UInt16? = nil
    var root: String? = nil
    var noBonjour = false

    static func parse(_ argv: [String]) -> LaunchOptions {
        var o = LaunchOptions()
        var i = 1
        while i < argv.count {
            switch argv[i] {
            case "--windowed": o.windowed = true
            case "--no-bonjour": o.noBonjour = true
            case "--port": if i + 1 < argv.count { o.port = UInt16(argv[i + 1]); i += 1 }
            case "--root": if i + 1 < argv.count { o.root = argv[i + 1]; i += 1 }
            default: break // Xcode·Finder가 붙이는 다른 인자는 무시
            }
            i += 1
        }
        return o
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let launch = LaunchOptions.parse(CommandLine.arguments)
    private var server: ExhibitServer?
    private var content: ContentLocator.Found?
    private var window: NSWindow?
    private var webView: StageWebView?
    private var sleepAssertion: IOPMAssertionID = 0
    private var activity: NSObjectProtocol?
    private var retryWork: DispatchWorkItem?
    private var pendingScreen: NSScreen?

    private var appName: String { "만지지 마시오 전시" }

    // MARK: 시작

    func applicationWillFinishLaunching(_ notification: Notification) {
        UserDefaults.standard.set(false, forKey: "NSFullScreenMenuItemEverywhere") // 시스템이 메뉴에 전체 화면 항목을 따로 끼우지 않게
        NSWindow.allowsAutomaticWindowTabbing = false // 탭·새 창 메뉴 없음
        NSApp.mainMenu = buildMenu()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // 이미 켜져 있으면 그쪽을 앞으로 보내고 이 실행은 끝낸다 (창은 언제나 하나)
        if let id = Bundle.main.bundleIdentifier,
           let other = NSRunningApplication.runningApplications(withBundleIdentifier: id).first(where: { $0.processIdentifier != getpid() }) {
            other.activate(options: [])
            NSApp.terminate(nil)
            return
        }

        CloudSync.start()   // 관람 기록·방명록을 원격 콘솔로 올리기(인터넷이 될 때만)

        let located = ContentLocator.locate(override: launch.root)
        for a in located.attempts { AppLog.write("콘텐츠 후보: \(a.label) — \(a.status) — \(a.path)") }
        guard let found = located.found else {
            let list = located.attempts.map { "• \($0.label): \($0.status)\n  \($0.path)" }.joined(separator: "\n")
            fatal("콘텐츠 폴더(public)를 찾을 수 없습니다",
                  "앱과 같은 폴더에 public 폴더를 두세요.\n\n찾아본 곳:\n\(list)")
            return
        }
        content = found
        if ContentLocator.isTranslocated {
            AppLog.write("앱이 임시 위치(App Translocation)에서 실행됨: \(Bundle.main.bundleURL.path)")
        }

        var opts = ExhibitServer.Options(root: found.url)
        opts.port = launch.port ?? 8800
        opts.bonjour = !launch.noBonjour
        let s = ExhibitServer(options: opts)
        s.log = { AppLog.write($0) }
        server = s
        s.start { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                switch result {
                case .success(let port):
                    AppLog.write("전시 서버 시작: 포트 \(port), 콘텐츠 \(found.url.path)")
                    self.openStageWindow()
                case .failure(let err):
                    self.fatal("전시 서버를 시작할 수 없습니다", "\(err)\n\n다른 전시 서버(예: node server.mjs)나 이 앱이 이미 켜져 있는지 확인하세요.")
                }
            }
        }

        preventSleep()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window?.makeKeyAndOrderFront(nil)
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        if sleepAssertion != 0 { IOPMAssertionRelease(sleepAssertion); sleepAssertion = 0 }
        if let activity { ProcessInfo.processInfo.endActivity(activity) }
        server?.stop()
    }

    private func fatal(_ title: String, _ detail: String) {
        AppLog.write("오류: \(title) — \(detail)")
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = title
        alert.informativeText = detail
        alert.addButton(withTitle: "종료")
        alert.runModal()
        NSApp.terminate(nil)
    }

    // MARK: 창

    private func openStageWindow() {
        guard window == nil, let server else { return } // 창은 하나만
        let screen = preferredScreen()
        let vf = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(width: min(1600, vf.width * 0.85), height: min(1000, vf.height * 0.85))
        let rect = NSRect(x: vf.midX - size.width / 2, y: vf.midY - size.height / 2, width: size.width, height: size.height)

        let w = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        w.title = "만지지 마시오"
        w.isReleasedWhenClosed = false
        w.tabbingMode = .disallowed
        w.collectionBehavior = [.fullScreenPrimary, .managed]
        w.backgroundColor = .black
        w.minSize = NSSize(width: 480, height: 320)
        w.delegate = self
        w.setFrame(w.frameRect(forContentRect: rect), display: false)

        let wv = StageWebView.make(messageHandler: WeakScriptHandler(self))
        wv.navigationDelegate = self
        wv.uiDelegate = self
        w.contentView = wv
        window = w
        webView = wv

        if !launch.windowed { NSApp.activate(ignoringOtherApps: true) }
        w.makeKeyAndOrderFront(nil)
        w.makeFirstResponder(wv)
        wv.load(URLRequest(url: server.stageURL))
        if !launch.windowed {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
                guard let w = self?.window, !w.styleMask.contains(.fullScreen) else { return }
                w.toggleFullScreen(nil)
            }
        }
    }

    /// 외부 모니터가 있으면 그쪽(가장 큰 것), 없으면 가장 큰 화면
    private func preferredScreen() -> NSScreen? {
        let screens = NSScreen.screens
        let external = screens.filter { s in
            guard let n = s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return false }
            return CGDisplayIsBuiltin(CGDirectDisplayID(n.uint32Value)) == 0
        }
        let pool = external.isEmpty ? screens : external
        return pool.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) ?? NSScreen.main
    }

    private func move(_ w: NSWindow, to screen: NSScreen) {
        let vf = screen.visibleFrame
        var f = w.frame
        f.size.width = min(f.width, vf.width); f.size.height = min(f.height, vf.height)
        f.origin = NSPoint(x: vf.midX - f.width / 2, y: vf.midY - f.height / 2)
        w.setFrame(f, display: true)
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        guard let w = window, let target = pendingScreen else { return }
        pendingScreen = nil
        move(w, to: target)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { w.toggleFullScreen(nil) }
    }

    // MARK: 메뉴

    private func buildMenu() -> NSMenu {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu(title: appName)
        appMenu.addItem(withTitle: "\(appName)에 관하여", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(item("iPad 연결 주소 보기…", #selector(showConnectionInfo(_:)), "i"))
        appMenu.addItem(item("콘텐츠 폴더 열기", #selector(openContentFolder(_:)), "o", [.command, .shift]))
        appMenu.addItem(item("방명록 폴더 열기", #selector(openGuestbookFolder(_:)), "g", [.command, .shift]))
        appMenu.addItem(item("관람 기록 폴더 열기", #selector(openEventLogFolder(_:)), "l", [.command, .shift]))
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "\(appName) 가리기", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "보기")
        viewMenu.addItem(item("다시 불러오기", #selector(reloadContent(_:)), "r"))
        viewMenu.addItem(.separator())
        viewMenu.addItem(item("전체 화면", #selector(toggleFull(_:)), "f", [.control, .command]))
        viewMenu.addItem(item("다른 화면으로 옮기기", #selector(moveToNextScreen(_:)), ""))
        viewItem.submenu = viewMenu
        main.addItem(viewItem)
        return main
    }

    private func item(_ title: String, _ action: Selector, _ key: String, _ mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: action, keyEquivalent: key)
        it.keyEquivalentModifierMask = mods
        it.target = self
        return it
    }

    @objc func reloadContent(_ sender: Any?) {
        guard let wv = webView, let server else { return }
        AppLog.write("다시 불러오기")
        if wv.url == nil { wv.load(URLRequest(url: server.stageURL)) } else { wv.reloadFromOrigin() }
    }

    @objc func toggleFull(_ sender: Any?) {
        window?.toggleFullScreen(nil)
    }

    @objc func moveToNextScreen(_ sender: Any?) {
        guard let w = window else { return }
        let screens = NSScreen.screens
        guard screens.count > 1 else { return }
        let current = w.screen ?? NSScreen.main
        let idx = screens.firstIndex(where: { $0 == current }) ?? 0
        let next = screens[(idx + 1) % screens.count]
        if w.styleMask.contains(.fullScreen) {
            pendingScreen = next
            w.toggleFullScreen(nil) // 전체 화면을 빠져나온 뒤 windowDidExitFullScreen에서 옮기고 다시 전체 화면
        } else {
            move(w, to: next)
        }
    }

    @objc func openEventLogFolder(_ sender: Any?) {
        let dir = EventLog.directory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        NSWorkspace.shared.open(dir)
    }

    @objc func openGuestbookFolder(_ sender: Any?) {
        let dir = Guestbook.directory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        NSWorkspace.shared.open(dir)
    }

    @objc func openContentFolder(_ sender: Any?) {
        guard let content else { return }
        NSWorkspace.shared.open(content.url)
    }

    @objc func showConnectionInfo(_ sender: Any?) {
        guard let server else { return }
        let urls = server.lensURLs()
        let ipURLs = urls.dropLast()
        let counts = server.clientCounts()
        var text = "iPad의 「렌즈」 앱은 같은 Wi-Fi에 있으면 이 Mac을 자동으로 찾습니다.\n"
        text += "못 찾으면 렌즈 앱에서 두 손가락으로 세 번 탭한 뒤 아래 주소 중 하나를 입력하세요.\n\n"
        if ipURLs.isEmpty { text += "(네트워크 연결이 없습니다 — Wi-Fi를 확인하세요)\n" }
        for u in urls { text += "\(u)\n" }
        text += "\n"
        if server.bonjourActive {
            text += "Bonjour 이름: \(server.advertisedName ?? server.options.serviceName) (_dnt-exhibit._tcp)\n"
        } else {
            text += "Bonjour 알림: 꺼짐 — iPad에서 주소를 직접 입력하세요\n"
        }
        text += "포트: \(server.port)\n"
        text += "지금 연결: 모니터 \(counts.stage) · 렌즈 \(counts.lens)\n\n"
        if let content {
            text += "콘텐츠 폴더 (\(content.label)):\n\(content.url.path)"
        }
        if ContentLocator.isTranslocated {
            text += "\n\n※ 앱이 macOS 임시 위치에서 실행 중입니다. 사용법.txt의 「처음 열 때」를 참고해 격리 표시를 지우면 더 안정적입니다."
        }

        let alert = NSAlert()
        alert.messageText = "iPad 연결 주소"
        alert.informativeText = text
        alert.addButton(withTitle: "확인")
        alert.addButton(withTitle: "주소 복사")
        alert.addButton(withTitle: "콘텐츠 폴더 열기")
        let r = alert.runModal()
        if r == .alertSecondButtonReturn {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(urls.joined(separator: "\n"), forType: .string)
        } else if r == .alertThirdButtonReturn {
            openContentFolder(nil)
        }
        if let wv = webView { window?.makeFirstResponder(wv) }
    }

    // MARK: 화면 꺼짐 방지

    private func preventSleep() {
        let reason = "DoNotTouch exhibit (kr.bongani.ExhibitMac) is running" as CFString
        let r = IOPMAssertionCreateWithName(kIOPMAssertionTypePreventUserIdleDisplaySleep as CFString,
                                            IOPMAssertionLevel(kIOPMAssertionLevelOn), reason, &sleepAssertion)
        if r != kIOReturnSuccess { AppLog.write("화면 꺼짐 방지 실패: \(r)") }
        // 창이 가려져도 서버가 느려지지 않게 (App Nap 끔)
        activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "전시 서버")
    }

    // MARK: WKNavigationDelegate / WKUIDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        let scheme = url.scheme?.lowercased() ?? ""
        if ["about", "blob", "data"].contains(scheme) { decisionHandler(.allow); return }
        let local = scheme == "http" && ["127.0.0.1", "localhost"].contains(url.host ?? "") && url.port == Int(server?.port ?? 0)
        if local && navigationAction.targetFrame != nil {
            decisionHandler(.allow)
        } else {
            AppLog.write("막은 이동(새 창·바깥 주소): \(url.absoluteString)")
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        AppLog.write("새 창 열기를 막음: \(navigationAction.request.url?.absoluteString ?? "")")
        return nil // 두 번째 창·탭은 만들지 않는다
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        scheduleRetry(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        scheduleRetry(error)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        AppLog.write("화면 불러옴: \(webView.url?.absoluteString ?? "")")
        // 진단: 클릭 없이 소리를 낼 수 있는지(AudioContext가 곧 running이 되는지) 기록
        let probe = """
        const c = new AudioContext();
        try { await Promise.race([c.resume(), new Promise(r => setTimeout(r, 800))]); } catch (e) {}
        const s = c.state; c.close(); return s;
        """
        webView.callAsyncJavaScript(probe, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let v): AppLog.write("소리 자동 재생 상태(AudioContext): \(v)")
            case .failure(let e): AppLog.write("소리 자동 재생 상태 확인 실패: \(e.localizedDescription)")
            }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        AppLog.write("웹 콘텐츠 프로세스가 멈춤 → 다시 불러오기")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.reloadContent(nil) }
    }

    private func scheduleRetry(_ error: Error) {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return } // 막은 이동
        AppLog.write("화면 불러오기 실패: \(ns.localizedDescription) → 3초 뒤 다시")
        retryWork?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self, let server = self.server else { return }
            self.webView?.load(URLRequest(url: server.stageURL))
        }
        retryWork = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: w)
    }

    // MARK: WKScriptMessageHandler (웹 콘솔 오류 기록)

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        AppLog.write("[웹] \(message.body)")
    }
}
