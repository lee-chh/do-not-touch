// CloudSync.swift — 이 맥에 쌓인 관람 기록·방명록을 원격 콘솔(Supabase)로 올린다.
// 로컬 파일이 원본이고, 인터넷이 될 때만 1분마다 새로 쌓인 줄을 올린다(끊겨도 다음에 이어서 올림).
// 기록·방명록은 서버 함수(ingest_events/ingest_guestbook)로 넣고, 각 줄은 "기기-종류-줄번호"를 고유 키로 올려서, 같은 줄을 두 번 올려도 한 번만 남는다.
// 올린 위치는 ~/Library/Application Support/만지지마시오/콘솔전송.json 에 적어 둔다.
// 끄려면 환경 변수 DNT_NO_CLOUD=1.
import Foundation
import AppKit

enum CloudSync {
    // 전시 때 쓴 Supabase 프로젝트는 2026-12-03에 정지했다. 다시 쓰려면 자기 프로젝트의 REST 주소와 publishable 키를 넣는다(비어 있으면 업로드하지 않음).
    static let url = ""   // 예: "https://<project-ref>.supabase.co/rest/v1"
    static let key = ""   // 예: "sb_publishable_…" (넣기만 가능, 읽기 불가 — console/supabase/migrations 참고)
    static let device = "exhibit-mac"
    private static let queue = DispatchQueue(label: "kr.bongani.ExhibitMac.cloudsync")
    private static var timer: DispatchSourceTimer?
    private static var busy = false

    private static var stateFile: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/만지지마시오/콘솔전송.json")
    }

    static func start() {
        if url.isEmpty || key.isEmpty || ProcessInfo.processInfo.environment["DNT_NO_CLOUD"] == "1" || timer != nil { return }
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.schedule(deadline: .now() + 20, repeating: 60)
        t.setEventHandler { tick() }
        t.resume(); timer = t
    }

    private static func loadState() -> [String: Int] {
        guard let d = try? Data(contentsOf: stateFile), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Int] else { return [:] }
        return o
    }
    private static func saveState(_ s: [String: Int]) {
        if let d = try? JSONSerialization.data(withJSONObject: s) { try? d.write(to: stateFile, options: .atomic) }
    }
    private static func lines(_ file: URL) -> [String] {
        ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n", omittingEmptySubsequences: false).map(String.init).filter { !$0.isEmpty }
    }
    /// 'YYYY-MM-DD HH:mm:ss'(한국 시간) → ISO 문자열
    private static func iso(_ s: Any?) -> String {
        let v = (s as? String) ?? EventLog.koreaStamp()
        return v.replacingOccurrences(of: " ", with: "T") + "+09:00"
    }

    /// 연결된 화면 목록(내장 포함). 메인 스레드에서 읽는다.
    private static func screens() -> [[String: Any]] {
        var out: [[String: Any]] = []
        DispatchQueue.main.sync {
            for sc in NSScreen.screens {
                let id = (sc.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
                out.append(["name": sc.localizedName, "w": Int(sc.frame.width), "h": Int(sc.frame.height), "builtin": CGDisplayIsBuiltin(id) != 0])
            }
        }
        return out
    }

    private static func tick() {
        if busy { return }
        busy = true
        var state = loadState()
        let evFile = EventLog.directory.appendingPathComponent("events.jsonl")
        let gbFile = Guestbook.directory.appendingPathComponent("guestbook.jsonl")
        let ev = lines(evFile), gb = lines(gbFile)
        let evFrom = min(state["events"] ?? 0, ev.count), gbFrom = min(state["guestbook"] ?? 0, gb.count)

        var evRows: [[String: Any]] = []
        for (i, l) in ev.enumerated().dropFirst(evFrom).prefix(500) {
            guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any] else { continue }
            var r: [String: Any] = ["uid": "\(device)-e-\(i)", "device": device, "ms": (o["ms"] as? NSNumber)?.int64Value ?? 0,
                                    "at": iso(o["at"] ?? o["rt"]), "type": (o["type"] as? String) ?? "?", "data": o]
            if let v = o["visit"] as? NSNumber { r["visit"] = v.intValue }
            if let v = o["id"] as? String { r["room"] = v }
            if let v = o["dur"] as? NSNumber { r["dur"] = v.doubleValue }
            evRows.append(r)
        }
        let evTo = min(ev.count, evFrom + 500)
        var gbRows: [[String: Any]] = []
        for (i, l) in gb.enumerated().dropFirst(gbFrom) {
            guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any] else { continue }
            gbRows.append(["uid": "\(device)-g-\(i)", "device": device, "at": iso(o["ts"]),
                           "name": o["name"] ?? "", "message": o["message"] ?? "", "visited": o["visited"] ?? []])
        }
        let group = DispatchGroup()
        var okEv = evRows.isEmpty, okGb = gbRows.isEmpty
        if !evRows.isEmpty { group.enter(); post("rpc/ingest_events", evRows) { okEv = $0; group.leave() } }
        if !gbRows.isEmpty { group.enter(); post("rpc/ingest_guestbook", gbRows) { okGb = $0; group.leave() } }
        group.enter(); post("devices", [["device": device, "last_seen": iso(nil), "state": ["events": ev.count, "guestbook": gb.count, "screens": screens()]]], upsert: true) { _ in group.leave() }
        group.notify(queue: queue) {
            if okEv { state["events"] = evTo }
            if okGb { state["guestbook"] = gb.count }
            saveState(state); busy = false
        }
    }

    private static func post(_ table: String, _ rows: [[String: Any]], upsert: Bool = false, done: @escaping (Bool) -> Void) {
        guard let u = URL(string: "\(url)/\(table)" + (upsert ? "?on_conflict=device" : "")),
              JSONSerialization.isValidJSONObject(rows),
              let body = try? JSONSerialization.data(withJSONObject: table.hasPrefix("rpc/") ? ["rows": rows] as Any : rows as Any) else { return done(false) }
        var req = URLRequest(url: u, timeoutInterval: 20)
        req.httpMethod = "POST"; req.httpBody = body
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(key, forHTTPHeaderField: "apikey")
        if upsert { req.setValue("return=minimal,resolution=merge-duplicates", forHTTPHeaderField: "Prefer") }
        URLSession.shared.dataTask(with: req) { _, resp, err in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            done(err == nil && (200..<300).contains(code))
        }.resume()
    }
}
