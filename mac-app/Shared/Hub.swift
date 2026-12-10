// Hub.swift — WebSocket 공유 상태(server.mjs의 state / primaryStage / clients 와 같은 동작).
// 모든 상태 변경은 hub 직렬 큐 하나에서만 일어난다.
import Foundation

/// 허브가 메시지를 보낼 수 있는 상대(WebSocketSession)
protocol HubPeer: AnyObject {
    /// readyState === OPEN 일 때만 실제로 보낸다
    func sendText(_ text: String)
    var remoteAddress: String { get }
}

final class Hub {
    let queue = DispatchQueue(label: "kr.bongani.exhibit.hub")
    var log: (String) -> Void = { _ in }

    // ---- 공유 상태 (server.mjs: const state = {...}) ----
    private struct State {
        var view: JSValue = .string("gallery")
        var index: JSValue = .number(0)
        var room: JSValue = .null
        var stage = 0
        var lens = 0
        var seq = 0
        var aspect: Double = 16.0 / 9.0
        var orient: JSValue = .string("landscape")
        var primary: String? = nil
        var markers: JSValue? = nil
        var corners: JSValue? = nil

        var json: JSValue {
            var pairs: [(String, JSValue)] = [
                ("view", view), ("index", index), ("room", room),
                ("stage", .number(Double(stage))), ("lens", .number(Double(lens))),
                ("seq", .number(Double(seq))), ("aspect", .number(aspect)), ("orient", orient),
                ("primary", primary.map { .string($0) } ?? .null),
            ]
            if let markers { pairs.append(("markers", markers)) }
            if let corners { pairs.append(("corners", corners)) }
            return .object(pairs)
        }
    }

    private final class Client {
        let id: String
        var role: JSValue = .string("unknown")
        let peer: HubPeer // 끊길 때(disconnected) 목록에서 빠진다
        init(id: String, peer: HubPeer) { self.id = id; self.peer = peer }
    }

    private var state = State()
    private var nextId = 1
    private var primaryStage: String? = nil // 사람이 마지막으로 조작한 모니터 창만 상태를 바꿀 수 있다
    private var clients: [Client] = []      // 연결 순서 유지 (JS Map과 같음)

    // MARK: 연결 수명

    /// wss.on('connection') — id를 붙이고 role은 'unknown'
    func connected(_ peer: HubPeer) {
        queue.async {
            let c = Client(id: "c\(self.nextId)", peer: peer)
            self.nextId += 1
            self.clients.append(c)
        }
    }

    /// ws.on('close')
    func disconnected(_ peer: HubPeer) {
        queue.async {
            guard let idx = self.clients.firstIndex(where: { $0.peer === peer }) else { return }
            let c = self.clients.remove(at: idx)
            if self.primaryStage == c.id { self.primaryStage = nil }
            self.counts()
            self.pushState()
            self.log("[-] \(c.id) \(c.role.displayString)")
        }
    }

    /// ws.on('message')
    func received(_ text: String, from peer: HubPeer) {
        queue.async { self.handle(text, peer: peer) }
    }

    /// 지금 연결된 모니터·렌즈 수 (메뉴의 정보 창에서 씀)
    func snapshot() -> (stage: Int, lens: Int, view: String, room: String?) {
        queue.sync { (state.stage, state.lens, state.view.displayString, state.room.stringValue) }
    }

    // MARK: 내부

    private func handle(_ text: String, peer: HubPeer) {
        guard let m = JSValue.parse(text) else { return }
        guard m.isObject, let c = clients.first(where: { $0.peer === peer }) else { return }
        guard let t = m["t"]?.stringValue else { return }
        let id = c.id
        switch t {
        case "hello":
            if let role = m["role"], role.isTruthy { c.role = role } else { c.role = .string("unknown") }
            counts()
            state.primary = primaryStage
            send(.object([("t", .string("welcome")), ("id", .string(id)), ("state", state.json)]), to: c)
            pushState()
            log("[+] \(id) \(c.role.displayString) \(peer.remoteAddress)")

        case "view": // 모니터가 갤러리/방 전환을 알림 (사람이 조작한 창이 주 화면)
            if m["user"]?.isTruthy == true { primaryStage = id }
            if let p = primaryStage, p != id { break } // 다른 창의 자동 알림은 무시
            if primaryStage == nil { primaryStage = id }
            if let v = m["view"], v.isTruthy { state.view = v }
            if let v = m["index"], v.isInteger { state.index = v }
            state.room = m["room"] ?? .null // m.room ?? null
            if let a = m["aspect"]?.numberValue, a.isFinite, a > 0 { state.aspect = a }
            if let v = m["orient"], v.isTruthy { state.orient = v }
            if let v = m["markers"], v.isArray { state.markers = v }
            if let v = m["corners"], v.isArray { state.corners = v }
            pushState()

        case "event": // 체험 이벤트 중계 (보낸 쪽 포함 전원에게)
            var pairs: [(String, JSValue)] = [("t", .string("event"))]
            if let room = m["room"] { pairs.append(("room", room)) }
            if let ev = m["ev"] { pairs.append(("ev", ev)) }
            pairs.append(("from", .string(id)))
            pairs.append(("ts", .number(Hub.nowMs())))
            broadcast(.object(pairs))

        case "ping":
            var pairs: [(String, JSValue)] = [("t", .string("pong"))]
            if let ts = m["ts"] { pairs.append(("ts", ts)) }
            pairs.append(("now", .number(Hub.nowMs())))
            send(.object(pairs), to: c)

        default:
            break
        }
    }

    private func counts() {
        state.stage = 0; state.lens = 0
        for c in clients {
            if c.role.stringValue == "stage" { state.stage += 1 }
            if c.role.stringValue == "lens" { state.lens += 1 }
        }
    }

    private func pushState() {
        state.seq += 1
        state.primary = primaryStage
        broadcast(.object([("t", .string("state")), ("state", state.json)]))
    }

    private func broadcast(_ obj: JSValue) {
        let s = obj.stringify()
        for c in clients { c.peer.sendText(s) }
    }

    private func send(_ obj: JSValue, to c: Client) {
        c.peer.sendText(obj.stringify())
    }

    static func nowMs() -> Double {
        (Date().timeIntervalSince1970 * 1000).rounded(.down)
    }
}
