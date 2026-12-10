import ARKit
import AVFoundation
import Network
import SceneKit
import UIKit
import Vision
import WebKit

final class LensViewController: UIViewController, ARSessionDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    // Bonjour(_dnt-exhibit._tcp)로 찾은 주소가 먼저다. 못 찾으면 아래 후보를 차례로 시도한다.
    // 전시 맥 이름(시스템 설정 › 일반 › 공유의 로컬 호스트 이름)이나 IP로 바꿔 쓴다. 두 손가락 세 번 탭으로 직접 입력도 된다.
    static let candidates = ["http://exhibit-mac.local:8800/lens/"]
    static let defaultURL = candidates[0]
    private var candidateIndex = 0
    // 같은 Wi-Fi의 전시 맥을 Bonjour(_dnt-exhibit._tcp)로 찾는다. 찾으면 그 주소를 먼저 쓴다(맥·장소가 바뀌어도 주소 입력 없이)
    private var browser: NWBrowser?
    private var resolver: NWConnection?
    private var discoveredURL: String?
    private let arView = ARSCNView()
    private var webView: WKWebView!
    private let errorLabel = UILabel()
    private let sensors = SensorBridge()
    private let detector = ScreenDetector()
    private var retryTimer: Timer?
    private var pageReady = false
    // 얼굴 추적(전면 TrueDepth 카메라): 금관 체험에서 웹이 {action:'face', on:true}로 켠다
    private var faceMode = false
    private var camWanted = false
    // 손 추적(Vision 손 자세): 얼굴 추적 중에만 초당 약 20번, 한 번에 하나씩
    private let handQueue = DispatchQueue(label: "lens.hands", qos: .userInitiated)
    private var handBusy = false
    private var lastHandAt: CFTimeInterval = 0
    private var handsJS = "null"
    private var handsAt: CFTimeInterval = 0

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .all }

    var lensURL: URL {
        var s = UserDefaults.standard.string(forKey: "lensURL") ?? ""
        if s.isEmpty, let d = discoveredURL { s = d }
        if s.isEmpty { s = Self.candidates[candidateIndex % Self.candidates.count] }
        if !s.contains("://") { s = "http://" + s }
        guard var c = URLComponents(string: s) else { return URL(string: Self.defaultURL + "?device=ipad")! }
        var items = c.queryItems ?? []
        if !items.contains(where: { $0.name == "device" }) { items.append(URLQueryItem(name: "device", value: "ipad")) }
        c.queryItems = items
        return c.url ?? URL(string: Self.defaultURL + "?device=ipad")!
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        arView.frame = view.bounds
        arView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        arView.scene = SCNScene()
        arView.automaticallyUpdatesLighting = false
        arView.debugOptions = []
        arView.session.delegate = self
        arView.isHidden = true   // 처음엔 카메라 화면을 숨긴다(웹이 요청할 때만 켬)
        view.addSubview(arView)

        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.userContentController.add(WeakHandler(self), name: "lens")
        webView = WKWebView(frame: view.bounds, configuration: cfg)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.navigationDelegate = self
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        view.addSubview(webView)

        errorLabel.text = "서버에 연결할 수 없습니다 · 두 손가락 세 번 탭으로 주소 변경"
        errorLabel.textColor = .white
        errorLabel.font = .systemFont(ofSize: 15, weight: .medium)
        errorLabel.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        errorLabel.textAlignment = .center
        errorLabel.layer.cornerRadius = 10
        errorLabel.clipsToBounds = true
        errorLabel.isHidden = true
        errorLabel.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(errorLabel)
        NSLayoutConstraint.activate([
            errorLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            errorLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24),
            errorLabel.heightAnchor.constraint(equalToConstant: 40),
            errorLabel.widthAnchor.constraint(equalToConstant: 520),
        ])

        let tap = UITapGestureRecognizer(target: self, action: #selector(promptURL))
        tap.numberOfTouchesRequired = 2
        tap.numberOfTapsRequired = 3
        tap.cancelsTouchesInView = false
        view.addGestureRecognizer(tap)
        let lp = UILongPressGestureRecognizer(target: self, action: #selector(longPress(_:)))
        lp.numberOfTouchesRequired = 3
        lp.minimumPressDuration = 1.0
        lp.cancelsTouchesInView = false
        view.addGestureRecognizer(lp)
        for g in [tap, lp] as [UIGestureRecognizer] { g.delegate = GestureAllow.shared }

        sensors.send = { [weak self] js in self?.js(js) }
        detector.send = { [weak self] js in self?.js(js) }
        detector.viewInfo = { [weak self] in
            guard let self else { return nil }
            return (self.view.window?.windowScene?.interfaceOrientation ?? .landscapeRight, self.webView.bounds.size)
        }

        startDiscovery()
        load()
    }

    // MARK: 전시 맥 찾기(Bonjour)
    private func startDiscovery() {
        let b = NWBrowser(for: .bonjour(type: "_dnt-exhibit._tcp", domain: nil), using: .tcp)
        b.browseResultsChangedHandler = { [weak self] results, _ in
            guard let self, let r = results.first else { return }
            DispatchQueue.main.async { self.resolve(r.endpoint) }
        }
        b.stateUpdateHandler = { st in if case .failed(let e) = st { print("[Lens] browse failed: \(e)") } }
        b.start(queue: .main)
        browser = b
    }

    /// 서비스 이름 → 실제 IPv4 주소:포트 (잠깐 연결해 상대 주소를 읽고 끊는다)
    private func resolve(_ ep: NWEndpoint) {
        resolver?.cancel()
        let p = NWParameters.tcp
        if let ip = p.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options { ip.version = .v4 }
        let c = NWConnection(to: ep, using: p)
        c.stateUpdateHandler = { [weak self, weak c] st in
            guard let self, let c else { return }
            if case .ready = st, case .hostPort(let host, let port)? = c.currentPath?.remoteEndpoint {
                var h = "\(host)"; if let pct = h.firstIndex(of: "%") { h = String(h[..<pct]) }
                let url = "http://\(h):\(port.rawValue)/lens/"
                c.cancel()
                DispatchQueue.main.async {
                    let changed = self.discoveredURL != url
                    self.discoveredURL = url
                    print("[Lens] found exhibit Mac: \(url)")
                    // 아직 서버에 못 붙었거나(오류 표시 중) 다른 맥이면 바로 그 주소로
                    let manual = !(UserDefaults.standard.string(forKey: "lensURL") ?? "").isEmpty
                    if !manual && (changed && (!self.pageReady || !self.errorLabel.isHidden)) { self.load() }
                }
            } else if case .failed = st { c.cancel() }
        }
        c.start(queue: .main)
        resolver = c
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
        startAR()
    }

    private func startAR() {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async {
                if !granted {
                    self.errorLabel.text = "카메라 권한이 꺼져 있습니다 · 설정 > 만지지 마시오 > 카메라를 허용해 주세요"
                    self.errorLabel.isHidden = false
                }
                // 카메라는 기본으로 끈다: 웹이 camera(on) 또는 금관 얼굴 모드를 요청할 때만 켠다(서버를 못 찾아도 후면 카메라가 보이지 않게)
                if self.camWanted || self.faceMode {
                    if !self.faceMode { self.arView.isHidden = false; self.arView.session.run(ARWorldTrackingConfiguration()) }
                } else {
                    self.arView.session.pause(); self.arView.isHidden = true
                    self.view.backgroundColor = UIColor(red: 0.04, green: 0.02, blue: 0.015, alpha: 1)
                }
                self.sensors.startMotion()
                self.sensors.startMic()
            }
        }
    }

    private func js(_ s: String) {
        guard pageReady else { return }
        webView.evaluateJavaScript(s, completionHandler: nil)
    }

    private func load() {
        pageReady = false
        webView.load(URLRequest(url: lensURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8))
    }

    private func scheduleRetry() {
        errorLabel.isHidden = false
        retryTimer?.invalidate()
        retryTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: false) { [weak self] _ in self?.load() }
    }

    @objc private func longPress(_ g: UILongPressGestureRecognizer) {
        if g.state == .began { promptURL() }
    }

    @objc private func promptURL() {
        guard presentedViewController == nil else { return }
        let a = UIAlertController(title: "서버 주소", message: nil, preferredStyle: .alert)
        a.addTextField { tf in
            tf.text = UserDefaults.standard.string(forKey: "lensURL") ?? Self.defaultURL
            tf.keyboardType = .URL
            tf.autocorrectionType = .no
            tf.autocapitalizationType = .none
        }
        a.addAction(UIAlertAction(title: "취소", style: .cancel))
        a.addAction(UIAlertAction(title: "기본값", style: .default) { _ in
            UserDefaults.standard.removeObject(forKey: "lensURL"); self.load()
        })
        a.addAction(UIAlertAction(title: "불러오기", style: .default) { _ in
            let t = a.textFields?.first?.text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !t.isEmpty { UserDefaults.standard.set(t, forKey: "lensURL") }
            self.load()
        })
        present(a, animated: true)
    }

    // MARK: ARSession
    func session(_ session: ARSession, cameraDidChangeTrackingState camera: ARCamera) {
        let s: String
        switch camera.trackingState {
        case .normal: s = "normal"
        case .limited: s = "limited"
        case .notAvailable: s = "notAvailable"
        }
        DispatchQueue.main.async { self.js("window.__native&&window.__native.tracking&&window.__native.tracking('\(s)')") }
    }

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        if faceMode { sendFace(frame); return }
        detector.process(frame)
    }

    // MARK: 얼굴 추적
    private func setFaceMode(_ on: Bool) {
        if on {
            guard ARFaceTrackingConfiguration.isSupported else {
                js("window.__native&&window.__native.faceUnsupported&&window.__native.faceUnsupported()")
                return
            }
            if faceMode { return }
            let cfg = ARFaceTrackingConfiguration()
            cfg.maximumNumberOfTrackedFaces = 1
            cfg.isLightEstimationEnabled = true
            faceMode = true
            arView.isHidden = false
            arView.session.run(cfg, options: [.resetTracking, .removeExistingAnchors])
        } else {
            guard faceMode else { return }
            faceMode = false
            if camWanted {
                arView.isHidden = false
                arView.session.run(ARWorldTrackingConfiguration(), options: [.resetTracking, .removeExistingAnchors])
            } else {
                arView.session.pause()
                arView.isHidden = true
            }
        }
    }

    /// 매 프레임: 투영(P)·카메라→월드(C)·얼굴→월드(F, 없으면 null)·화면에 보이는 얼굴 원점(c, pt)·조명 추정
    private func sendFace(_ frame: ARFrame) {
        let size = arView.bounds.size
        guard size.width > 0, size.height > 0 else { return }
        let orient = view.window?.windowScene?.interfaceOrientation ?? .landscapeRight
        let P = frame.camera.projectionMatrix(for: orient, viewportSize: size, zNear: 0.01, zFar: 20)
        let C = frame.camera.viewMatrix(for: orient).inverse
        var F = "null", c = "null"
        let faceAnchor = frame.anchors.compactMap({ $0 as? ARFaceAnchor }).first(where: { $0.isTracked })
        detectHands(frame, face: faceAnchor, orient: orient, size: size)
        if let face = faceAnchor {
            F = Self.mat(face.transform)
            let o = face.transform.columns.3
            let sp = arView.projectPoint(SCNVector3(o.x, o.y, o.z))
            c = "[\(Self.f(Double(sp.x))),\(Self.f(Double(sp.y)))]"
        }
        var light = ""
        if let le = frame.lightEstimate {
            light = ",li:\(Self.f(Double(le.ambientIntensity))),lt:\(Self.f(Double(le.ambientColorTemperature)))"
            if let dl = le as? ARDirectionalLightEstimate {
                let d = dl.primaryLightDirection
                light += ",ld:[\(Self.f(Double(d.x))),\(Self.f(Double(d.y))),\(Self.f(Double(d.z)))],lp:\(Self.f(Double(dl.primaryLightIntensity)))"
            }
        }
        let hands = CACurrentMediaTime() - handsAt < 0.3 ? handsJS : "null"
        js("window.__native&&window.__native.face&&window.__native.face({P:\(Self.mat(P)),C:\(Self.mat(C)),F:\(F),c:\(c),w:\(Self.f(Double(size.width))),h:\(Self.f(Double(size.height)))\(light),hands:\(hands)})")
    }

    /// 손 끝·손바닥을 찾아 얼굴 깊이의 평면 위 3D 점(월드)으로 바꾼다. 손마다 [검지끝, 중지끝, 엄지끝, 손바닥, 손목] × (x,y,z,신뢰도)
    private func detectHands(_ frame: ARFrame, face: ARFaceAnchor?, orient: UIInterfaceOrientation, size: CGSize) {
        let now = CACurrentMediaTime()
        guard !handBusy, now - lastHandAt > 0.05 else { return }
        handBusy = true; lastHandAt = now
        let pb = frame.capturedImage, camera = frame.camera
        let disp = frame.displayTransform(for: orient, viewportSize: size)
        let camPos = simd_make_float3(camera.transform.columns.3)
        let facePos: simd_float3 = face.map { simd_make_float3($0.transform.columns.3) } ?? simd_make_float3(camera.transform * simd_float4(0, 0, -0.45, 1))
        handQueue.async { [weak self] in
            let req = VNDetectHumanHandPoseRequest()
            req.maximumHandCount = 2
            var found: [[(CGPoint, Float)]] = []
            do {
                try VNImageRequestHandler(cvPixelBuffer: pb, orientation: .up, options: [:]).perform([req])
                for obs in req.results ?? [] {
                    guard let pts = try? obs.recognizedPoints(.all) else { continue }
                    func pt(_ j: VNHumanHandPoseObservation.JointName) -> (CGPoint, Float) {
                        guard let p = pts[j], p.confidence > 0.3 else { return (.zero, 0) }
                        return (CGPoint(x: p.location.x, y: 1 - p.location.y), p.confidence) // Vision은 왼쪽 아래 원점 → 위 원점
                    }
                    let mcp = [pt(.indexMCP), pt(.middleMCP), pt(.ringMCP), pt(.littleMCP), pt(.wrist)].filter { $0.1 > 0 }
                    let palm: (CGPoint, Float) = mcp.isEmpty ? (.zero, 0) : (CGPoint(x: mcp.map { $0.0.x }.reduce(0, +) / CGFloat(mcp.count), y: mcp.map { $0.0.y }.reduce(0, +) / CGFloat(mcp.count)), mcp.map { $0.1 }.reduce(0, +) / Float(mcp.count))
                    found.append([pt(.indexTip), pt(.middleTip), pt(.thumbTip), palm, pt(.wrist)])
                }
            } catch { }
            DispatchQueue.main.async {
                guard let self else { return }
                self.handBusy = false
                // 얼굴을 지나고 카메라를 향하는 평면(평면 = 변환의 XZ 평면, Y축 = 법선)
                let n = simd_normalize(camPos - facePos)
                var x = simd_cross(simd_float3(0, 1, 0), n); if simd_length(x) < 1e-4 { x = simd_float3(1, 0, 0) }; x = simd_normalize(x)
                let z = simd_cross(x, n)
                let plane = simd_float4x4(simd_float4(x, 0), simd_float4(n, 0), simd_float4(z, 0), simd_float4(facePos, 1))
                var parts: [String] = []
                for hand in found {
                    var vals: [String] = []
                    for (p, conf) in hand {
                        if conf > 0, let w = camera.unprojectPoint(p.applying(disp).applying(CGAffineTransform(scaleX: size.width, y: size.height)), ontoPlane: plane, orientation: orient, viewportSize: size) {
                            vals.append("\(Self.f(Double(w.x))),\(Self.f(Double(w.y))),\(Self.f(Double(w.z))),\(Self.f(Double(conf)))")
                        } else { vals.append("0,0,0,0") }
                    }
                    parts.append("[" + vals.joined(separator: ",") + "]")
                }
                self.handsJS = "[" + parts.joined(separator: ",") + "]"
                self.handsAt = CACurrentMediaTime()
            }
        }
    }

    static func f(_ v: Double) -> String { String(format: "%.5f", v.isFinite ? v : 0) }
    /// simd 4x4 → 열 우선 배열(three.js Matrix4.fromArray와 같은 순서)
    static func mat(_ m: simd_float4x4) -> String {
        let cs = [m.columns.0, m.columns.1, m.columns.2, m.columns.3]
        return "[" + cs.map { "\(f(Double($0.x))),\(f(Double($0.y))),\(f(Double($0.z))),\(f(Double($0.w)))" }.joined(separator: ",") + "]"
    }

    // MARK: WKNavigationDelegate
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        retryTimer?.invalidate()
        if AVCaptureDevice.authorizationStatus(for: .video) == .authorized { errorLabel.isHidden = true }
        pageReady = true
        js("window.__native&&window.__native.ready&&window.__native.ready({platform:'ipad'})")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        print("[Lens] load failed: \(error.localizedDescription)")
        if (UserDefaults.standard.string(forKey: "lensURL") ?? "").isEmpty {
            if discoveredURL != nil && lensURL.absoluteString.hasPrefix(discoveredURL!) { discoveredURL = nil } // 찾은 주소가 죽었으면 버리고 다시 찾기
            else { candidateIndex += 1 }
        }
        scheduleRetry()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        print("[Lens] nav failed: \(error.localizedDescription)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        print("[Lens] web process terminated; reloading")
        load()
    }

    // MARK: WKScriptMessageHandler
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "reload": load()
        case "setURL":
            if let u = body["url"] as? String, !u.isEmpty { UserDefaults.standard.set(u, forKey: "lensURL"); load() }
        case "log": print("[Lens web] \(body["text"] ?? "")")
        case "camera": // 웹이 카메라 배경 사용 여부를 알림: 꺼지면 AR 세션을 멈추고 숨긴다
            let on = (body["on"] as? Bool) ?? false
            camWanted = on
            faceMode = false
            if on { arView.isHidden = false; arView.session.run(ARWorldTrackingConfiguration()) }
            else { arView.session.pause(); arView.isHidden = true; view.backgroundColor = UIColor(red: 0.04, green: 0.02, blue: 0.015, alpha: 1) }
        case "face": // 금관 체험: 전면 카메라 얼굴 추적 켜기/끄기
            setFaceMode((body["on"] as? Bool) ?? false)
        case "markers":
            if let ids = body["ids"] as? [String] { detector.markerIDs = Set(ids) }
        case "targetAspect":
            if let a = body["value"] as? Double, a > 0 { detector.targetAspect = a }
        default: break // "haptic" ignored
        }
    }
}

/// Avoid retain cycle between WKUserContentController and the view controller.
final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        target?.userContentController(c, didReceive: m)
    }
}

/// Let our gestures recognize alongside the web view's own recognizers.
final class GestureAllow: NSObject, UIGestureRecognizerDelegate {
    static let shared = GestureAllow()
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool { true }
}
