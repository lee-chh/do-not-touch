// TimeSync.swift — 시계 보정: 전시용 맥의 시계가 틀려 있어도(시간대 설정 오류·시계 어긋남) 관람 시간 전환이 정확하도록,
// 인터넷의 믿을 수 있는 시각(HTTPS HEAD 응답의 Date 헤더)과 맥 시계의 차이를 잰다. server.mjs의 /api/time과 같은 동작.
// GET /api/time → {"ok":true,"now":<맥 시계 ms>,"offset":<진짜 시각 - 맥 시각 ms, 모르면 null>,"src":"<주소>","checkedAt":<ms|null>,"rtt":<ms|null>}
// 서버가 켜질 때와 그 뒤 10분마다(실패하면 1분 뒤) 잰다. 후보 주소는 차례로 시도, 3초 시간 초과.
// 시험용 환경 변수 DNT_TIME_URLS(쉼표로 구분)가 있으면 그 주소들을 쓴다.
import Foundation

enum TimeSync {
    private static let lock = NSLock()
    private static var offset: Double?          // ms
    private static var src: String?
    private static var checkedAt: Double?        // ms (맥 시계)
    private static var rtt: Double?              // ms
    private static var started = false
    private static let queue = DispatchQueue(label: "kr.bongani.ExhibitMac.timesync")

    static var urls: [URL] {
        if let e = ProcessInfo.processInfo.environment["DNT_TIME_URLS"], !e.isEmpty {
            return e.split(separator: ",").compactMap { URL(string: $0.trimmingCharacters(in: .whitespaces)) }
        }
        return ["https://www.apple.com", "https://www.google.com", "https://www.cloudflare.com"].compactMap(URL.init(string:))
    }

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 3; c.timeoutIntervalForResource = 3
        c.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        c.urlCache = nil
        return URLSession(configuration: c)
    }()

    private static let dateParser: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "GMT")
        f.dateFormat = "EEE, dd MMM yyyy HH:mm:ss zzz"   // RFC 1123, 예: Thu, 26 Nov 2026 08:46:09 GMT
        return f
    }()

    static func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

    /// 서버가 켜질 때 한 번 부른다. 곧바로 재고, 성공하면 10분 뒤, 실패하면 1분 뒤 다시 잰다.
    static func start() {
        lock.lock(); let already = started; started = true; lock.unlock()
        if already { return }
        check()
    }

    private static func schedule(after sec: Double) {
        queue.asyncAfter(deadline: .now() + sec) { check() }
    }

    private static func check() {
        attempt(urls, 0)
    }

    private static func attempt(_ list: [URL], _ i: Int) {
        guard i < list.count else { schedule(after: 60); return }   // 모두 실패: 오프라인으로 보고 1분 뒤 다시(이전 값은 지움)
        var req = URLRequest(url: list[i]); req.httpMethod = "HEAD"; req.timeoutInterval = 3
        let sent = nowMs()
        session.dataTask(with: req) { _, resp, err in
            let recv = nowMs()
            if err == nil, let http = resp as? HTTPURLResponse,
               let ds = http.value(forHTTPHeaderField: "Date"), let d = dateParser.date(from: ds) {
                let r = recv - sent
                let truth = d.timeIntervalSince1970 * 1000 + 500      // Date 헤더는 초 단위 → 가운데 값
                let off = truth - (sent + r / 2)
                lock.lock(); offset = off.rounded(); src = list[i].absoluteString; checkedAt = recv.rounded(); rtt = r.rounded(); lock.unlock()
                schedule(after: 600)
            } else {
                if i == list.count - 1 { lock.lock(); offset = nil; src = nil; rtt = nil; checkedAt = nil; lock.unlock() }
                attempt(list, i + 1)
            }
        }.resume()
    }

    static func response() -> Data {
        lock.lock(); let o = offset, s = src, c = checkedAt, r = rtt; lock.unlock()
        let obj: [String: Any] = [
            "ok": true,
            "now": Int64(nowMs().rounded()),
            "offset": o.map { Int64($0) as Any } ?? NSNull(),
            "src": s.map { $0 as Any } ?? NSNull(),
            "checkedAt": c.map { Int64($0) as Any } ?? NSNull(),
            "rtt": r.map { Int64($0) as Any } ?? NSNull(),
        ]
        return (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{\"ok\":false}".utf8)
    }
}
