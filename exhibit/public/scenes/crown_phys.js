// 천마총 금관 물리·소리
// - analyze(): 메시를 서로 떨어진 조각(달개·곡옥·고리·드리개 조각·고정 판)으로 나누고 매단 점(꼭대기)·중심·크기를 잰다
// - CrownPhys: 조각마다 진자(구면 진자) + 이웃 조각끼리 충돌 + 세움장식 판에 부딪힘.
//   드리개는 양쪽 한 줄을 10마디 사슬로 나눠 마디 길이를 지키며 서로 당기게 계산한다(위치 기반 사슬: 위가 먼저, 아래가 늦게 휘청).
//   너무 꺾이지 않게 두 마디 건너 거리의 하한을 둔다. 조각 진자는 그 마디 위에 얹힘.
//   결과는 조각별 회전(쿼터니언) 배열 → 정점 셰이더가 텍스처로 읽어 돌린다. 부딪힌 순간은 events로 내보낸다.
// - synthBank()/Jingle: 부딪힘 세기에 맞춰 얇은 금판 소리(높고 짧은 '찰랑'), 판에 닿는 소리, 곡옥의 둔탁한 소리를 합성해 낸다.
// 실제 재질·두께를 잰 시뮬레이션이 아니라 그럴듯한 연출이다(캡션에 '가상 연출'로 표기).
import * as THREE from 'three';

export const KIND = { fixed: 0, disc: 1, jade: 2, hook: 3, mid: 4, pend: 5 };

// ---------------------------------------------------------------- 조각 분석
export function analyze(meshes) {
  const recs = [];          // {mn,mx,top,topN,mesh}
  const pieceOf = [];
  for (let mi = 0; mi < meshes.length; mi++) {
    const { P, I } = meshes[mi], n = P.length / 3;
    const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
    const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
    for (let t = 0; t < I.length; t += 3) { uni(I[t], I[t + 1]); uni(I[t + 1], I[t + 2]); }
    const Qs = 1e6, seen = new Map(); // UV 이음매에서 갈라진 정점은 위치가 똑같다
    for (let i = 0; i < n; i++) {
      const k = Math.round(P[3 * i] * Qs) + ',' + Math.round(P[3 * i + 1] * Qs) + ',' + Math.round(P[3 * i + 2] * Qs);
      const j = seen.get(k); if (j === undefined) seen.set(k, i); else uni(i, j);
    }
    const map = new Map(), po = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const r = find(i); let gi = map.get(r);
      if (gi === undefined) { gi = recs.length; map.set(r, gi); recs.push({ mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9], top: [0, 0, 0], topN: 0, mesh: mi }); }
      po[i] = gi; const p = recs[gi];
      for (let k = 0; k < 3; k++) { const v = P[3 * i + k]; if (v < p.mn[k]) p.mn[k] = v; if (v > p.mx[k]) p.mx[k] = v; }
    }
    for (let i = 0; i < n; i++) { const p = recs[po[i]]; if (P[3 * i + 1] > p.mx[1] - 0.0006) { p.top[0] += P[3 * i]; p.top[1] += P[3 * i + 1]; p.top[2] += P[3 * i + 2]; p.topN++; } }
    pieceOf.push(po);
  }
  const n = recs.length;
  const kind = new Uint8Array(n), side = new Uint8Array(n), piv = new Float32Array(3 * n), cen = new Float32Array(3 * n), ext = new Float32Array(n), hash = new Float32Array(n), bot = new Float32Array(n);
  const stats = { fixed: 0, disc: 0, jade: 0, hook: 0, mid: 0, pend: 0 };
  const isPend = (p, c) => p.mx[1] < -0.006 && Math.abs(c[0]) > 0.06; // 관테 바닥보다 아래 양옆 = 드리개
  for (let i = 0; i < n; i++) {
    const p = recs[i], c = [0, 1, 2].map(k => (p.mn[k] + p.mx[k]) / 2), e = Math.max(p.mx[0] - p.mn[0], p.mx[1] - p.mn[1], p.mx[2] - p.mn[2]);
    for (let k = 0; k < 3; k++) { piv[3 * i + k] = p.top[k] / p.topN; cen[3 * i + k] = c[k]; }
    ext[i] = e; bot[i] = p.mn[1]; hash[i] = Math.abs(Math.sin(c[0] * 127.1 + c[1] * 311.7 + c[2] * 74.7) * 43758.5453) % 1;
    let k = KIND.fixed;
    if (isPend(p, c)) { k = KIND.pend; side[i] = c[0] < 0 ? 1 : 2; }
    else if (e >= 0.07) k = KIND.fixed;
    else if (e >= 0.045) k = KIND.mid;
    else if (e < 0.004) k = KIND.hook;
    else if (e < 0.02) k = KIND.disc;
    else k = KIND.jade;
    kind[i] = k; stats[Object.keys(KIND)[k]]++;
  }
  // 드리개 덩어리: 그쪽 가장 높은 조각의 꼭대기가 축, 조각 중심들의 평균이 추
  const groups = [1, 2].map(s => {
    let top = null, cx = 0, cy = 0, cz = 0, m = 0;
    for (let i = 0; i < n; i++) if (side[i] === s) {
      if (!top || piv[3 * i + 1] > top[1]) top = [piv[3 * i], piv[3 * i + 1], piv[3 * i + 2]];
      cx += cen[3 * i]; cy += cen[3 * i + 1]; cz += cen[3 * i + 2]; m++;
    }
    return top ? { piv: top, cen: [cx / m, cy / m, cz / m] } : null;
  });
  // 드리개 사슬: 꼭대기~맨 아래를 M마디로. 마디 끝 위치는 그 높이 조각 중심들의 가중 평균
  const M = 10, seg = new Int16Array(n).fill(-1);
  const chains = [1, 2].map((s, si) => {
    const gr = groups[si]; if (!gr) return null;
    const ids = []; let ybot = Infinity;
    for (let i = 0; i < n; i++) if (side[i] === s) { ids.push(i); ybot = Math.min(ybot, bot[i]); }
    const top = gr.piv, sl = (top[1] - ybot) / M, nodes = [top.slice()];
    for (let m = 1; m <= M; m++) {
      const y = top[1] - sl * m; let sx = 0, sz = 0, w = 0;
      for (const i of ids) { const dy = Math.abs(cen[3 * i + 1] - y); if (dy < sl) { const k = 1 - dy / sl; sx += cen[3 * i] * k; sz += cen[3 * i + 2] * k; w += k; } }
      const prev = nodes[m - 1]; nodes.push(w > 0 ? [sx / w, y, sz / w] : [prev[0], y, prev[2]]);
    }
    for (const i of ids) seg[i] = Math.max(0, Math.min(M - 1, Math.floor((top[1] - piv[3 * i + 1]) / sl)));
    return { nodes, ids };
  });
  // 고정 판의 정점(벽 충돌용)
  let fv = 0; for (let mi = 0; mi < meshes.length; mi++) for (const gi of pieceOf[mi]) if (kind[gi] === KIND.fixed) fv++;
  const FP = new Float32Array(fv * 3), FN = new Float32Array(fv * 3); let w = 0;
  for (let mi = 0; mi < meshes.length; mi++) {
    const { P, N } = meshes[mi], po = pieceOf[mi];
    for (let i = 0; i < po.length; i++) if (kind[po[i]] === KIND.fixed) { for (let k = 0; k < 3; k++) { FP[3 * w + k] = P[3 * i + k]; FN[3 * w + k] = N ? N[3 * i + k] : 0; } w++; }
  }
  return { n, pieceOf, kind, side, piv, cen, ext, hash, bot, groups, chains, seg, stats, fixed: { P: FP, N: FN } };
}

// ---------------------------------------------------------------- 물리
const VTHR = 0.035;   // 이보다 느리게 닿으면 소리 없음 (m/s)
function grid(cell) { const m = new Map(); return { m, key: (x, y, z) => Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell), cell }; }

export class CrownPhys {
  constructor(an, { texWidth = 64 } = {}) {
    const n = this.n = an.n; this.an = an;
    this.W = texWidth; this.H = Math.max(1, Math.ceil(n / texWidth));
    this.qdata = new Float32Array(this.W * this.H * 4); for (let i = 0; i < this.W * this.H; i++) this.qdata[4 * i + 3] = 1;
    this.tdata = new Float32Array(this.W * this.H * 4); // 드리개 조각의 위치 이동(사슬이 휘어서 생김)
    const { kind, side, piv, cen, ext } = an;
    this.kind = kind; this.side = side; this.piv = piv;
    this.b = Float32Array.from(cen); this.v = new Float32Array(3 * n);
    this.L = new Float32Array(n); this.d0 = new Float32Array(3 * n); this.r0 = new Float32Array(4 * n);
    this.damp = new Float32Array(n); this.r = new Float32Array(n); this.invm = new Float32Array(n);
    this.psi = new Float32Array(n); this.psiv = new Float32Array(n); this.twist = new Float32Array(n); this.seg = an.seg; this.pc = new Float32Array(3 * n); this.pcPrev = new Float32Array(3 * n);
    const act = [];
    for (let i = 0; i < n; i++) {
      const k = kind[i]; if (k === KIND.fixed) continue;
      let dx = cen[3 * i] - piv[3 * i], dy = cen[3 * i + 1] - piv[3 * i + 1], dz = cen[3 * i + 2] - piv[3 * i + 2];
      let L = Math.hypot(dx, dy, dz);
      if (L < 0.002 || ext[i] < 0.003) continue; // 아주 작은 고리·사슬 마디: 따로 흔들지 않는다(드리개면 덩어리만 따라감)
      act.push(i); dx /= L; dy /= L; dz /= L;
      this.L[i] = L; this.d0[3 * i] = dx; this.d0[3 * i + 1] = dy; this.d0[3 * i + 2] = dz;
      // (0,-1,0) → d0 회전: 쉬는 자세에서 그대로 매달려 있게
      const q = fromTo(0, -1, 0, dx, dy, dz); this.r0.set(q, 4 * i);
      const e = ext[i];
      if (k === KIND.disc || (k === KIND.pend && e < 0.025)) { this.r[i] = 0.42 * e; this.invm[i] = 1 / Math.max(1e-6, e * e * 1e4); this.damp[i] = k === KIND.pend ? 7 : 3.2; this.twist[i] = 1; } // 드리개 사슬 위 작은 판은 마디에 끼어 덜 흔들린다
      else if (k === KIND.jade) { this.r[i] = 0.3 * e; this.invm[i] = 1 / Math.max(1e-6, e * e * e * 6e5); this.damp[i] = 2.4; this.twist[i] = 0.25; }
      else if (k === KIND.pend) { this.r[i] = e < 0.004 ? 0 : 0.3 * e; this.invm[i] = 1 / Math.max(1e-6, e * e * 2e4); this.damp[i] = 4; this.twist[i] = 0.3; }
      else if (k === KIND.hook) { this.r[i] = 0; this.invm[i] = 0; this.damp[i] = 9; this.twist[i] = 0.2; }
      else { this.r[i] = 0.3 * e; this.invm[i] = 1 / Math.max(1e-6, e * e * 3e4); this.damp[i] = 6; this.twist[i] = 0.1; }
    }
    this.active = Int32Array.from(act);
    // 드리개 사슬 2줄(위치 기반): 마디 끝 x[k], 직전 위치 xp[k], 마디 길이 len[k], 두 마디 건너 최소 거리 min2[k]
    const V3c = THREE.Vector3;
    this.ch = an.chains.map((c) => {
      if (!c) return null;
      const Mn = c.nodes.length - 1, x0 = c.nodes.map(p => new V3c(...p)), S = [], len = [], min2 = [];
      for (let k = 0; k < Mn; k++) {
        const d = x0[k + 1].clone().sub(x0[k]), L = Math.max(0.003, d.length()); d.divideScalar(L); len.push(L);
        S.push({ L, d0: d, R: new THREE.Quaternion(), Ri: new THREE.Quaternion(), acc: new V3c(), r0: new THREE.Quaternion().setFromUnitVectors(new V3c(0, -1, 0), d) });
        if (k + 2 <= Mn) min2.push(x0[k + 2].distanceTo(x0[k]) * 0.78); // 한 번에 약 80° 이상 꺾이지 않게
      }
      return { M: Mn, x0, x: x0.map(p => p.clone()), xp: x0.map(p => p.clone()), len, min2, S, ids: c.ids, rest: null };
    });
    // 쉬는 자세로 미리 가라앉힌다(모델 모양과 몇 도 차이)
    { const z = new THREE.Vector3(), g0 = new THREE.Vector3(0, -9.81, 0); for (let k = 0; k < 720; k++) this._chains(1 / 240, g0, z, z, z); for (const C of this.ch) if (C) for (let k = 0; k <= C.M; k++) C.xp[k].copy(C.x[k]); }
    // 조각의 금관 좌표 위치: 드리개 조각은 가라앉힌 사슬 위 자리(이웃 쌍의 거리도 이 자세로 잰다)
    for (let i = 0; i < n; i++) { this.pc[3 * i] = cen[3 * i]; this.pc[3 * i + 1] = cen[3 * i + 1]; this.pc[3 * i + 2] = cen[3 * i + 2]; }
    { const t = new THREE.Vector3(); for (const C of this.ch) if (C) for (const i of C.ids) { const k = an.seg[i]; t.set(cen[3 * i], cen[3 * i + 1], cen[3 * i + 2]).sub(C.x0[k]).applyQuaternion(C.S[k].R).add(C.x[k]); this.pc[3 * i] = t.x; this.pc[3 * i + 1] = t.y; this.pc[3 * i + 2] = t.z; } }
    this.pcPrev.set(this.pc);
    this._walls(); this._pairs();
    // 운동 상태
    this.t = 0; this.events = []; this.hits = []; this.flex = new THREE.Vector3(); this.flexV = new THREE.Vector3(); this.energy = 0;
    this.ps = null;
    // 소리 없이 2초 가라앉히기: 사슬이 곧게 펴진 만큼 조각들이 새 자리에 매달리게
    { const z = new THREE.Vector3(), g0 = new THREE.Vector3(0, -9.81, 0);
      for (let k = 0; k < 480; k++) this._sub(1 / 240, g0, z, z, z);
      this.v.fill(0); this.psi.fill(0); this.psiv.fill(0); this.events.length = 0; this.pLast.fill(-9); this.wLast.fill(-9); this.t = 0;
      for (const C of this.ch) if (C) for (let k = 0; k <= C.M; k++) C.xp[k].copy(C.x[k]);
      // 가라앉은 자세에서 이미 닿아 있는 쌍은 그 거리를 기준으로(가만히 있을 때 소리 나지 않게)
      const pos = (i, o) => { const src = this.side[i] ? this.pc : this.b; o[0] = src[3 * i]; o[1] = src[3 * i + 1]; o[2] = src[3 * i + 2]; return o; }, A = [0, 0, 0], B = [0, 0, 0];
      for (let m = 0; m < this.pi.length; m++) { pos(this.pi[m], A); pos(this.pj[m], B); const d = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); if (d < this.cd[m] * 1.03) this.cd[m] = d * 0.95; }
      this.pcPrev.set(this.pc); this._output(); }
  }

  /** 판 가까이 매달린 조각: 가장 가까운 판 정점들의 법선(조각 쪽)으로 벽을 세운다 */
  _walls() {
    const n = this.n, { P, N } = this.an.fixed, G = grid(0.01);
    for (let v = 0; v < P.length / 3; v++) { const k = G.key(P[3 * v], P[3 * v + 1], P[3 * v + 2]); let a = G.m.get(k); if (!a) G.m.set(k, a = []); a.push(v); }
    this.wP = new Float32Array(3 * n); this.wN = new Float32Array(3 * n); this.wS = new Float32Array(n); this.hasW = new Uint8Array(n); this.wLast = new Float32Array(n).fill(-9);
    const { piv, cen } = this.an;
    let count = 0;
    for (const i of this.active) {
      if (this.side[i] || this.kind[i] === KIND.hook || this.r[i] <= 0) continue;
      const px = piv[3 * i], py = piv[3 * i + 1], pz = piv[3 * i + 2];
      const cx = Math.floor(px / 0.01), cy = Math.floor(py / 0.01), cz = Math.floor(pz / 0.01);
      let best = 1e9, bv = -1; const near = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const arr = G.m.get((cx + a) + ',' + (cy + b) + ',' + (cz + c)); if (!arr) continue;
        for (const v of arr) { const d = Math.hypot(P[3 * v] - px, P[3 * v + 1] - py, P[3 * v + 2] - pz); if (d < 0.006) near.push(v); if (d < best) { best = d; bv = v; } }
      }
      if (bv < 0 || best > 0.012) continue;
      const list = near.length ? near : [bv];
      let nx = 0, ny = 0, nz = 0;
      for (const v of list) { let ax = N[3 * v], ay = N[3 * v + 1], az = N[3 * v + 2]; const s = (cen[3 * i] - P[3 * v]) * ax + (cen[3 * i + 1] - P[3 * v + 1]) * ay + (cen[3 * i + 2] - P[3 * v + 2]) * az; if (s < 0) { ax = -ax; ay = -ay; az = -az; } nx += ax; ny += ay; nz += az; }
      const nl = Math.hypot(nx, ny, nz); if (nl < 1e-6) continue; nx /= nl; ny /= nl; nz /= nl;
      const s0 = (cen[3 * i] - P[3 * bv]) * nx + (cen[3 * i + 1] - P[3 * bv + 1]) * ny + (cen[3 * i + 2] - P[3 * bv + 2]) * nz;
      if (s0 > this.r[i] * 1.4 + 0.002) continue; // 판에서 멀리 떨어져 매달린 조각은 벽 없음
      this.wP.set([P[3 * bv], P[3 * bv + 1], P[3 * bv + 2]], 3 * i); this.wN.set([nx, ny, nz], 3 * i); this.wS[i] = s0 - 0.0003; this.hasW[i] = 1; count++;
    }
    this.wallCount = count;
  }

  /** 서로 닿을 수 있는 이웃 조각 쌍 */
  _pairs() {
    const cen = this.pc, G = grid(0.025), col = [];
    for (const i of this.active) if (this.r[i] > 0) { col.push(i); const k = G.key(cen[3 * i], cen[3 * i + 1], cen[3 * i + 2]); let a = G.m.get(k); if (!a) G.m.set(k, a = []); a.push(i); }
    const pi = [], pj = [], cd = [];
    for (const i of col) {
      const x = cen[3 * i], y = cen[3 * i + 1], z = cen[3 * i + 2], cx = Math.floor(x / 0.025), cy = Math.floor(y / 0.025), cz = Math.floor(z / 0.025);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const arr = G.m.get((cx + a) + ',' + (cy + b) + ',' + (cz + c)); if (!arr) continue;
        for (const j of arr) {
          if (j <= i || this.side[i] !== this.side[j]) continue;
          const d = Math.hypot(cen[3 * j] - x, cen[3 * j + 1] - y, cen[3 * j + 2] - z);
          const reach = this.r[i] + this.r[j] + 0.3 * (this.L[i] + this.L[j]) + 0.001;
          if (d >= reach) continue;
          const c0 = Math.min(this.r[i] + this.r[j], d * 0.9); if (c0 < 0.0015) continue;
          pi.push(i); pj.push(j); cd.push(c0);
        }
      }
    }
    this.pi = Int32Array.from(pi); this.pj = Int32Array.from(pj); this.cd = Float32Array.from(cd); this.pLast = new Float32Array(pi.length).fill(-9);
  }

  reset() { this.ps = null; }
  kick(x = 0.4) { for (const C of this.ch) if (C) for (let k = 1; k <= C.M; k++) C.xp[k].x -= (Math.random() - 0.5) * 0.004 * x; for (const i of this.active) { this.psiv[i] += (this.an.hash[i] - 0.5) * 8 * x * this.twist[i]; this.v[3 * i] += (this.an.hash[i] - 0.5) * 0.25 * x; } }

  /** 3D 점 근처를 친다(모니터가 iPad에서 받은 poke 재현용): p(금관 좌표, m), v(m/s), r(반지름 m) */
  poke(p, v, r = 0.03) {
    const items = [], nodes = [];
    this.ch.forEach((C, ci) => { if (C) for (let k = 1; k <= C.M; k++) { const d = C.x[k].distanceTo(p); if (d < r * 1.3) nodes.push([ci, k, 1 - d / (r * 1.3)]); } });
    for (let a = 0; a < this.active.length; a++) {
      const i = this.active[a], i3 = 3 * i, src = this.side[i] ? this.pc : this.b;
      const d = Math.hypot(src[i3] - p.x, src[i3 + 1] - p.y, src[i3 + 2] - p.z); if (d < r) items.push([i, 1 - d / r]);
    }
    return this.pokeList(items, nodes, v);
  }

  /** 고른 조각들·사슬 마디를 친다: items [[조각, 가중치0..1]], nodes [[사슬, 마디, 가중치]], v(금관 좌표 m/s). 가장 세게 맞은 3조각은 소리 */
  pokeList(items, nodes, v) {
    const L = v.length(), sp = Math.min(3, L); if (sp < 0.05) return 0;
    const k2 = sp / L, H = 1 / 240, t = this._pk || (this._pk = new THREE.Vector3());
    // 맞은 사슬 마디와 앞뒤 두 마디까지(멀수록 약하게) 속도를 준다: 한 마디만 밀면 이웃에 붙잡혀 힘이 흩어진다
    const add = new Map();
    for (const [ci, k, w] of nodes) for (let dk = -2; dk <= 2; dk++) { const kk = k + dk; if (kk < 1 || kk > this.ch[ci].M) continue; const key = ci * 100 + kk, ww = w * Math.pow(0.55, Math.abs(dk)); add.set(key, Math.max(add.get(key) || 0, ww)); }
    for (const [key, w] of add) this.ch[Math.floor(key / 100)].xp[key % 100].addScaledVector(v, -w * H * 1.5 * k2);
    for (const [i, w] of items) {
      const i3 = 3 * i; t.copy(v).multiplyScalar(w * k2 * 1.6);
      if (this.side[i]) t.applyQuaternion(this.ch[this.side[i] - 1].S[this.seg[i]].Ri);
      this.v[i3] += t.x; this.v[i3 + 1] += t.y; this.v[i3 + 2] += t.z;
      this.psiv[i] += (this.an.hash[i] - 0.5) * 24 * sp * w * this.twist[i];
    }
    const strong = items.filter(([i]) => this.r[i] > 0).sort((x, y) => y[1] - x[1]).slice(0, 3);
    for (const [i, w] of strong) if (this.t - this.wLast[i] > 0.06) { this.wLast[i] = this.t; this.hits.push({ t: 'hit', i, j: -1, imp: Math.min(0.5, 0.14 + sp * w * 0.6) }); }
    return items.length + nodes.length;
  }

  /** 드리개 마디 집기: ci(0 왼쪽·1 오른쪽), k(마디), p(금관 좌표 목표). 꼭대기에서 그 마디까지 길이보다 멀리는 못 당긴다 */
  grab(ci, k, p) {
    const C = this.ch[ci]; if (!C || k < 1 || k > C.M) return false;
    this.grabbed = { ci, k, p: p.clone(), v: new THREE.Vector3(), at: this.t }; this.moveGrab(p, 0); return true;
  }
  moveGrab(p, dt) {
    const G = this.grabbed; if (!G) return;
    const C = this.ch[G.ci], top = C.x0[0]; let reach = 0; for (let k = 0; k < G.k; k++) reach += C.len[k];
    const q = p.clone(); const d = q.distanceTo(top); if (d > reach * 0.98) q.sub(top).setLength(reach * 0.98).add(top);
    if (dt > 0) { const v = q.clone().sub(G.p).divideScalar(Math.max(dt, 0.016)); if (v.length() > 3) v.setLength(3); G.v.lerp(v, 0.5); }
    G.p.copy(q);
  }
  release() {
    const G = this.grabbed; if (!G) return; this.grabbed = null;
    const C = this.ch[G.ci]; C.xp[G.k].copy(C.x[G.k]).addScaledVector(G.v, -1 / 240); // 손 속도를 지닌 채 놓는다
  }
  /** 화면에서 가장 가까운 사슬 마디 찾기용: 마디 위치(금관 좌표) 목록 */
  chainNodes() { const out = []; this.ch.forEach((C, ci) => { if (C) for (let k = 1; k <= C.M; k++) out.push([ci, k, C.x[k]]); }); return out; }

  /** dt 초 진행. pos·quat = 금관(관테 바닥 원점)의 월드 위치·회전 */
  step(dt, pos, quat) {
    this.events.length = 0;
    if (this.hits.length) { for (const e of this.hits) this.events.push(e); this.hits.length = 0; }
    if (!(dt > 0)) return this.events;
    dt = Math.min(dt, 0.05); this.t += dt;
    const V = THREE.Vector3;
    if (!this.ps) {
      this.ps = pos.clone(); this.qs = quat.clone(); this.pPrev = pos.clone(); this.qPrev = quat.clone();
      this.velS = new V(); this.velPrev = new V(); this.accS = new V(); this.omS = new V(); this.omPrev = new V(); this.alS = new V();
    }
    const kp = 1 - Math.exp(-dt * 35);
    this.ps.lerp(pos, kp); this.qs.slerp(quat, kp);
    const vel = this.ps.clone().sub(this.pPrev).divideScalar(dt); this.pPrev.copy(this.ps); if (vel.length() > 6) vel.setLength(6);
    this.velS.lerp(vel, 1 - Math.exp(-dt * 25));
    const acc = this.velS.clone().sub(this.velPrev).divideScalar(dt); this.velPrev.copy(this.velS); if (acc.length() > 30) acc.setLength(30);
    this.accS.lerp(acc, 1 - Math.exp(-dt * 18));
    const dq = this.qPrev.clone().invert().multiply(this.qs); this.qPrev.copy(this.qs);
    if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
    const sn = Math.sqrt(Math.max(0, 1 - dq.w * dq.w)), ang = 2 * Math.atan2(sn, dq.w);
    const om = sn > 1e-7 ? new V(dq.x / sn, dq.y / sn, dq.z / sn).multiplyScalar(ang / dt) : new V(); if (om.length() > 12) om.setLength(12);
    this.omS.lerp(om, 1 - Math.exp(-dt * 25));
    const al = this.omS.clone().sub(this.omPrev).divideScalar(dt); this.omPrev.copy(this.omS); if (al.length() > 150) al.setLength(150);
    this.alS.lerp(al, 1 - Math.exp(-dt * 15));
    const qi = this.qs.clone().invert();
    const g = new V(0, -9.81, 0).applyQuaternion(qi), ac = this.accS.clone().applyQuaternion(qi);
    const ns = Math.max(1, Math.min(8, Math.round(dt * 240))), h = dt / ns;
    for (let s = 0; s < ns; s++) this._sub(h, g, ac, this.omS, this.alS, s === ns - 1);
    this._output();
    // 세움장식 끝 떨림(판이 얇아 살짝 휜다): 기울기·가속을 따라가는 스프링, 최대 7mm
    const ft = new V(g.x / 9.81 * 0.006 - ac.x * 0.0006, 0, g.z / 9.81 * 0.006 - ac.z * 0.0006); if (ft.length() > 0.007) ft.setLength(0.007);
    const fa = ft.sub(this.flex).multiplyScalar(121).addScaledVector(this.flexV, -3.3); this.flexV.addScaledVector(fa, dt); this.flex.addScaledVector(this.flexV, dt);
    return this.events;
  }

  _sub(h, g, ac, om, al) {
    const { piv } = this.an, b = this.b, v = this.v, L = this.L, r0 = this.r0, damp = this.damp, side = this.side;
    const ox = om.x, oy = om.y, oz = om.z, lx = al.x, ly = al.y, lz = al.z;
    const gx0 = g.x - ac.x, gy0 = g.y - ac.y, gz0 = g.z - ac.z;
    this._chains(h, g, ac, om, al);
    const tmp = this._tmp || (this._tmp = new THREE.Vector3());
    const tv = new THREE.Vector3();
    for (let k = 0; k < this.active.length; k++) {
      const i = this.active[k], i3 = 3 * i;
      let bx = b[i3], by = b[i3 + 1], bz = b[i3 + 2], vx = v[i3], vy = v[i3 + 1], vz = v[i3 + 2];
      let Ax, Ay, Az;
      if (side[i]) {
        const S = this.ch[side[i] - 1].S[this.seg[i]];
        tv.set(gx0 - S.acc.x, gy0 - S.acc.y, gz0 - S.acc.z).applyQuaternion(S.Ri);
        Ax = tv.x; Ay = tv.y; Az = tv.z;
      } else {
        // g - a_c - α×b - ω×(ω×b) - 2ω×v
        const wbx = oy * bz - oz * by, wby = oz * bx - ox * bz, wbz = ox * by - oy * bx;
        Ax = gx0 - (ly * bz - lz * by) - (oy * wbz - oz * wby) - 2 * (oy * vz - oz * vy);
        Ay = gy0 - (lz * bx - lx * bz) - (oz * wbx - ox * wbz) - 2 * (oz * vx - ox * vz);
        Az = gz0 - (lx * by - ly * bx) - (ox * wby - oy * wbx) - 2 * (ox * vy - oy * vx);
      }
      // 쉬는 자세가 d0가 되도록 유효 중력을 돌린다
      { const qx = r0[4 * i], qy = r0[4 * i + 1], qz = r0[4 * i + 2], qw = r0[4 * i + 3];
        const tx = 2 * (qy * Az - qz * Ay), ty = 2 * (qz * Ax - qx * Az), tz = 2 * (qx * Ay - qy * Ax);
        Ax += qw * tx + (qy * tz - qz * ty); Ay += qw * ty + (qz * tx - qx * tz); Az += qw * tz + (qx * ty - qy * tx); }
      const px = piv[i3], py = piv[i3 + 1], pz = piv[i3 + 2], Li = L[i];
      let ux = (bx - px) / Li, uy = (by - py) / Li, uz = (bz - pz) / Li;
      const ad = Ax * ux + Ay * uy + Az * uz;
      const dmp = 1 - damp[i] * h;
      vx = (vx + (Ax - ad * ux) * h) * dmp; vy = (vy + (Ay - ad * uy) * h) * dmp; vz = (vz + (Az - ad * uz) * h) * dmp;
      bx += vx * h; by += vy * h; bz += vz * h;
      let dx = bx - px, dy = by - py, dz = bz - pz; const dl = Math.hypot(dx, dy, dz) || 1;
      ux = dx / dl; uy = dy / dl; uz = dz / dl; bx = px + ux * Li; by = py + uy * Li; bz = pz + uz * Li;
      const vr = vx * ux + vy * uy + vz * uz; vx -= vr * ux; vy -= vr * uy; vz -= vr * uz;
      // 판에 부딪힘
      if (this.hasW[i]) {
        const nx = this.wN[i3], ny = this.wN[i3 + 1], nz = this.wN[i3 + 2];
        const s = (bx - this.wP[i3]) * nx + (by - this.wP[i3 + 1]) * ny + (bz - this.wP[i3 + 2]) * nz;
        if (s < this.wS[i]) {
          const pen = this.wS[i] - s; bx += nx * pen; by += ny * pen; bz += nz * pen;
          const vn = vx * nx + vy * ny + vz * nz;
          if (vn < 0) {
            if (-vn > VTHR && this.t - this.wLast[i] > 0.05) { this.wLast[i] = this.t; this.events.push({ t: 'wall', i, j: -1, imp: -vn }); this.psiv[i] += (this.an.hash[i] - 0.5) * 40 * -vn * this.twist[i]; }
            vx -= 1.3 * vn * nx; vy -= 1.3 * vn * ny; vz -= 1.3 * vn * nz;
          }
        }
      }
      b[i3] = bx; b[i3 + 1] = by; b[i3 + 2] = bz; v[i3] = vx; v[i3 + 1] = vy; v[i3 + 2] = vz;
      // 비틀림(달개가 돌며 반짝임): 고개를 좌우로 돌릴 때 뒤처진다
      if (this.twist[i] > 0) { this.psiv[i] += (-101 * this.psi[i] - 1.1 * this.psiv[i] - ly * 0.5 * this.twist[i]) * h; this.psi[i] = Math.max(-1.3, Math.min(1.3, this.psi[i] + this.psiv[i] * h)); }
    }
    // 드리개 조각의 금관 좌표 위치(마디가 휘면 이웃 마디 조각끼리 가까워진다)
    const pc = this.pc, pcPrev = this.pcPrev;
    pcPrev.set(pc);
    for (const C of this.ch) if (C) for (const i of C.ids) { if (!this.r[i]) continue; const i3 = 3 * i, k = this.seg[i]; tmp.set(b[i3], b[i3 + 1], b[i3 + 2]).sub(C.x0[k]).applyQuaternion(C.S[k].R).add(C.x[k]); pc[i3] = tmp.x; pc[i3 + 1] = tmp.y; pc[i3 + 2] = tmp.z; }
    // 이웃끼리 부딪힘
    const pi = this.pi, pj = this.pj, cd = this.cd, invm = this.invm;
    for (let m = 0; m < pi.length; m++) {
      const i = pi[m], j = pj[m], i3 = 3 * i, j3 = 3 * j;
      if (side[i]) { this._pendPair(m, i, j, h); continue; }
      const dx = b[j3] - b[i3], dy = b[j3 + 1] - b[i3 + 1], dz = b[j3 + 2] - b[i3 + 2], c0 = cd[m];
      const d2 = dx * dx + dy * dy + dz * dz; if (d2 >= c0 * c0) continue;
      const d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d, nz = dz / d;
      const vrel = (v[j3] - v[i3]) * nx + (v[j3 + 1] - v[i3 + 1]) * ny + (v[j3 + 2] - v[i3 + 2]) * nz;
      const wsum = invm[i] + invm[j]; if (wsum <= 0) continue;
      const corr = Math.max(0, c0 - d - 0.0003) / wsum * 0.8; // 0.3mm까지 겹침은 그대로(맞닿아 쉬는 상태)
      b[i3] -= nx * corr * invm[i]; b[i3 + 1] -= ny * corr * invm[i]; b[i3 + 2] -= nz * corr * invm[i];
      b[j3] += nx * corr * invm[j]; b[j3 + 1] += ny * corr * invm[j]; b[j3 + 2] += nz * corr * invm[j];
      if (vrel < -0.004) {
        const jimp = -(vrel < -0.02 ? 1.25 : 1.0) * vrel / wsum; // 느린 접촉은 튕기지 않는다
        v[i3] -= nx * jimp * invm[i]; v[i3 + 1] -= ny * jimp * invm[i]; v[i3 + 2] -= nz * jimp * invm[i];
        v[j3] += nx * jimp * invm[j]; v[j3 + 1] += ny * jimp * invm[j]; v[j3 + 2] += nz * jimp * invm[j];
        if (-vrel > VTHR && this.t - this.pLast[m] > 0.05) {
          this.pLast[m] = this.t; this.events.push({ t: 'pair', i, j, imp: -vrel });
          this.psiv[i] += (this.an.hash[i] - 0.5) * 30 * -vrel * this.twist[i]; this.psiv[j] -= (this.an.hash[j] - 0.5) * 30 * -vrel * this.twist[j];
        }
      }
    }
  }

  /** 드리개 사슬 한 걸음: 비관성계 힘 + 감쇠 → 마디 길이·꺾임 한계 맞추기(6회) → 마디 회전 */
  _chains(h, g, ac, om, al) {
    const ox = om.x, oy = om.y, oz = om.z, lx = al.x, ly = al.y, lz = al.z, gx0 = g.x - ac.x, gy0 = g.y - ac.y, gz0 = g.z - ac.z;
    const t = this._ct || (this._ct = new THREE.Vector3()), dv = this._cdv || (this._cdv = new THREE.Vector3());
    for (const C of this.ch) {
      if (!C) continue;
      for (let k = 1; k <= C.M; k++) {
        const x = C.x[k], xp = C.xp[k];
        const vx = (x.x - xp.x) / h, vy = (x.y - xp.y) / h, vz = (x.z - xp.z) / h;
        const wbx = oy * x.z - oz * x.y, wby = oz * x.x - ox * x.z, wbz = ox * x.y - oy * x.x;
        t.set(gx0 - (ly * x.z - lz * x.y) - (oy * wbz - oz * wby) - 2 * (oy * vz - oz * vy),
              gy0 - (lz * x.x - lx * x.z) - (oz * wbx - ox * wbz) - 2 * (oz * vx - ox * vz),
              gz0 - (lx * x.y - ly * x.x) - (ox * wby - oy * wbx) - 2 * (ox * vy - oy * vx)).applyQuaternion(C.S[k - 1].r0);
        dv.copy(x).sub(xp).multiplyScalar(1 - 2.6 * h);
        xp.copy(x); x.add(dv).addScaledVector(t, h * h);
      }
      C.x[0].copy(C.x0[0]); C.xp[0].copy(C.x0[0]);
      // 손·손가락으로 집은 마디: 손을 따라가는 고정점(손 속도를 지닌다)
      const G = this.grabbed && this.ch[this.grabbed.ci] === C ? this.grabbed : null;
      if (G) { C.x[G.k].copy(G.p); C.xp[G.k].copy(G.p).addScaledVector(G.v, -h); }
      const wgt = (k) => (k === 0 || (G && G.k === k)) ? 0 : 1;
      const solve = (ka, kb, rest, oneSided) => {
        const a = C.x[ka], b = C.x[kb]; t.copy(b).sub(a); const d = t.length() || 1e-6; if (oneSided && d >= rest) return;
        const wa = wgt(ka), wb = wgt(kb), ws = wa + wb; if (!ws) return; const diff = (d - rest) / d;
        a.addScaledVector(t, diff * wa / ws); b.addScaledVector(t, -diff * wb / ws);
      };
      for (let it = 0; it < 6; it++) {
        for (let k = 0; k < C.M; k++) solve(k, k + 1, C.len[k], false);
        for (let k = 0; k + 2 <= C.M; k++) solve(k, k + 2, C.min2[k], true);
      }
      for (let k = 0; k < C.M; k++) {
        const S = C.S[k]; t.copy(C.x[k + 1]).sub(C.x[k]).normalize();
        S.R.setFromUnitVectors(S.d0, t); S.Ri.copy(S.R).invert();
        // 조각 진자용: 마디 윗점의 가속(부드럽게)
        if (k > 0) { const x = C.x[k], xp = C.xp[k]; dv.set((x.x - xp.x) / h, (x.y - xp.y) / h, (x.z - xp.z) / h); S._v = S._v || new THREE.Vector3(); const a = dv.clone().sub(S._v).divideScalar(h); S._v.copy(dv); if (a.length() > 30) a.setLength(30); S.acc.lerp(a, 0.15); }
      }
    }
  }

  /** 드리개 조각 쌍: 금관 좌표에서 닿았는지 보고, 밀어내기·튕김은 각자 마디 좌표로 돌려 적용 */
  _pendPair(m, i, j, h) {
    const pc = this.pc, pp = this.pcPrev, i3 = 3 * i, j3 = 3 * j, c0 = this.cd[m];
    const dx = pc[j3] - pc[i3], dy = pc[j3 + 1] - pc[i3 + 1], dz = pc[j3 + 2] - pc[i3 + 2], d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= c0 * c0) return;
    const d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d, nz = dz / d;
    const vrel = ((pc[j3] - pp[j3]) - (pc[i3] - pp[i3])) / h * nx + ((pc[j3 + 1] - pp[j3 + 1]) - (pc[i3 + 1] - pp[i3 + 1])) / h * ny + ((pc[j3 + 2] - pp[j3 + 2]) - (pc[i3 + 2] - pp[i3 + 2])) / h * nz;
    const wi = this.invm[i], wj = this.invm[j], ws = wi + wj; if (ws <= 0) return;
    const C = this.ch[this.side[i] - 1], Ri = C.S[this.seg[i]].Ri, Rj = C.S[this.seg[j]].Ri, t = this._t2 || (this._t2 = new THREE.Vector3());
    const corr = Math.max(0, c0 - d - 0.0003) / ws * 0.6, jimp = vrel < -0.004 ? -(vrel < -0.02 ? 1.25 : 1.0) * vrel / ws : 0;
    t.set(nx, ny, nz).applyQuaternion(Ri); this.b[i3] -= t.x * corr * wi; this.b[i3 + 1] -= t.y * corr * wi; this.b[i3 + 2] -= t.z * corr * wi; this.v[i3] -= t.x * jimp * wi; this.v[i3 + 1] -= t.y * jimp * wi; this.v[i3 + 2] -= t.z * jimp * wi;
    t.set(nx, ny, nz).applyQuaternion(Rj); this.b[j3] += t.x * corr * wj; this.b[j3 + 1] += t.y * corr * wj; this.b[j3 + 2] += t.z * corr * wj; this.v[j3] += t.x * jimp * wj; this.v[j3 + 1] += t.y * jimp * wj; this.v[j3 + 2] += t.z * jimp * wj;
    if (-vrel > VTHR && this.t - this.pLast[m] > 0.05) { this.pLast[m] = this.t; this.events.push({ t: 'pair', i, j, imp: Math.min(0.5, -vrel) }); this.psiv[i] += (this.an.hash[i] - 0.5) * 30 * -vrel * this.twist[i]; }
  }

  /** 조각별 회전 = (d0 → 지금 방향) · (d0 축 비틀림) → qdata(텍스처) */
  _output() {
    const { piv } = this.an, b = this.b, q = this.qdata; let e = 0;
    for (let k = 0; k < this.active.length; k++) {
      const i = this.active[k], i3 = 3 * i;
      const L = this.L[i]; const ux = (b[i3] - piv[i3]) / L, uy = (b[i3 + 1] - piv[i3 + 1]) / L, uz = (b[i3 + 2] - piv[i3 + 2]) / L;
      const ax = this.d0[i3], ay = this.d0[i3 + 1], az = this.d0[i3 + 2];
      const s = fromTo(ax, ay, az, ux, uy, uz);
      const h = this.psi[i] * 0.5, sh = Math.sin(h), ch = Math.cos(h);
      const tx = ax * sh, ty = ay * sh, tz = az * sh, tw = ch;
      // s * t
      q[4 * i] = s[3] * tx + s[0] * tw + s[1] * tz - s[2] * ty;
      q[4 * i + 1] = s[3] * ty - s[0] * tz + s[1] * tw + s[2] * tx;
      q[4 * i + 2] = s[3] * tz + s[0] * ty - s[1] * tx + s[2] * tw;
      q[4 * i + 3] = s[3] * tw - s[0] * tx - s[1] * ty - s[2] * tz;
      e += Math.abs(this.v[i3]) + Math.abs(this.v[i3 + 1]) + Math.abs(this.v[i3 + 2]);
    }
    this.energy = e / Math.max(1, this.active.length);
    // 드리개: 조각 회전 앞에 마디 회전을 곱하고, 마디가 휘며 옮겨간 만큼 위치를 옮긴다
    const T = this.tdata, r = this._t3 || (this._t3 = new THREE.Vector3());
    for (const C of this.ch) if (C) for (const i of C.ids) {
      const k = this.seg[i], R = C.S[k].R, x0 = C.x0[k], x = C.x[k];
      const sx = q[4 * i], sy = q[4 * i + 1], sz = q[4 * i + 2], sw = q[4 * i + 3];
      q[4 * i] = R.w * sx + R.x * sw + R.y * sz - R.z * sy; q[4 * i + 1] = R.w * sy - R.x * sz + R.y * sw + R.z * sx;
      q[4 * i + 2] = R.w * sz + R.x * sy - R.y * sx + R.z * sw; q[4 * i + 3] = R.w * sw - R.x * sx - R.y * sy - R.z * sz;
      r.set(piv[3 * i], piv[3 * i + 1], piv[3 * i + 2]).sub(x0).applyQuaternion(R).add(x);
      T[4 * i] = r.x - piv[3 * i]; T[4 * i + 1] = r.y - piv[3 * i + 1]; T[4 * i + 2] = r.z - piv[3 * i + 2];
    }
  }

  /** 조각 i의 지금 위치(금관 좌표). 드리개 조각은 덩어리 회전을 반영 */
  pieceLocal(i, out = new THREE.Vector3()) {
    out.set(this.b[3 * i], this.b[3 * i + 1], this.b[3 * i + 2]);
    if (this.side[i]) { const C = this.ch[this.side[i] - 1], k = this.seg[i]; if (C) out.sub(C.x0[k]).applyQuaternion(C.S[k].R).add(C.x[k]); }
    return out;
  }
}

/** 단위벡터 a → b 회전 쿼터니언 [x,y,z,w] */
function fromTo(ax, ay, az, bx, by, bz) {
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.999999) { let x = 0, y = -az, z = ay; if (Math.abs(ax) > 0.9) { x = az; y = 0; z = -ax; } const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l, 0]; }
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, w = 1 + d, l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}

// ---------------------------------------------------------------- 소리 합성
function prng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** 짧은 금속 소리 묶음. ting: 얇은 금 달개끼리(높고 짧게), tang: 달개가 판에 닿음(조금 낮고 길게), tock: 곡옥(둔탁) */
export function synthBank(sr, seed = 11) {
  const rnd = prng(seed);
  const RAT = [1, 1.594, 2.136, 2.296, 2.653, 3.6];
  const make = (dur, parts, clickA, clickMs) => {
    const n = Math.floor(sr * dur), out = new Float32Array(n);
    for (const [f, a, tau] of parts) {
      if (f >= sr * 0.45) continue;
      const w = 2 * Math.PI * f / sr, k = Math.exp(-1 / (tau * sr)); let ph = rnd() * 6.283, env = a;
      for (let i = 0; i < n && env > 1e-5; i++) { out[i] += env * Math.sin(ph); ph += w; env *= k; }
    }
    const cn = Math.floor(sr * clickMs / 1000); let prev = 0;
    for (let i = 0; i < cn; i++) { const x = (rnd() * 2 - 1) * clickA * (1 - i / cn); out[i] += x - prev; prev = x; }
    const at = Math.floor(sr * 0.0012); for (let i = 0; i < at; i++) out[i] *= i / at;
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i])); if (pk > 0) for (let i = 0; i < n; i++) out[i] *= 0.9 / pk;
    return out;
  };
  const bank = { ting: [], tang: [], tock: [], jade: [] };
  for (let v = 0; v < 10; v++) {
    const f0 = 3000 + rnd() * 3600, sc = 0.75 + rnd() * 0.5;
    const parts = RAT.map((r, k) => [f0 * r * (1 + (rnd() - 0.5) * 0.01), [1, 0.55, 0.4, 0.25, 0.3, 0.14][k], [0.26, 0.19, 0.14, 0.12, 0.1, 0.06][k] * sc]);
    parts.push([f0 * 1.0035, 0.5, 0.24 * sc]); // 맥놀이
    bank.ting.push(make(0.7, parts, 0.25, 1.5));
  }
  for (let v = 0; v < 4; v++) {
    const f0 = 1900 + rnd() * 900, sc = 1.2 + rnd() * 0.4;
    const parts = RAT.map((r, k) => [f0 * r, [1, 0.5, 0.35, 0.2, 0.25, 0.1][k], [0.26, 0.19, 0.14, 0.12, 0.1, 0.06][k] * sc]);
    parts.push([f0 * 0.42, 0.35, 0.3]);
    bank.tang.push(make(0.9, parts, 0.35, 2));
  }
  for (let v = 0; v < 4; v++) {
    const f0 = 1300 + rnd() * 900;
    const parts = RAT.slice(0, 4).map((r, k) => [f0 * r, [1, 0.5, 0.3, 0.2][k], [0.05, 0.035, 0.025, 0.02][k]]);
    bank.tock.push(make(0.25, parts, 0.6, 3));
  }
  // 곡옥: 단단한 돌이 금에 닿는 맑고 짧은 '딱' + 매단 금고리의 가는 울림
  for (let v = 0; v < 6; v++) {
    const f0 = 2600 + rnd() * 1300, g0 = 4300 + rnd() * 1800;
    const parts = [[f0, 1, 0.075], [f0 * 2.32, 0.6, 0.05], [f0 * 3.9, 0.35, 0.03], [f0 * 5.3, 0.2, 0.02],
      [g0, 0.32, 0.2], [g0 * 1.594, 0.18, 0.14], [g0 * 2.136, 0.12, 0.1]];
    bank.jade.push(make(0.45, parts, 0.9, 2));
  }
  return bank;
}

/** 부딪힘 → 소리 묶음 선택·세기·높이 */
export function eventSound(ev, an) {
  const ki = an.kind[ev.i], kj = ev.j >= 0 ? an.kind[ev.j] : -1;
  const jade = ki === KIND.jade || kj === KIND.jade;
  const kind = jade ? 'jade' : ev.t === 'wall' ? 'tang' : 'ting';
  const amp = Math.pow(Math.min(1, Math.max(0, (ev.imp - 0.025) / 0.35)), 0.7);
  const e = ev.j >= 0 ? (an.ext[ev.i] + an.ext[ev.j]) / 2 : an.ext[ev.i];
  const rate = Math.max(0.7, Math.min(1.35, 0.012 / Math.max(0.006, e))) * (0.97 + an.hash[ev.i] * 0.06);
  const h = an.hash[ev.i] * 7.31 + (ev.j >= 0 ? an.hash[ev.j] * 3.17 : 0);
  return { kind, amp, rate, variant: Math.floor((h % 1) * 1000) };
}

/** 브라우저 재생: 미리 합성한 버퍼를 세기·높이·좌우만 바꿔 낸다. 동시에 너무 많으면 센 것만 */
export class Jingle {
  constructor(audio, { master = 0.5, maxVoices = 28, perFrame = 6 } = {}) {
    this.a = audio; this.maxVoices = maxVoices; this.perFrame = perFrame; this.active = 0;
    const bank = synthBank(audio.sampleRate);
    this.buf = {};
    for (const k of Object.keys(bank)) this.buf[k] = bank[k].map(d => { const b = audio.createBuffer(1, d.length, audio.sampleRate); b.getChannelData(0).set(d); return b; });
    this.comp = audio.createDynamicsCompressor(); this.comp.threshold.value = -18; this.comp.ratio.value = 6; this.comp.attack.value = 0.002; this.comp.release.value = 0.12;
    this.out = audio.createGain(); this.out.gain.value = master;
    this.comp.connect(this.out).connect(audio.destination);
  }
  /** list: [{kind, amp, rate, variant, pan}] */
  play(list) {
    const a = this.a; if (!a || a.state !== 'running' || !list.length) return;
    list.sort((x, y) => (y.pri || 0) - (x.pri || 0) || y.amp - x.amp); // 손·손가락으로 직접 친 소리가 먼저
    const now = a.currentTime;
    for (let k = 0, n = 0; k < list.length; k++) {
      const s = list[k]; if (s.amp < 0.02) break;
      if (!s.pri && (n >= this.perFrame || this.active >= this.maxVoices)) break;
      if (s.pri && this.active >= this.maxVoices + 10) break; n++;
      const arr = this.buf[s.kind]; const src = a.createBufferSource(); src.buffer = arr[s.variant % arr.length]; src.playbackRate.value = s.rate;
      const g = a.createGain(); g.gain.value = s.amp * (s.kind === 'jade' ? 1.0 : s.kind === 'tock' ? 0.7 : s.kind === 'tang' ? 0.8 : 0.55);
      let node = src.connect(g);
      if (a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, s.pan || 0)); node = node.connect(p); }
      node.connect(this.comp);
      this.active++; this.started = (this.started || 0) + 1; src.onended = () => { this.active--; try { src.disconnect(); g.disconnect(); } catch {} };
      src.start(now + Math.random() * 0.004);
    }
  }
  dispose() { try { this.comp.disconnect(); this.out.disconnect(); } catch {} }
}
