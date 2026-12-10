// ExhibitServer — 창 없이 전시 서버만 돌리는 명령줄 도구 (시험·개발용)
//   ExhibitServer [--port 8800] [--root <public 폴더>] [--no-bonjour] [--name "만지지 마시오"] [--verbose]
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

func usage() -> Never {
    print("""
    사용법: ExhibitServer [--port 8800] [--root <public 폴더>] [--no-bonjour] [--name <Bonjour 이름>] [--verbose]
      --port N      시작 포트 (사용 중이면 N+1 … N+10)
      --root PATH   콘텐츠 폴더 (기본: 현재 폴더의 public)
      --no-bonjour  Bonjour(_dnt-exhibit._tcp) 알림 끄기
      --name NAME   Bonjour 서비스 이름 (기본: 만지지 마시오)
      --verbose     요청마다 한 줄씩 기록
    """)
    exit(2)
}

var args = Array(CommandLine.arguments.dropFirst())
var root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("public")
var port: UInt16 = 8800
var bonjour = true
var name: String? = nil
var verbose = false
var i = 0
while i < args.count {
    let a = args[i]
    func value() -> String { i += 1; guard i < args.count else { usage() }; return args[i] }
    switch a {
    case "--port": guard let p = UInt16(value()) else { usage() }; port = p
    case "--root": root = URL(fileURLWithPath: (value() as NSString).expandingTildeInPath)
    case "--no-bonjour": bonjour = false
    case "--name": name = value()
    case "--verbose", "-v": verbose = true
    case "-h", "--help": usage()
    default: print("알 수 없는 옵션: \(a)"); usage()
    }
    i += 1
}

var options = ExhibitServer.Options(root: root)
options.port = port
options.bonjour = bonjour
options.logRequests = verbose
if let name { options.serviceName = name }

let server = ExhibitServer(options: options)
server.log = { line in print(line) }
server.start { result in
    switch result {
    case .success(let p):
        print("만지지 마시오 · 전시 서버 (Swift)")
        print("  콘텐츠: \(server.rootDirectory)")
        print("  모니터: http://localhost:\(p)/stage/")
        for u in server.lensURLs() { print("  iPad 렌즈: \(u)") }
    case .failure(let e):
        print("서버를 시작할 수 없습니다: \(e)")
        exit(1)
    }
}

let sigs = [SIGINT, SIGTERM]
var sources: [DispatchSourceSignal] = []
for s in sigs {
    signal(s, SIG_IGN)
    let src = DispatchSource.makeSignalSource(signal: s, queue: .main)
    src.setEventHandler {
        print("종료")
        server.stop()
        exit(0)
    }
    src.resume()
    sources.append(src)
}
dispatchMain()
