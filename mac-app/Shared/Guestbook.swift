// Guestbook.swift — 방명록: 관람을 마친 관람객의 글을 이 맥에 파일로 남긴다(server.mjs의 /api/guestbook과 같은 동작).
// 저장 위치: ~/Library/Application Support/만지지마시오/방명록/ (콘텐츠 폴더를 바꿔 끼워도 지워지지 않는다)
//   guestbook.jsonl — 한 줄에 글 하나(JSON), 방명록.csv — 엑셀로 바로 여는 표(UTF-8 BOM)
// 시험용으로 환경 변수 DNT_GUESTBOOK_DIR이 있으면 그 폴더를 쓴다.
import Foundation

enum Guestbook {
    private static let queue = DispatchQueue(label: "kr.bongani.ExhibitMac.guestbook")

    static var directory: URL {
        if let d = ProcessInfo.processInfo.environment["DNT_GUESTBOOK_DIR"], !d.isEmpty { return URL(fileURLWithPath: d, isDirectory: true) }
        return FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/만지지마시오/방명록", isDirectory: true)
    }

    private static func json(_ obj: Any) -> Data { (try? JSONSerialization.data(withJSONObject: obj, options: [])) ?? Data("{}".utf8) }
    private static func clip(_ v: Any?, _ n: Int) -> String {
        let s = (v as? String ?? "").replacingOccurrences(of: "\u{0}", with: "")
        return String(s.prefix(n)).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private static func stamp() -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "ko_KR"); f.dateFormat = "yyyy-MM-dd HH:mm:ss"; return f.string(from: Date())
    }
    private static func csvq(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" }

    /// POST 본문(JSON {name, message, visited}) → (상태 코드, 응답 JSON)
    static func append(_ body: Data) -> (Int, Data) {
        guard let o = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { return (400, json(["ok": false, "error": "bad json"])) }
        let name = clip(o["name"], 40), message = clip(o["message"], 600)
        let visited = ((o["visited"] as? [Any]) ?? []).prefix(20).map { String(($0 as? String ?? "").prefix(24)) }
        if name.isEmpty && message.isEmpty { return (400, json(["ok": false, "error": "empty"])) }
        let rec: [String: Any] = ["ts": stamp(), "name": name, "message": message, "visited": Array(visited)]
        return queue.sync {
            do {
                let dir = directory
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                var line = json(rec); line.append(10)
                try appendData(line, to: dir.appendingPathComponent("guestbook.jsonl"))
                let csv = dir.appendingPathComponent("방명록.csv")
                if !FileManager.default.fileExists(atPath: csv.path) {
                    let head = "\u{FEFF}" + ["시각", "이름", "남긴 글", "본 작품"].map(csvq).joined(separator: ",") + "\r\n"
                    try Data(head.utf8).write(to: csv)
                }
                let row = [rec["ts"] as! String, name, message, visited.joined(separator: " ")].map(csvq).joined(separator: ",") + "\r\n"
                try appendData(Data(row.utf8), to: csv)
                return (200, json(["ok": true]))
            } catch {
                return (500, json(["ok": false, "error": "\(error.localizedDescription)"]))
            }
        }
    }

    /// GET → 최근 300개
    static func list() -> (Int, Data) {
        queue.sync {
            let url = directory.appendingPathComponent("guestbook.jsonl")
            let text = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
            let lines = text.split(separator: "\n").map(String.init)
            let entries: [Any] = lines.suffix(300).compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) }
            return (200, json(["ok": true, "count": lines.count, "entries": entries]))
        }
    }

    private static func appendData(_ data: Data, to url: URL) throws {
        if let h = try? FileHandle(forWritingTo: url) {
            defer { try? h.close() }
            try h.seekToEnd(); try h.write(contentsOf: data)
        } else {
            try data.write(to: url)
        }
    }
}
