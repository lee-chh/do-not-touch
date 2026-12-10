// SystemVolume.swift — 이 맥의 기본 출력 장치 음량·음소거를 읽고 바꾼다(소리 나는 작품에서 "소리를 올려 주세요" 안내용).
// GET /api/volume → {"ok":true,"available":true,"volume":0.0~1.0,"muted":false}
// POST /api/volume {"volume":0.5} 또는 {"muted":false} — 이 맥 안(127.0.0.1)에서 온 요청만 받는다.
// 음량 조절이 없는 출력(일부 HDMI·USB 장치)이면 available:false.
import Foundation
import CoreAudio
import AudioToolbox

enum SystemVolume {
    private static func addr(_ sel: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioDevicePropertyScopeOutput) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    }
    static func outputDevice() -> AudioDeviceID? {
        var id = AudioDeviceID(0), size = UInt32(MemoryLayout<AudioDeviceID>.size)
        var a = addr(kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal)
        return AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size, &id) == noErr && id != 0 ? id : nil
    }
    /// (음량 0~1, 음소거) — 읽을 수 없으면 nil
    static func get() -> (Float, Bool)? {
        guard let dev = outputDevice() else { return nil }
        var vol = Float32(0), size = UInt32(MemoryLayout<Float32>.size)
        var a = addr(kAudioHardwareServiceDeviceProperty_VirtualMainVolume)
        guard AudioObjectHasProperty(dev, &a), AudioObjectGetPropertyData(dev, &a, 0, nil, &size, &vol) == noErr else { return nil }
        var mute = UInt32(0); size = UInt32(MemoryLayout<UInt32>.size)
        var m = addr(kAudioDevicePropertyMute)
        if AudioObjectHasProperty(dev, &m) { _ = AudioObjectGetPropertyData(dev, &m, 0, nil, &size, &mute) }
        return (vol, mute != 0)
    }
    static func set(volume: Float?, muted: Bool?) -> Bool {
        guard let dev = outputDevice() else { return false }
        var ok = true
        if let v = volume {
            var vol = Float32(max(0, min(1, v)))
            var a = addr(kAudioHardwareServiceDeviceProperty_VirtualMainVolume)
            ok = AudioObjectSetPropertyData(dev, &a, 0, nil, UInt32(MemoryLayout<Float32>.size), &vol) == noErr && ok
        }
        if let mu = muted {
            var m = UInt32(mu ? 1 : 0)
            var a = addr(kAudioDevicePropertyMute)
            if AudioObjectHasProperty(dev, &a) { ok = AudioObjectSetPropertyData(dev, &a, 0, nil, UInt32(MemoryLayout<UInt32>.size), &m) == noErr && ok }
        }
        return ok
    }
    private static func json(_ o: [String: Any]) -> Data { (try? JSONSerialization.data(withJSONObject: o)) ?? Data("{}".utf8) }
    static func response() -> Data {
        if let (v, m) = get() { return json(["ok": true, "available": true, "volume": Double(v), "muted": m]) }
        return json(["ok": true, "available": false])
    }
    /// POST 본문 처리 → (상태 코드, 응답)
    static func handlePost(_ body: Data) -> (Int, Data) {
        guard let o = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { return (400, json(["ok": false])) }
        let v = (o["volume"] as? NSNumber)?.floatValue, m = o["muted"] as? Bool
        _ = set(volume: v, muted: m ?? (v != nil && v! > 0 ? false : nil))
        return (200, response())
    }
}
