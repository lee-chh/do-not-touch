// HTTPConnection.swift — 연결 하나: HTTP/1.1 정적 파일(keep-alive, Range, 큰 파일 조각 전송) 또는 /ws WebSocket.
// server.mjs의 요청 처리와 같은 규칙: "/" → "/stage/", "…/" → "…/index.html", 경로 탈출 403,
// Cache-Control: no-cache, Access-Control-Allow-Origin: *, 없는 파일은 404 "not found: <경로>".
import Foundation
import Network
import Darwin

final class HTTPConnection: HubPeer {
    static let idleTimeout: TimeInterval = 30
    static let chunkSize = 512 * 1024
    static let maxHeaderBytes = 64 * 1024
    static let maxBodyBytes = 1024 * 1024

    struct Request {
        var method: String
        var target: String
        var version: String
        var headers: [String: String] // 이름은 소문자
        var keepAlive: Bool
        var body: [UInt8] = []
    }

    private let conn: NWConnection
    private let queue: DispatchQueue
    private weak var server: ExhibitServer?
    private let hub: Hub
    private let root: String
    private let logRequests: Bool
    private let log: (String) -> Void
    let remoteAddress: String

    private var buf: [UInt8] = []
    private var busy = false          // 응답을 보내는 중
    private var closed = false
    private var tornDown = false
    private var peerFinished = false  // 상대가 쓰기를 닫음
    private var idle: DispatchWorkItem?

    // WebSocket 상태
    private var isWebSocket = false
    private var wsOpen = false        // readyState === OPEN
    private var wsParser = WebSocketCodec.Parser()

    init(connection: NWConnection, queue: DispatchQueue, server: ExhibitServer, root: String, logRequests: Bool, log: @escaping (String) -> Void) {
        self.conn = connection
        self.queue = queue
        self.server = server
        self.hub = server.hub
        self.root = root
        self.logRequests = logRequests
        self.log = log
        switch connection.endpoint {
        case .hostPort(let host, _):
            var s = "\(host)"
            if let pct = s.firstIndex(of: "%") { s = String(s[..<pct]) }
            if s.hasPrefix("::ffff:") { s.removeFirst(7) }
            self.remoteAddress = s
        default:
            self.remoteAddress = "\(connection.endpoint)"
        }
    }

    func start() {
        conn.stateUpdateHandler = { [weak self] st in
            guard let self else { return }
            switch st {
            case .failed, .cancelled: self.close()
            default: break
            }
        }
        conn.start(queue: queue)
        armIdle()
        receive()
    }

    // MARK: 수신

    private func receive() {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 256 * 1024) { [weak self] data, _, isComplete, error in
            guard let self, !self.closed else { return }
            if let data, !data.isEmpty { self.onData(data) }
            if self.closed { return }
            if error != nil { self.close(); return }
            if isComplete {
                self.peerFinished = true
                if !self.busy || self.isWebSocket { self.close() }
                return
            }
            self.receive()
        }
    }

    private func onData(_ data: Data) {
        if isWebSocket { handleWebSocketData(data); return }
        idle?.cancel(); idle = nil
        buf.append(contentsOf: data)
        if buf.count > Self.maxHeaderBytes + Self.maxBodyBytes + 1024 && busy {
            close() // 응답 중인데 너무 많이 밀려 들어옴
            return
        }
        processRequests()
    }

    private func processRequests() {
        while !busy && !closed && !isWebSocket {
            guard let req = parseRequest() else { return }
            handle(req)
        }
    }

    private func headerEnd() -> Int? {
        let n = buf.count
        guard n >= 4 else { return nil }
        var i = 0
        while i <= n - 4 {
            if buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10 { return i }
            i += 1
        }
        return nil
    }

    /// 완성된 요청이 있으면 꺼낸다. 오류면 응답을 보내고(busy) nil.
    private func parseRequest() -> Request? {
        // 요청 사이의 빈 줄은 건너뛴다
        while buf.count >= 2 && buf[0] == 13 && buf[1] == 10 { buf.removeFirst(2) }
        guard let end = headerEnd() else {
            if buf.count > Self.maxHeaderBytes { busy = true; sendSimple(431, "Request Header Fields Too Large", keepAlive: false) }
            return nil
        }
        let head = String(decoding: buf[0..<end], as: UTF8.self)
        let lines = head.components(separatedBy: "\r\n")
        let parts = lines[0].split(separator: " ", omittingEmptySubsequences: true).map(String.init)
        guard parts.count == 3, parts[2].hasPrefix("HTTP/1.") else {
            busy = true; sendSimple(400, "Bad Request", keepAlive: false); return nil
        }
        var headers: [String: String] = [:]
        for line in lines.dropFirst() where !line.isEmpty {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            if let old = headers[name] { headers[name] = old + ", " + value } else { headers[name] = value }
        }
        if headers["transfer-encoding"] != nil {
            busy = true; sendSimple(501, "Not Implemented", keepAlive: false); return nil
        }
        let bodyLen = Int(headers["content-length"] ?? "0") ?? -1
        guard bodyLen >= 0 else { busy = true; sendSimple(400, "Bad Request", keepAlive: false); return nil }
        guard bodyLen <= Self.maxBodyBytes else { busy = true; sendSimple(413, "Payload Too Large", keepAlive: false); return nil }
        let total = end + 4 + bodyLen
        guard buf.count >= total else { return nil } // 본문을 더 기다린다
        let body = Array(buf[(end + 4)..<total])       // 방명록(POST)만 쓰고, 나머지 요청에서는 버린다
        buf.removeFirst(total)

        let version = parts[2]
        let connTokens = (headers["connection"] ?? "").lowercased().split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        let keepAlive = version == "HTTP/1.0" ? connTokens.contains("keep-alive") : !connTokens.contains("close")
        return Request(method: parts[0], target: parts[1], version: version, headers: headers, keepAlive: keepAlive, body: body)
    }

    // MARK: 요청 처리 (server.mjs의 http.createServer 콜백과 같은 순서)

    private func handle(_ req: Request) {
        busy = true
        idle?.cancel(); idle = nil

        // WebSocket 업그레이드 (Connection: upgrade + Upgrade 헤더가 있으면 ws 라이브러리로 가는 것과 같다)
        let connTokens = (req.headers["connection"] ?? "").lowercased().split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        if connTokens.contains("upgrade"), req.headers["upgrade"] != nil {
            handleUpgrade(req)
            return
        }

        var target = req.target
        if let scheme = target.range(of: "://"), target.hasPrefix("http") { // 절대 형식 → 경로만
            let afterAuthority = target[scheme.upperBound...]
            target = afterAuthority.firstIndex(of: "/").map { String(afterAuthority[$0...]) } ?? "/"
        }
        if let hash = target.firstIndex(of: "#") { target = String(target[..<hash]) }
        var rawPath = target
        var query = ""
        if let q = target.firstIndex(of: "?") { rawPath = String(target[..<q]); query = String(target[q...]) }
        guard rawPath.hasPrefix("/") else { sendSimple(400, "Bad Request", keepAlive: false, req: req); return }

        if rawPath == "/api/volume" {
            let local = ["127.0.0.1", "::1", "localhost"].contains(remoteAddress)
            let r: (Int, Data)
            if req.method == "POST" { r = local ? SystemVolume.handlePost(Data(req.body)) : (403, Data("{\"ok\":false}".utf8)) }
            else { r = (200, SystemVolume.response()) }
            sendResponse(r.0, headers: [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"), ("Content-Length", "\(r.1.count)")],
                         body: r.1, req: req)
            return
        }
        if rawPath == "/api/time" {
            let body = TimeSync.response()
            sendResponse(200, headers: [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"), ("Access-Control-Allow-Origin", "*"), ("Content-Length", "\(body.count)")],
                         body: body, req: req)
            return
        }
        if rawPath == "/api/log" {
            let r: (Int, Data)
            switch req.method {
            case "POST": r = EventLog.append(Data(req.body))
            case "GET", "HEAD": r = EventLog.tail(query)
            default: r = (405, Data("{\"ok\":false}".utf8))
            }
            sendResponse(r.0, headers: [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"), ("Access-Control-Allow-Origin", "*"), ("Content-Length", "\(r.1.count)")],
                         body: r.1, req: req)
            return
        }
        if rawPath == "/api/guestbook" {
            let r: (Int, Data)
            switch req.method {
            case "POST": r = Guestbook.append(Data(req.body))
            case "GET", "HEAD": r = Guestbook.list()
            default: r = (405, Data("{\"ok\":false}".utf8))
            }
            sendResponse(r.0, headers: [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"), ("Access-Control-Allow-Origin", "*"), ("Content-Length", "\(r.1.count)")],
                         body: r.1, req: req)
            return
        }
        if rawPath == "/api/info" {
            let port = server?.port ?? 0
            let body = Data(NetInfo.infoJSON(port: port).utf8)
            sendResponse(200, headers: [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"), ("Content-Length", "\(body.count)")],
                         body: body, req: req)
            return
        }

        guard var p = rawPath.removingPercentEncoding, !p.contains("\u{0}") else {
            sendSimple(400, "Bad Request", keepAlive: req.keepAlive, req: req); return
        }
        if p == "/" { p = "/stage/" }
        if p.hasSuffix("/") { p += "index.html" }
        guard let rel = Self.resolveInsideRoot(p) else {
            sendResponse(403, headers: [("Content-Length", "0")], body: nil, req: req) // 경로 탈출
            return
        }
        let file = rel.isEmpty ? root : root + "/" + rel
        var st = stat()
        let statOK = stat(file, &st) == 0
        let kind = st.st_mode & S_IFMT
        if !statOK || kind != S_IFREG {
            if statOK && kind == S_IFDIR && !p.hasSuffix("/") {
                // 폴더 주소에 / 가 빠졌으면 / 를 붙여 다시 오게 한다(상대 경로가 맞게)
                sendResponse(301, headers: [("Location", rawPath + "/" + query), ("Content-Length", "0")], body: nil, req: req)
                return
            }
            let body = Data(("not found: " + p).utf8)
            sendResponse(404, headers: [("Content-Type", "text/plain"), ("Content-Length", "\(body.count)")], body: body, req: req)
            return
        }
        serveFile(file, st: st, req: req)
    }

    /// "/a/./b/../c" → "a/c". 루트 위로 올라가면 nil (server.mjs: !file.startsWith(PUBLIC) → 403)
    static func resolveInsideRoot(_ p: String) -> String? {
        var stack: [Substring] = []
        for comp in p.split(separator: "/", omittingEmptySubsequences: true) {
            if comp == "." { continue }
            if comp == ".." {
                if stack.isEmpty { return nil }
                stack.removeLast()
                continue
            }
            stack.append(comp)
        }
        return stack.joined(separator: "/")
    }

    private func serveFile(_ file: String, st: stat, req: Request) {
        let size = Int64(st.st_size)
        let mtimeNs = Int64(st.st_mtimespec.tv_sec) * 1_000_000_000 + Int64(st.st_mtimespec.tv_nsec)
        let etag = "\"\(String(size, radix: 16))-\(String(mtimeNs, radix: 16))\""
        var headers: [(String, String)] = [
            ("Content-Type", MIME.type(forPath: file)),
            ("Cache-Control", "no-cache"),
            ("Access-Control-Allow-Origin", "*"),
            ("Accept-Ranges", "bytes"),
            ("ETag", etag),
            ("Last-Modified", Self.httpDate(st.st_mtimespec.tv_sec)),
        ]

        // 바뀌지 않았으면 304 (no-cache라 늘 다시 묻지만, 같으면 몸통을 다시 보내지 않는다)
        if let inm = req.headers["if-none-match"] {
            let tags = inm.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            if tags.contains("*") || tags.contains(etag) || tags.contains("W/" + etag) {
                sendResponse(304, headers: headers, body: nil, req: req)
                return
            }
        }

        var start: Int64 = 0
        var length: Int64 = size
        var status = 200
        if let range = req.headers["range"] {
            var useRange = true
            if let ifRange = req.headers["if-range"], ifRange != etag { useRange = false }
            if useRange {
                switch Self.parseRange(range, size: size) {
                case .ignore: break
                case .unsatisfiable:
                    sendResponse(416, headers: [("Content-Range", "bytes */\(size)"), ("Access-Control-Allow-Origin", "*"), ("Content-Length", "0")], body: nil, req: req)
                    return
                case .range(let s, let e):
                    start = s; length = e - s + 1; status = 206
                    headers.append(("Content-Range", "bytes \(s)-\(e)/\(size)"))
                }
            }
        }
        headers.append(("Content-Length", "\(length)"))

        if req.method == "HEAD" || length == 0 {
            sendResponse(status, headers: headers, body: nil, req: req)
            return
        }
        let fd = open(file, O_RDONLY)
        if fd < 0 {
            let denied = errno == EACCES || errno == EPERM
            let body = Data(("not found: " + file.dropFirst(root.count)).utf8)
            if denied {
                sendResponse(403, headers: [("Content-Length", "0")], body: nil, req: req)
            } else {
                sendResponse(404, headers: [("Content-Type", "text/plain"), ("Content-Length", "\(body.count)")], body: body, req: req)
            }
            return
        }
        let head = Self.responseHead(status, headers: headers, keepAlive: req.keepAlive)
        logRequest(req, status)
        conn.send(content: head, completion: .contentProcessed { [weak self] err in
            guard let self, err == nil, !self.closed else { Darwin.close(fd); self?.close(); return }
            self.pump(fd: fd, offset: start, remaining: length, keepAlive: req.keepAlive)
        })
    }

    /// 큰 파일을 조각(512KB)씩 읽어 보낸다. 앞 조각이 네트워크 스택에 넘어간 뒤 다음 조각을 읽는다(메모리 일정).
    private func pump(fd: Int32, offset: Int64, remaining: Int64, keepAlive: Bool) {
        if remaining <= 0 {
            Darwin.close(fd)
            finishResponse(keepAlive: keepAlive)
            return
        }
        let want = Int(min(Int64(Self.chunkSize), remaining))
        var chunk = Data(count: want)
        let got = chunk.withUnsafeMutableBytes { raw -> Int in
            pread(fd, raw.baseAddress, want, off_t(offset))
        }
        if got <= 0 { // 보내는 사이 파일이 줄었다 → 연결을 끊어 클라이언트가 알게 한다
            Darwin.close(fd)
            close()
            return
        }
        if got < want { chunk.count = got }
        conn.send(content: chunk, completion: .contentProcessed { [weak self] err in
            guard let self, err == nil, !self.closed else { Darwin.close(fd); self?.close(); return }
            self.pump(fd: fd, offset: offset + Int64(got), remaining: remaining - Int64(got), keepAlive: keepAlive)
        })
    }

    enum RangeResult { case ignore, unsatisfiable, range(Int64, Int64) }

    /// 단일 범위만 지원: bytes=a-b, bytes=a-, bytes=-n. 여러 범위나 잘못된 형식은 무시하고 전체(200)를 보낸다.
    static func parseRange(_ header: String, size: Int64) -> RangeResult {
        let h = header.trimmingCharacters(in: .whitespaces)
        guard h.lowercased().hasPrefix("bytes=") else { return .ignore }
        let spec = h.dropFirst(6).trimmingCharacters(in: .whitespaces)
        if spec.contains(",") { return .ignore }
        guard let dash = spec.firstIndex(of: "-") else { return .ignore }
        let a = spec[..<dash].trimmingCharacters(in: .whitespaces)
        let b = spec[spec.index(after: dash)...].trimmingCharacters(in: .whitespaces)
        let isDigits: (String) -> Bool = { !$0.isEmpty && $0.allSatisfy { $0.isASCII && $0.isNumber } }
        if a.isEmpty {
            guard isDigits(b), let n = Int64(b) else { return .ignore }
            if n == 0 || size == 0 { return .unsatisfiable }
            return .range(max(0, size - n), size - 1)
        }
        guard isDigits(a), let s = Int64(a) else { return .ignore }
        var e = size - 1
        if !b.isEmpty {
            guard isDigits(b), let v = Int64(b) else { return .ignore }
            if v < s { return .ignore }
            e = min(v, size - 1)
        }
        if s >= size { return .unsatisfiable }
        return .range(s, e)
    }

    // MARK: 응답 보내기

    static let reasons: [Int: String] = [
        101: "Switching Protocols", 200: "OK", 206: "Partial Content", 301: "Moved Permanently", 304: "Not Modified",
        400: "Bad Request", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 413: "Payload Too Large",
        416: "Range Not Satisfiable", 431: "Request Header Fields Too Large", 500: "Internal Server Error", 501: "Not Implemented",
    ]

    static func responseHead(_ status: Int, headers: [(String, String)], keepAlive: Bool) -> Data {
        var h = "HTTP/1.1 \(status) \(reasons[status] ?? "Unknown")\r\n"
        for (k, v) in headers { h += "\(k): \(v)\r\n" }
        h += "Date: \(httpDate(time(nil)))\r\n"
        h += keepAlive ? "Connection: keep-alive\r\nKeep-Alive: timeout=\(Int(idleTimeout))\r\n" : "Connection: close\r\n"
        h += "\r\n"
        return Data(h.utf8)
    }

    private func sendResponse(_ status: Int, headers: [(String, String)], body: Data?, req: Request) {
        logRequest(req, status)
        var data = Self.responseHead(status, headers: headers, keepAlive: req.keepAlive)
        if let body, req.method != "HEAD" { data.append(body) }
        let keepAlive = req.keepAlive
        conn.send(content: data, completion: .contentProcessed { [weak self] err in
            guard let self else { return }
            if err != nil { self.close(); return }
            self.finishResponse(keepAlive: keepAlive)
        })
    }

    /// 짧은 오류 응답 (요청을 끝까지 못 읽은 경우 등)
    private func sendSimple(_ status: Int, _ message: String, keepAlive: Bool, req: Request? = nil, extraHeaders: [(String, String)] = []) {
        let body = Data(message.utf8)
        var headers = extraHeaders
        headers.append(("Content-Type", "text/plain; charset=utf-8"))
        headers.append(("Content-Length", "\(body.count)"))
        var data = Self.responseHead(status, headers: headers, keepAlive: keepAlive)
        if req?.method != "HEAD" { data.append(body) }
        if let req { logRequest(req, status) }
        conn.send(content: data, completion: .contentProcessed { [weak self] err in
            guard let self else { return }
            if err != nil { self.close(); return }
            self.finishResponse(keepAlive: keepAlive)
        })
    }

    private func finishResponse(keepAlive: Bool) {
        busy = false
        if !keepAlive || closed { close(); return }
        armIdle()
        processRequests()
        // 상대가 이미 쓰기를 닫았으면, 밀려 있던 요청까지 다 답한 뒤 닫는다
        if peerFinished && !busy && !isWebSocket { close() }
    }

    private func logRequest(_ req: Request, _ status: Int) {
        if logRequests { log("\(remoteAddress) \(req.method) \(req.target) → \(status)") }
    }

    private func armIdle() {
        idle?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self, !self.busy, !self.isWebSocket else { return }
            self.close()
        }
        idle = w
        queue.asyncAfter(deadline: .now() + Self.idleTimeout, execute: w)
    }

    // MARK: WebSocket

    private func handleUpgrade(_ req: Request) {
        // ws 라이브러리(handleUpgrade/abortHandshake)와 같은 검사·응답
        func abort(_ status: Int, _ message: String, _ extra: [(String, String)] = []) {
            let body = Data(message.utf8)
            var headers = extra
            headers.append(("Content-Type", "text/html"))
            headers.append(("Content-Length", "\(body.count)"))
            sendResponse(status, headers: headers, body: body, req: Request(method: req.method, target: req.target, version: req.version, headers: req.headers, keepAlive: false))
        }
        guard req.method == "GET" else { abort(405, "Invalid HTTP method"); return }
        guard req.headers["upgrade"]?.lowercased() == "websocket" else { abort(400, "Invalid Upgrade header"); return }
        guard let key = req.headers["sec-websocket-key"], WebSocketCodec.isValidKey(key) else {
            abort(400, "Missing or invalid Sec-WebSocket-Key header"); return
        }
        let version = Int(req.headers["sec-websocket-version"] ?? "") ?? -1
        guard version == 13 || version == 8 else {
            abort(400, "Missing or invalid Sec-WebSocket-Version header", [("Sec-WebSocket-Version", "13, 8")]); return
        }
        let pathOnly = req.target.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
        guard pathOnly == "/ws" else { abort(400, "Bad Request"); return }

        var resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \(WebSocketCodec.acceptKey(for: key))\r\n"
        if let protos = req.headers["sec-websocket-protocol"],
           let first = protos.split(separator: ",").first?.trimmingCharacters(in: .whitespaces), !first.isEmpty {
            resp += "Sec-WebSocket-Protocol: \(first)\r\n"
        }
        resp += "\r\n"
        isWebSocket = true
        wsOpen = true
        busy = false
        idle?.cancel(); idle = nil
        logRequest(req, 101)
        conn.send(content: Data(resp.utf8), completion: .contentProcessed { [weak self] err in
            if err != nil { self?.close() }
        })
        hub.connected(self)
        if !buf.isEmpty { // 인사 바로 뒤에 붙어 온 프레임
            let rest = Data(buf)
            buf = []
            handleWebSocketData(rest)
        }
    }

    private func handleWebSocketData(_ data: Data) {
        for out in wsParser.feed(data) {
            switch out {
            case .message(let text):
                hub.received(text, from: self)
            case .ping(let payload):
                if wsOpen { conn.send(content: WebSocketCodec.frame(.pong, payload), completion: .contentProcessed { _ in }) }
            case .pong:
                break
            case .close(let code):
                closeWebSocket(code: code) // 받은 코드를 그대로 돌려주고 닫는다
                return
            case .protocolError(let code, let reason):
                log("WebSocket 프로토콜 오류 \(code) (\(reason)) \(remoteAddress)")
                closeWebSocket(code: code)
                return
            }
        }
    }

    private func closeWebSocket(code: UInt16?) {
        guard wsOpen else { return }
        wsOpen = false
        conn.send(content: WebSocketCodec.closeFrame(code: code), contentContext: .finalMessage, isComplete: true,
                  completion: .contentProcessed { [weak self] _ in self?.close() })
    }

    /// HubPeer — 허브 큐에서 부른다. 연결 큐로 넘겨 차례대로 보낸다.
    func sendText(_ text: String) {
        let frame = WebSocketCodec.frame(.text, Array(text.utf8))
        queue.async { [weak self] in
            guard let self, self.wsOpen, !self.closed else { return }
            self.conn.send(content: frame, completion: .contentProcessed { [weak self] err in
                if err != nil { self?.close() }
            })
        }
    }

    // MARK: 닫기

    func close() {
        guard !tornDown else { return }
        tornDown = true
        closed = true
        idle?.cancel(); idle = nil
        let wasWS = isWebSocket
        wsOpen = false
        conn.stateUpdateHandler = nil
        conn.cancel()
        if wasWS { hub.disconnected(self) }
        server?.remove(self)
    }

    /// 연결 큐 밖(서버 종료)에서 부를 때
    func closeAsync() {
        queue.async { [weak self] in self?.close() }
    }

    // MARK: 날짜

    private static let dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    private static let monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    static func httpDate(_ t: time_t) -> String {
        var tt = t
        var g = tm()
        gmtime_r(&tt, &g)
        func two(_ v: Int32) -> String { v < 10 ? "0\(v)" : "\(v)" }
        return "\(dayNames[Int(g.tm_wday)]), \(two(g.tm_mday)) \(monthNames[Int(g.tm_mon)]) \(g.tm_year + 1900) \(two(g.tm_hour)):\(two(g.tm_min)):\(two(g.tm_sec)) GMT"
    }
}
