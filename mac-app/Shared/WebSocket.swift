// WebSocket.swift — RFC 6455 서버 쪽 최소 구현 (외부 패키지 없이).
// 손으로 하는 업그레이드 인사(Sec-WebSocket-Accept = base64(SHA-1(key + GUID))), 프레임 해석(클라이언트 마스킹 해제),
// 텍스트·바이너리, 조각난(fragmented) 메시지 이어 붙이기, ping/pong, close.
import Foundation
import CryptoKit

enum WebSocketCodec {
    static let guid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

    static func acceptKey(for key: String) -> String {
        let digest = Insecure.SHA1.hash(data: Data((key + guid).utf8))
        return Data(digest).base64EncodedString()
    }

    /// ws 라이브러리와 같은 키 검사: 22자 base64 + "=="
    static func isValidKey(_ key: String) -> Bool {
        let b = Array(key.utf8)
        guard b.count == 24, b[22] == UInt8(ascii: "="), b[23] == UInt8(ascii: "=") else { return false }
        for c in b[0..<22] {
            let ok = (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || (c >= 0x30 && c <= 0x39) || c == UInt8(ascii: "+") || c == UInt8(ascii: "/")
            if !ok { return false }
        }
        return true
    }

    enum Opcode: UInt8 {
        case continuation = 0x0, text = 0x1, binary = 0x2, close = 0x8, ping = 0x9, pong = 0xA
    }

    /// 서버 → 클라이언트 프레임 (FIN=1, 마스크 없음)
    static func frame(_ opcode: Opcode, _ payload: [UInt8]) -> Data {
        var out = [UInt8]()
        out.reserveCapacity(payload.count + 10)
        out.append(0x80 | opcode.rawValue)
        let n = payload.count
        if n < 126 {
            out.append(UInt8(n))
        } else if n <= 0xFFFF {
            out.append(126)
            out.append(UInt8(n >> 8)); out.append(UInt8(n & 0xFF))
        } else {
            out.append(127)
            for shift in stride(from: 56, through: 0, by: -8) { out.append(UInt8((UInt64(n) >> UInt64(shift)) & 0xFF)) }
        }
        out.append(contentsOf: payload)
        return Data(out)
    }

    static func closeFrame(code: UInt16?, reason: String = "") -> Data {
        guard let code else { return frame(.close, []) }
        return frame(.close, [UInt8(code >> 8), UInt8(code & 0xFF)] + Array(reason.utf8.prefix(123)))
    }

    /// 수신 프레임 해석기. feed()로 받은 바이트를 넣으면 완성된 메시지·제어 프레임을 돌려준다.
    struct Parser {
        enum Output {
            case message(text: String)      // 완성된 텍스트(바이너리도 UTF-8로 풀어 넘김 — server.mjs의 JSON.parse(Buffer)와 같다)
            case ping([UInt8])
            case pong
            case close(code: UInt16?)
            case protocolError(code: UInt16, reason: String)
        }

        var maxPayload: Int = 100 * 1024 * 1024 // ws 라이브러리 기본값과 같다
        private var buf: [UInt8] = []
        private var pos = 0
        private var fragOpcode: Opcode? = nil
        private var fragData: [UInt8] = []

        mutating func feed(_ data: Data) -> [Output] {
            buf.append(contentsOf: data)
            var outs: [Output] = []
            loop: while true {
                switch step() {
                case .needMore: break loop
                case .consumed: continue
                case .output(let o):
                    outs.append(o)
                    if case .protocolError = o { break loop }
                    if case .close = o { break loop }
                }
            }
            if pos > 0 && (pos >= buf.count || pos > 65536) {
                buf.removeSubrange(0..<pos)
                pos = 0
            }
            return outs
        }

        private enum Step { case needMore, consumed, output(Output) }

        private mutating func step() -> Step {
            switch nextFrame() {
            case .none: return .needMore
            case .some(.none): return .consumed
            case .some(.some(let o)): return .output(o)
            }
        }

        /// nil = 바이트가 더 필요, .some(nil) = 조각 하나를 받아 둠, .some(output) = 결과
        private mutating func nextFrame() -> Output?? {
            let avail = buf.count - pos
            guard avail >= 2 else { return nil }
            let b0 = buf[pos], b1 = buf[pos + 1]
            let fin = (b0 & 0x80) != 0
            let rsv = b0 & 0x70
            let rawOp = b0 & 0x0F
            let masked = (b1 & 0x80) != 0
            let len7 = Int(b1 & 0x7F)
            var headerLen = 2
            var payloadLen = 0
            if len7 == 126 {
                guard avail >= 4 else { return nil }
                payloadLen = Int(buf[pos + 2]) << 8 | Int(buf[pos + 3])
                headerLen = 4
            } else if len7 == 127 {
                guard avail >= 10 else { return nil }
                var v: UInt64 = 0
                for k in 0..<8 { v = v << 8 | UInt64(buf[pos + 2 + k]) }
                guard v <= UInt64(Int.max / 2) else { return Output.protocolError(code: 1009, reason: "too big") }
                payloadLen = Int(v)
                headerLen = 10
            } else {
                payloadLen = len7
            }
            if masked { headerLen += 4 }

            if rsv != 0 { return Output.protocolError(code: 1002, reason: "RSV bits") }
            if !masked { return Output.protocolError(code: 1002, reason: "MASK must be set") }
            guard let op = Opcode(rawValue: rawOp) else { return Output.protocolError(code: 1002, reason: "invalid opcode") }
            let isControl = rawOp >= 0x8
            if isControl && (!fin || payloadLen > 125) { return Output.protocolError(code: 1002, reason: "bad control frame") }
            if !isControl && (fragData.count + payloadLen) > maxPayload { return Output.protocolError(code: 1009, reason: "max payload") }

            guard avail >= headerLen + payloadLen else { return nil }

            let maskAt = pos + headerLen - 4
            let mask = (buf[maskAt], buf[maskAt + 1], buf[maskAt + 2], buf[maskAt + 3])
            let start = pos + headerLen
            var payload = [UInt8](repeating: 0, count: payloadLen)
            buf.withUnsafeBufferPointer { src in
                payload.withUnsafeMutableBufferPointer { dst in
                    for k in 0..<payloadLen {
                        let m: UInt8
                        switch k & 3 { case 0: m = mask.0; case 1: m = mask.1; case 2: m = mask.2; default: m = mask.3 }
                        dst[k] = src[start + k] ^ m
                    }
                }
            }
            pos += headerLen + payloadLen

            switch op {
            case .ping: return Output.ping(payload)
            case .pong: return Output.pong
            case .close:
                if payload.count == 1 { return Output.protocolError(code: 1002, reason: "bad close payload") }
                if payload.count >= 2 {
                    let code = UInt16(payload[0]) << 8 | UInt16(payload[1])
                    let valid = (code >= 1000 && code <= 1014 && code != 1004 && code != 1005 && code != 1006) || (code >= 3000 && code <= 4999)
                    if !valid { return Output.protocolError(code: 1002, reason: "invalid close code") }
                    return Output.close(code: code)
                }
                return Output.close(code: nil)
            case .text, .binary:
                if fragOpcode != nil { return Output.protocolError(code: 1002, reason: "expected continuation") }
                if fin { return deliver(op, payload) }
                fragOpcode = op
                fragData = payload
                return .some(nil)
            case .continuation:
                guard let fop = fragOpcode else { return Output.protocolError(code: 1002, reason: "unexpected continuation") }
                fragData.append(contentsOf: payload)
                if fin {
                    let data = fragData
                    fragOpcode = nil
                    fragData = []
                    return deliver(fop, data)
                }
                return .some(nil)
            }
        }

        private func deliver(_ op: Opcode, _ payload: [UInt8]) -> Output {
            if op == .text {
                guard let s = String(validatingUTF8Bytes: payload) else { return .protocolError(code: 1007, reason: "invalid UTF-8") }
                return .message(text: s)
            }
            return .message(text: String(decoding: payload, as: UTF8.self))
        }
    }
}

private extension String {
    init?(validatingUTF8Bytes bytes: [UInt8]) {
        var it = bytes.makeIterator()
        var decoder = UTF8()
        var scalars = String.UnicodeScalarView()
        loop: while true {
            switch decoder.decode(&it) {
            case .scalarValue(let s): scalars.append(s)
            case .emptyInput: break loop
            case .error: return nil
            }
        }
        self = String(scalars)
    }
}
