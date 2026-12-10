// MIME.swift — server.mjs의 MIME 표와 같다(ES 모듈은 반드시 text/javascript).
// 표에 없는 확장자는 application/octet-stream. server.mjs 표 아래쪽은 앞으로 쓸 수 있는 형식을 덧붙인 것.
import Foundation

enum MIME {
    static let table: [String: String] = [
        // ---- server.mjs와 같은 항목 ----
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".gltf": "model/gltf+json",
        ".bin": "application/octet-stream",
        ".glb": "model/gltf-binary",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".ply": "application/octet-stream",
        ".obj": "text/plain; charset=utf-8",
        ".mtl": "text/plain; charset=utf-8",
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".svg": "image/svg+xml",
        ".txt": "text/plain; charset=utf-8",
        ".md": "text/plain; charset=utf-8",
        // ---- 덧붙인 항목 (server.mjs에서는 octet-stream) ----
        ".wasm": "application/wasm",
        ".gif": "image/gif",
        ".ico": "image/x-icon",
        ".avif": "image/avif",
        ".ktx2": "image/ktx2",
        ".hdr": "application/octet-stream",
        ".mp4": "video/mp4",
        ".m4v": "video/mp4",
        ".webm": "video/webm",
        ".m4a": "audio/mp4",
        ".aac": "audio/aac",
        ".ogg": "audio/ogg",
        ".woff": "font/woff",
        ".woff2": "font/woff2",
        ".ttf": "font/ttf",
        ".otf": "font/otf",
        ".csv": "text/csv; charset=utf-8",
        ".xml": "application/xml; charset=utf-8",
        ".map": "application/json; charset=utf-8",
    ]

    /// path.extname(file).toLowerCase() 와 같은 방식으로 확장자를 뽑는다
    static func type(forPath path: String) -> String {
        let name = path.split(separator: "/").last.map(String.init) ?? path
        guard let dot = name.lastIndex(of: "."), dot != name.startIndex else { return "application/octet-stream" }
        let ext = name[dot...].lowercased()
        return table[ext] ?? "application/octet-stream"
    }
}
