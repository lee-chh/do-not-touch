// ContentLocator.swift — 어느 public 폴더를 보여 줄지 고른다 (먼저 맞는 것):
//   1) .app 옆의 public 폴더   2) ~/Documents/만지지마시오/public   3) 앱 안의 Contents/Resources/public
// (개발용으로 --root 경로를 주면 그것이 먼저)
import Foundation
import Darwin

enum ContentLocator {
    struct Found {
        let url: URL
        let label: String
    }

    struct Attempt {
        let path: String
        let label: String
        let status: String
    }

    static func locate(override: String?) -> (found: Found?, attempts: [Attempt]) {
        var candidates: [(URL, String)] = []
        if let override {
            candidates.append((URL(fileURLWithPath: (override as NSString).expandingTildeInPath), "명령줄에서 지정한 폴더"))
        }
        let appDir = originalBundleURL().deletingLastPathComponent()
        candidates.append((appDir.appendingPathComponent("public", isDirectory: true), "앱 옆 public 폴더"))
        let docs = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Documents/만지지마시오/public", isDirectory: true)
        candidates.append((docs, "문서 › 만지지마시오 › public"))
        if let res = Bundle.main.resourceURL {
            candidates.append((res.appendingPathComponent("public", isDirectory: true), "앱 안에 들어 있는 사본"))
        }

        var attempts: [Attempt] = []
        for (url, label) in candidates {
            let status = check(url)
            attempts.append(Attempt(path: url.path, label: label, status: status.text))
            if status == .ok { return (Found(url: url.standardizedFileURL, label: label), attempts) }
        }
        return (nil, attempts)
    }

    private enum Status: Equatable {
        case ok, missing, denied, notContent
        var text: String {
            switch self {
            case .ok: return "사용"
            case .missing: return "없음"
            case .denied: return "읽기 권한 없음 (시스템 설정 › 개인정보 보호 및 보안 › 파일 및 폴더 확인)"
            case .notContent: return "폴더는 있으나 stage/index.html이 없음"
            }
        }
    }

    /// 폴더 안에 stage/index.html을 실제로 열 수 있으면 콘텐츠 폴더로 본다.
    private static func check(_ url: URL) -> Status {
        var st = stat()
        if stat(url.path, &st) != 0 {
            return (errno == EPERM || errno == EACCES) ? .denied : .missing
        }
        guard (st.st_mode & S_IFMT) == S_IFDIR else { return .missing }
        let index = url.appendingPathComponent("stage/index.html").path
        let fd = open(index, O_RDONLY)
        if fd < 0 {
            return (errno == EPERM || errno == EACCES) ? .denied : .notContent
        }
        Darwin.close(fd)
        return .ok
    }

    /// 인증되지 않은 앱을 내려받은 그대로 열면 macOS가 앱을 임시 위치(AppTranslocation)로 옮겨 실행한다.
    /// 그때도 원래 자리(옆의 public 폴더)를 찾을 수 있게 원래 경로를 묻는다.
    static func originalBundleURL() -> URL {
        let url = Bundle.main.bundleURL
        guard isTranslocated else { return url }
        typealias Fn = @convention(c) (CFURL, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Unmanaged<CFURL>?
        if let h = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
           let sym = dlsym(h, "SecTranslocateCreateOriginalPathForURL") {
            let fn = unsafeBitCast(sym, to: Fn.self)
            if let orig = fn(url as CFURL, nil)?.takeRetainedValue() { return orig as URL }
        }
        return url
    }

    static var isTranslocated: Bool { Bundle.main.bundleURL.path.contains("/AppTranslocation/") }
}
