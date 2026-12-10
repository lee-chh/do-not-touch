import ARKit
import UIKit
import Vision

/// Detects a bright portrait-ish rectangle (e.g. a phone screen) at ~10 Hz and
/// reports its corners in web-view CSS pixels.
final class ScreenDetector {
    var send: ((String) -> Void)?
    /// Called on main: returns interface orientation and web view size (points == CSS px).
    var viewInfo: (() -> (UIInterfaceOrientation, CGSize)?)?

    private let queue = DispatchQueue(label: "lens.detector", qos: .userInitiated)
    private var busy = false
    private var lastRun: CFTimeInterval = 0
    private var lastHit: CFTimeInterval = 0
    private var sentNull = true
    /// 모니터 화면의 가로/세로 비율(웹에서 알려줌). 후보 선택에 사용
    var targetAspect: Double = 16.0 / 9.0
    /// 모니터 화면 모서리 QR 마커 payload 목록(웹에서 알려줌). 비어 있지 않으면 QR 기반으로만 동작
    var markerIDs: Set<String> = []
    private var lastMarkerHit: CFTimeInterval = 0
    private var sentMarkersNull = true
    private var lastQuad: [CGPoint]? = nil   // 직전 선택 사각형(시간적 일관성·평활화용)
    private var lastQuadTime: CFTimeInterval = 0
    private var orientation: UIInterfaceOrientation = .landscapeRight
    private var viewSize: CGSize = .zero

    /// Called from ARSession delegate (main thread).
    func process(_ frame: ARFrame) {
        if let info = viewInfo?() { orientation = info.0; viewSize = info.1 }
        let now = CACurrentMediaTime()
        guard !busy, now - lastRun >= 0.066, viewSize.width > 0 else { return }
        busy = true
        lastRun = now
        let buffer = frame.capturedImage
        let transform = frame.displayTransform(for: orientation, viewportSize: viewSize)
        let size = viewSize
        queue.async { [weak self] in
            self?.detect(buffer, transform: transform, size: size, time: now)
        }
    }

    private func detect(_ buffer: CVPixelBuffer, transform: CGAffineTransform, size: CGSize, time: CFTimeInterval) {
        defer { DispatchQueue.main.async { self.busy = false } }
        if !markerIDs.isEmpty { detectMarkers(buffer, transform: transform, size: size, time: time); return }
        let req = VNDetectRectanglesRequest()
        req.minimumAspectRatio = 0.4
        req.maximumAspectRatio = 0.85
        req.minimumSize = 0.06
        req.minimumConfidence = 0.5
        req.maximumObservations = 6
        req.quadratureTolerance = 25
        do {
            try VNImageRequestHandler(cvPixelBuffer: buffer, orientation: .up, options: [:]).perform([req])
        } catch { return }
        let obs = req.results ?? []
        // Vision: normalized, origin bottom-left -> image normalized origin top-left -> view.
        func map(_ p: CGPoint) -> CGPoint {
            let n = CGPoint(x: p.x, y: 1 - p.y).applying(transform)
            return CGPoint(x: n.x * size.width, y: n.y * size.height)
        }
        func ordered(_ o: VNRectangleObservation) -> [CGPoint] {
            let pts = [o.topLeft, o.topRight, o.bottomRight, o.bottomLeft].map(map)
            let tl = pts.min { $0.x + $0.y < $1.x + $1.y }!
            let br = pts.max { $0.x + $0.y < $1.x + $1.y }!
            let tr = pts.max { $0.x - $0.y < $1.x - $1.y }!
            let bl = pts.min { $0.x - $0.y < $1.x - $1.y }!
            return [tl, tr, br, bl]
        }
        let prev = lastQuad
        let prevAge = time - lastQuadTime
        // 점수: 밝기 + 직전 사각형과의 근접(일관성) − 화면 가장자리에 닿음(잘린 사각형) 
        func score(_ o: VNRectangleObservation) -> Double {
            let b = brightness(o, buffer) / 255.0
            let r = redness(o, buffer)                 // 전시 화면은 붉은 흙벽 톤 → Cr 높음
            // 화면 비율 일치(짧은변/긴변)
            let want = min(targetAspect, 1 / targetAspect)
            let bbw = Double(o.boundingBox.width) * Double(CVPixelBufferGetWidth(buffer)), bbh = Double(o.boundingBox.height) * Double(CVPixelBufferGetHeight(buffer))
            let have = min(bbw, bbh) / max(bbw, bbh, 1)
            let aspectMatch = max(0, 1 - abs(have - want) / 0.25)
            let sizeNorm = min(1, Double(o.boundingBox.width * o.boundingBox.height) / 0.25)
            let q = ordered(o)
            var near = 0.0
            if let prev, prevAge < 1.5 {
                let d = zip(q, prev).map { hypot($0.x - $1.x, $0.y - $1.y) }.max() ?? 1e9
                near = max(0, 1 - d / (size.width * 0.25))
            }
            let bb = o.boundingBox
            let edge = (bb.minX < 0.01 || bb.minY < 0.01 || bb.maxX > 0.99 || bb.maxY > 0.99) ? 1.0 : 0.0
            return 0.4 * b + 1.4 * r + 0.7 * aspectMatch + 0.4 * sizeNorm + 0.8 * near - 0.6 * edge + 0.2 * Double(o.confidence)
        }
        let best = obs.max { score($0) < score($1) }

        var js: String?
        if let o = best {
            var q = ordered(o)
            // 네이티브 평활화(가벼운 EMA): 직전 사각형과 가까우면 섞는다
            if let prev, prevAge < 0.5 {
                let d = zip(q, prev).map { hypot($0.x - $1.x, $0.y - $1.y) }.max() ?? 0
                if d < size.width * 0.12 { q = zip(q, prev).map { CGPoint(x: $1.x + ($0.x - $1.x) * 0.45, y: $1.y + ($0.y - $1.y) * 0.45) } }
            }
            lastQuad = q; lastQuadTime = time
            let arr = q.flatMap { [$0.x, $0.y] }.map { String(format: "%.1f", $0) }.joined(separator: ",")
            js = "window.__native&&window.__native.quad&&window.__native.quad([\(arr)],\(String(format: "%.3f", o.confidence)))"
        }
        DispatchQueue.main.async {
            if let js {
                self.lastHit = time
                self.sentNull = false
                self.send?(js)
            } else if !self.sentNull, CACurrentMediaTime() - self.lastHit > 2.0 {
                self.sentNull = true
                self.send?("window.__native&&window.__native.quad&&window.__native.quad(null)")
            }
        }
    }

    /// QR 마커 검출: 알려진 payload의 QR마다 네 꼭짓점(뷰 CSS px, QR 자체 기준 TL,TR,BR,BL)을 보낸다.
    private func detectMarkers(_ buffer: CVPixelBuffer, transform: CGAffineTransform, size: CGSize, time: CFTimeInterval) {
        let req = VNDetectBarcodesRequest()
        req.symbologies = [.qr]
        do { try VNImageRequestHandler(cvPixelBuffer: buffer, orientation: .up, options: [:]).perform([req]) } catch { return }
        func map(_ p: CGPoint) -> CGPoint {
            let n = CGPoint(x: p.x, y: 1 - p.y).applying(transform)
            return CGPoint(x: n.x * size.width, y: n.y * size.height)
        }
        var items: [String] = []
        for o in req.results ?? [] {
            guard let id = o.payloadStringValue, markerIDs.contains(id) else { continue }
            let pts = [o.topLeft, o.topRight, o.bottomRight, o.bottomLeft].map(map)
            let arr = pts.flatMap { [$0.x, $0.y] }.map { String(format: "%.1f", $0) }.joined(separator: ",")
            items.append("{\"id\":\"\(id)\",\"pts\":[\(arr)]}")
        }
        DispatchQueue.main.async {
            if !items.isEmpty {
                self.lastMarkerHit = time; self.sentMarkersNull = false
                self.send?("window.__native&&window.__native.markers&&window.__native.markers([\(items.joined(separator: ","))])")
            } else if !self.sentMarkersNull, CACurrentMediaTime() - self.lastMarkerHit > 1.5 {
                self.sentMarkersNull = true
                self.send?("window.__native&&window.__native.markers&&window.__native.markers(null)")
            }
        }
    }

    /// Mean red chroma (Cr, plane 1 of the biplanar YCbCr buffer) inside the box, 0 = neutral/blue, 1 = strongly red.
    private func redness(_ o: VNRectangleObservation, _ buffer: CVPixelBuffer) -> Double {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard CVPixelBufferGetPlaneCount(buffer) > 1,
              let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 1) else { return 0 }
        let w = CVPixelBufferGetWidthOfPlane(buffer, 1)
        let h = CVPixelBufferGetHeightOfPlane(buffer, 1)
        let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 1)
        let ptr = base.assumingMemoryBound(to: UInt8.self)
        let bb = o.boundingBox
        var sum = 0.0, n = 0.0
        for i in 1...8 {
            for j in 1...8 {
                let nx = bb.minX + bb.width * (Double(i) / 9.0)
                let ny = 1 - (bb.minY + bb.height * (Double(j) / 9.0))
                let x = min(max(Int(nx * Double(w)), 0), w - 1)
                let y = min(max(Int(ny * Double(h)), 0), h - 1)
                let cr = Double(ptr[y * stride + x * 2 + 1])   // Cb, Cr interleaved
                sum += cr; n += 1
            }
        }
        let mean = n > 0 ? sum / n : 128
        return min(1, max(0, (mean - 128) / 40))
    }

    /// Mean luma (plane 0 of the YCbCr buffer) sampled on a grid inside the bounding box.
    private func brightness(_ o: VNRectangleObservation, _ buffer: CVPixelBuffer) -> Double {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard CVPixelBufferGetPlaneCount(buffer) > 0,
              let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) else { return 0 }
        let w = CVPixelBufferGetWidthOfPlane(buffer, 0)
        let h = CVPixelBufferGetHeightOfPlane(buffer, 0)
        let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
        let ptr = base.assumingMemoryBound(to: UInt8.self)
        let bb = o.boundingBox
        var sum = 0.0, n = 0.0
        for i in 1...8 {
            for j in 1...8 {
                let nx = bb.minX + bb.width * (Double(i) / 9.0)
                let ny = 1 - (bb.minY + bb.height * (Double(j) / 9.0))
                let x = min(max(Int(nx * Double(w)), 0), w - 1)
                let y = min(max(Int(ny * Double(h)), 0), h - 1)
                sum += Double(ptr[y * stride + x]); n += 1
            }
        }
        return n > 0 ? sum / n : 0
    }
}
