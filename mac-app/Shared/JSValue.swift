// JSValue.swift — server.mjs와 같은 JSON 결과를 내기 위한 작은 JSON 값 타입.
// JavaScript의 JSON.parse / JSON.stringify 규칙(객체 키 순서 유지, 숫자 표기, 문자열 이스케이프)을 따른다.
import Foundation

enum JSValue {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSValue])
    case object([(String, JSValue)])

    // MARK: 접근 (JS의 m.key — 없으면 nil = undefined)
    subscript(key: String) -> JSValue? {
        guard case .object(let pairs) = self else { return nil }
        return pairs.first(where: { $0.0 == key })?.1
    }

    /// JS truthiness (`if (x)`)
    var isTruthy: Bool {
        switch self {
        case .null: return false
        case .bool(let b): return b
        case .number(let d): return !(d == 0 || d.isNaN)
        case .string(let s): return !s.isEmpty
        case .array, .object: return true
        }
    }

    var stringValue: String? { if case .string(let s) = self { return s } else { return nil } }
    var numberValue: Double? { if case .number(let d) = self { return d } else { return nil } }
    var isArray: Bool { if case .array = self { return true } else { return false } }
    var isObject: Bool { if case .object = self { return true } else { return false } }

    /// Number.isInteger(x)
    var isInteger: Bool {
        guard let d = numberValue, d.isFinite else { return false }
        return d.rounded(.towardZero) == d
    }

    /// JS의 `String(x)`에 가까운 표기 (로그용)
    var displayString: String {
        switch self {
        case .string(let s): return s
        case .null: return "null"
        case .bool(let b): return b ? "true" : "false"
        case .number(let d): return JSValue.jsNumberString(d)
        case .array, .object: return stringify()
        }
    }

    // MARK: 직렬화 (JSON.stringify)
    func stringify() -> String {
        var out = ""
        write(to: &out)
        return out
    }

    func write(to out: inout String) {
        switch self {
        case .null: out += "null"
        case .bool(let b): out += b ? "true" : "false"
        case .number(let d): out += d.isFinite ? JSValue.jsNumberString(d) : "null"
        case .string(let s): JSValue.writeQuoted(s, to: &out)
        case .array(let items):
            out += "["
            for (i, v) in items.enumerated() {
                if i > 0 { out += "," }
                v.write(to: &out)
            }
            out += "]"
        case .object(let pairs):
            out += "{"
            for (i, (k, v)) in pairs.enumerated() {
                if i > 0 { out += "," }
                JSValue.writeQuoted(k, to: &out)
                out += ":"
                v.write(to: &out)
            }
            out += "}"
        }
    }

    static func writeQuoted(_ s: String, to out: inout String) {
        out += "\""
        for u in s.unicodeScalars {
            switch u {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\u{08}": out += "\\b"
            case "\u{0C}": out += "\\f"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            default:
                if u.value < 0x20 {
                    out += String(format: "\\u%04x", u.value)
                } else {
                    out.unicodeScalars.append(u)
                }
            }
        }
        out += "\""
    }

    /// ECMAScript Number::toString (가장 짧은 왕복 자릿수 + JS 지수 표기 규칙)
    static func jsNumberString(_ d: Double) -> String {
        if !d.isFinite { return d.isNaN ? "NaN" : (d > 0 ? "Infinity" : "-Infinity") }
        if d == 0 { return "0" }
        if d.rounded(.towardZero) == d, abs(d) < 1e15 { return String(Int64(d)) }
        // Swift의 description은 가장 짧은 왕복 자릿수를 준다 → 자릿수와 소수점 위치만 뽑아 JS 규칙으로 다시 쓴다
        let s = "\(abs(d))"
        var mantissa = Substring(s)
        var exp = 0
        if let e = s.firstIndex(where: { $0 == "e" || $0 == "E" }) {
            mantissa = s[..<e]
            exp = Int(s[s.index(after: e)...].replacingOccurrences(of: "+", with: "")) ?? 0
        }
        let parts = mantissa.split(separator: ".", omittingEmptySubsequences: false)
        let intPart = String(parts[0])
        let frac = parts.count > 1 ? String(parts[1]) : ""
        var digits = Array(intPart + frac)
        var n = intPart.count + exp
        while digits.count > 1 && digits.first == "0" { digits.removeFirst(); n -= 1 }
        while digits.count > 1 && digits.last == "0" { digits.removeLast() }
        let k = digits.count
        let ds = String(digits)
        var r: String
        if k <= n && n <= 21 {
            r = ds + String(repeating: "0", count: n - k)
        } else if 0 < n && n <= 21 {
            r = String(digits[0..<n]) + "." + String(digits[n...])
        } else if -6 < n && n <= 0 {
            r = "0." + String(repeating: "0", count: -n) + ds
        } else {
            let e = n - 1
            r = String(digits[0]) + (k > 1 ? "." + String(digits[1...]) : "") + "e" + (e >= 0 ? "+" : "-") + String(abs(e))
        }
        return (d < 0 ? "-" : "") + r
    }

    // MARK: 파싱 (JSON.parse)
    static func parse(_ text: String) -> JSValue? {
        var p = Parser(bytes: Array(text.utf8))
        return p.parseDocument()
    }

    private struct Parser {
        let bytes: [UInt8]
        var i = 0
        var depth = 0

        init(bytes: [UInt8]) { self.bytes = bytes }

        mutating func parseDocument() -> JSValue? {
            skipWS()
            guard let v = parseValue() else { return nil }
            skipWS()
            return i == bytes.count ? v : nil
        }

        mutating func skipWS() {
            while i < bytes.count, bytes[i] == 0x20 || bytes[i] == 0x09 || bytes[i] == 0x0A || bytes[i] == 0x0D { i += 1 }
        }

        mutating func parseValue() -> JSValue? {
            guard i < bytes.count else { return nil }
            switch bytes[i] {
            case UInt8(ascii: "{"): return parseObject()
            case UInt8(ascii: "["): return parseArray()
            case UInt8(ascii: "\""): return parseString().map { .string($0) }
            case UInt8(ascii: "t"): return literal("true", .bool(true))
            case UInt8(ascii: "f"): return literal("false", .bool(false))
            case UInt8(ascii: "n"): return literal("null", .null)
            default: return parseNumber()
            }
        }

        mutating func literal(_ word: String, _ v: JSValue) -> JSValue? {
            let w = Array(word.utf8)
            guard i + w.count <= bytes.count, Array(bytes[i..<i + w.count]) == w else { return nil }
            i += w.count
            return v
        }

        mutating func parseObject() -> JSValue? {
            depth += 1; defer { depth -= 1 }
            guard depth < 512 else { return nil }
            i += 1 // {
            var pairs: [(String, JSValue)] = []
            var index: [String: Int] = [:]
            skipWS()
            if i < bytes.count, bytes[i] == UInt8(ascii: "}") { i += 1; return .object(pairs) }
            while true {
                skipWS()
                guard i < bytes.count, bytes[i] == UInt8(ascii: "\""), let key = parseString() else { return nil }
                skipWS()
                guard i < bytes.count, bytes[i] == UInt8(ascii: ":") else { return nil }
                i += 1
                skipWS()
                guard let v = parseValue() else { return nil }
                // JS: 같은 키가 또 나오면 처음 자리에 마지막 값
                if let at = index[key] { pairs[at].1 = v } else { index[key] = pairs.count; pairs.append((key, v)) }
                skipWS()
                guard i < bytes.count else { return nil }
                if bytes[i] == UInt8(ascii: ",") { i += 1; continue }
                if bytes[i] == UInt8(ascii: "}") { i += 1; return .object(pairs) }
                return nil
            }
        }

        mutating func parseArray() -> JSValue? {
            depth += 1; defer { depth -= 1 }
            guard depth < 512 else { return nil }
            i += 1 // [
            var items: [JSValue] = []
            skipWS()
            if i < bytes.count, bytes[i] == UInt8(ascii: "]") { i += 1; return .array(items) }
            while true {
                skipWS()
                guard let v = parseValue() else { return nil }
                items.append(v)
                skipWS()
                guard i < bytes.count else { return nil }
                if bytes[i] == UInt8(ascii: ",") { i += 1; continue }
                if bytes[i] == UInt8(ascii: "]") { i += 1; return .array(items) }
                return nil
            }
        }

        mutating func hex4() -> UInt32? {
            guard i + 4 <= bytes.count else { return nil }
            var v: UInt32 = 0
            for _ in 0..<4 {
                let c = bytes[i]
                let d: UInt32
                switch c {
                case 0x30...0x39: d = UInt32(c - 0x30)
                case 0x41...0x46: d = UInt32(c - 0x41 + 10)
                case 0x61...0x66: d = UInt32(c - 0x61 + 10)
                default: return nil
                }
                v = v * 16 + d
                i += 1
            }
            return v
        }

        mutating func parseString() -> String? {
            i += 1 // "
            var out = [UInt8]()
            while i < bytes.count {
                let c = bytes[i]
                if c == UInt8(ascii: "\"") {
                    i += 1
                    return String(decoding: out, as: UTF8.self)
                }
                if c < 0x20 { return nil }
                if c != UInt8(ascii: "\\") { out.append(c); i += 1; continue }
                i += 1
                guard i < bytes.count else { return nil }
                let e = bytes[i]; i += 1
                switch e {
                case UInt8(ascii: "\""): out.append(0x22)
                case UInt8(ascii: "\\"): out.append(0x5C)
                case UInt8(ascii: "/"): out.append(0x2F)
                case UInt8(ascii: "b"): out.append(0x08)
                case UInt8(ascii: "f"): out.append(0x0C)
                case UInt8(ascii: "n"): out.append(0x0A)
                case UInt8(ascii: "r"): out.append(0x0D)
                case UInt8(ascii: "t"): out.append(0x09)
                case UInt8(ascii: "u"):
                    guard var cp = hex4() else { return nil }
                    if (0xD800...0xDBFF).contains(cp), i + 6 <= bytes.count, bytes[i] == UInt8(ascii: "\\"), bytes[i + 1] == UInt8(ascii: "u") {
                        let save = i
                        i += 2
                        if let lo = hex4(), (0xDC00...0xDFFF).contains(lo) {
                            cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00)
                        } else {
                            i = save
                        }
                    }
                    let scalar = Unicode.Scalar(cp) ?? "\u{FFFD}"
                    out.append(contentsOf: Array(String(Character(scalar)).utf8))
                default: return nil
                }
            }
            return nil
        }

        mutating func parseNumber() -> JSValue? {
            let start = i
            if i < bytes.count, bytes[i] == UInt8(ascii: "-") { i += 1 }
            guard i < bytes.count else { return nil }
            if bytes[i] == UInt8(ascii: "0") {
                i += 1
            } else if (0x31...0x39).contains(bytes[i]) {
                while i < bytes.count, (0x30...0x39).contains(bytes[i]) { i += 1 }
            } else { return nil }
            if i < bytes.count, bytes[i] == UInt8(ascii: ".") {
                i += 1
                guard i < bytes.count, (0x30...0x39).contains(bytes[i]) else { return nil }
                while i < bytes.count, (0x30...0x39).contains(bytes[i]) { i += 1 }
            }
            if i < bytes.count, bytes[i] == UInt8(ascii: "e") || bytes[i] == UInt8(ascii: "E") {
                i += 1
                if i < bytes.count, bytes[i] == UInt8(ascii: "+") || bytes[i] == UInt8(ascii: "-") { i += 1 }
                guard i < bytes.count, (0x30...0x39).contains(bytes[i]) else { return nil }
                while i < bytes.count, (0x30...0x39).contains(bytes[i]) { i += 1 }
            }
            let text = String(decoding: bytes[start..<i], as: UTF8.self)
            guard let d = Double(text) else { return nil }
            return .number(d)
        }
    }
}
