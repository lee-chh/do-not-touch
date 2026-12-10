// ExhibitServer.swift — 「만지지 마시오」 전시 서버 (server.mjs를 Swift + Network.framework로 옮긴 것).
// 한 포트에서 정적 파일(HTTP/1.1)과 WebSocket(/ws)을 함께 받고, Bonjour(_dnt-exhibit._tcp)로 자신을 알린다.
// 앱(만지지 마시오 전시.app)과 명령줄 도구(ExhibitServer)가 이 코드를 같이 쓴다.
import Foundation
import Network
import Darwin

public final class ExhibitServer {
    public struct Options {
        public var root: URL
        public var port: UInt16 = 8800
        /// 포트가 사용 중이면 port+1 … port+(attempts-1) 까지 차례로 시도 (기본 8800…8810)
        public var attempts: Int = 11
        public var bonjour = true
        public var serviceName = "만지지 마시오"
        public var serviceType = "_dnt-exhibit._tcp"
        public var logRequests = false

        public init(root: URL) { self.root = root }
    }

    public enum StartError: Error, CustomStringConvertible {
        case noFreePort(first: UInt16, last: UInt16)
        case rootMissing(String)
        public var description: String {
            switch self {
            case .noFreePort(let a, let b): return "포트 \(a)–\(b)를 모두 쓸 수 없습니다."
            case .rootMissing(let p): return "콘텐츠 폴더가 없습니다: \(p)"
            }
        }
    }

    public let options: Options
    let hub = Hub()
    public var log: (String) -> Void = { print($0) } {
        didSet { hub.log = log }
    }
    /// 실제로 연 포트 (start 완료 뒤)
    public private(set) var port: UInt16 = 0
    /// Bonjour에 실제로 등록된 이름 (이름이 겹치면 macOS가 "(2)" 등을 붙인다)
    public var advertisedName: String? { lock.lock(); defer { lock.unlock() }; return _advertisedName }
    public var bonjourActive: Bool { lock.lock(); defer { lock.unlock() }; return _bonjourActive }
    private var _advertisedName: String?
    private var _bonjourActive = false

    private let queue = DispatchQueue(label: "kr.bongani.exhibit.server")
    private let connectionTarget = DispatchQueue(label: "kr.bongani.exhibit.connections", attributes: .concurrent)
    private var listener: NWListener?
    private var connections: [ObjectIdentifier: HTTPConnection] = [:]
    private let lock = NSLock()
    private let rootPath: String

    public init(options: Options) {
        self.options = options
        var r = options.root.standardizedFileURL.path
        while r.count > 1 && r.hasSuffix("/") { r.removeLast() }
        self.rootPath = r
        hub.log = log
    }

    // MARK: 시작·종료

    public func start(_ completion: @escaping (Result<UInt16, StartError>) -> Void) {
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: rootPath, isDirectory: &isDir), isDir.boolValue else {
            completion(.failure(.rootMissing(rootPath)))
            return
        }
        TimeSync.start()   // 시계 보정: 인터넷 시각과의 차이를 재기 시작(/api/time)
        queue.async { self.tryPort(index: 0, bonjour: self.options.bonjour, completion) }
    }

    public func stop() {
        queue.sync {
            listener?.stateUpdateHandler = nil
            listener?.cancel()
            listener = nil
        }
        lock.lock()
        let all = Array(connections.values)
        connections.removeAll()
        lock.unlock()
        for c in all { c.closeAsync() }
    }

    private func tryPort(index: Int, bonjour: Bool, _ completion: @escaping (Result<UInt16, StartError>) -> Void) {
        let first = options.port
        let lastValue = min(Int(first) + options.attempts - 1, 65535)
        let candidateValue = Int(first) + index
        guard index < options.attempts, candidateValue <= lastValue, let nwPort = NWEndpoint.Port(rawValue: UInt16(candidateValue)) else {
            completion(.failure(.noFreePort(first: first, last: UInt16(lastValue))))
            return
        }
        let candidate = UInt16(candidateValue)
        if !Self.portIsFree(candidate) {
            log("포트 \(candidate) 사용 중 → 다음 포트 시도")
            tryPort(index: index + 1, bonjour: bonjour, completion)
            return
        }

        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.enableKeepalive = true   // 사라진 iPad 연결을 30초 안에 정리
        tcp.keepaliveIdle = 10
        tcp.keepaliveInterval = 5
        tcp.keepaliveCount = 3
        let params = NWParameters(tls: nil, tcp: tcp)
        params.allowLocalEndpointReuse = false
        params.includePeerToPeer = false

        let l: NWListener
        do {
            l = try NWListener(using: params, on: nwPort)
        } catch {
            log("포트 \(candidate) 열기 실패: \(error) → 다음 포트 시도")
            tryPort(index: index + 1, bonjour: bonjour, completion)
            return
        }
        if bonjour {
            let txt = Self.txtRecord([("port", "\(candidate)"), ("path", "/lens/")])
            l.service = NWListener.Service(name: options.serviceName, type: options.serviceType, domain: nil, txtRecord: txt)
            l.serviceRegistrationUpdateHandler = { [weak self] change in
                guard let self else { return }
                switch change {
                case .add(let endpoint):
                    if case .service(let name, let type, _, _) = endpoint {
                        self.lock.lock(); self._advertisedName = name; self._bonjourActive = true; self.lock.unlock()
                        self.log("Bonjour 알림: \"\(name)\" \(type) 포트 \(candidate)")
                    }
                case .remove:
                    self.lock.lock(); self._bonjourActive = false; self.lock.unlock()
                @unknown default:
                    break
                }
            }
        }
        var settled = false
        l.stateUpdateHandler = { [weak self] st in
            guard let self else { return }
            switch st {
            case .ready:
                guard !settled else { return }
                settled = true
                self.listener = l
                self.port = candidate
                completion(.success(candidate))
            case .failed(let err):
                l.stateUpdateHandler = nil
                l.cancel()
                if !settled {
                    settled = true
                    if case .dns = err, bonjour {
                        // Bonjour 등록이 막혀도(로컬 네트워크 권한 등) 서버는 연다
                        self.log("Bonjour 등록 실패(\(err)) → Bonjour 없이 같은 포트로 다시 시도")
                        self.tryPort(index: index, bonjour: false, completion)
                    } else {
                        self.log("포트 \(candidate) 실패: \(err) → 다음 포트 시도")
                        self.tryPort(index: index + 1, bonjour: bonjour, completion)
                    }
                } else {
                    // 이미 열려 있던 리스너가 죽음 → 같은 포트로 다시 연다
                    self.log("서버 리스너 오류: \(err) → 2초 뒤 다시 엶")
                    self.listener = nil
                    self.queue.asyncAfter(deadline: .now() + 2) {
                        self.tryPort(index: index, bonjour: bonjour) { r in
                            if case .failure(let e) = r { self.log("다시 열기 실패: \(e)") }
                        }
                    }
                }
            default:
                break
            }
        }
        l.newConnectionHandler = { [weak self] c in self?.accept(c) }
        l.start(queue: queue)
    }

    private func accept(_ c: NWConnection) {
        let q = DispatchQueue(label: "kr.bongani.exhibit.conn", target: connectionTarget)
        let hc = HTTPConnection(connection: c, queue: q, server: self, root: rootPath, logRequests: options.logRequests, log: log)
        lock.lock()
        connections[ObjectIdentifier(hc)] = hc
        lock.unlock()
        hc.start()
    }

    func remove(_ c: HTTPConnection) {
        lock.lock()
        connections.removeValue(forKey: ObjectIdentifier(c))
        lock.unlock()
    }

    // MARK: 정보

    /// iPad 렌즈 주소들 (IP별 + 맥이름.local)
    public func lensURLs() -> [String] {
        let p = port
        return NetInfo.externalIPv4().map { "http://\($0):\(p)/lens/" } + ["http://\(NetInfo.localHostName()):\(p)/lens/"]
    }

    public var stageURL: URL { URL(string: "http://127.0.0.1:\(port)/stage/")! }

    public var rootDirectory: String { rootPath }

    /// (모니터 수, 렌즈 수)
    public func clientCounts() -> (stage: Int, lens: Int) {
        let s = hub.snapshot()
        return (s.stage, s.lens)
    }

    // MARK: 도우미

    /// DNS-SD TXT 레코드 (길이 바이트 + "key=value")
    static func txtRecord(_ pairs: [(String, String)]) -> Data {
        var d = Data()
        for (k, v) in pairs {
            let entry = Array("\(k)=\(v)".utf8).prefix(255)
            d.append(UInt8(entry.count))
            d.append(contentsOf: entry)
        }
        return d
    }

    /// 다른 프로그램(예: node server.mjs)이 이미 그 포트를 듣고 있는지 BSD 소켓으로 먼저 확인한다.
    /// SO_REUSEADDR만 켜서 TIME_WAIT은 통과하고, 실제로 듣고 있는 소켓과는 겹치지 않게 한다.
    static func portIsFree(_ port: UInt16) -> Bool {
        func probe(_ family: Int32) -> Bool {
            let fd = socket(family, SOCK_STREAM, IPPROTO_TCP)
            if fd < 0 { return true } // 그 주소 체계가 없으면 문제 삼지 않음
            defer { Darwin.close(fd) }
            var yes: Int32 = 1
            setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
            if family == AF_INET {
                var addr = sockaddr_in()
                addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
                addr.sin_family = sa_family_t(AF_INET)
                addr.sin_port = port.bigEndian
                addr.sin_addr = in_addr(s_addr: INADDR_ANY)
                return withUnsafePointer(to: &addr) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) == 0 }
                }
            } else {
                setsockopt(fd, IPPROTO_IPV6, IPV6_V6ONLY, &yes, socklen_t(MemoryLayout<Int32>.size))
                var addr = sockaddr_in6()
                addr.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size)
                addr.sin6_family = sa_family_t(AF_INET6)
                addr.sin6_port = port.bigEndian
                addr.sin6_addr = in6addr_any
                return withUnsafePointer(to: &addr) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in6>.size)) == 0 }
                }
            }
        }
        return probe(AF_INET) && probe(AF_INET6)
    }
}
