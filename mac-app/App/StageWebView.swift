// StageWebView.swift — 모니터 화면용 WKWebView 설정
import AppKit
import WebKit
import os

enum AppLog {
    static let logger = Logger(subsystem: "kr.bongani.ExhibitMac", category: "exhibit")
    static func write(_ line: String) {
        print(line)
        logger.log("\(line, privacy: .public)")
    }
}

/// 오른쪽 클릭 메뉴(새 창에서 열기·다운로드 등)를 없앤 웹 뷰
final class StageWebView: WKWebView {
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        menu.removeAllItems()
    }

    override var acceptsFirstResponder: Bool { true }

    static func make(messageHandler: WKScriptMessageHandler) -> StageWebView {
        let cfg = WKWebViewConfiguration()
        // 종소리·금관 소리가 사람의 클릭 없이도 나게 (자동 재생 허용)
        cfg.mediaTypesRequiringUserActionForPlayback = []
        // macOS의 WKWebView는 항상 인라인 재생(allowsInlineMediaPlayback은 iOS 전용) — 전체 화면 동영상으로 튀지 않게만 한다
        cfg.allowsAirPlayForMediaPlayback = false
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        if #available(macOS 12.3, *) { cfg.preferences.isElementFullscreenEnabled = true }
        cfg.suppressesIncrementalRendering = false

        // 웹 콘솔 오류를 앱 기록(Console.app의 kr.bongani.ExhibitMac)으로 넘긴다
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: logBridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.add(messageHandler, name: "dntLog")
        cfg.userContentController = ucc

        let wv = StageWebView(frame: .zero, configuration: cfg)
        wv.allowsBackForwardNavigationGestures = false // 두 손가락 좌우 쓸기는 갤러리 넘기기에 쓴다
        wv.allowsMagnification = false
        wv.allowsLinkPreview = false
        if #available(macOS 13.3, *) { wv.isInspectable = true }
        if wv.responds(to: NSSelectorFromString("_setDrawsBackground:")) || wv.responds(to: NSSelectorFromString("setDrawsBackground:")) {
            wv.setValue(false, forKey: "drawsBackground") // 불러오는 동안 흰 화면 대신 검은 창 배경
        }
        if #available(macOS 12.0, *) { wv.underPageBackgroundColor = .black }
        wv.autoresizingMask = [.width, .height]
        return wv
    }

    private static let logBridgeJS = """
    (function () {
      function post(level, msg) { try { window.webkit.messageHandlers.dntLog.postMessage(level + ' ' + msg); } catch (e) {} }
      var origError = console.error;
      console.error = function () { try { post('console.error', Array.prototype.map.call(arguments, String).join(' ')); } catch (e) {} return origError.apply(console, arguments); };
      window.addEventListener('error', function (e) {
        if (e.target && e.target !== window && (e.target.src || e.target.href)) { post('load-failed', e.target.src || e.target.href); return; }
        post('error', (e.message || '') + ' @ ' + (e.filename || '') + ':' + (e.lineno || ''));
      }, true);
      window.addEventListener('unhandledrejection', function (e) { var r = e.reason; post('unhandledrejection', r && (r.stack || r.message) || String(r)); });
    })();
    """
}

/// WKUserContentController가 처리기를 강하게 잡고 있어서 생기는 순환 참조를 끊는다
final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}
