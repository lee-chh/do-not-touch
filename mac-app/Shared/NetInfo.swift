// NetInfo.swift — /api/info에 쓰는 IP·호스트 이름 (Node의 os.networkInterfaces / os.hostname과 같은 방식)
import Foundation
import Darwin

enum NetInfo {
    /// 켜져 있고(UP·RUNNING) 루프백이 아닌 IPv4 주소. 인터페이스 이름이 처음 나온 순서대로 묶는다(Node와 같음).
    static func externalIPv4(includeLinkLocal: Bool = false) -> [String] {
        var head: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&head) == 0, let first = head else { return [] }
        defer { freeifaddrs(head) }
        var order: [String] = []
        var byName: [String: [String]] = [:]
        var p: UnsafeMutablePointer<ifaddrs>? = first
        while let ifa = p {
            defer { p = ifa.pointee.ifa_next }
            let flags = Int32(ifa.pointee.ifa_flags)
            guard (flags & IFF_UP) != 0, (flags & IFF_RUNNING) != 0, (flags & IFF_LOOPBACK) == 0 else { continue }
            guard let sa = ifa.pointee.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET) else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let ip = String(cString: host)
            if !includeLinkLocal && ip.hasPrefix("169.254.") { continue }
            let name = String(cString: ifa.pointee.ifa_name)
            if byName[name] == nil { order.append(name); byName[name] = [] }
            byName[name]!.append(ip)
        }
        return order.flatMap { byName[$0] ?? [] }
    }

    /// gethostname() — Node의 os.hostname()과 같다 (예: "My-MacBook-Pro.local")
    static func hostName() -> String {
        var buf = [CChar](repeating: 0, count: 256)
        guard gethostname(&buf, buf.count) == 0 else { return "localhost" }
        return String(cString: buf)
    }

    /// 맥 이름.local (Bonjour 이름)
    static func localHostName() -> String {
        var h = hostName()
        if h.hasSuffix(".local") { h.removeLast(6) }
        return h + ".local"
    }

    /// /api/info 응답 본문 (server.mjs와 같은 모양·키 순서)
    static func infoJSON(port: UInt16) -> String {
        let ips = externalIPv4()
        let host = hostName()
        let obj: JSValue = .object([
            ("ips", .array(ips.map { .string($0) })),
            ("host", .string(host)),
            ("port", .number(Double(port))),
            ("lens", .array(ips.map { .string("http://\($0):\(port)/lens/") })),
            ("lensLocal", .string("http://\(localHostName()):\(port)/lens/")),
        ])
        return obj.stringify()
    }
}
