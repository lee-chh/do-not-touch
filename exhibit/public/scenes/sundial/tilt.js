// iPad 기울기 → 그림자 끝을 미는 '속도'(조이스틱식, 화면 기준).
// - 기준 자세(calibrate 한 순간의 평균 자세)에서 벗어난 각도만 쓴다. 다시 기준 자세로 돌아오면 멈춘다.
// - 손 떨림은 중력 평활화(τ≈0.25초)와 출력 평활화(τ≈0.15초), 데드존(±4°)으로 거른다.
// - 데드존을 넘으면 거듭제곱 곡선(1.6)으로 천천히 시작해, 약 ±27°에서 최고 속도가 된다.
// - 오른쪽 모서리를 내리면 오른쪽으로, 위쪽 모서리를 멀리 젖히면 위쪽으로 흐른다(화면 위 구슬이 굴러가듯).
// - CoreMotion 중력은 기기 좌표라서 화면 회전(가로·세로)에 맞게 돌려서 쓴다.
const DEG = 180 / Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => ((a + 540) % 360) - 180;

/** OS가 알려 주는 화면 회전(도, 기기를 반시계로 돌린 각). iOS WKWebView는 window.orientation을 준다 */
function osTheta() {
  const o = window.orientation;
  if (typeof o === 'number') return o;
  const a = screen.orientation?.angle;
  return typeof a === 'number' ? (a > 180 ? a - 360 : a) : 0;
}
/** 기기 좌표 중력 → 화면 좌표(x 오른쪽, y 위, z 화면 밖) */
function toScreen(m, th) {
  const c = Math.cos(th / DEG), s = Math.sin(th / DEG);
  return [m.gx * c - m.gy * s, m.gx * s + m.gy * c, m.gz];
}
/** [좌우 기울기 ψ, 앞뒤 기울기 φ] (도). ψ: 오른쪽 모서리가 내려갈수록 +, φ: 위쪽 모서리를 멀리 젖힐수록 − */
const angles = (v) => [Math.asin(clamp(v[0], -1, 1)) * DEG, Math.atan2(v[2], -v[1]) * DEG];

export function createTilt({ dead = 4, full = 27, tau = 0.25, tauOut = 0.15, expo = 1.6, settle = 0.4, drift = 6 } = {}) {
  let g = null, base = null, theta = 0, want = true, settleT = 0;
  const out = { x: 0, y: 0, dx: 0, dy: 0, live: false }; // x·y: 화면 오른쪽·아래쪽으로 미는 비율(-1..1), dx·dy: 기준 대비 각도(도)
  const curve = (a) => {
    const e = Math.max(0, Math.abs(a) - dead);
    return Math.sign(a) * Math.pow(Math.min(1, e / (full - dead)), expo);
  };
  const stop = () => { out.x = 0; out.y = 0; return out; };
  return {
    out,
    /** 다음 표본부터 지금 자세를 기준(중립)으로 삼는다 */
    calibrate() { want = true; },
    update(m, dt) {
      out.live = false;
      if (!m || ![m.gx, m.gy, m.gz].every(Number.isFinite)) return stop();
      const n = Math.hypot(m.gx, m.gy, m.gz);
      if (n < 0.3) return stop();
      if (want) {
        // 화면 방향: 세워 들었으면 중력이 화면 아래를 향하는 회전(iOS 자동 회전과 같은 판단), 눕혀 들었으면 OS 값
        theta = Math.hypot(m.gx, m.gy) > 0.5 * n
          ? [0, 90, 180, -90].reduce((b, th) => (toScreen(m, th)[1] < toScreen(m, b)[1] ? th : b), 0)
          : osTheta();
        g = toScreen(m, theta).map(v => v / n); base = angles(g); want = false; settleT = settle;
        return stop();
      }
      const s = toScreen(m, theta), k = 1 - Math.exp(-Math.max(0, dt) / tau);
      for (let i = 0; i < 3; i++) g[i] += (s[i] / n - g[i]) * k;
      const a = angles(g);
      if (settleT > 0) { settleT -= dt; base = a; return stop(); } // 기준 자세를 잠깐의 평균으로 다듬는다
      out.dx = a[0] - base[0]; out.dy = wrap(a[1] - base[1]);
      // 중립 근처에 머무는 동안은 기준을 아주 천천히 따라가 자세가 조금씩 바뀌어도 가운데를 유지한다
      if (Math.abs(out.dx) < dead && Math.abs(out.dy) < dead) {
        const kd = 1 - Math.exp(-Math.max(0, dt) / drift);
        base[0] += out.dx * kd; base[1] += out.dy * kd;
      }
      const ko = 1 - Math.exp(-Math.max(0, dt) / tauOut);
      out.x += (curve(out.dx) - out.x) * ko; out.y += (curve(out.dy) - out.y) * ko;
      if (Math.abs(out.x) < 1e-4) out.x = 0;
      if (Math.abs(out.y) < 1e-4) out.y = 0;
      out.live = true;
      return out;
    },
  };
}
