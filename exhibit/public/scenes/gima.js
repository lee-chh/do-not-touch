// 기마 인물형 토기 — 「거꾸로 따르시오」: 말 등의 깔때기로 넣은 물이 가슴의 주구로 나온다. iPad를 기울이면 따라진다.
// 기울기(11-26): 화면에 옆모습이 보이므로 iPad를 화면 면 안에서 말 머리 쪽(왼쪽)으로 돌리는 기울기를 읽는다.
// 물(11-26): 점 대신 물줄기 관(포물선, 굵기는 속도에 따라 가늘어짐) + 잔 수면 물결(떨어지는 자리에서 퍼지는 파문·출렁임·거품) + 물방울.
//   물결 노멀맵은 three.js 예제 텍스처 waternormals.jpg(MIT, assets/gima/waternormals_LICENSE.txt).
// 몸통 속 물(11-26 2차): 말 몸통 안(다리 제외)을 타원체 빈 공간으로 근사(스캔 단면에서 잼: 몸통 속 x −95~75, y 74~106, z ±26 mm)하고
//   물이 그 안에 차 있게 한다. 수면 높이는 '남은 물 부피'를 맞추는 높이(표본점의 높이 분위수)로 정하고, 기울이면 수면이 수평을 지키며 출렁인다.
//   수면이 가슴 주구 높이보다 올라가면 그 차이(수두)만큼 흘러나온다 → 물이 줄수록 더 기울여야 나온다. 렌즈에서는 몸통을 비춰 보는 가상 단면(연출).
//   「물 채우기」 단추(렌즈 화면 위 가운데)로 등 뒤 깔때기에 다시 붓는다(refill 이벤트, 모니터도 같이).
import * as THREE from 'three';
import { packedMesh, fitHeight, texture } from '../shared/loaders.js';

const D2R = Math.PI / 180;
// 메시 로컬 좌표(mm, Y-up). 머리·가슴 주구는 -X, 깔때기와 꼬리는 +X 쪽(측면 렌더로 확인)
const MM = {
  spout: [-153, 113, 0],      // 가슴 주구 끝
  spoutBack: [-130, 104, 0],  // 주구 방향 계산용
  funnel: [53, 172, 0],       // 등 뒤 깔때기 입구
  body: [10, 128, 0],         // 몸통 속 가상 수면 중심
  pivot: [-60, 0, 0],         // 앞발 바닥(기울기 회전축)
};
// 한 축(앞으로 숙이기)만 쓴다. 넉넉하게: 10°부터 졸졸, 22°에 콸콸, 34° 넘거나 80°/s보다 빨리 숙이면 넘친다
const MAX_TILT = 40 * D2R, MIN_TILT = -10 * D2R, POUR_MIN = 10 * D2R, POUR_FULL = 22 * D2R, SPILL_PITCH = 34 * D2R, SPILL_RATE = 80 * D2R;
// 렌즈 게이지 표시용(실제 판정보다 안쪽으로 그려 여유를 둔다)
const G_MIN = -5, G_MAX = 42, G_OK0 = 12, G_OK1 = 32, G_OVER = 32;
const EMA = 0.25, STILL_SEC = 2, STILL_DEG = 1.2;
const CUP = { x: -0.485, z: 0.012, r0: 0.03, r1: 0.058, h: 0.055 }; // 11-26: 물줄기가 떨어지는 줄 쪽으로
// 몸통 속 빈 공간(mm, 메시 로컬): 타원체 중심·반지름. 가득 = 빈 공간의 80%(입구까지 넘치게 채우지 않는다)
const CAV = { c: [-10, 90, 0], a: [85, 16, 26], full: 0.8 };
const NSAMP = 3000, FLOW_K = 0.022, REFILL_RATE = 0.55;
// 몸통 속 물(가득=1)은 잔 용량의 1.6배: 조금 흘려도 잔을 끝까지 채울 수 있게(11-28 작가 요청)
const BODY_CUPS = 1.6;

function sprite() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(240,248,255,0.55)'); g.addColorStop(1, 'rgba(230,240,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 물 반사용 환경: 밝은 위쪽 + 창 같은 밝은 판 셋 */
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

/** 물줄기: 주구에서 나온 포물선을 따라가는 관. 떨어질수록 빨라져 가늘어지고(연속 방정식), 조금씩 일렁인다. 멈추면 윗부분부터 떨어져 나간다 */
class Stream {
  constructor(mat) {
    this.SEG = 30; this.SIDES = 10; const n = (this.SEG + 1) * this.SIDES;
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(n * 3); this.uv = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    const idx = []; for (let i = 0; i < this.SEG; i++) for (let j = 0; j < this.SIDES; j++) { const a = i * this.SIDES + j, b = i * this.SIDES + (j + 1) % this.SIDES; idx.push(a, a + this.SIDES, b, b, a + this.SIDES, b + this.SIDES); }
    g.setIndex(idx); this.g = g;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
    this.tail = 1e9; this.land = new THREE.Vector3(); this.landV = 0; this.inCup = false; this.r0 = 0;
  }
  /** on: 따르는 중, W: 주구 끝, dir: 나오는 방향, speed: m/s, r0: 굵기(m), surfY: 잔 수면 높이, cup: {x, z, h(테 높이), rimR, inner(y)} */
  update(dt, t, on, W, dir, speed, r0, surfY, cup) {
    if (on) { this.tail = 0; this.r0 += (r0 - this.r0) * Math.min(1, dt * 10); } else this.tail += dt;
    const vx = dir.x * speed, vy = dir.y * speed, vz = dir.z * speed, g = 9.8;
    const tAt = (yEnd) => { const disc = vy * vy + 2 * g * (W.y - yEnd); return disc > 0 ? (vy + Math.sqrt(disc)) / g : 0.05; };
    const xzD = (tau) => Math.hypot(W.x + vx * tau - cup.x, W.z + vz * tau - cup.z), yAt = (tau) => W.y + vy * tau - 0.5 * g * tau * tau;
    let tEnd; this.wall = false;
    const tRim = tAt(cup.h);
    if (xzD(tRim) < cup.rimR) {
      // 잔 안으로 들어온다: 수면까지 내려가며 안쪽 벽에 먼저 닿는지 본다(닿으면 거기서 끝나고 벽을 타고 흘러내린다)
      const tS = tAt(surfY); tEnd = tS; this.inCup = true;
      for (let k = 1; k <= 16; k++) { const tau = tRim + (tS - tRim) * k / 16; if (xzD(tau) > cup.inner(yAt(tau))) { tEnd = tau; this.wall = true; break; } }
    } else { this.inCup = false; tEnd = tAt(0); }
    const t0 = Math.min(this.tail, tEnd);
    this.mesh.visible = this.r0 > 0.0004 && t0 < tEnd - 0.004;
    if (!this.mesh.visible) { this.landV = 0; return; }
    let len = 0, prev = null;
    for (let i = 0; i <= this.SEG; i++) {
      const tau = t0 + (tEnd - t0) * i / this.SEG;
      const px = W.x + vx * tau, py = W.y + vy * tau - 0.5 * g * tau * tau, pz = W.z + vz * tau;
      const tx = vx, ty = vy - g * tau, tz = vz, sp = Math.hypot(tx, ty, tz) || 1;
      const T = new THREE.Vector3(tx / sp, ty / sp, tz / sp);
      let N = new THREE.Vector3(0, 0, 1).cross(T); if (N.lengthSq() < 1e-6) N.set(1, 0, 0); N.normalize(); const B = T.clone().cross(N);
      const wob = 1 + 0.12 * Math.sin(t * 23 + i * 0.9) + 0.06 * Math.sin(t * 41 - i * 1.7);
      const r = this.r0 * Math.sqrt(speed / sp) * wob * (i === 0 && !this.tail ? 0.9 : 1);
      if (prev) len += Math.hypot(px - prev[0], py - prev[1], pz - prev[2]); prev = [px, py, pz];
      for (let j = 0; j < this.SIDES; j++) {
        const a = j / this.SIDES * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), k = (i * this.SIDES + j);
        this.pos[3 * k] = px + (N.x * ca + B.x * sa) * r; this.pos[3 * k + 1] = py + (N.y * ca + B.y * sa) * r; this.pos[3 * k + 2] = pz + (N.z * ca + B.z * sa) * r;
        this.uv[2 * k] = j / this.SIDES; this.uv[2 * k + 1] = len * 18;
      }
      if (i === this.SEG) { this.land.set(px, py, pz); this.landV = sp; }
    }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.uv.needsUpdate = true; this.g.computeVertexNormals();
  }
}

/** 잔 수면: 떨어지는 자리에서 퍼지는 파문 + 출렁임 + 잔물결. 가장자리는 잔 벽에 붙어 덜 움직인다 */
class Surface {
  constructor(mat) {
    this.R = 12; this.S = 48; const n = 1 + this.R * this.S;
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(n * 3); this.polar = new Float32Array(n * 2); const uv = new Float32Array(n * 2);
    this.polar[0] = 0; this.polar[1] = 0; uv[0] = 0.5; uv[1] = 0.5;
    for (let r = 1; r <= this.R; r++) for (let k = 0; k < this.S; k++) { const i = 1 + (r - 1) * this.S + k, rho = r / this.R, phi = k / this.S * Math.PI * 2; this.polar[2 * i] = rho; this.polar[2 * i + 1] = phi; uv[2 * i] = 0.5 + 0.5 * rho * Math.cos(phi); uv[2 * i + 1] = 0.5 + 0.5 * rho * Math.sin(phi); }
    const idx = [];
    for (let k = 0; k < this.S; k++) idx.push(0, 1 + (k + 1) % this.S, 1 + k);
    for (let r = 1; r < this.R; r++) for (let k = 0; k < this.S; k++) { const a = 1 + (r - 1) * this.S + k, b = 1 + (r - 1) * this.S + (k + 1) % this.S, c = a + this.S, d = b + this.S; idx.push(a, b, c, b, d, c); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); this.g = g;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    this.slosh = 0; this.sloshV = 0; this.sloshPhi = 0; this.wave = 0;
  }
  /** radius: 그 높이 잔 안쪽 반지름, imp: 떨어지는 자리(잔 중심 기준 x,z) 또는 null, power: 0..1 */
  update(dt, t, radius, imp, power) {
    this.wave += (power - this.wave) * Math.min(1, dt * 4);
    if (imp && power > 0) { this.sloshV += power * dt * 0.0035 * (0.6 + Math.random() * 0.8); this.sloshPhi = Math.atan2(imp.z, imp.x) + Math.PI; }
    this.sloshV += (-90 * this.slosh - 2.2 * this.sloshV) * dt; this.slosh += this.sloshV * dt; // 출렁임(잔 크기의 첫 공진)
    const n = 1 + this.R * this.S, P = this.pos, A = this.polar;
    for (let i = 0; i < n; i++) {
      const rho = A[2 * i], phi = A[2 * i + 1], x = Math.cos(phi) * rho * radius, z = Math.sin(phi) * rho * radius;
      let h = this.slosh * rho * Math.cos(phi - this.sloshPhi);
      if (imp && this.wave > 0.01) { const d = Math.hypot(x - imp.x, z - imp.z); h += this.wave * (0.0011 * Math.sin(d * 900 - t * 38) * Math.exp(-d / 0.02) + 0.0016 * Math.exp(-d * d / 0.00002)); }
      h += 0.00012 * Math.sin(x * 420 + t * 3.1) * Math.cos(z * 380 - t * 2.4);
      P[3 * i] = x; P[3 * i + 1] = h * (1 - Math.pow(rho, 8)); P[3 * i + 2] = z;
    }
    this.g.attributes.position.needsUpdate = true; this.g.computeVertexNormals();
  }
}

// 이 PackedModel의 UV는 flipY=false 기준
const unflip = (m) => { if (m?.material.map) { m.material.map.flipY = false; m.material.map.needsUpdate = true; } return m; };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

export default {
  id: 'gima',
  title: '기마 인물형 토기',
  subtitle: '국보 · 신라 · 국립중앙박물관',
  rule: '기울이지 마시오',
  hint: { stage: 'iPad로 비추어 보세요', lens: 'iPad를 말 머리 쪽(왼쪽)으로 기울여 잔에 따라 보세요' },
  credit: '국립중앙박물관 3D 스캔에 국가유산청 사진을 입힌 디지털 복제(공공누리 1유형) · 내부는 가상 단면',
  height: 0.55,

  async preview() {
    const mesh = await packedMesh('gima/gima_main.json', { color: 'gima/gima_main_col.jpg', material: { roughness: 0.75, metalness: 0.05 } });
    unflip(mesh);
    return fitHeight(mesh, 0.55);
  },

  async mount(ctx) {
    const lens = ctx.role === 'lens';
    // 11-26: 모니터에 함께 놓던 시종상(두 번째 토기)은 뺐다(사용자: 하나면 충분)
    const mesh = await packedMesh('gima/gima_main.json', { color: 'gima/gima_main_col.jpg', material: { roughness: 0.75, metalness: 0.05 } });
    unflip(mesh);
    const holder = fitHeight(mesh, this.height);
    const s = holder.userData.fitScale;
    holder.updateMatrixWorld(true);
    const toHolder = (a) => v3(a).applyMatrix4(mesh.matrix);
    const pv = toHolder(MM.pivot); pv.y = 0;
    const tiltG = new THREE.Group(); tiltG.position.copy(pv); holder.position.sub(pv); tiltG.add(holder);
    ctx.root.add(tiltG);
    const marks = {};
    for (const k of ['spout', 'spoutBack', 'funnel', 'body']) { const o = new THREE.Object3D(); o.position.copy(v3(MM[k])); mesh.add(o); marks[k] = o; }

    // 몸통 속 빈 공간의 표본점(고정 씨앗): 수면 높이 = 남은 부피 비율에 해당하는 높이 분위수
    const samp = new Float32Array(NSAMP * 3);
    { let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < NSAMP; ) { const x = rnd() * 2 - 1, y = rnd() * 2 - 1, z = rnd() * 2 - 1; if (x * x + y * y + z * z > 1) continue;
        samp[3 * i] = CAV.c[0] + x * CAV.a[0]; samp[3 * i + 1] = CAV.c[1] + y * CAV.a[1]; samp[3 * i + 2] = CAV.c[2] + z * CAV.a[2]; i++; } }
    const sy = new Float32Array(NSAMP);
    const _M = new THREE.Matrix4(), _Mi = new THREE.Matrix4();
    /** 메시 로컬(mm) → ctx.root 로컬(m) 행렬 */
    const meshToRoot = () => { ctx.root.updateMatrixWorld(true); _Mi.copy(ctx.root.matrixWorld).invert(); return _M.multiplyMatrices(_Mi, mesh.matrixWorld); };
    /** 지금 자세에서 남은 물(가득=1)의 수면 높이(root 로컬 y, m) */
    const levelY = (remain) => {
      const e = meshToRoot().elements;
      for (let i = 0; i < NSAMP; i++) sy[i] = e[1] * samp[3 * i] + e[5] * samp[3 * i + 1] + e[9] * samp[3 * i + 2] + e[13];
      sy.sort(); const q = Math.max(0, Math.min(NSAMP - 1, Math.floor(remain * CAV.full * NSAMP)));
      return remain <= 0 ? -1 : sy[q];
    };
    /** 남은 물이 주구로 나오기 시작하는 기울기(도). 끝까지 기울여도 안 나오면 null — 회전축(앞발 바닥) 기준의 mm 계산 */
    const PIV = MM.pivot, SPT = MM.spout;
    const startDeg = (remain) => {
      if (remain <= 0.001) return null;
      const head = (deg) => { const th = deg * D2R, sn = Math.sin(th), cs = Math.cos(th);
        for (let i = 0; i < NSAMP; i++) sy[i] = (samp[3 * i] - PIV[0]) * sn + (samp[3 * i + 1] - PIV[1]) * cs;
        sy.sort(); const h = sy[Math.min(NSAMP - 1, Math.floor(remain * CAV.full * NSAMP))];
        return h - ((SPT[0] - PIV[0]) * sn + (SPT[1] - PIV[1]) * cs); };
      const hi = MAX_TILT / D2R; if (head(hi) <= 0) return null;
      let lo = MIN_TILT / D2R, h2 = hi; if (head(lo) > 0) return lo;
      for (let k = 0; k < 14; k++) { const m = (lo + h2) / 2; if (head(m) > 0) h2 = m; else lo = m; }
      return h2;
    };

    // 잔(검은 유약)
    const prof = [new THREE.Vector2(0.001, 0), new THREE.Vector2(CUP.r0 - 0.004, 0), new THREE.Vector2(CUP.r0, 0.004), new THREE.Vector2(CUP.r0 - 0.002, 0.008),
      new THREE.Vector2(CUP.r1 - 0.006, CUP.h * 0.75), new THREE.Vector2(CUP.r1, CUP.h), new THREE.Vector2(CUP.r1 - 0.004, CUP.h + 0.002),
      new THREE.Vector2(CUP.r1 - 0.01, CUP.h * 0.75), new THREE.Vector2(CUP.r0 - 0.008, 0.012), new THREE.Vector2(0.001, 0.01)];
    const cup = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), new THREE.MeshStandardMaterial({ color: 0x1d1714, roughness: 0.28, metalness: 0.1, side: THREE.DoubleSide }));
    cup.position.set(CUP.x, 0, CUP.z); cup.castShadow = cup.receiveShadow = true; ctx.root.add(cup);
    // 물 재질: 물결 노멀맵(흐름 방향으로 흐른다) + 반사 환경
    const env = waterEnv(ctx.renderer);
    const nTex = await texture('gima/waternormals.jpg', { srgb: false }).catch(() => null);
    const mkN = (rx, ry) => { if (!nTex) return null; const t = nTex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.needsUpdate = true; return t; };
    const streamN = mkN(1, 1), surfN = mkN(2.5, 2.5);
    // 맑은 물: 몸 색은 거의 없고(투명) 반사·물결 하이라이트로 보이게. 검은 잔 속 수면은 어둡게 비친다
    const streamMat = new THREE.MeshPhysicalMaterial({ color: 0x9cc4d6, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.38, envMap: env.texture, envMapIntensity: 2.2, normalMap: streamN, normalScale: new THREE.Vector2(0.6, 0.6), clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0x0d1820, emissiveIntensity: 0.4, depthWrite: false, side: THREE.DoubleSide });
    const surfMat = new THREE.MeshPhysicalMaterial({ color: 0x1d2a30, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.82, envMap: env.texture, envMapIntensity: 1.1, normalMap: surfN, normalScale: new THREE.Vector2(0.45, 0.45), clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, side: THREE.DoubleSide });
    const dropMat = new THREE.MeshPhysicalMaterial({ color: 0xe4f3fa, roughness: 0.05, transparent: true, opacity: 0.75, envMap: env.texture, envMapIntensity: 2, clearcoat: 1, emissive: 0x1a2a33, emissiveIntensity: 0.6 });
    const surface = new Surface(surfMat); cup.add(surface.mesh); surface.mesh.userData.noFrame = true; // 화면 맞춤 계산에서 뺀다
    const water = surface.mesh;
    const cupIn = (y) => (CUP.r0 - 0.008) + (CUP.r1 - 0.01 - CUP.r0 + 0.008) * Math.min(1, Math.max(0, (y - 0.012) / (CUP.h * 0.75 - 0.012)));

    // 물줄기·물방울·거품
    const tex = sprite();
    const stream = new Stream(streamMat); ctx.root.add(stream.mesh); stream.mesh.userData.noFrame = true;
    const ND = 220, drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), dropMat, ND); drops.frustumCulled = false; drops.renderOrder = 6; drops.userData.noFrame = true; ctx.root.add(drops);
    const dp = new Float32Array(ND * 3).fill(-99), dv = new Float32Array(ND * 3), dl = new Float32Array(ND), dr = new Float32Array(ND); let dHead = 0;
    const hideM = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < ND; i++) drops.setMatrixAt(i, hideM);
    const addDrop = (x, y, z, vx, vy, vz, r, life) => { const i = dHead; dHead = (dHead + 1) % ND; dp[3 * i] = x; dp[3 * i + 1] = y; dp[3 * i + 2] = z; dv[3 * i] = vx; dv[3 * i + 1] = vy; dv[3 * i + 2] = vz; dr[i] = r; dl[i] = life; };
    const NF = 90, foam = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: tex, size: 0.006, color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true }));
    const fp = new Float32Array(NF * 3).fill(-99), fv = new Float32Array(NF * 2), fl = new Float32Array(NF); let fHead = 0;
    foam.geometry.setAttribute('position', new THREE.BufferAttribute(fp, 3)); foam.frustumCulled = false; foam.renderOrder = 7; cup.add(foam);
    let pourWas = false, dribble = 0, dropAcc = 0, foamAcc = 0, splAcc = 0;
    const dM = new THREE.Matrix4(), dQ = new THREE.Quaternion(), dS = new THREE.Vector3(), dP = new THREE.Vector3();

    // 렌즈 전용: 몸통을 비춰 보는 가상 단면 — 빈 공간 윤곽, 그 안에 찬 물(수면 아래만), 출렁이는 수면, 깔때기→주구 물길
    let tube = null, shell = null, waterBody = null, cap = null, capMat = null, captioned = false, prevClip = null;
    const plane = new THREE.Plane(), planeW = new THREE.Plane();
    if (lens) {
      prevClip = ctx.renderer.localClippingEnabled; ctx.renderer.localClippingEnabled = true;
      const curve = new THREE.CatmullRomCurve3([v3(MM.funnel), v3([52, 140, 0]), v3([40, 112, 0]), v3([-30, 100, 0]), v3([-95, 98, 0]), v3([-125, 104, 0]), v3(MM.spout)]);
      tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 5, 10, false), new THREE.MeshBasicMaterial({ color: 0x9fefff, transparent: true, opacity: 0.16, depthTest: false, depthWrite: false }));
      tube.renderOrder = 10; mesh.add(tube);
      // 빈 공간 윤곽(옅은 유리처럼): 물이 줄어도 그릇 모양이 보이게
      shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.MeshBasicMaterial({ color: 0xcfe9f5, transparent: true, opacity: 0.07, depthTest: false, depthWrite: false }));
      shell.position.set(...CAV.c); shell.scale.set(...CAV.a); shell.renderOrder = 10; mesh.add(shell);
      // 물 몸통: 같은 타원체를 수면 평면으로 자른 아랫부분
      waterBody = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshPhysicalMaterial({ color: 0x1d6c98, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.72, envMap: env.texture, envMapIntensity: 0.55, emissive: 0x0b3550, emissiveIntensity: 1.0, clearcoat: 1, clearcoatRoughness: 0.05, depthTest: false, depthWrite: false, clippingPlanes: [planeW] }));
      waterBody.position.set(...CAV.c); waterBody.scale.set(...CAV.a); waterBody.renderOrder = 11; mesh.add(waterBody);
      // 수면: 타원체 안쪽만 남기는 판(물결 노멀맵으로 일렁임, 벽에 닿는 가장자리는 밝은 테)
      capMat = new THREE.ShaderMaterial({
        uniforms: { uInv: { value: new THREE.Matrix4() }, uN: { value: nTex }, uT: { value: 0 }, uAmp: { value: 0 } },
        vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform mat4 uInv; uniform sampler2D uN; uniform float uT; uniform float uAmp; varying vec3 vW;
          void main(){
            vec3 q = (uInv * vec4(vW, 1.0)).xyz; float r = length(q); if (r > 1.0) discard;
            vec2 uv = vW.xz * 14.0;
            vec3 n1 = texture2D(uN, uv + vec2(uT * 0.035, uT * 0.02)).xyz * 2.0 - 1.0;
            vec3 n2 = texture2D(uN, uv * 1.7 - vec2(uT * 0.03, -uT * 0.04)).xyz * 2.0 - 1.0;
            float wv = (n1.x + n2.y) * (0.35 + uAmp);
            float rim = smoothstep(0.86, 0.985, r);
            vec3 col = mix(vec3(0.14, 0.42, 0.60), vec3(0.55, 0.80, 0.92), clamp(0.45 + wv * 0.5, 0.0, 1.0));
            col = mix(col, vec3(0.92, 0.98, 1.0), rim * 0.75);
            gl_FragColor = vec4(col, 0.62 + rim * 0.3);
          }`,
        transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      cap = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), capMat); cap.renderOrder = 12; cap.frustumCulled = false; cap.userData.noFrame = true; ctx.root.add(cap);
      for (const o of [tube, shell, waterBody]) o.userData.noFrame = true;
    }
    // 다시 채우기: 등 뒤 깔때기 위에서 떨어지는 물줄기(양쪽)
    const pourIn = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 1, 12, 1, true), streamMat);
    pourIn.position.set(MM.funnel[0], MM.funnel[1] + 45, MM.funnel[2]); pourIn.scale.set(1, 90, 1); pourIn.visible = false; pourIn.renderOrder = 6; pourIn.userData.noFrame = true; mesh.add(pourIn);
    // 렌즈: 「물 채우기」 단추(화면 위 가운데에서 조금 아래)
    let fillBtn = null, fillPct = null;
    if (lens) {
      fillBtn = document.createElement('button'); fillBtn.type = 'button';
      fillBtn.innerHTML = '<svg width="15" height="20" viewBox="0 0 16 22" style="vertical-align:-3px;margin-right:9px"><path d="M8 1.5C8 1.5 1.8 10 1.8 14.2a6.2 6.2 0 0 0 12.4 0C14.2 10 8 1.5 8 1.5Z" fill="rgba(140,205,235,.85)" stroke="#ebe3d3" stroke-width="1.2"/></svg>물 채우기<span style="margin-left:10px;font-size:14px;opacity:.75"></span>';
      fillPct = fillBtn.querySelector('span');
      Object.assign(fillBtn.style, { position: 'fixed', left: '50%', top: 'calc(max(14px, env(safe-area-inset-top, 0px)) + 66px)', transform: 'translateX(-50%)', zIndex: 31,
        minHeight: '44px', padding: '9px 24px', borderRadius: '2px', border: '1px solid rgba(235,227,211,.18)', background: 'rgba(20,14,10,.84)', boxShadow: '0 4px 18px rgba(0,0,0,.35)',
        color: '#ebe3d3', font: '600 18px/1.2 "Kanibuk", system-ui, -apple-system, sans-serif', letterSpacing: '.05em', pointerEvents: 'auto', touchAction: 'manipulation', cursor: 'pointer', webkitTapHighlightColor: 'transparent' });
      fillBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); const ev = { type: 'refill', _local: true }; api.apply(ev); ctx.send(ev); setHint('등 뒤 깔때기로 물을 채우는 중'); });
      document.body.appendChild(fillBtn);
      // 물을 다 썼는데 잔이 덜 찼으면 단추가 살짝 커졌다 작아지며 누르도록 유도
      if (!document.getElementById('gima-pulse-style')) { const ps = document.createElement('style'); ps.id = 'gima-pulse-style';
        ps.textContent = '@keyframes gimaPulse{0%,100%{transform:translateX(-50%) scale(1)}50%{transform:translateX(-50%) scale(1.09)}}'; document.head.appendChild(ps); }
    }

    // 렌즈 전용 안내: 오른쪽 세로 기울기 게이지(카메라에 붙인 HUD) + 몸체 위 회전 화살표
    let hud = null, gCan = null, gCtx = null, gTex = null, arrow = null, arrowMat = null, addedCam = false, gKey = '';
    if (lens) {
      gCan = document.createElement('canvas'); gCan.width = 192; gCan.height = 640; gCtx = gCan.getContext('2d');
      gTex = new THREE.CanvasTexture(gCan); gTex.colorSpace = THREE.SRGBColorSpace;
      hud = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: gTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      hud.renderOrder = 50; hud.frustumCulled = false;
      if (!ctx.camera.parent) { ctx.scene.add(ctx.camera); addedCam = true; }
      ctx.camera.add(hud);
      // 화살표: 머리(-X)가 앞으로 숙여지는 방향(+Z 회전)으로 도는 호
      const R = 0.2, a0 = 95 * D2R, a1 = 165 * D2R;
      arrowMat = new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false });
      arrow = new THREE.Group();
      const arc = new THREE.Mesh(new THREE.TorusGeometry(R, 0.011, 8, 40, a1 - a0), arrowMat); arc.rotation.z = a0; arrow.add(arc);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.065, 16), arrowMat);
      head.position.set(Math.cos(a1) * R, Math.sin(a1) * R, 0); head.rotation.z = a1 + Math.PI; // 접선(반시계) 방향
      arrow.add(head);
      for (const o of [arc, head]) o.renderOrder = 40;
      arrow.position.set(pv.x - 0.02, 0.36, 0.12); ctx.root.add(arrow);
    }
    const drawGauge = (deg, fill, spill, ok0) => {
      const key = `${deg.toFixed(0)}|${Math.round(fill * 100)}|${spill}|${ok0 == null ? 'x' : ok0.toFixed(0)}`; if (key === gKey) return; gKey = key;
      const c = gCtx, W = gCan.width, H = gCan.height, x0 = 112, bw = 26, top = 40, bot = H - 110;
      const yOf = (d) => bot - (Math.max(G_MIN, Math.min(G_MAX, d)) - G_MIN) / (G_MAX - G_MIN) * (bot - top);
      c.clearRect(0, 0, W, H);
      const rr = (x, y, w, h, r) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); };
      c.fillStyle = 'rgba(10,8,6,0.55)'; rr(x0 - 14, top - 16, bw + 28, bot - top + 32, 20); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.18)'; rr(x0, top, bw, bot - top, 13); c.fill();
      // 따르는 구간: 남은 물이 주구로 나오기 시작하는 기울기부터(물이 줄면 위로 올라간다)
      const okA = ok0 == null ? null : Math.max(G_MIN, ok0), okB = G_OVER;
      if (okA != null && okA < okB) { c.fillStyle = 'rgba(232,184,96,0.92)'; c.fillRect(x0, yOf(okB), bw, yOf(okA) - yOf(okB)); }
      c.fillStyle = 'rgba(178,62,40,0.92)'; c.fillRect(x0, top, bw, yOf(G_OVER) - top);
      c.font = 'bold 22px -apple-system, "Kanibuk", "Apple SD Gothic Neo", sans-serif'; c.textAlign = 'right'; c.textBaseline = 'middle';
      c.fillStyle = '#ffb3a8'; c.fillText('넘침', x0 - 20, (top + yOf(G_OVER)) / 2);
      if (okA != null && okA < okB) { c.fillStyle = '#ebe3d3'; c.fillText('따르는', x0 - 20, (yOf(okA) + yOf(okB)) / 2 - 13); c.fillText('구간', x0 - 20, (yOf(okA) + yOf(okB)) / 2 + 13); }
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText('0°', x0 - 20, yOf(0));
      c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(x0 - 6, yOf(0) - 1, bw + 12, 2);
      // 현재 기울기 표지
      const y = yOf(deg), col = deg > G_OVER ? '#ff6b5e' : okA != null && deg >= okA ? '#ebe3d3' : '#ffffff';
      c.fillStyle = col; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(x0 + bw + 6, y); c.lineTo(x0 + bw + 30, y - 16); c.lineTo(x0 + bw + 30, y + 16); c.closePath(); c.stroke(); c.fill();
      rr(x0 - 8, y - 5, bw + 16, 10, 5); c.stroke(); c.fill();
      // 잔 채움
      c.textAlign = 'center'; c.fillStyle = spill ? '#ff8a7e' : '#ffffff';
      c.font = 'bold 34px -apple-system, "Kanibuk", "Apple SD Gothic Neo", sans-serif'; c.fillText(`${Math.round(fill * 100)}%`, x0 + bw / 2 - 20, bot + 50);
      c.font = '20px -apple-system, "Kanibuk", "Apple SD Gothic Neo", sans-serif'; c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillText('잔 채움', x0 + bw / 2 - 20, bot + 84);
      gTex.needsUpdate = true;
    };

    // 상태(양쪽이 tilt 이벤트로 똑같이 적분)
    const st = { tax: 0, ax: 0, prevAx: 0, prevRate: 0, remain: 1, level: 0, spill: false, idle: 0, refill: 0, slosh: 0, sloshV: 0, roll: 0, rollV: 0, ok0: null, ok0At: -1 };
    const reset = () => {
      st.level = 0; st.spill = false; doneSent = false; st.idle = 0; water.visible = false;
      dl.fill(0); fl.fill(0); fp.fill(-99); foam.geometry.attributes.position.needsUpdate = true; stream.tail = 1e9; stream.r0 = 0;
    };
    const W = new THREE.Vector3(), W2 = new THREE.Vector3();
    const local = (o, out) => ctx.root.worldToLocal(o.getWorldPosition(out));

    // 렌즈 입력 상태
    let base = null, rawP = null, motionAx = 0, dragAx = 0, lastSend = 0, sentAx = 0, down = null;
    let still = 0, stillRef = null, started = false, hintNow = '', pulsing = false, doneSent = false;
    const setHint = (h) => { if (h !== hintNow) { hintNow = h; ctx.ui.hint(h); } };

    // 카메라를 조금 위로(약 20°): 잔 속 수면이 차오르는 게 보이게. 앱이 프레이밍한 뒤 첫 프레임에 한 번
    let camRaised = false;
    const raiseCamera = () => {
      camRaised = true; const cam = ctx.camera; ctx.root.updateMatrixWorld(true);
      cup.geometry.computeBoundingBox();
      const box = new THREE.Box3().setFromObject(holder).union(cup.geometry.boundingBox.clone().applyMatrix4(cup.matrixWorld)), c = box.getCenter(new THREE.Vector3());
      const before = cam.position.clone();
      // 카메라를 박스 중심 둘레로 위로 돌린다(거리 유지): 수평 거리와 높이를 다시 계산
      const v = cam.position.clone().sub(c), dist = v.length(), horiz = Math.hypot(v.x, v.z) || 1e-6, el = Math.atan2(v.y, horiz) + 20 * D2R;
      cam.position.set(c.x + v.x / horiz * Math.cos(el) * dist, c.y + Math.sin(el) * dist, c.z + v.z / horiz * Math.cos(el) * dist);
      cam.lookAt(c); cam.updateMatrixWorld();
    };
    const api = {
      update(dt, t) {
        if (!camRaised) raiseCamera();
        // 렌즈: 자이로 → tilt
        if (lens) {
          const m = ctx.native?.motion;
          if (m && m.gx != null && m.gy != null && Math.hypot(m.gx, m.gy) > 0.3) {
            // 화면 면 안에서 iPad를 돌리는 기울기(옆모습이 보이므로 말 머리 쪽=왼쪽이 내려가면 따른다). 너무 눕히면(화면이 위를 보면) 읽지 않는다
            const p = (m.fake ? -1 : 1) * Math.atan2(m.gx, m.gy);
            rawP = rawP == null ? p : rawP + wrapA(p - rawP) * EMA;
            if (base == null) base = rawP;
            // 아직 따르기 전이면, 2초 가만히 들고 있는 자세를 새 기준으로
            if (stillRef == null || Math.abs(wrapA(rawP - stillRef)) > STILL_DEG * D2R) { stillRef = rawP; still = 0; } else still += dt;
            if (still > STILL_SEC && st.level === 0 && st.remain >= 1 && st.ax < POUR_MIN && Math.abs(wrapA(rawP - base)) > 0.3 * D2R) { base = rawP; still = 0; }
            motionAx = wrapA(rawP - base);
          }
          const ax = Math.max(MIN_TILT, Math.min(MAX_TILT, motionAx + dragAx));
          const now = performance.now();
          if (Math.abs(ax - sentAx) > 0.5 * D2R && now - lastSend > 50) {
            lastSend = now; sentAx = ax;
            const ev = { type: 'tilt', ax: +ax.toFixed(4), az: 0, _local: true };
            api.apply(ev); ctx.send(ev);
          }
          // 안내: 게이지·화살표·문구
          const deg = st.ax / D2R;
          if (!started && deg > 4) started = true;
          if (arrow) {
            arrow.visible = !started || (st.level === 0 && deg < 3);
            const pulse = 0.5 + 0.5 * Math.sin(t * 4);
            arrowMat.opacity = 0.45 + 0.5 * pulse; arrow.scale.setScalar(0.92 + 0.12 * pulse);
          }
          if (hud) {
            const cam = ctx.camera, dist = 0.5, vh = 2 * dist * Math.tan(cam.fov * D2R / 2), vw = vh * cam.aspect;
            const h = vh * 0.5, w = h * gCan.width / gCan.height;
            hud.scale.set(w, h, 1); hud.position.set(vw / 2 - w / 2 - vw * 0.015, vh * 0.04, -dist);
            drawGauge(deg, st.level, st.spill, st.ok0);
          }
          if (Math.abs(st.remain - st.ok0At) > 0.01) { st.ok0 = startDeg(st.remain); st.ok0At = st.remain; }
          const wantPulse = st.remain <= 0.001 && st.level < 1 && st.refill <= 0;
          if (fillBtn && wantPulse !== pulsing) { pulsing = wantPulse; fillBtn.style.animation = pulsing ? 'gimaPulse 1.4s ease-in-out infinite' : ''; }
          if (!doneSent && st.level >= 1) { doneSent = true; ctx.ui.done?.(); }
          if (fillPct) fillPct.textContent = `남은 물 ${Math.round(st.remain * 100)}%`;
          if (st.refill > 0) setHint('등 뒤 깔때기로 물을 채우는 중');
          else if (st.remain <= 0.001) setHint('다 따랐어요 · 위의 「물 채우기」를 눌러 다시 채우세요');
          else if (st.spill && st.level >= 1) setHint('잔이 가득 찼어요 · 잔을 눌러 비우세요');
          else if (deg > G_OVER || st.spill) setHint('너무 많이 기울였어요');
          else if (st.ok0 == null) setHint('남은 물이 주구까지 오지 않아요 · 위의 「물 채우기」를 눌러 보세요');
          else if (deg >= st.ok0) setHint('좋아요, 그대로');
          else setHint('말 머리 쪽(왼쪽)으로 iPad를 천천히 기울이세요');
          if (!captioned && Math.abs(ax) > 3 * D2R) {
            captioned = true;
            ctx.ui.caption('<b>가상 단면(연출)</b> · 말 등 뒤 깔때기로 넣은 물이 몸통 속에 고였다가, 기울이면 가슴의 주구로 나옵니다. 스캔은 겉면뿐이라 속 빈 공간의 모양은 추정입니다.');
          }
        }
        // 기울기 부드럽게
        const k = 1 - Math.exp(-dt * 6);
        st.prevAx = st.ax;
        st.ax += (st.tax - st.ax) * k;
        const rate = dt > 0 ? (st.ax - st.prevAx) / dt : 0;
        const acc = dt > 0 ? (rate - st.prevRate) / dt : 0; st.prevRate = rate;
        tiltG.rotation.set(0, 0, st.ax);   // 머리(-X)가 내려가도록 Z축 회전만(좌우 없음)
        tiltG.updateMatrixWorld(true);

        // 다시 채우기(깔때기로 붓는 중)
        if (st.refill > 0) { st.remain = Math.min(1, st.remain + REFILL_RATE * dt); if (st.remain >= 1) st.refill = 0; }
        pourIn.visible = st.refill > 0;
        if (pourIn.visible) { pourIn.scale.x = pourIn.scale.z = 1 + 0.12 * Math.sin(t * 31); }
        // 몸통 속 수면(root 로컬 y)과 주구 높이 → 수두만큼 흘러나온다
        local(marks.spout, W); local(marks.spoutBack, W2);
        const surfH = levelY(st.remain), head = st.remain > 0 ? (surfH - W.y) / s : -1; // mm
        const pour = head > 0.3 && st.remain > 0;
        const flow = pour ? Math.min(0.16, FLOW_K * Math.sqrt(head)) : 0; // 비율/초
        st.spill = pour && (st.ax > SPILL_PITCH || rate > SPILL_RATE || st.level >= 1);
        if (pour) { st.remain = Math.max(0, st.remain - flow * dt / BODY_CUPS); if (!st.spill) st.level = Math.min(1, st.level + flow * dt); }
        // 출렁임: 기울기 가속도로 흔들리는 감쇠 진자 두 축(앞뒤 크게, 좌우는 따를 때 조금)
        st.sloshV += (-95 * st.slosh - 3.2 * st.sloshV - 0.55 * acc) * dt; st.slosh = Math.max(-0.4, Math.min(0.4, st.slosh + st.sloshV * dt));
        st.rollV += (-80 * st.roll - 3.5 * st.rollV + (pour ? (Math.random() - 0.5) * 6 * Math.min(1, flow * 10) : 0)) * dt; st.roll = Math.max(-0.2, Math.min(0.2, st.roll + st.rollV * dt));
        // 다 따르고 세워 두면 잠시 뒤 저절로 다시 채운다(단추를 안 눌러도)
        if (st.remain <= 0.001 && st.ax < 5 * D2R && st.refill <= 0) { st.idle += dt; if (st.idle > 8) { st.refill = 1; st.idle = 0; } } else st.idle = 0;
        const surfY = 0.012 + st.level * (CUP.h * 0.75 - 0.012);
        const fr = pour ? Math.min(1, flow / 0.12) : 0; // 0..1 흐름 세기
        // 렌즈: 몸통 속 물(수면 평면으로 자른 타원체) + 수면 판 + 물길
        if (waterBody) {
          const has = st.remain > 0.004;
          waterBody.visible = cap.visible = has;
          if (has) {
            meshToRoot();
            const cW = new THREE.Vector3(...CAV.c).applyMatrix4(_M);          // 빈 공간 중심(root 로컬)
            const n = new THREE.Vector3(Math.sin(st.slosh), Math.cos(st.slosh), 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), st.roll).normalize();
            const p0 = new THREE.Vector3(cW.x, surfH, cW.z);
            plane.setFromNormalAndCoplanarPoint(n.clone().negate(), p0);      // 아래쪽(물)을 남긴다
            planeW.copy(plane).applyMatrix4(ctx.root.matrixWorld);
            cap.position.copy(p0); cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); cap.updateMatrixWorld(true);
            waterBody.updateMatrixWorld(true); capMat.uniforms.uInv.value.copy(waterBody.matrixWorld).invert();
            capMat.uniforms.uT.value = t; capMat.uniforms.uAmp.value = Math.min(0.6, Math.abs(st.sloshV) * 0.4 + fr * 0.3);
          }
          tube.material.opacity = 0.12 + 0.3 * fr;
        }

        // 물줄기: 주구 끝에서 나오는 포물선 관(빠르기는 수두에 따라)
        const dir = W.clone().sub(W2).normalize();
        const speed = 0.25 + flow * 2; // 주구에서 나오는 속도(예전 물방울과 같은 식: 잔에 떨어지게 맞춰 둔 값)
        stream.update(dt, t, pour, W, dir, speed, 0.0016 + 0.0032 * fr, Math.max(surfY, 0.012), { x: CUP.x, z: CUP.z, h: CUP.h, rimR: CUP.r1 - 0.004, inner: (y) => cupIn(y) });
        if (streamN) streamN.offset.y -= dt * (1.2 + 3 * fr); // 흐르는 무늬
        if (surfN) { surfN.offset.x += dt * 0.012; surfN.offset.y += dt * 0.008; }
        // 그만 따르면: 주구에서 몇 방울 더 떨어진다
        if (pourWas && !pour) dribble = 0.7; pourWas = pour;
        if (dribble > 0) { dribble -= dt; dropAcc += dt * 9; while (dropAcc >= 1) { dropAcc -= 1; addDrop(W.x, W.y - 0.002, W.z, dir.x * 0.05, 0, dir.z * 0.05, 0.0018 + Math.random() * 0.001, 1.2); } }
        // 떨어지는 자리: 잔 안이면 파문·거품·튀는 물방울
        // 떨어지는 자리(잔 중심 기준). 벽에 닿았으면 그 쪽 수면 가장자리에 물결이 인다
        let imp = stream.mesh.visible && stream.inCup ? { x: stream.land.x - CUP.x, z: stream.land.z - CUP.z } : null;
        if (imp && stream.wall) { const rr = Math.hypot(imp.x, imp.z) || 1, lim = cupIn(Math.max(surfY, 0.012)) * 0.85; imp = { x: imp.x / rr * lim, z: imp.z / rr * lim }; }
        if (st.level > 0.002) {
          water.visible = true; water.position.y = surfY;
          surface.update(dt, t, cupIn(surfY), imp, imp ? 0.35 + 0.65 * fr : 0);
          if (imp) {
            foamAcc += dt * (25 + 60 * fr);
            while (foamAcc >= 1) { foamAcc -= 1; const i = fHead; fHead = (fHead + 1) % NF; const a = Math.random() * 6.283, r0 = Math.random() * 0.004;
              fp[3 * i] = imp.x + Math.cos(a) * r0; fp[3 * i + 1] = surfY + 0.0006; fp[3 * i + 2] = imp.z + Math.sin(a) * r0; fv[2 * i] = Math.cos(a) * (0.01 + Math.random() * 0.02); fv[2 * i + 1] = Math.sin(a) * (0.01 + Math.random() * 0.02); fl[i] = 0.5 + Math.random() * 0.6; }
            if (fr > 0.3 && Math.random() < dt * 30 * fr) addDrop(stream.land.x, stream.land.y + 0.002, stream.land.z, (Math.random() - 0.5) * 0.25, 0.25 + Math.random() * 0.35 * fr, (Math.random() - 0.5) * 0.25, 0.0012 + Math.random() * 0.0012, 0.6);
          }
        } else if (imp == null && stream.mesh.visible && !stream.inCup && Math.random() < dt * 20) {
          addDrop(stream.land.x, 0.002, stream.land.z, (Math.random() - 0.5) * 0.3, 0.2 + Math.random() * 0.2, (Math.random() - 0.5) * 0.3, 0.0015, 0.5);
        }
        if (st.level <= 0.002 && stream.mesh.visible && stream.inCup && Math.random() < dt * 25) addDrop(stream.land.x, stream.land.y + 0.002, stream.land.z, (Math.random() - 0.5) * 0.2, 0.2 + Math.random() * 0.2, (Math.random() - 0.5) * 0.2, 0.0013, 0.5);
        const cupR = cupIn(Math.max(surfY, 0.012));
        for (let i = 0; i < NF; i++) {
          if (fl[i] <= 0) continue; fl[i] -= dt;
          fp[3 * i] += fv[2 * i] * dt; fp[3 * i + 2] += fv[2 * i + 1] * dt; fp[3 * i + 1] = surfY + 0.0006;
          if (fl[i] <= 0 || Math.hypot(fp[3 * i], fp[3 * i + 2]) > cupR * 0.95) { fl[i] = 0; fp[3 * i + 1] = -99; }
        }
        foam.geometry.attributes.position.needsUpdate = true;
        // 넘침: 잔 가장자리에서 물방울이 튄다
        if (st.spill) {
          splAcc += dt * 70;
          while (splAcc >= 1) { splAcc -= 1; const a = Math.random() * Math.PI * 2;
            addDrop(CUP.x + Math.cos(a) * CUP.r1, CUP.h, CUP.z + Math.sin(a) * CUP.r1, Math.cos(a) * (0.15 + Math.random() * 0.3), 0.25 + Math.random() * 0.5, Math.sin(a) * (0.15 + Math.random() * 0.3), 0.0016 + Math.random() * 0.0016, 1); }
        }
        // 물방울
        for (let i = 0; i < ND; i++) {
          if (dl[i] <= 0) { drops.setMatrixAt(i, hideM); continue; }
          dl[i] -= dt; dv[3 * i + 1] -= 9.8 * dt;
          dp[3 * i] += dv[3 * i] * dt; dp[3 * i + 1] += dv[3 * i + 1] * dt; dp[3 * i + 2] += dv[3 * i + 2] * dt;
          const dx = dp[3 * i] - CUP.x, dz = dp[3 * i + 2] - CUP.z, inCup = dx * dx + dz * dz < CUP.r1 * CUP.r1 * 0.8;
          if ((inCup && dp[3 * i + 1] < surfY && dv[3 * i + 1] < 0) || dp[3 * i + 1] < 0.0015) { if (!inCup && dp[3 * i + 1] < 0.0015) { dp[3 * i + 1] = 0.0015; dv[3 * i] *= 0.2; dv[3 * i + 2] *= 0.2; dv[3 * i + 1] = 0; dl[i] = Math.min(dl[i], 0.4); } else dl[i] = 0; }
          if (dl[i] <= 0) { drops.setMatrixAt(i, hideM); continue; }
          const sp2 = Math.hypot(dv[3 * i], dv[3 * i + 1], dv[3 * i + 2]), stretch = 1 + Math.min(1.5, sp2 * 1.2);
          dQ.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sp2 > 0.01 ? new THREE.Vector3(dv[3 * i] / sp2, dv[3 * i + 1] / sp2, dv[3 * i + 2] / sp2) : new THREE.Vector3(0, 1, 0));
          dS.set(dr[i], dr[i] * stretch, dr[i]); dP.set(dp[3 * i], dp[3 * i + 1], dp[3 * i + 2]);
          drops.setMatrixAt(i, dM.compose(dP, dQ, dS));
        }
        drops.instanceMatrix.needsUpdate = true;

      },
      apply(ev) {
        if (ev.type === 'tilt') {
          st.tax = Math.max(MIN_TILT, Math.min(MAX_TILT, +ev.ax || 0));
        } else if (ev.type === 'reset') reset();
        else if (ev.type === 'refill') { if (st.remain < 0.995) st.refill = 1; }
      },
      input(type, p) {
        if (!lens) return;
        if (type === 'down') down = { x: p.x, y: p.y, ax: dragAx, moved: 0 };
        else if (type === 'move' && down && (!p.points || p.points.length < 2)) {
          down.moved = Math.max(down.moved, Math.hypot(p.x - down.x, p.y - down.y));
          dragAx = Math.max(MIN_TILT, Math.min(MAX_TILT, down.ax + (p.y - down.y) * 1.6));
        } else if (type === 'up' && down) {
          if (down.moved < 0.02 && ctx.pick(p.x, p.y, [cup]).length) {
            dragAx = 0; base = rawP; still = 0; started = false; // 잔을 누르면 비우고 지금 자세를 기준으로
            const ev = { type: 'reset', _local: true }; api.apply(ev); ctx.send(ev);
            setHint('잔을 비웠습니다 · 말 머리 쪽(왼쪽)으로 천천히 기울이세요');
          }
          down = null;
        }
      },
      dispose() {
        ctx.root.remove(tiltG, cup, stream.mesh, drops); if (cap) ctx.root.remove(cap);
        for (const m of [cup, water, stream.mesh, drops, foam, tube, shell, waterBody, cap]) { if (!m) continue; m.geometry.dispose(); m.material.dispose(); }
        mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.dispose(); pourIn.geometry.dispose();
        fillBtn?.remove(); if (lens) { ctx.renderer.localClippingEnabled = prevClip; delete window.__gima; }
        tex.dispose(); env.dispose(); nTex?.dispose(); streamN?.dispose(); surfN?.dispose();
        if (hud) { ctx.camera.remove(hud); hud.geometry.dispose(); hud.material.dispose(); gTex.dispose(); if (addedCam) ctx.scene.remove(ctx.camera); }
        if (arrow) { ctx.root.remove(arrow); arrow.traverse((o) => o.geometry?.dispose()); arrowMat.dispose(); }
      },
    };
    if (lens) window.__gima = { tilt: (deg) => { dragAx = deg * D2R; }, refill: () => fillBtn?.click(), state: () => ({ ax: +(st.ax / D2R).toFixed(1), remain: +st.remain.toFixed(3), level: +st.level.toFixed(3), spill: st.spill, refill: st.refill, ok0: st.ok0 == null ? null : +st.ok0.toFixed(1), hint: hintNow }) };
    return api;
  },
};
