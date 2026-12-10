// 창경궁 자격루 — 「물 부어보지 마시오」
// 기록(한국민족문화대백과 E0047854·E0023287, KISTI 과학향기 2022-08-19)에 따라: 파수호의 물이 수수호에 차면 살대가 떠오르고,
//   정해진 높이에서 동판 구멍의 구리구슬을 풀어 준다 → 지렛대 → 쇠구슬 → 파수호보다 높이 선 목인 셋이 종(시)·북(경)·징(점)을 치고,
//   그 아래 평륜의 12신 가운데 그 시의 신이 시패를 들고 올라왔다가 내려간다.
// 모니터(stage): 좌대 위 누기(스캔)와 닫힌 장치함, 위층 목인 셋, 아래층 평륜. iPad가 시를 알리면(strike 이벤트, si=시 번호) 종 목인이 치고 그 시의 신이 올라온다.
// iPad(lens): 눌러서 장치함을 열면 가상 단면이 보인다. 왼쪽 위 단추로 빠르기(1배·4배·10배)를 바꾼다.
// 장치함·목인·평륜의 배치와 생김새는 기록에 없어 추정(가상 복원). 경점은 줄여서 밤 시에 북을 한 번만 친다.
// 스캔: 국가유산청 Sketchfab(CC BY 4.0) → assets/clepsydra/clepsydra.glb
//   (Blender로 굽기: m 단위, 원점 = 받침 바닥 중심, +Y 위, 수수호 두 개가 선 쪽이 +Z, 그릇별 메시 bowl·small_L·small_R·cyl_L·cyl_R·platform)
// 물줄기 관·수면 물결은 gima.js의 방식을 이 장면 크기에 맞게 옮겨 왔다(물결 노멀맵 assets/gima/waternormals.jpg, MIT).
import * as THREE from 'three';
import { gltf, texture, fitHeight } from '../shared/loaders.js';

const D_H = 0.8;                       // 좌대 위 표시 높이(m). 실물(약 3.25 m)을 줄여 보인다
const S = D_H / 3.2517;                // 모형(실측 m) → 표시 배율
const MZ = 1.124;                      // 장치 평면 z(오른쪽 수수호 중심과 같은 면)
// 굽기 좌표에서 잰 그릇 자리(m). 입구 높이: 대파수호 3.252, 소파수호 2.666/2.658, 수수호 2.100/2.116
const CYL = { x: 0.3765, z: 1.124, top: 2.10, floor: 0.14, r: 0.148 };
const BOWL = { x: -0.004, z: -0.945, level: 3.10, r: 0.425 };
const SMR = { x: 0.3825, z: 0.211, level: 2.56, r: 0.166 };
const SML = { x: -0.383, z: 0.19, level: 2.55, r: 0.17 };
const CUT_Z = { bowl: -0.945, small_L: 0.19, small_R: 0.211, cyl_L: 1.122, cyl_R: 1.124 }; // 가상 단면 자리(그릇 중심)
const ROD = { y0: 2.18, step: 0.075, l0: 0.86 };   // 살대 꼭대기 시작 높이, 한 시에 오르는 높이, 시작 수위
const SI = ['자시', '축시', '인시', '묘시', '진시', '사시', '오시', '미시', '신시', '유시', '술시', '해시'];
const SI_H = ['23~1시', '1~3시', '3~5시', '5~7시', '7~9시', '9~11시', '11~13시', '13~15시', '15~17시', '17~19시', '19~21시', '21~23시'];
const BASE_RATE = 1 / 24;              // 기본 빠르기: 한 시 ≈ 24초
const SPEEDS = [1, 4, 10];             // 빠르기 단추: 1배 → 4배 → 10배
const RS = 0.022, RB = 0.045;          // 작은 구슬·큰 쇠구슬 반지름
const CAB = { x0: 0.62, x1: 1.78, y0: 0.72, y1: 3.25, z0: 0.95, z1: 1.30 }; // 장치함
const TOP = { y: 3.29, x0: 0.56, x1: 1.86, roof: 3.86 };  // 목인 층(파수호 입구 3.25보다 높다)
const FIG_S = 0.72;                    // 목인 크기
const FIG_X = [0.65, 1.083, 1.517];    // 목인 자리: 종 · 북 · 징 (각자 오른쪽 악기를 향해 선다)
const HIT_Y = TOP.y + 0.335 * FIG_S;   // 채가 닿는 높이
const WHEEL = { x: 1.20, z: 1.20, y: 0.10, r: 0.34, fr: 0.26, fs: 1.2, rise: 0.22 }; // 평륜 반지름, 12신이 선 반지름, 신 크기, 올라오는 높이
const ANIMAL = ['쥐', '소', '범', '토끼', '용', '뱀', '말', '양', '원숭이', '닭', '개', '돼지'];
const NIGHT = new Set([10, 11, 0, 1, 2]);   // 술시~인시: 밤 시에는 북을 한 번 함께 친다
const markY = (k) => ROD.y0 + (k + 1) * ROD.step;
const V = (x, y, z = MZ) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (k) => k * k * (3 - 2 * k);

/** 물 반사용 환경(gima.js와 같은 방식): 밝은 위쪽 + 창 같은 밝은 판 셋 */
function waterEnv(renderer) {
  const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(vec3(0.03, 0.03, 0.035), vec3(0.75, 0.78, 0.8), smoothstep(-0.2, 0.9, h)), 1.0); }' })));
  for (const [w, h, p, c] of [[2.4, 1.2, [2, 3, 2.5], 6], [1.4, 2.4, [-3, 1.4, 1.5], 2.5], [3, 0.5, [0, 2.4, -3.2], 3]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c, c, c * 1.05), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m);
  }
  const rt = pm.fromScene(s, 0.02); pm.dispose(); s.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); return rt;
}

/** 물줄기: 관 끝에서 나온 포물선을 따라가는 관. 떨어질수록 빨라져 가늘어지고 조금씩 일렁인다. 멈추면 윗부분부터 떨어져 나간다 */
class Stream {
  constructor(mat) {
    this.SEG = 24; this.SIDES = 9; const n = (this.SEG + 1) * this.SIDES;
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(n * 3); this.uv = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    const idx = []; for (let i = 0; i < this.SEG; i++) for (let j = 0; j < this.SIDES; j++) { const a = i * this.SIDES + j, b = i * this.SIDES + (j + 1) % this.SIDES; idx.push(a, a + this.SIDES, b, b, a + this.SIDES, b + this.SIDES); }
    g.setIndex(idx); this.g = g;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
    this.tail = 1e9; this.r = 0; this.land = new THREE.Vector3();
  }
  /** W: 관 끝, vel: 나오는 속도(m/s), r0: 굵기, yEnd: 떨어지는 수면 높이 */
  update(dt, t, on, W, vel, r0, yEnd) {
    if (on) { this.tail = 0; this.r += (r0 - this.r) * Math.min(1, dt * 5); } else this.tail += dt;
    const g = 9.8, disc = vel.y * vel.y + 2 * g * (W.y - yEnd), tEnd = disc > 0 ? (vel.y + Math.sqrt(disc)) / g : 0.02;
    const t0 = Math.min(this.tail, tEnd);
    this.mesh.visible = this.r > 1e-4 && t0 < tEnd - 0.002;
    if (!this.mesh.visible) return;
    const sp0 = Math.max(0.05, vel.length()), T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
    let len = 0, px0 = 0, py0 = 0, pz0 = 0;
    for (let i = 0; i <= this.SEG; i++) {
      const tau = t0 + (tEnd - t0) * i / this.SEG;
      const px = W.x + vel.x * tau, py = W.y + vel.y * tau - 0.5 * g * tau * tau, pz = W.z + vel.z * tau;
      T.set(vel.x, vel.y - g * tau, vel.z); const sp = T.length() || 1; T.multiplyScalar(1 / sp);
      N.crossVectors(Z, T); if (N.lengthSq() < 1e-6) N.set(1, 0, 0); N.normalize(); B.crossVectors(T, N);
      const wob = 1 + 0.1 * Math.sin(t * 23 + i * 0.9) + 0.05 * Math.sin(t * 41 - i * 1.7);
      const r = this.r * Math.max(0.45, Math.sqrt(sp0 / sp)) * wob;
      if (i) len += Math.hypot(px - px0, py - py0, pz - pz0); px0 = px; py0 = py; pz0 = pz;
      for (let j = 0; j < this.SIDES; j++) {
        const a = j / this.SIDES * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), k = i * this.SIDES + j;
        this.pos[3 * k] = px + (N.x * ca + B.x * sa) * r; this.pos[3 * k + 1] = py + (N.y * ca + B.y * sa) * r; this.pos[3 * k + 2] = pz + (N.z * ca + B.z * sa) * r;
        this.uv[2 * k] = j / this.SIDES; this.uv[2 * k + 1] = len * 6;
      }
      if (i === this.SEG) this.land.set(px, py, pz);
    }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.uv.needsUpdate = true; this.g.computeVertexNormals();
  }
}

/** 그릇 수면(반지름 1인 원판을 그릇 크기로 늘림): 물줄기가 떨어지는 자리의 파문 + 종이 울릴 때 퍼지는 고리 물결 + 잔물결 */
class Ripple {
  constructor(mat, R) {
    const NR = 12, NS = 48, n = 1 + NR * NS; this.n = n;
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(n * 3); this.pol = new Float32Array(n * 2); const uv = new Float32Array(n * 2);
    uv[0] = uv[1] = 0.5;
    for (let r = 1; r <= NR; r++) for (let k = 0; k < NS; k++) { const i = 1 + (r - 1) * NS + k, rho = r / NR, phi = k / NS * Math.PI * 2; this.pol[2 * i] = rho; this.pol[2 * i + 1] = phi; uv[2 * i] = 0.5 + 0.5 * rho * Math.cos(phi); uv[2 * i + 1] = 0.5 + 0.5 * rho * Math.sin(phi); }
    const idx = [];
    for (let k = 0; k < NS; k++) idx.push(0, 1 + (k + 1) % NS, 1 + k);
    for (let r = 1; r < NR; r++) for (let k = 0; k < NS; k++) { const a = 1 + (r - 1) * NS + k, b = 1 + (r - 1) * NS + (k + 1) % NS, c = a + NS, d = b + NS; idx.push(a, b, c, b, d, c); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); this.g = g;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.scale.setScalar(R); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
    this.wave = 0; this.pulses = []; this.update(0, 0, null, 0);
  }
  ring(t) { this.pulses.push(t); if (this.pulses.length > 3) this.pulses.shift(); }
  /** imp: 떨어지는 자리(반지름 1 기준 x,z) 또는 null, power 0..1 */
  update(dt, t, imp, power) {
    this.wave += (power - this.wave) * Math.min(1, dt * 3);
    this.pulses = this.pulses.filter(p => t - p < 3.5);
    const P = this.pos, A = this.pol;
    for (let i = 0; i < this.n; i++) {
      const rho = A[2 * i], phi = A[2 * i + 1], x = Math.cos(phi) * rho, z = Math.sin(phi) * rho;
      let h = 0.004 * Math.sin(x * 21 + t * 1.9) * Math.cos(z * 17 - t * 1.4);
      if (imp && this.wave > 0.01) { const d = Math.hypot(x - imp.x, z - imp.z); h += this.wave * (0.012 * Math.sin(d * 48 - t * 15) * Math.exp(-d / 0.3) + 0.03 * Math.exp(-d * d / 0.004)); }
      for (const p of this.pulses) { const tau = t - p, dd = rho - tau * 0.45; h += 0.02 * Math.exp(-tau / 1.3) * Math.sin(dd * 40) * Math.exp(-dd * dd / 0.015); }
      P[3 * i] = x; P[3 * i + 1] = h * (1 - Math.pow(rho, 8)); P[3 * i + 2] = z;
    }
    this.g.attributes.position.needsUpdate = true; this.g.computeVertexNormals();
  }
}

/** 경로(꺾은선)를 따라 구르는 구슬: 내리막에서 빨라지고, 끝에 닿으면 onEnd */
class Mover {
  constructor(mesh, r) { this.mesh = mesh; this.r = r; this.active = false; }
  start(pts, onEnd, v0 = 0.25) { this.pts = pts; this.seg = 0; this.u = 0; this.v = v0; this.onEnd = onEnd; this.active = true; this.mesh.visible = true; this.mesh.position.copy(pts[0]); }
  update(dt) {
    if (!this.active) return;
    let a = this.pts[this.seg], b = this.pts[this.seg + 1], L = a.distanceTo(b) || 1e-6;
    this.v = Math.max(0.22, this.v + 9.8 * 0.72 * ((a.y - b.y) / L) * dt - 0.25 * this.v * dt);
    this.u += this.v * dt;
    while (this.u >= L) {
      this.u -= L; this.seg++;
      if (this.seg >= this.pts.length - 1) { this.active = false; this.mesh.position.copy(b); const f = this.onEnd; this.onEnd = null; f?.(); return; }
      a = this.pts[this.seg]; b = this.pts[this.seg + 1]; L = a.distanceTo(b) || 1e-6;
    }
    this.mesh.position.lerpVectors(a, b, this.u / L);
    this.mesh.rotation.z -= Math.sign(b.x - a.x) * this.v * dt / this.r;
  }
}

/** 글자 딱지(스프라이트). 부모(모형) 좌표에서 높이 size */
function makeLabel(text, { size = 0.1, color = '#fff1d6', bg = 'rgba(14,9,6,0.74)', align = 'center', weight = 600 } = {}) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), fs = 52, font = `${weight} ${fs}px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  x.font = font; const w = Math.ceil(x.measureText(text).width) + 44, h = 80; c.width = w; c.height = h;
  x.font = font; x.fillStyle = bg; x.beginPath(); x.roundRect ? x.roundRect(2, 2, w - 4, h - 4, 34) : x.rect(2, 2, w - 4, h - 4); x.fill();
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  sp.scale.set(size * w / h, size, 1); sp.renderOrder = 30;
  if (align === 'left') sp.center.set(0, 0.5); else if (align === 'right') sp.center.set(1, 0.5);
  return sp;
}

/** 문짝 무늬(붉은 칠 + 살대) */
function doorTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = '#3e1710'; x.fillRect(0, 0, 256, 1024);
  x.strokeStyle = '#8c6a3a'; x.lineWidth = 10; x.strokeRect(14, 14, 228, 996);
  x.strokeStyle = 'rgba(14,6,3,0.9)'; x.lineWidth = 7;
  for (let yy = 70; yy < 640; yy += 46) { x.beginPath(); x.moveTo(34, yy); x.lineTo(222, yy); x.stroke(); }
  for (let xx = 34; xx <= 222; xx += 47) { x.beginPath(); x.moveTo(xx, 60); x.lineTo(xx, 640); x.stroke(); }
  x.strokeStyle = '#6a4f2c'; x.lineWidth = 5; x.strokeRect(34, 700, 188, 280);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** 바깥 누각 벽판: 붉은 틀 안에 누런 나무판 2열×5단(국립고궁박물관 복원품 아래층 문짝의 인상) */
function panelTexture() {
  const W = 384, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = '#6b1f14'; x.fillRect(0, 0, W, H);
  const m = 22, cols = 2, rows = 5, pw = (W - m * (cols + 1)) / cols, ph = (H - m * (rows + 1)) / rows;
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const px = m + i * (pw + m), py = m + j * (ph + m);
    const g = x.createLinearGradient(px, py, px + pw, py + ph); g.addColorStop(0, '#d6a04c'); g.addColorStop(1, '#bb7f33');
    x.fillStyle = g; x.fillRect(px, py, pw, ph);
    x.strokeStyle = 'rgba(120,70,25,0.35)'; x.lineWidth = 2;                       // 나뭇결
    for (let k = 0; k < 9; k++) { const yy = py + rnd() * ph; x.beginPath(); x.moveTo(px + 4, yy); x.bezierCurveTo(px + pw * 0.3, yy + (rnd() - 0.5) * 18, px + pw * 0.7, yy + (rnd() - 0.5) * 18, px + pw - 4, yy + (rnd() - 0.5) * 10); x.stroke(); }
    x.strokeStyle = 'rgba(60,20,8,0.55)'; x.lineWidth = 5; x.strokeRect(px + 2.5, py + 2.5, pw - 5, ph - 5);   // 판 테두리 홈
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** 창방(초록 띠보): 녹색 바탕에 흰 줄과 단순한 무늬(단청을 아주 줄인 인상) */
function beamTexture() {
  const W = 512, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = '#3d7a5e'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#e9e2cc'; x.fillRect(0, 6, W, 3); x.fillRect(0, H - 9, W, 3);
  for (let i = 0; i < 4; i++) {
    const cx = (i + 0.5) * W / 4;
    x.fillStyle = '#244f8a'; x.beginPath(); x.ellipse(cx, H / 2, 30, 13, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#f0e6c8'; x.beginPath(); x.ellipse(cx, H / 2, 18, 7, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#a8322a'; x.beginPath(); x.arc(cx, H / 2, 4, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); t.anisotropy = 4; return t;
}

/** 종 소리: 비조화 배음의 합 + 짧은 나무 망치 타격음 */
function ringBell(ac, vol) {
  if (!ac) return;
  try {
    const t0 = ac.currentTime + 0.005, out = ac.createGain(); out.gain.value = vol; out.connect(ac.destination);
    const f0 = 523.25;
    for (const [r, a, d] of [[0.5, 0.22, 4.5], [1, 0.5, 3.4], [1.19, 0.26, 2.6], [1.5, 0.16, 2.0], [2.0, 0.22, 1.7], [2.51, 0.1, 1.1], [2.66, 0.08, 1.0], [3.01, 0.06, 0.8], [4.16, 0.04, 0.5]]) {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f0 * r * (1 + (Math.random() - 0.5) * 0.002);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(a, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      o.connect(g).connect(out); o.start(t0); o.stop(t0 + d + 0.05);
    }
    const len = Math.floor(ac.sampleRate * 0.04), buf = ac.createBuffer(1, len, ac.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * 0.006));
    const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain(); n.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8; ng.gain.value = 0.35;
    n.connect(bp).connect(ng).connect(out); n.start(t0);
    setTimeout(() => { try { out.disconnect(); } catch {} }, 5200);
  } catch {}
}
/** 북 소리: 낮게 떨어지는 울림 + 짧은 가죽 소리 */
function beatDrum(ac, vol) {
  if (!ac) return;
  try {
    const t0 = ac.currentTime + 0.005, out = ac.createGain(); out.gain.value = vol; out.connect(ac.destination);
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(125, t0); o.frequency.exponentialRampToValueAtTime(58, t0 + 0.35);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.9, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);
    o.connect(g).connect(out); o.start(t0); o.stop(t0 + 1);
    const len = Math.floor(ac.sampleRate * 0.08), buf = ac.createBuffer(1, len, ac.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * 0.012));
    const n = ac.createBufferSource(), lp = ac.createBiquadFilter(), ng = ac.createGain(); n.buffer = buf; lp.type = 'lowpass'; lp.frequency.value = 700; ng.gain.value = 0.5;
    n.connect(lp).connect(ng).connect(out); n.start(t0);
    setTimeout(() => { try { out.disconnect(); } catch {} }, 1600);
  } catch {}
}
/** 작은 글자판(동물 이름표·시패) 텍스처 */
function cardTexture(text, { w = 256, h = 128, bg = '#2a1810', fg = '#f3dfb5', border = '#b88f4e', size = 72 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h); x.strokeStyle = border; x.lineWidth = Math.max(4, h * 0.06); x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, w - x.lineWidth, h - x.lineWidth);
  let fs = size; x.font = `700 ${fs}px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  while (x.measureText(text).width > w * 0.86 && fs > 20) { fs -= 4; x.font = `700 ${fs}px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`; }
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + fs * 0.04);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** 구슬·지렛대 딸깍 소리(렌즈에서만, 작게) */
function click(ac, vol, f = 1900) {
  if (!ac) return;
  try {
    const t0 = ac.currentTime + 0.003, o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06); o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.08);
  } catch {}
}

export default {
  id: 'clepsydra',
  title: '창경궁 자격루',
  subtitle: '국보 · 1536년(중종 31) 누기 · 시보 장치는 전하지 않음',
  rule: '물 부어보지 마시오',
  sound: true, // 모니터에서 소리가 난다 → 시스템 소리가 꺼져 있으면 안내
  hint: { stage: 'iPad로 비추어 보세요', lens: '왼쪽 위 「빠르기」 단추를 눌러 시간을 빨리 흐르게 해 보세요' },
  credit: '국가유산청 3D 스캔(Sketchfab, CC BY 4.0) · 실물 높이 약 3.3 m를 줄여 표시 · 장치함·목인·평륜과 물의 흐름은 가상 복원(추정), 배치·생김새는 추정 · 바깥 모형(누각)은 국립고궁박물관 보루각 자격루 복원품의 겉모습을 참고한 추정',
  height: D_H,
  frame: 'own',

  async preview() {
    const scan = await gltf('clepsydra/clepsydra.glb');
    return fitHeight(scan, D_H);
  },

  async mount(ctx) {
    const lens = ctx.role === 'lens', cam = ctx.camera, R = ctx.renderer, ac = ctx.audio;
    const camPos = cam?.position.clone(), camQuat = cam?.quaternion.clone();
    const env = waterEnv(R);
    const [scan, nTex] = await Promise.all([gltf('clepsydra/clepsydra.glb'), texture('gima/waternormals.jpg', { srgb: false }).catch(() => null)]);
    const model = new THREE.Group(); model.scale.setScalar(S); ctx.root.add(model); model.add(scan);
    const extraTex = [];                 // 따로 만든 텍스처(정리용)
    const mkN = (rx, ry) => { if (!nTex) return null; const t = nTex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.needsUpdate = true; extraTex.push(t); return t; };

    // ---- 스캔 재질: 어두운 방에서도 청동이 보이게 반사 환경을 조금 준다
    let baseMat = null;
    scan.traverse(o => { if (o.isMesh) { baseMat = o.material; o.castShadow = o.receiveShadow = !lens; } });
    baseMat.envMap = env.texture; baseMat.envMapIntensity = 0.55;

    // ---- 렌즈: 그릇마다 가상 단면(뒤쪽 반은 그대로, 앞쪽 반은 열면 반투명)
    const cuts = [];
    let prevClip = null;
    if (lens) {
      prevClip = R.localClippingEnabled; R.localClippingEnabled = true;
      for (const [name, zc] of Object.entries(CUT_Z)) {
        const m = scan.getObjectByName(name); if (!m || !m.isMesh) continue;
        const lb = new THREE.Plane(new THREE.Vector3(0, 0, -1), zc), lf = new THREE.Plane(new THREE.Vector3(0, 0, 1), -zc);
        const wb = lb.clone(), wf = lf.clone();
        m.material = baseMat.clone(); m.material.clippingPlanes = [wb]; m.material.side = THREE.DoubleSide;
        const fm = baseMat.clone(); fm.clippingPlanes = [wf];
        const front = new THREE.Mesh(m.geometry, fm); front.renderOrder = 9; front.userData.noFrame = true;
        front.position.copy(m.position); front.quaternion.copy(m.quaternion); front.scale.copy(m.scale); m.parent.add(front);
        cuts.push({ lb, lf, wb, wf, fm, back: m.material });
      }
    }
    const updateCuts = () => { model.updateMatrixWorld(true); for (const c of cuts) { c.wb.copy(c.lb).applyMatrix4(model.matrixWorld); c.wf.copy(c.lf).applyMatrix4(model.matrixWorld); } };
    let ghostK = -1;
    const setGhost = (k) => {
      if (Math.abs(k - ghostK) < 1e-3) return; ghostK = k;
      for (const c of cuts) { const op = 1 - 0.86 * k, tr = op < 0.995; if (c.fm.transparent !== tr) { c.fm.transparent = tr; c.fm.depthWrite = !tr; c.fm.needsUpdate = true; } c.fm.opacity = op; }
    };

    // ---- 물 재질
    const streamN = mkN(1, 1), surfN = mkN(2, 2), pipeN = mkN(24, 1);
    const streamMat = new THREE.MeshPhysicalMaterial({ color: 0xa8d8ea, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.6, envMap: env.texture, envMapIntensity: 2.0, normalMap: streamN, normalScale: new THREE.Vector2(0.6, 0.6), clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0x16323f, emissiveIntensity: 0.6, depthWrite: false, side: THREE.DoubleSide });
    const surfMat = new THREE.MeshPhysicalMaterial({ color: 0x2b5566, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.86, envMap: env.texture, envMapIntensity: 1.3, normalMap: surfN, normalScale: new THREE.Vector2(0.45, 0.45), clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide, depthWrite: false });
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3f8fb4, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.3, envMap: env.texture, envMapIntensity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    const pipeWaterMat = new THREE.MeshPhysicalMaterial({ color: 0x9fd3e6, roughness: 0.05, transparent: true, opacity: 0.75, envMap: env.texture, envMapIntensity: 1.6, normalMap: pipeN, normalScale: new THREE.Vector2(0.8, 0.8), emissive: 0x15303c, emissiveIntensity: 0.6, depthWrite: false });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x8a7650, metalness: 0.6, roughness: 0.4, transparent: true, opacity: 0.32, envMap: env.texture, envMapIntensity: 0.8, depthWrite: false, side: THREE.DoubleSide });

    // ---- 그릇 수면(양쪽 다: 모니터에서는 종이 울릴 때 살짝 일렁인다)
    const ripples = {};
    const addRipple = (key, v, y) => { const rp = new Ripple(surfMat, v.r); rp.mesh.position.set(v.x, y, v.z); rp.mesh.userData.noFrame = true; model.add(rp.mesh); ripples[key] = rp; return rp; };
    addRipple('bowl', BOWL, BOWL.level); addRipple('smallR', SMR, SMR.level); addRipple('smallL', SML, SML.level);

    // ---- 렌즈 전용: 물 몸통·관·물줄기·수수호 물기둥·살대
    let streams = [], bodies = [], pipes = [], cylBody = null, rod = null;
    const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40);
    if (lens) {
      for (const [v, pts] of [[BOWL, [[0.001, 2.585], [0.25, 2.6], [0.36, 2.64], [0.405, 2.72], [0.425, 2.85], [0.425, BOWL.level]]],
        [SMR, [[0.001, 2.3], [0.12, 2.31], [0.162, 2.36], [0.178, 2.45], [0.172, 2.53], [0.166, SMR.level]]],
        [SML, [[0.001, 2.27], [0.12, 2.28], [0.165, 2.33], [0.182, 2.43], [0.176, 2.52], [0.17, SML.level]]]]) {
        const b = new THREE.Mesh(lathe(pts), bodyMat); b.position.set(v.x, 0, v.z); b.renderOrder = 3; b.userData.noFrame = true; model.add(b); bodies.push(b);
      }
      const cg = new THREE.CylinderGeometry(CYL.r, CYL.r, 1, 32, 1, true); cg.translate(0, 0.5, 0);
      cylBody = new THREE.Mesh(cg, bodyMat); cylBody.position.set(CYL.x, CYL.floor, CYL.z); cylBody.renderOrder = 3; model.add(cylBody); bodies.push(cylBody);
      addRipple('cyl', CYL, ROD.l0);
      // 가상 관: 대파수호 아래 구멍 → 소파수호 위, 소파수호 앞 구멍 → 수수호 입구 위
      const P1 = [V(0.0, 2.63, -0.49), V(0.04, 2.67, -0.37), V(0.22, 2.75, -0.1), V(0.35, 2.775, 0.09), V(0.37, 2.745, 0.15)];
      const P2 = [V(0.3825, 2.40, 0.40), V(0.39, 2.39, 0.52), V(0.38, 2.31, 0.80), V(0.345, 2.225, 0.975), V(0.33, 2.19, 1.03)];
      for (const P of [P1, P2]) {
        const curve = new THREE.CatmullRomCurve3(P);
        const outer = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.022, 10, false), pipeMat); outer.renderOrder = 7;
        const inner = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.012, 8, false), pipeWaterMat); inner.renderOrder = 6;
        for (const o of [outer, inner]) { o.userData.noFrame = true; model.add(o); pipes.push(o); }
      }
      streams = [
        { s: new Stream(streamMat), W: V(0.37, 2.735, 0.152), vel: new THREE.Vector3(0, -0.12, 0.05), r0: 0.011, yEnd: () => SMR.level, rp: 'smallR', v: SMR },
        { s: new Stream(streamMat), W: V(0.33, 2.18, 1.032), vel: new THREE.Vector3(0, -0.15, 0.02), r0: 0.011, yEnd: () => lvl, rp: 'cyl', v: CYL },
      ];
      for (const st of streams) { st.s.mesh.userData.noFrame = true; model.add(st.s.mesh); }
    }

    // ---- 나무·청동 재질
    const wood = new THREE.MeshStandardMaterial({ color: 0x6a4a2e, roughness: 0.72, metalness: 0.02 });
    const woodDark = new THREE.MeshStandardMaterial({ color: 0x2a1c13, roughness: 0.85, metalness: 0 });
    const woodLight = new THREE.MeshStandardMaterial({ color: 0x9c7446, roughness: 0.6, metalness: 0.02 });
    const dTex = doorTexture(); extraTex.push(dTex);
    const doorMat = new THREE.MeshStandardMaterial({ map: dTex, roughness: 0.7, metalness: 0.05, transparent: true, opacity: 1 });
    const bronze = new THREE.MeshStandardMaterial({ color: 0xa08452, metalness: 0.85, roughness: 0.32, envMap: env.texture, envMapIntensity: 0.9, emissive: 0x000000 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x46464c, metalness: 0.75, roughness: 0.42, envMap: env.texture, envMapIntensity: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xd8ecff, transparent: true, opacity: 0.16, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide, envMap: env.texture, envMapIntensity: 1 });
    const robe = new THREE.MeshStandardMaterial({ color: 0x8e2a1e, roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9b88e, roughness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x18140f, roughness: 0.5 });
    const lacquer = new THREE.MeshStandardMaterial({ color: 0x6e2216, roughness: 0.5, metalness: 0.05 });
    const hide = new THREE.MeshStandardMaterial({ color: 0xe6d6b0, roughness: 0.75 });
    const robes = [0x8e2a1e, 0x2f4f6e, 0x5c6b2e].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
    const box = (w, h, d, mat, x, y, z = MZ, parent = model) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = !lens; parent.add(m); return m; };

    // ---- 장치함(양쪽): 모니터에서는 늘 닫혀 있다
    const cab = new THREE.Group(); model.add(cab);
    const cw = CAB.x1 - CAB.x0, ch = CAB.y1 - CAB.y0, cd = CAB.z1 - CAB.z0, cx = (CAB.x0 + CAB.x1) / 2, cy = (CAB.y0 + CAB.y1) / 2, cz = (CAB.z0 + CAB.z1) / 2;
    box(cw, ch, 0.02, woodDark, cx, cy, CAB.z0 + 0.01, cab);
    box(0.03, ch, cd, wood, CAB.x0 + 0.015, cy, cz, cab); box(0.03, ch, cd, wood, CAB.x1 - 0.015, cy, cz, cab);
    // 위층(목인 층): 바닥판·기둥 넷·뒷벽·지붕. 파수호 입구보다 높다
    const tw = TOP.x1 - TOP.x0, tx = (TOP.x0 + TOP.x1) / 2;
    box(tw, 0.04, cd + 0.1, wood, tx, TOP.y - 0.02, cz, cab);
    box(tw, TOP.roof - TOP.y, 0.02, woodDark, tx, (TOP.y + TOP.roof) / 2, CAB.z0 + 0.01, cab);
    const capTop = new THREE.Group(); cab.add(capTop);   // 장치함 위층의 기둥·지붕(바깥 누각을 씌우면 누각 지붕이 대신한다)
    for (const px of [TOP.x0 + 0.02, TOP.x1 - 0.02]) for (const pz of [CAB.z0 + 0.02, CAB.z1 + 0.03]) box(0.035, TOP.roof - TOP.y, 0.035, lacquer, px, (TOP.y + TOP.roof) / 2, pz, capTop);
    box(tw + 0.16, 0.05, cd + 0.24, wood, tx, TOP.roof + 0.025, cz, capTop); box(tw + 0.04, 0.035, cd + 0.1, woodLight, tx, TOP.roof + 0.07, cz, capTop);
    for (const sx of [TOP.x0 + tw / 3, TOP.x0 + 2 * tw / 3]) box(0.012, 0.03, cd, woodLight, sx, TOP.y + 0.015, cz, cab); // 칸막이 턱
    box(cw, 0.03, cd, wood, cx, CAB.y0, cz, cab);
    for (const lx of [CAB.x0 + 0.02, CAB.x1 - 0.02]) for (const lz of [CAB.z0 + 0.02, CAB.z1 - 0.02]) box(0.04, CAB.y0, 0.04, wood, lx, CAB.y0 / 2, lz, cab);
    const doors = [];
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group(); hinge.position.set(side < 0 ? CAB.x0 : CAB.x1, cy, CAB.z1 + 0.012); cab.add(hinge);
      const dw = cw / 2 - 0.004, d = box(dw, ch - 0.02, 0.022, doorMat, -side * dw / 2, 0, 0, hinge);
      d.userData.noFrame = false;
      box(0.025, 0.06, 0.03, bronze, -side * (dw - 0.04), -0.1, 0.02, hinge);
      doors.push({ hinge, side });
    }

    // ---- 바깥 누각(켜고 끄기, 양쪽): 국립고궁박물관 보루각 자격루 복원품의 겉모습(붉은 기둥·누런 판벽·초록 창방·난간 두른 위층)을
    //      참고해 단순하게 그린 추정. 아래는 다리만 선 빈 공간(평륜이 보인다), 왼쪽(수수호 쪽)은 살대가 드나들도록 벽 없이 튼다.
    //      장치함(장농)은 누각과 상관없이 늘 그대로 있다.
    const HS = { x0: 0.53, x1: 1.99, z0: 0.80, z1: 1.66, y0: CAB.y0, y1: 3.25, fl: 3.28, roof: 4.0 };
    const house = new THREE.Group(); model.add(house);
    const red = new THREE.MeshStandardMaterial({ color: 0x8b2b1d, roughness: 0.55, metalness: 0.02 });
    const pTex = panelTexture(), bTex = beamTexture(); extraTex.push(pTex, bTex);
    const wallMat = new THREE.MeshStandardMaterial({ map: pTex, color: 0x9c9c9c, roughness: 0.85, side: THREE.DoubleSide });
    const frontMat = new THREE.MeshStandardMaterial({ map: pTex, color: 0x9c9c9c, roughness: 0.85, side: THREE.DoubleSide, transparent: true, opacity: 1 });
    const beamMat = new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.6 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x34322d, roughness: 0.82 });
    const hx = (HS.x0 + HS.x1) / 2, hz = (HS.z0 + HS.z1) / 2, hw = HS.x1 - HS.x0, hd = HS.z1 - HS.z0;
    const post = (r, y0, y1, x, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, y1 - y0, 14), red); m.position.set(x, (y0 + y1) / 2, z); m.castShadow = m.receiveShadow = !lens; house.add(m); return m; };
    const hbox = (w, h, d, mat, x, y, z) => box(w, h, d, mat, x, y, z, house);
    const plane = (w, h, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = !lens; house.add(m); return m; };
    // 아래층 기둥(땅에서 창방까지): 네 모서리 + 앞뒤 가운데
    for (const x of [HS.x0, hx, HS.x1]) for (const z of [HS.z0, HS.z1]) post(0.045, 0, HS.y1, x, z);
    // 판벽: 앞(두 짝, 장치함을 열면 흐려진다)·뒤(두 짝)·오른쪽. 하인방(아래 문턱)과 중방, 창방(초록)
    const wy0 = HS.y0 + 0.05, wy1 = HS.y1 - 0.13, wh = wy1 - wy0, wyc = (wy0 + wy1) / 2, lw = hw / 2 - 0.05;
    for (const sx of [-1, 1]) {
      plane(lw, wh, frontMat, hx + sx * hw / 4, wyc, HS.z1);
      plane(lw, wh, wallMat, hx + sx * hw / 4, wyc, HS.z0);
    }
    plane(hd - 0.08, wh, wallMat, HS.x1, wyc, hz, Math.PI / 2);
    for (const [len, x, z, ry] of [[hw, hx, HS.z1, 0], [hw, hx, HS.z0, 0], [hd, HS.x1, hz, 1]]) {
      const w = ry ? 0.07 : len, d = ry ? len : 0.07;
      hbox(w, 0.07, d, red, x, HS.y0 + 0.02, z);                          // 하인방
      hbox(w, 0.045, d, red, x, (wy0 + wy1) / 2 + 0.02, z);                // 중방
    }
    hbox(hw + 0.1, 0.13, 0.09, beamMat, hx, HS.y1 - 0.065, HS.z1); hbox(hw + 0.1, 0.13, 0.09, beamMat, hx, HS.y1 - 0.065, HS.z0);
    hbox(0.09, 0.13, hd + 0.1, beamMat, HS.x0, HS.y1 - 0.065, hz); hbox(0.09, 0.13, hd + 0.1, beamMat, HS.x1, HS.y1 - 0.065, hz);
    // 위층: 마루(장치함 위층 바닥보다 살짝 아래), 난간, 기둥, 창방, 지붕
    hbox(hw + 0.18, 0.045, hd + 0.18, wood, hx, HS.fl - 0.0225 - 0.012, hz);
    const rx0 = HS.x0 - 0.06, rx1 = HS.x1 + 0.06, rz0 = HS.z0 - 0.06, rz1 = HS.z1 + 0.06;
    for (const [ax, az, bx, bz] of [[rx0, rz1, rx1, rz1], [rx0, rz0, rx1, rz0], [rx1, rz0, rx1, rz1], [rx0, rz0, rx0, rz1]]) {
      const L = Math.hypot(bx - ax, bz - az), along = Math.abs(bx - ax) > 1e-6, n = Math.max(2, Math.round(L / 0.16));
      for (const y of [HS.fl + 0.05, HS.fl + 0.25]) hbox(along ? L : 0.025, 0.025, along ? 0.025 : L, red, (ax + bx) / 2, y, (az + bz) / 2);   // 아래·위 난간대
      for (let i = 0; i <= n; i++) { const f = i / n; hbox(0.018, 0.2, 0.018, i % n === 0 ? red : woodLight, ax + (bx - ax) * f, HS.fl + 0.15, az + (bz - az) * f); }   // 난간 살
    }
    for (const x of [HS.x0, hx, HS.x1]) for (const z of [HS.z0, HS.z1]) post(0.035, HS.fl, HS.roof, x, z);
    hbox(hw + 0.1, 0.1, 0.08, beamMat, hx, HS.roof - 0.05, HS.z1); hbox(hw + 0.1, 0.1, 0.08, beamMat, hx, HS.roof - 0.05, HS.z0);
    hbox(0.08, 0.1, hd + 0.1, beamMat, HS.x0, HS.roof - 0.05, hz); hbox(0.08, 0.1, hd + 0.1, beamMat, HS.x1, HS.roof - 0.05, hz);
    hbox(hw + 0.42, 0.06, hd + 0.42, roofMat, hx, HS.roof + 0.03, hz);          // 처마 판
    hbox(hw + 0.44, 0.03, hd + 0.44, red, hx, HS.roof - 0.005, hz);             // 처마 밑 붉은 테
    hbox(hw + 0.1, 0.06, hd + 0.1, roofMat, hx, HS.roof + 0.09, hz);            // 위로 한 단
    house.traverse(o => { if (o.isMesh) o.userData.noFrame = true; });
    let houseOn = true;
    const setHouse = (on) => { houseOn = !!on; house.visible = houseOn; capTop.visible = !houseOn; if (houseBtn) houseBtn.textContent = houseOn ? '바깥 모형 숨기기' : '바깥 모형 보기'; };
    let houseBtn = null;

    // ---- 목인 셋(양쪽): 위층에서 종(시)·북(경)·징(점) 옆에 선다. 팔을 들어 오른쪽 악기를 친다
    const ARM_REST = -1.1, ARM_UP = 1.25, ARM_HIT = 0.02;
    const figs = FIG_X.map((fx, i) => {
      const g = new THREE.Group(); g.position.set(fx, TOP.y, MZ); g.scale.setScalar(FIG_S); model.add(g);
      box(0.17, 0.04, 0.17, woodLight, 0, 0.02, 0, g);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.32, 20), robes[i]); body.position.y = 0.2; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.048, 20, 14), skin); head.position.y = 0.41; g.add(head);
      const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.06, 16), black); hat.position.y = 0.475; g.add(hat);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.008, 24), black); brim.position.y = 0.448; g.add(brim);
      const arm = new THREE.Group(); arm.position.set(0.035, 0.335, 0.05); g.add(arm);
      box(0.13, 0.028, 0.028, robes[i], 0.065, 0, 0, arm);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 8), woodLight); handle.rotation.z = Math.PI / 2; handle.position.x = 0.18; arm.add(handle);
      const mallet = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.06, 14), i === 1 ? hide : woodLight); mallet.rotation.x = Math.PI / 2; mallet.position.x = 0.235; arm.add(mallet);
      for (const o of [body, head, hat, brim, handle, mallet]) o.castShadow = !lens;
      arm.rotation.z = ARM_REST;
      return { g, arm, t: -1, hit: false, onHit: null };
    });
    // 종: 작은 틀에 매단다
    const bell = new THREE.Group(); bell.position.set(FIG_X[0] + 0.268, HIT_Y + 0.17, MZ); bell.scale.setScalar(FIG_S); model.add(bell);
    const bellBody = new THREE.Mesh(lathe([[0.001, -0.075], [0.045, -0.077], [0.06, -0.1], [0.066, -0.17], [0.074, -0.24], [0.086, -0.3], [0.094, -0.318], [0.086, -0.32], [0.078, -0.305]]), bronze);
    bellBody.material = bronze.clone(); bellBody.material.side = THREE.DoubleSide; bellBody.castShadow = !lens; bell.add(bellBody);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.075, 6), black); cord.position.y = -0.037; bell.add(cord);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.006, 6, 16), bronze); loop.position.y = -0.07; bell.add(loop);
    for (const dz of [-0.1, 0.1]) box(0.018, HIT_Y + 0.18 - TOP.y, 0.018, wood, bell.position.x, (TOP.y + HIT_Y + 0.18) / 2, MZ + dz);
    box(0.018, 0.018, 0.22, wood, bell.position.x, HIT_Y + 0.18, MZ);
    // 북: 받침 위에 옆으로 눕힌 통, 가죽 면이 목인 쪽
    const drum = new THREE.Group(); drum.position.set(FIG_X[1] + 0.255, HIT_Y, MZ); model.add(drum);
    const drumBody = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.09, 28), [lacquer, hide, hide]); drumBody.rotation.z = Math.PI / 2; drumBody.castShadow = !lens; drum.add(drumBody);
    box(0.03, HIT_Y - 0.075 - TOP.y, 0.05, wood, drum.position.x, (TOP.y + HIT_Y - 0.075) / 2, MZ);
    // 징: 틀에 매단 둥근 판
    const gong = new THREE.Group(); gong.position.set(FIG_X[2] + 0.218, HIT_Y, MZ); model.add(gong);
    const gongDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 32), bronze); gongDisc.rotation.z = Math.PI / 2; gong.add(gongDisc);
    const gongRim = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.007, 8, 32), bronze); gongRim.rotation.y = Math.PI / 2; gong.add(gongRim);
    for (const dz of [-0.11, 0.11]) box(0.016, HIT_Y + 0.12 - TOP.y, 0.016, wood, gong.position.x, (TOP.y + HIT_Y + 0.12) / 2, MZ + dz);
    box(0.016, 0.016, 0.24, wood, gong.position.x, HIT_Y + 0.12, MZ);
    // 평륜(양쪽): 아래층 가로 바퀴에 12신. 그 시의 신이 시패를 들고 올라온다
    box(0.06, WHEEL.y, 0.06, wood, WHEEL.x, WHEEL.y / 2, WHEEL.z);
    const wheel = new THREE.Group(); wheel.position.set(WHEEL.x, WHEEL.y, WHEEL.z); model.add(wheel);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL.r, WHEEL.r, 0.03, 48), woodLight); disc.position.y = 0.015; disc.castShadow = disc.receiveShadow = !lens; wheel.add(disc);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL.r, 0.01, 8, 48), lacquer); rim.rotation.x = Math.PI / 2; rim.position.y = 0.03; wheel.add(rim);
    const spirits = [];
    for (let k = 0; k < 12; k++) {
      const th = k * Math.PI / 6, holder = new THREE.Group(); holder.position.set(Math.sin(th) * WHEEL.fr, 0.03, Math.cos(th) * WHEEL.fr); holder.rotation.y = th; wheel.add(holder);
      const fig = new THREE.Group(); fig.scale.setScalar(WHEEL.fs); holder.add(fig);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 0.1, 12), robes[k % 3]); b.position.y = 0.05; fig.add(b);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 10), skin); h.position.y = 0.125; fig.add(h);
      for (const o of [b, h]) o.castShadow = !lens;
      const bt = cardTexture(ANIMAL[k], { w: 192, h: 112, size: 64 }); extraTex.push(bt);
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.041), new THREE.MeshBasicMaterial({ map: bt, toneMapped: false })); badge.position.set(0, 0.06, 0.034); fig.add(badge);
      // 시패: 막대 위 판. 올라올 때만 펼쳐진다
      const plaque = new THREE.Group(); plaque.position.set(0, 0.15, 0.01); fig.add(plaque);
      const stick = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.07, 0.006), woodLight); stick.position.y = 0.035; plaque.add(stick);
      const pt = cardTexture(SI[k], { w: 256, h: 128, bg: '#f1e3c2', fg: '#3a1a0e', border: '#7a2a1e', size: 78 }); extraTex.push(pt);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.065, 0.006), [woodLight, woodLight, woodLight, woodLight, new THREE.MeshBasicMaterial({ map: pt, toneMapped: false }), woodLight]); plate.position.y = 0.1; plaque.add(plate);
      plaque.scale.setScalar(0.001); plaque.visible = false;
      spirits.push({ fig, plaque, t: -1, hold: 3 });
    }
    let wheelAngle = 0, wheelTarget = 0;
    const bellSwing = { a: 0, v: 0, glow: 0 };

    // ---- 렌즈 전용: 구슬 장치(가상 복원·추정)
    let floatM = null, rodM = null, armM = null, cupBalls = [], brackets = [], lever = null, paddle = null, bigBall = null, bigMover = null, link = null;
    const labels = [], siLabels = [];
    let light = null, rodLabel = null;
    if (lens) {
      // 수수호 속 살대(부전 위에 선 막대) + 꼭대기 가로대
      floatM = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 24), woodLight); model.add(floatM);
      rodM = new THREE.Mesh(new THREE.BoxGeometry(0.024, ROD.y0 - ROD.l0, 0.024), woodLight); model.add(rodM);
      armM = new THREE.Mesh(new THREE.BoxGeometry(0.66 - CYL.x, 0.02, 0.03), woodLight); model.add(armM);
      // 동판과 시 눈금마다 구리구슬
      box(0.04, 3.17 - 2.18, 0.09, bronze, 0.68, (3.17 + 2.18) / 2);   // 동판(구멍마다 구리구슬)
      const ballGeo = new THREE.SphereGeometry(RS, 16, 12);
      for (let k = 0; k < 12; k++) {
        const br = new THREE.Group(); br.position.set(0.70, markY(k), MZ); model.add(br);
        box(0.07, 0.01, 0.05, woodLight, 0.035, -0.005, 0, br); box(0.008, 0.02, 0.05, woodLight, 0.066, 0.005, 0, br);
        brackets.push(br);
        const b = new THREE.Mesh(ballGeo, bronze); b.position.set(0.735, markY(k) + RS, MZ); model.add(b);
        cupBalls.push({ mesh: b, mover: new Mover(b, RS), home: b.position.clone(), out: false });
        const lab = makeLabel(SI[k], { size: 0.075, align: 'left' }); lab.position.set(0.865, markY(k) + 0.005, MZ); model.add(lab); siLabels.push(lab);
      }
      // 구슬이 떨어지는 유리 통로와 비탈
      const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 1.21, 16, 1, true), glass); chute.position.set(0.80, (1.96 + 3.17) / 2, MZ); chute.renderOrder = 8; model.add(chute);
      const ramp = (a, b, r) => {
        const d = b.clone().sub(a), L = d.length(), n = new THREE.Vector3(-d.y, d.x, 0).normalize(); if (n.y < 0) n.negate();
        const mid = a.clone().add(b).multiplyScalar(0.5), g = new THREE.Group(); g.position.copy(mid).addScaledVector(n, -(r + 0.008)); g.rotation.z = Math.atan2(d.y, d.x); model.add(g);
        box(L + 0.03, 0.016, 0.08, woodLight, 0, 0, 0, g); box(L + 0.03, 0.03, 0.008, wood, 0, 0.012, 0.044, g); box(L + 0.03, 0.03, 0.008, wood, 0, 0.012, -0.044, g);
      };
      ramp(V(0.80, 1.985), V(1.50, 1.705), RS);
      ramp(V(1.11, 1.60), V(0.78, 1.34), RB);
      ramp(V(0.74, 1.12), V(1.42, 0.86), RB);
      // 지렛대: 오른쪽 받침에 작은 구슬이 떨어지면 왼쪽이 들려 큰 쇠구슬을 밀어낸다
      lever = new THREE.Group(); lever.position.set(1.38, 1.52, MZ); model.add(lever);
      box(0.47, 0.022, 0.07, woodLight, 0, 0, 0, lever); box(0.015, 0.03, 0.07, woodLight, -0.235, 0.02, 0, lever); box(0.015, 0.03, 0.07, woodLight, -0.13, 0.02, 0, lever);
      const fulc = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 4), wood); fulc.position.set(1.38, 1.48, MZ); model.add(fulc);
      box(0.03, 0.03, MZ - CAB.z0, woodDark, 1.38, 1.52, (MZ + CAB.z0) / 2);
      bigBall = new THREE.Mesh(new THREE.SphereGeometry(RB, 20, 14), iron); model.add(bigBall); bigMover = new Mover(bigBall, RB);
      bigBall.position.set(1.18, 1.531 + RB, MZ);
      // 큰 쇠구슬이 치는 막대(인형 팔과 이어졌다고 본다)와 받이통 — 연결 줄은 생략
      paddle = new THREE.Group(); paddle.position.set(1.50, 0.775, MZ); model.add(paddle);
      box(0.12, 0.012, 0.06, woodLight, 0.02, 0, 0, paddle);
      box(0.15, 0.012, 0.09, wood, 1.67, 0.745); box(0.01, 0.05, 0.09, wood, 1.595, 0.77); box(0.01, 0.05, 0.09, wood, 1.745, 0.77);
      // 막대에서 위층 목인과 아래층 평륜으로 힘을 전하는 줄(단순화)
      link = box(0.012, TOP.y - 0.78, 0.012, woodLight, 1.55, (TOP.y + 0.78) / 2, MZ - 0.09);
      // 안쪽 조명
      light = new THREE.PointLight(0xffe2b8, 0.35, 0, 2); light.position.set(1.2, 2.1, 1.9); model.add(light);
      // 이름표
      const L = (text, x, y, z, o = {}) => { const s = makeLabel(text, o); s.position.set(x, y, z); model.add(s); labels.push(s); return s; };
      L('대파수호', -0.55, 3.15, BOWL.z, { size: 0.12, align: 'right' });
      L('소파수호', -0.62, 2.48, 0.2, { size: 0.12, align: 'right' });
      L('수수호', -0.7, 1.25, 1.12, { size: 0.12, align: 'right' });
      L('지렛대', 1.38, 1.42, MZ, { size: 0.085 });
      L('동판', 0.70, 2.10, MZ, { size: 0.075 });
      L('목인 셋', TOP.x0 - 0.06, TOP.y + 0.24, MZ, { size: 0.1, align: 'right' });
      L('종 · 시', FIG_X[0] + 0.15, TOP.y - 0.07, MZ + 0.2, { size: 0.075 });
      L('북 · 경', FIG_X[1] + 0.15, TOP.y - 0.07, MZ + 0.2, { size: 0.075 });
      L('징 · 점', FIG_X[2] + 0.15, TOP.y - 0.07, MZ + 0.2, { size: 0.075 });
      L('평륜 · 12신', WHEEL.x + WHEEL.r + 0.06, 0.2, WHEEL.z, { size: 0.085, align: 'left' });
      L('가상 복원(추정) · 배치·생김새는 추정', tx, TOP.roof + 0.42, MZ, { size: 0.09, color: '#ebe3d3' });
      rodLabel = L('살대', CYL.x - 0.05, ROD.y0 + 0.1, MZ, { size: 0.085, align: 'right' });
      for (const s of [...labels, ...siLabels]) s.material.opacity = 0;
    }

    // ---- 렌즈 화면 위 시각 읽기
    let readout = null, lastRead = '';
    if (lens) {
      readout = document.createElement('div');
      // 가운데 위: 왼쪽 단추 칸(약 200px)과 오른쪽 위 공용 단추를 피하도록 폭을 줄이고, 길면 단어 단위로 줄바꿈
      Object.assign(readout.style, { position: 'fixed', left: '50%', top: 'calc(env(safe-area-inset-top, 0px) + 64px)', transform: 'translateX(-50%)', zIndex: 30,
        padding: '7px 16px', borderRadius: '16px', background: 'rgba(20,14,10,.78)', border: '1px solid rgba(255,206,150,.3)', color: '#ebe3d3', pointerEvents: 'none',
        font: '600 16px/1.35 system-ui,-apple-system,sans-serif', letterSpacing: '.02em', textAlign: 'center', wordBreak: 'keep-all', maxWidth: 'max(220px, calc(100vw - 480px))', textShadow: '0 1px 2px #000' });
      document.body.appendChild(readout);
    }
    // ---- 렌즈 설명 상자: 아래 공용 캡션 대신 가리지 않는 자리에(가로 화면 = 왼쪽 가운데, 세로 화면 = 장면 아래 빈 곳)
    let info = null, infoT = -1;
    const placeInfo = () => {
      if (!info) return;
      const land = innerWidth > innerHeight;
      Object.assign(info.style, land
        ? { left: '22px', right: 'auto', top: 'calc(env(safe-area-inset-top, 0px) + 168px)', bottom: 'auto', transform: 'none', width: 'min(330px, 29vw)', padding: '14px 18px' }
        : { left: '50%', right: 'auto', top: 'auto', bottom: 'calc(max(26px, env(safe-area-inset-bottom, 0px)) + 34px)', transform: 'translateX(-50%)', width: 'min(92vw, 600px)', padding: '10px 16px' });
    };
    // html은 문자열 또는 { land, port } — 세로 화면에서는 장면 아래 빈 곳에 들어가도록 더 짧은 글을 쓴다
    let infoHTML = null;
    const fillInfo = () => { if (!info || !infoHTML) return; info.innerHTML = typeof infoHTML === 'string' ? infoHTML : (innerWidth > innerHeight ? infoHTML.land : infoHTML.port); placeInfo(); };
    const showInfo = (html, sec) => { if (!info) return; infoHTML = html; fillInfo(); info.style.opacity = '1'; infoT = sec; };
    const hideInfo = () => { if (info) info.style.opacity = '0'; infoT = -1; };
    if (lens) {
      info = document.createElement('div');
      Object.assign(info.style, { position: 'fixed', zIndex: 30, padding: '14px 18px', borderRadius: '14px', background: 'rgba(14,9,6,.86)', border: '1px solid rgba(255,206,150,.35)',
        color: '#f1e4d2', font: '400 14.5px/1.6 system-ui,-apple-system,sans-serif', wordBreak: 'keep-all', overflowWrap: 'break-word', pointerEvents: 'none', opacity: '0', transition: 'opacity .45s' });
      document.body.appendChild(info); addEventListener('resize', fillInfo);
    }
    const INFO_OPEN_PORT = `<div style="font-size:12px;letter-spacing:.04em;color:#ebe3d3;margin-bottom:2px">가상 단면 · 시보 장치는 추정 복원</div>
      <div style="font-size:13.5px;line-height:1.5"><b style="color:#ebe3d3">1</b>&nbsp; 물이 수수호에 차면 <b>살대</b>가 떠오릅니다<br><b style="color:#ebe3d3">2</b>&nbsp; <b>동판</b>의 구리구슬 → <b>지렛대</b> → 쇠구슬이 풀립니다<br><b style="color:#ebe3d3">3</b>&nbsp; <b>목인 셋</b>이 종·북·징을 치고, <b>평륜</b>의 신이 시패를 듭니다</div>
      <div style="margin-top:3px;font-size:12px;color:#cdb79c">12시의 종과 밤 시의 북 한 번만 보여 줍니다 · 배치·생김새는 추정</div>`;
    const INFO_OPEN_LAND = `<div style="font-size:12px;letter-spacing:.04em;color:#ebe3d3;margin-bottom:4px">가상 단면 · 시보 장치는 추정 복원</div>
      <div style="font-size:16.5px;color:#ebe3d3;margin-bottom:6px">물이 차오르면 시각을 스스로 알립니다</div>
      <div><b style="color:#ebe3d3">1</b>&nbsp; 파수호의 물이 수수호에 차면 <b>살대</b>가 떠오릅니다</div>
      <div><b style="color:#ebe3d3">2</b>&nbsp; 살대가 <b>동판</b> 구멍의 구리구슬을 풀고, 구슬이 <b>지렛대</b>로 쇠구슬을 풉니다</div>
      <div><b style="color:#ebe3d3">3</b>&nbsp; <b>목인 셋</b>이 종(시)·북(경)·징(점)을 치고, <b>평륜</b>의 신이 시패를 듭니다</div>
      <div style="margin-top:6px;font-size:13px;color:#cdb79c">여기서는 12시의 종과 밤 시의 북 한 번만 보여 줍니다. 배치·생김새는 추정입니다.<br>보루각 자격루(1434): 파수호 4 · 수수호 2 · 살대 12. 수수호 둘은 번갈아 썼습니다(하나가 차면 비우고 다른 쪽으로). 여기서는 오른쪽 하나만 채워 보여 줍니다.</div>`;
    const INFO_HOUSE = `<div style="font-size:12px;letter-spacing:.04em;color:#ebe3d3;margin-bottom:4px">바깥 모형</div>
      <div>장치함을 두른 누각은 국립고궁박물관의 보루각 자격루 복원품(실물 크기) 겉모습을 참고해 단순하게 그린 추정입니다.</div>
      <div style="margin-top:4px;font-size:13px;color:#cdb79c">장치함은 누각 안에 그대로 있습니다.</div>`;
    let speedBtn = null, btnBar = null;
    const SPEED_LABEL = ['빠르기 1배', '빠르기 4배', '빠르기 10배'];
    if (lens) {
      btnBar = document.createElement('div');
      // 단추는 왼쪽 위에 세로로(가운데 시각 읽기와 겹치지 않게)
      Object.assign(btnBar.style, { position: 'fixed', left: '22px', top: 'calc(max(14px, env(safe-area-inset-top, 0px)) + 58px)', zIndex: 31, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '8px', pointerEvents: 'none' });
      const mkBtn = (label) => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
        Object.assign(b.style, { minHeight: '42px', minWidth: '150px', padding: '8px 18px', borderRadius: '2px', border: '1px solid rgba(255,206,150,.5)', background: 'rgba(24,15,9,.84)',
          color: '#ebe3d3', font: '600 15.5px/1.2 system-ui,-apple-system,sans-serif', letterSpacing: '.03em', textAlign: 'left', pointerEvents: 'auto', touchAction: 'manipulation', cursor: 'pointer', webkitTapHighlightColor: 'transparent' });
        btnBar.appendChild(b); return b;
      };
      speedBtn = mkBtn(SPEED_LABEL[0]);
      speedBtn.style.transformOrigin = 'left center';
      let pulse = null; try { pulse = speedBtn.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.09)' }, { transform: 'scale(1)' }], { duration: 1300, iterations: Infinity, easing: 'ease-in-out' }); } catch {}
      speedBtn.addEventListener('click', (e) => { e.preventDefault(); if (pulse) { pulse.cancel(); pulse = null; } st.speedTouched = true; st.speedIdx = (st.speedIdx + 1) % SPEEDS.length; speedBtn.textContent = SPEED_LABEL[st.speedIdx]; click(ac, 0.05, 1200); });
      houseBtn = mkBtn('바깥 모형 숨기기');
      houseBtn.addEventListener('click', (e) => {
        e.preventDefault(); setHouse(!houseOn); click(ac, 0.05, 800);
        ctx.send({ type: 'house', on: houseOn, _local: true });
        if (houseOn) showInfo(INFO_HOUSE, 9); else hideInfo();
      });
      document.body.appendChild(btnBar);
    }
    setHouse(true);

    // ---- 상태
    const st = { T: 0.55, next: 0, drain: -1, drainFrom: 0, open: 1, openTarget: 1, speedIdx: 0, speedTouched: false, belled: false, speed: 1, strikes: 0, pending: [], bigReady: true, bigBusy: false, captioned: false, captionT: -1, strikeMsg: -1, strikeSi: 0 };
    let lvl = ROD.l0;
    let leverT = -1, paddleT = -1, linkT = -1;
    const timers = [];
    const later = (sec, fn) => timers.push({ t: sec, fn });
    const swing = (f) => { f.t = 0; f.hit = false; };
    const drumShake = { v: 0 };
    figs[0].onHit = (t) => { if (lens && !st.belled) { st.belled = true; ctx.ui.done?.(); } ringBell(ac, lens ? 0.1 : 0.55); bellSwing.v += 1.6; bellSwing.glow = 1; for (const rp of Object.values(ripples)) rp.ring(t); };
    figs[1].onHit = () => { drumShake.v = 1; };   // 종 뒤에 '뚝' 하고 따라 나던 북 합성음은 뺀다(움직임만)
    /** 시보: 종 목인이 치고(밤 시에는 북 목인도 한 번), 평륜에서 그 시의 신이 시패를 들고 올라온다 */
    const strike = (k, hold = 3) => {
      k = ((k % 12) + 12) % 12;
      swing(figs[0]);
      if (NIGHT.has(k)) later(0.75, () => swing(figs[1]));
      const sp = spirits[k]; sp.t = 0; sp.hold = hold; sp.plaque.visible = true;
      if (!lens) { const a = -k * Math.PI / 6; wheelTarget = a + Math.round((wheelAngle - a) / (2 * Math.PI)) * 2 * Math.PI; }
      st.strikes++; st.strikeSi = k; st.strikeMsg = 2.4;
      if (!lens) window.__clepStage = (window.__clepStage || 0) + 1;
    };

    const releaseBall = (k) => {
      const cb = cupBalls[k]; if (!cb || cb.out) return;
      cb.out = true; brackets[k].rotation.z = -0.6; click(ac, 0.05, 2300);
      const y = markY(k) + RS;
      cb.mover.start([V(0.735, y), V(0.80, y - 0.012), V(0.80, 1.985), V(1.50, 1.705), V(1.57, 1.553)], () => {
        // 지렛대에 닿음 → 기울고, 작은 구슬은 받이통으로
        leverT = 0; click(ac, 0.06, 1500);
        st.pending.push(k); tryBig();
        later(0.12, () => cb.mover.start([V(1.57, 1.553), V(1.63, 1.545), V(1.665, 0.79)], () => { cb.mesh.visible = false; }, 0.3));
      });
    };
    const tryBig = () => {
      if (!st.bigReady || !st.pending.length) return;
      const k = st.pending.shift(); st.bigReady = false; st.bigBusy = true; if (leverT < 0) leverT = 0;
      bigMover.start([V(1.18, 1.576), V(1.13, 1.625), V(1.11, 1.60), V(0.78, 1.34), V(0.74, 1.30), V(0.74, 1.12), V(1.42, 0.86), V(1.50, 0.815)], () => {
        paddleT = 0; linkT = 0; click(ac, 0.05, 900);
        const hold = st.speed >= 10 ? 1.2 : st.speed >= 4 ? 2 : 3;
        strike(k, hold); ctx.send({ type: 'strike', si: k, hold, _local: true });
        bigMover.start([V(1.50, 0.815), V(1.60, 0.81), V(1.665, 0.795)], () => {
          bigBall.visible = false;
          later(0.6, () => { bigBall.position.set(1.18, 1.531 + RB, MZ); bigBall.visible = true; bigBall.scale.setScalar(0.01); st.bigBusy = false; st.bigReady = true; tryBig(); });
        }, 0.4);
      }, 0.35);
    };
    const reloadBalls = () => { cupBalls.forEach((cb, k) => { cb.out = false; cb.mover.active = false; cb.mesh.visible = true; cb.mesh.position.copy(cb.home); cb.mesh.scale.setScalar(0.01); brackets[k].rotation.z = 0; }); };
    const busy = () => st.pending.length > 0 || st.bigBusy || cupBalls.some(c => c.mover.active) || figs.some(f => f.t >= 0);

    // ---- 카메라: 모니터는 앞 왼쪽 조금 위에서, 렌즈는 정면에서 장치까지 함께
    let camAspect = 0, camFov = 0;
    const fitCam = () => {
      if (!cam) return; camAspect = cam.aspect || 1; camFov = cam.fov;
      ctx.root.updateMatrixWorld(true);
      const bx = lens ? { x0: -1.25, x1: 2.2, y0: -0.05, y1: 4.25, zc: 0.5 } : { x0: -1.15, x1: 2.2, y0: 0, y1: 4.15, zc: 0 };
      const w = (bx.x1 - bx.x0) * S, h = (bx.y1 - bx.y0) * S;
      const c = new THREE.Vector3((bx.x0 + bx.x1) / 2 * S, (bx.y0 + bx.y1) / 2 * S, bx.zc * S);
      const dir = (lens ? new THREE.Vector3(0, 0.12, 1) : new THREE.Vector3(-0.34, 0.34, 1)).normalize(); // 모니터는 앞 왼쪽 위에서(장치함이 그릇을 가리지 않게)
      const vfov = THREE.MathUtils.degToRad(cam.fov || 42), hfov = 2 * Math.atan(Math.tan(vfov / 2) * camAspect), m = lens ? 1.24 : 1.3;
      const d = Math.max(h / 2 * m / Math.tan(vfov / 2), w / 2 * m / Math.tan(hfov / 2)) + (lens ? 0.32 : 0.3);
      if (!lens) c.x -= 0.1;             // 왼쪽 아래 설명을 피해 유물을 조금 오른쪽에
      cam.up.set(0, 1, 0);
      cam.position.copy(ctx.root.localToWorld(c.clone().addScaledVector(dir, d))); cam.lookAt(ctx.root.localToWorld(c.clone()));
    };

    // ---- 입력(렌즈)
    let down = null, hintNow = '';
    const setHint = (h) => { if (h !== hintNow) { hintNow = h; ctx.ui.hint(h); } };
    const toggle = () => {
      st.openTarget = st.openTarget > 0.5 ? 0 : 1; click(ac, 0.05, 700);
      if (st.openTarget > 0.5) showInfo({ land: INFO_OPEN_LAND, port: INFO_OPEN_PORT }, 16); else hideInfo();      // 열 때마다 짧게 요약해 보여 주고 16초 뒤 사라진다
    };

    if (lens) showInfo({ land: INFO_OPEN_LAND, port: INFO_OPEN_PORT }, 16);   // 처음부터 열린 채 시작하므로 요약도 처음에 한 번

    // 시험용(렌즈): 상태 읽기와 몇 가지 조작
    if (lens) window.__clep = {
      get T() { return st.T; }, get next() { return st.next; }, get open() { return st.open; }, get speed() { return st.speed; }, get raised() { return spirits.map(s => +(s.fig.position.y).toFixed(3)); }, get wheel() { return wheel.rotation.y; }, get strikes() { return st.strikes; }, get drain() { return st.drain; }, get pending() { return st.pending.length; },
      toggle, setT: (v) => { st.T = v; },
      jump: (v) => { st.T = v; while (st.next < 12 && st.next + 1 <= v) { const cb = cupBalls[st.next]; cb.out = true; cb.mesh.visible = false; brackets[st.next].rotation.z = -0.6; st.next++; } },
      view: (eye, at) => { cam.position.copy(ctx.root.localToWorld(V(...eye).multiplyScalar(S))); cam.lookAt(ctx.root.localToWorld(V(...at).multiplyScalar(S))); },
    };

    const api = {
      update(dt, t) {
        dt = Math.min(dt, 0.05);
        if (cam && (Math.abs((cam.aspect || 1) - camAspect) > 1e-3 || cam.fov !== camFov)) fitCam();
        // 빠르기: 장치 움직임도 조금 빨라진다(10배에서 약 2.2배)
        st.speed = SPEEDS[st.speedIdx] || 1;
        const mdt = lens ? dt * (st.speed >= 10 ? 2.2 : st.speed >= 4 ? 1.5 : 1) : dt;
        for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= mdt; if (timers[i].t <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); } }
        // 목인 팔: 들기 → 치기 → 내리기
        for (const f of figs) {
          if (f.t < 0) continue;
          f.t += mdt; const p = f.t;
          f.arm.rotation.z = p < 0.18 ? ARM_REST + (ARM_UP - ARM_REST) * ease(p / 0.18) : p < 0.28 ? ARM_UP + (ARM_HIT - ARM_UP) * ((p - 0.18) / 0.1) ** 2 : ARM_HIT + (ARM_REST - ARM_HIT) * ease(clamp((p - 0.4) / 0.55, 0, 1));
          if (!f.hit && p >= 0.28) { f.hit = true; f.onHit?.(t); }
          if (p > 1.0) { f.t = -1; f.arm.rotation.z = ARM_REST; }
        }
        bellSwing.v += (-38 * bellSwing.a - 1.6 * bellSwing.v) * dt; bellSwing.a += bellSwing.v * dt; bell.rotation.z = bellSwing.a * 0.12;
        bellSwing.glow = Math.max(0, bellSwing.glow - dt * 0.8); bellBody.material.emissive.setRGB(0.35 * bellSwing.glow, 0.25 * bellSwing.glow, 0.1 * bellSwing.glow);
        drumShake.v = Math.max(0, drumShake.v - dt * 3); drum.position.x = FIG_X[1] + 0.255 + 0.006 * drumShake.v * Math.sin(t * 90);
        // 평륜: 그 시의 신이 올라와 시패를 들고 머물다 내려간다
        for (const sp of spirits) {
          if (sp.t < 0) continue;
          sp.t += mdt; const p = sp.t, up = 0.6, k = p < up ? ease(p / up) : p < up + sp.hold ? 1 : 1 - ease(clamp((p - up - sp.hold) / up, 0, 1));
          sp.fig.position.y = WHEEL.rise * k; sp.plaque.scale.setScalar(Math.max(0.001, k));
          if (p > 2 * up + sp.hold) { sp.t = -1; sp.fig.position.y = 0; sp.plaque.visible = false; }
        }
        if (!lens) { wheelAngle += (wheelTarget - wheelAngle) * Math.min(1, dt * 2.5); wheel.rotation.y = wheelAngle; }
        if (surfN) { surfN.offset.x += dt * 0.01; surfN.offset.y += dt * 0.007; }
        // 모니터: 수면만 (종이 울릴 때 퍼지는 고리)
        if (!lens) { for (const rp of Object.values(ripples)) rp.update(dt, t, null, 0); return; }

        // 시간 → 살대
        if (st.drain < 0) {
          st.T += BASE_RATE * st.speed * dt;
          while (st.next < 12 && st.T >= st.next + 1) { releaseBall(st.next); st.next++; }
          if (st.next >= 12 && st.T >= 12.6 && !busy()) { st.drain = 0; st.drainFrom = st.T; }
        } else {
          st.drain += dt; const k = clamp(st.drain / 3.5, 0, 1);
          st.T = st.drainFrom + (0.3 - st.drainFrom) * ease(k);
          if (k >= 1) { st.drain = -1; st.next = 0; st.T = 0.3; reloadBalls(); }
        }
        const ytop = ROD.y0 + st.T * ROD.step; lvl = ROD.l0 + st.T * ROD.step;
        // 평륜은 시간을 따라 천천히 돌아, 시가 될 때 그 시의 신이 앞(+z)에 온다(하루가 끝나 비울 때는 그 자리에 머문다)
        const wT = st.drain >= 0 ? st.drainFrom + (12.3 - st.drainFrom) * ease(clamp(st.drain / 3.5, 0, 1)) : st.T;
        wheel.rotation.y = -(wT - 1) * Math.PI / 6;
        floatM.position.set(CYL.x, lvl, CYL.z); rodM.position.set(CYL.x, (lvl + ytop) / 2, CYL.z);
        armM.position.set((CYL.x + 0.66) / 2, ytop, CYL.z);
        rodLabel.position.y = ytop + 0.08;
        cylBody.scale.y = Math.max(0.001, lvl - CYL.floor); ripples.cyl.mesh.position.y = lvl;
        // 열기·닫기
        st.open += (st.openTarget - st.open) * Math.min(1, dt * 3.2);
        const k = ease(clamp(st.open, 0, 1));
        for (const d of doors) d.hinge.rotation.y = -d.side * k * Math.PI / 2;
        const dOp = 1 - 0.75 * k; doorMat.opacity = dOp; doorMat.transparent = dOp < 0.995; doorMat.depthWrite = dOp > 0.995;
        const fOp = 1 - 0.9 * k; frontMat.opacity = fOp; frontMat.depthWrite = fOp > 0.995;   // 누각 앞 판벽도 열면 흐려진다
        if (light) light.intensity = 0.35 * (houseOn ? 0.15 + 0.85 * k : 1);              // 누각이 닫혀 있을 땐 앞 판벽이 번쩍이지 않게
        updateCuts(); setGhost(k);
        const wet = k > 0.25;
        for (const o of [...bodies, ...pipes]) o.visible = wet;
        ripples.cyl.mesh.visible = wet;
        for (const s of labels) s.material.opacity = k;
        siLabels.forEach((s, i) => { s.material.opacity = k * (i < st.next ? 0.45 : 1); s.material.color.set(i === st.next ? 0xffd27a : 0xffffff); });
        // 물: 관 속 흐름 + 물줄기 + 수면
        if (pipeN) pipeN.offset.x -= dt * 0.9;
        if (streamN) streamN.offset.y -= dt * 2.4;
        const flowing = st.drain < 0;
        for (const sm of streams) {
          sm.s.update(dt, t, flowing && wet, sm.W, sm.vel, sm.r0, sm.yEnd());
          if (!wet) sm.s.mesh.visible = false;
          const imp = sm.s.mesh.visible ? { x: (sm.s.land.x - sm.v.x) / sm.v.r, z: (sm.s.land.z - sm.v.z) / sm.v.r } : null;
          ripples[sm.rp].update(dt, t, imp, imp ? 0.8 : 0);
        }
        ripples.bowl.update(dt, t, null, 0); ripples.smallL.update(dt, t, null, 0);
        // 구슬·지렛대·막대
        for (const cb of cupBalls) { cb.mover.update(mdt); if (cb.mesh.scale.x < 1) cb.mesh.scale.setScalar(Math.min(1, cb.mesh.scale.x + dt * 2.5)); }
        bigMover.update(mdt); if (bigBall.scale.x < 1) bigBall.scale.setScalar(Math.min(1, bigBall.scale.x + dt * 2.5));
        if (linkT >= 0) { linkT += mdt; link.position.y = (TOP.y + 0.78) / 2 + 0.03 * Math.sin(Math.min(1, linkT / 0.5) * Math.PI); if (linkT > 0.5) linkT = -1; }
        if (leverT >= 0) { leverT += mdt; lever.rotation.z = leverT < 0.12 ? -0.26 * ease(leverT / 0.12) : leverT < 0.7 ? -0.26 : -0.26 * (1 - ease(clamp((leverT - 0.7) / 0.4, 0, 1))); if (leverT > 1.1) { leverT = -1; lever.rotation.z = 0; } }
        if (paddleT >= 0) { paddleT += mdt; paddle.rotation.z = -0.4 * Math.sin(Math.min(1, paddleT / 0.5) * Math.PI); if (paddleT > 0.5) { paddleT = -1; paddle.rotation.z = 0; } }
        // 글·안내
        if (infoT > 0) { infoT -= dt; if (infoT <= 0) hideInfo(); }
        if (st.strikeMsg > 0) st.strikeMsg -= dt;
        const txt = st.drain >= 0 ? '하루가 지나 수수호를 비우는 중' : st.strikeMsg > 0 ? `${SI[st.strikeSi]} — 종${NIGHT.has(st.strikeSi) ? '·북' : ''}이 울리고 ${ANIMAL[st.strikeSi]} 신이 시패를 듭니다` : `다음 종 · ${SI[st.next] || SI[0]} (${SI_H[st.next] || SI_H[0]})`;
        if (txt !== lastRead) { lastRead = txt; readout.textContent = txt; }
        setHint(st.drain >= 0 ? '하루(12시)가 다 지나 물을 비우고 다시 채웁니다' : !st.speedTouched ? '왼쪽 위 「빠르기」 단추를 눌러 시간을 빨리 흐르게 해 보세요' : st.speed < 10 ? '「빠르기」를 한 번 더 누르면 더 빨라집니다 · 종이 울릴 때를 기다려 보세요' : '종이 울릴 때를 기다려 보세요 · 화면을 누르면 장치함을 닫고 엽니다');
      },
      apply(ev) {
        if (ev.type === 'strike') strike(Number.isFinite(ev.si) ? ev.si : 0, Number.isFinite(ev.hold) ? clamp(ev.hold, 0.8, 4) : 3);
        if (ev.type === 'house') setHouse(ev.on !== false);
      },
      input(type, p) {
        if (!lens) return;
        if (type === 'down') { if (!p.points || p.points.length <= 1) down = { x: p.x, y: p.y, t: performance.now(), moved: 0 }; else down = null; return; }
        if (type === 'move' && down) {
          down.moved = Math.max(down.moved, Math.hypot(p.x - down.x, p.y - down.y));
          return;
        }
        if (type === 'up' && down) {
          if (down.moved < 0.03 && performance.now() - down.t < 800) toggle();
          down = null;
        }
      },
      dispose() {
        ctx.root.remove(model);
        const seen = new Set();
        model.traverse(o => {
          if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
          for (const mt of [].concat(o.material || [])) { if (seen.has(mt)) continue; seen.add(mt); for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) mt[key]?.dispose?.(); mt.dispose(); }
        });
        for (const m of [streamMat, surfMat, bodyMat, pipeWaterMat, pipeMat, wood, woodDark, woodLight, doorMat, bronze, iron, glass, robe, skin, black, lacquer, hide, ...robes, red, wallMat, frontMat, beamMat, roofMat]) m.dispose();
        for (const t of extraTex) t.dispose(); nTex?.dispose(); env.dispose();
        readout?.remove(); btnBar?.remove(); info?.remove(); removeEventListener('resize', fillInfo);
        if (lens) { ctx.ui.caption(''); R.localClippingEnabled = prevClip; delete window.__clep; }
        if (cam && camPos) { cam.position.copy(camPos); cam.quaternion.copy(camQuat); cam.up.set(0, 1, 0); }
      },
    };
    return api;
  },
};
