import AVFoundation
import CoreMotion
import Foundation

/// Motion (30 Hz) + mic level (20 Hz). Calls `send(js)` on the main thread.
final class SensorBridge {
    var send: ((String) -> Void)?
    private let motion = CMMotionManager()
    private let engine = AVAudioEngine()
    private var lastMicSend: CFTimeInterval = 0
    private var micStarted = false

    static func r(_ v: Double) -> String { String(format: "%.4f", v.isFinite ? v : 0) }

    func startMotion() {
        guard motion.isDeviceMotionAvailable else { return }
        motion.deviceMotionUpdateInterval = 1.0 / 30.0
        motion.startDeviceMotionUpdates(using: .xArbitraryZVertical, to: .main) { [weak self] m, _ in
            guard let m, let self else { return }
            let a = m.attitude, g = m.gravity
            let t = String(format: "%.0f", Date().timeIntervalSince1970 * 1000)
            let r = SensorBridge.r
            self.send?("window.__native&&window.__native.motion&&window.__native.motion({pitch:\(r(a.pitch)),roll:\(r(a.roll)),yaw:\(r(a.yaw)),gx:\(r(g.x)),gy:\(r(g.y)),gz:\(r(g.z)),t:\(t)})")
        }
    }

    func startMic() {
        guard !micStarted else { return }
        let start: (Bool) -> Void = { [weak self] granted in
            DispatchQueue.main.async { if granted { self?.startEngine() } }
        }
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission(completionHandler: start)
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission(start)
        }
    }

    private func startEngine() {
        guard !micStarted else { return }
        do {
            let s = AVAudioSession.sharedInstance()
            try s.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .mixWithOthers])
            try s.setActive(true)
            let input = engine.inputNode
            let fmt = input.outputFormat(forBus: 0)
            guard fmt.sampleRate > 0, fmt.channelCount > 0 else { print("[Lens] mic format invalid"); return }
            input.installTap(onBus: 0, bufferSize: 1024, format: fmt) { [weak self] buf, _ in
                guard let ch = buf.floatChannelData?[0] else { return }
                let n = Int(buf.frameLength)
                if n == 0 { return }
                var sum: Float = 0
                for i in 0..<n { sum += ch[i] * ch[i] }
                let rms = sqrt(sum / Float(n))
                let db = 20 * log10(max(rms, 1e-7))
                let level = min(max((db + 50) / 40, 0), 1)
                DispatchQueue.main.async {
                    guard let self else { return }
                    let now = CACurrentMediaTime()
                    if now - self.lastMicSend < 0.05 { return }
                    self.lastMicSend = now
                    self.send?("window.__native&&window.__native.mic&&window.__native.mic(\(String(format: "%.4f", level)))")
                }
            }
            engine.prepare()
            try engine.start()
            micStarted = true
        } catch {
            print("[Lens] mic error: \(error)")
        }
    }
}
