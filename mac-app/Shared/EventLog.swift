// EventLog.swift — 관람 기록: 모니터 화면이 보내는 이벤트(튜토리얼 완료·작품 입장/퇴장 등)를 이 맥에 한 줄씩 쌓는다.
// server.mjs의 /api/log와 같은 동작. 인터넷이 없어도 되고, 나중에 원격 콘솔로 옮길 때 이 파일을 그대로 올린다.
// 저장 위치: ~/Library/Application Support/만지지마시오/기록/events.jsonl (콘텐츠 폴더를 바꿔 끼워도 지워지지 않는다)
// POST /api/log  본문 = 이벤트 하나(JSON 객체) 또는 {"events":[...]}(최대 200개, 하나당 4KB 넘으면 버림)
//   → 각 이벤트에 rt(서버가 받은 시각, 한국 시간 UTC+9 'YYYY-MM-DD HH:mm:ss')를 붙여 저장, 응답 {"ok":true,"n":저장 개수}
// GET  /api/log?tail=N (기본 200, 최대 2000) → {"ok":true,"count":전체 줄 수,"events":[최근 N개]}
// 시험용으로 환경 변수 DNT_LOG_DIR이 있으면 그 폴더를 쓴다.
import Foundation

enum EventLog {
    private static let queue = DispatchQueue(label: "kr.bongani.ExhibitMac.eventlog")
    static let maxEvents = 200, maxEventBytes = 4096

    static var directory: URL {
        if let d = ProcessInfo.processInfo.environment["DNT_LOG_DIR"], !d.isEmpty { return URL(fileURLWithPath: d, isDirectory: true) }
        return FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/만지지마시오/기록", isDirectory: true)
    }
    private static var file: URL { directory.appendingPathComponent("events.jsonl") }

    private static func json(_ obj: Any) -> Data { (try? JSONSerialization.data(withJSONObject: obj, options: [])) ?? Data("{}".utf8) }
    /// 한국 시간(UTC+9) — 맥의 시간대 설정과 상관없이
    static func koreaStamp(_ d: Date = Date()) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT: 9 * 3600)
        f.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return f.string(from: d)
    }

    static func append(_ body: Data) -> (Int, Data) {
        guard let parsed = try? JSONSerialization.jsonObject(with: body) else { return (400, json(["ok": false, "error": "bad json"])) }
        var list: [[String: Any]] = []
        if let o = parsed as? [String: Any] {
            if let arr = o["events"] as? [Any] { list = arr.prefix(maxEvents).compactMap { $0 as? [String: Any] } }
            else { list = [o] }
        } else { return (400, json(["ok": false, "error": "bad json"])) }
        let rt = koreaStamp()
        var lines = Data(), n = 0
        for var e in list {
            e["rt"] = rt
            guard JSONSerialization.isValidJSONObject(e), let d = try? JSONSerialization.data(withJSONObject: e, options: []), d.count <= maxEventBytes else { continue }
            lines.append(d); lines.append(10); n += 1
        }
        if n == 0 { return (200, json(["ok": true, "n": 0])) }
        return queue.sync {
            do {
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                if let h = try? FileHandle(forWritingTo: file) {
                    defer { try? h.close() }
                    try h.seekToEnd(); try h.write(contentsOf: lines)
                } else {
                    try lines.write(to: file)
                }
                return (200, json(["ok": true, "n": n]))
            } catch {
                return (500, json(["ok": false, "error": "\(error.localizedDescription)"]))
            }
        }
    }

    static func tail(_ query: String) -> (Int, Data) {
        var n = 200
        if let comps = URLComponents(string: "http://x/" + query),
           let v = comps.queryItems?.first(where: { $0.name == "tail" })?.value, let k = Int(v) { n = max(0, min(2000, k)) }
        return queue.sync {
            let text = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
            let lines = text.split(separator: "\n").map(String.init)
            let events: [Any] = lines.suffix(n).compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) }
            return (200, json(["ok": true, "count": lines.count, "events": events]))
        }
    }
}
