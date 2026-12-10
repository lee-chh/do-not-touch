// 청자 투각 칠보무늬 향로 — 「불지 마시오」: 뚜껑 위로 피어오르는 향 연기(연출)를 입김으로 흩뜨린다
// 11-26: 연기는 뚜껑 안에서 탄 향이 칠보무늬 투각 구멍들로 새어 나오게 한다. 구멍 위치는 뚜껑 3D 스캔을 안쪽 중심에서 본
//   구면 지도로 찾았다(assets/incense/lid_holes.json, 107개). 위쪽 구멍일수록 많이 나오고, 구멍에서 가늘게 새어 나와 뚜껑 위에서 모여 오른다.
import * as THREE from 'three';
import { obj, texture, fitHeight, shadows, assetURL } from '../shared/loaders.js';

const PARTS = [
  { obj: 'incense/duk002990_001_30000.obj', color: 'incense/duk002990_001_30000.jpg', normal: 'incense/duk002990_001_30000_nor.jpg', role: 'body' },
  { obj: 'incense/duk002990_002_30000.obj', color: 'incense/duk002990_002_30000.jpg', normal: 'incense/duk002990_002_30000_nor.jpg', role: 'lid' },
];

async function loadBurner() {
  const group = new THREE.Group();
  const loaded = await Promise.all(PARTS.map(async (p) => {
    const [o, map, normalMap] = await Promise.all([obj(p.obj), texture(p.color), texture(p.normal, { srgb: false })]);
    const mat = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.35, metalness: 0.0 });
    o.traverse((m) => { if (m.isMesh) { m.material?.dispose?.(); m.material = mat; } });
    o.userData.role = p.role; o.userData.mat = mat;
    return o;
  }));
  loaded.forEach((o) => group.add(o));
  shadows(group);
  return { group, body: loaded[0], lid: loaded[1] };
}

// 128² 이음매 없는(타일) 값 노이즈. 연기 줄기 안의 결(가는 섬유 무늬)에 쓴다.
function strandTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const img = x.createImageData(S, S), d = img.data;
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octs = [4, 8, 16, 32].map((g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = rnd(); return { g, a }; });
  const sm = (v) => v * v * (3 - 2 * v);
  const val = ({ g, a }, u, v) => {
    const fx = u * g, fy = v * g, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
    const p = (i, j) => a[((j % g) + g) % g * g + ((i % g) + g) % g];
    return (p(ix, iy) * (1 - tx) + p(ix + 1, iy) * tx) * (1 - ty) + (p(ix, iy + 1) * (1 - tx) + p(ix + 1, iy + 1) * tx) * ty;
  };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let n = 0, amp = 0.5, tot = 0; for (const o of octs) { n += val(o, i / S, j / S) * amp; tot += amp; amp *= 0.6; }
    const k = 4 * (j * S + i), v = Math.round(Math.min(1, Math.max(0, (n / tot - 0.2) / 0.6)) * 255);
    d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// 연기 = 구멍마다 이어진 '줄기(리본)'. 줄기는 마디(초당 30개)를 내보내고, 마디는 공기 흐름을 따라 오르며,
// 이웃 마디를 이어 카메라를 향한 띠로 그린다. 낱알 점이 아니라 실처럼 이어진 연기(가늘게 곧게 오르다 위에서 말리며 퍼짐).
const STR = 6, RATE = 30, M = 260, RISE_LAM = 0.075, RISE_TURB = 0.045, WIND_G = 0.6;
const MAXSEG = STR * (M - 1);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };

function makeSmoke(noise, warm) {
  const V = MAXSEG * 4;
  const pos = new Float32Array(V * 3), aA = new Float32Array(V * 2), aUV = new Float32Array(V * 2);
  const idx = new Uint16Array(MAXSEG * 6);
  for (let q = 0; q < MAXSEG; q++) { const b = q * 4; idx.set([b, b + 1, b + 2, b + 1, b + 3, b + 2], q * 6); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aA', new THREE.BufferAttribute(aA, 2).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aUV', new THREE.BufferAttribute(aUV, 2).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: noise }, uWarm: { value: warm ? 1 : 0 }, uEmber: { value: new THREE.Vector3() } },
    vertexShader: `attribute vec2 aA; attribute vec2 aUV; varying vec2 vA; varying vec2 vUV; varying vec3 vP;
      void main(){ vA=aA; vUV=aUV; vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uWarm; uniform vec3 uEmber;
      varying vec2 vA; varying vec2 vUV; varying vec3 vP;
      void main(){
        float T=vA.y, av=abs(vUV.y);                                           // 띠 앞뒤가 뒤집혀도 무늬가 바뀌지 않게 |v|만 쓴다
        float prof=(1.0-av*av)*exp(-av*av*mix(1.8,1.1,T));                   // 가장자리에서 0이 되게(테두리 깜박임 방지)
        float n1=texture2D(map,vec2(vUV.x*0.22, av*mix(0.22,0.09,T)+0.5)).r;  // 줄기 방향으로 길게 늘어난 결(퍼질수록 굵은 결)
        float n2=texture2D(map,vec2(vUV.x*0.09+0.37, av*0.06+0.21)).r;
        float n=mix(n1,n2,0.45);
        float dens=prof*mix(0.92+0.08*n, 0.8+0.25*n, T);   // 반짝임 없애기: 결 무늬 대비를 낮춰 매끈하게                      // 막 나온 곧은 줄기는 매끈, 말리며 퍼지면 섬유 무늬
        float a=dens*vA.x; if(a<0.003) discard;
        vec3 col=mix(vec3(0.60,0.66,0.77), vec3(0.95,0.94,0.92), clamp(dens*1.25,0.0,1.0)); // 옅은 곳은 푸른 잿빛
        float w=uWarm*exp(-distance(vP,uEmber)*9.0);
        col=mix(col, vec3(1.0,0.76,0.52), w*0.55);
        gl_FragColor=vec4(col,min(a,0.85)); }`,
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5;
  const n = STR * M;
  // 말려 흩어진 윗부분은 띠 대신 크고 옅은 김(부드러운 점)으로 — 넓은 띠가 접혀 별 모양이 되는 것을 막는다
  const pPos = new Float32Array(n * 3), pA = new Float32Array(n), pS = new Float32Array(n), pSeed = new Float32Array(n);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aAlpha', new THREE.BufferAttribute(pA, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aSize', new THREE.BufferAttribute(pS, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1).setUsage(THREE.DynamicDrawUsage));
  const pmat = new THREE.ShaderMaterial({
    uniforms: { map: { value: noise }, scale: { value: 800 }, uWarm: mat.uniforms.uWarm, uEmber: mat.uniforms.uEmber },
    vertexShader: `attribute float aAlpha; attribute float aSize; attribute float aSeed; uniform float scale;
      varying float vA; varying float vSeed; varying vec3 vP;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); float px=aSize*scale/max(-mv.z,0.05);
        vA=aAlpha*clamp(px/3.0,0.0,1.0); gl_PointSize=max(px,2.0); vSeed=aSeed; vP=position; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform sampler2D map; uniform float uWarm; uniform vec3 uEmber; varying float vA; varying float vSeed; varying vec3 vP;
      void main(){ vec2 c=gl_PointCoord-0.5; float r2=dot(c,c)*4.0; if(r2>1.0) discard;
        float prof=exp(-r2*2.6)*(1.0-smoothstep(0.6,1.0,r2));
        float n=texture2D(map,gl_PointCoord*0.3+vec2(vSeed,vSeed*0.61)).r;
        float dens=prof*(0.9+0.12*n); float a=dens*vA; if(a<0.002) discard;
        vec3 col=mix(vec3(0.60,0.66,0.77), vec3(0.93,0.93,0.91), clamp(dens*1.1,0.0,1.0));
        float w=uWarm*exp(-distance(vP,uEmber)*9.0); col=mix(col, vec3(1.0,0.76,0.52), w*0.55);
        gl_FragColor=vec4(col,min(a,0.6)); }`,
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
  });
  const puffs = new THREE.Points(pg, pmat); puffs.frustumCulled = false; puffs.renderOrder = 4;
  const st = {
    px: new Float32Array(n), py: new Float32Array(n), pz: new Float32Array(n),
    vx: new Float32Array(n), vy: new Float32Array(n), vz: new Float32Array(n),
    rx: new Float32Array(n), ry: new Float32Array(n), rz: new Float32Array(n), // 그릴 자리(흔들림 포함)
    age: new Float32Array(n), life: new Float32Array(n), te: new Float32Array(n), tr: new Float32Array(n),
    fade: new Float32Array(n), alive: new Uint8Array(n), gen: new Uint32Array(n),
    w: new Float32Array(n), al: new Float32Array(n), T: new Float32Array(n), em: new Float32Array(n), w0: new Float32Array(n),
  };
  return { mesh, g, mat, pos, aA, aUV, st, puffs, pg, pmat, pPos, pA, pS, pSeed };
}

export default {
  id: 'incense',
  title: '청자 투각 칠보무늬 향로',
  subtitle: '국보 · 고려 12세기 · 국립중앙박물관',
  rule: '불지 마시오',
  hint: { stage: 'iPad로 비추어 보세요', lens: '살짝 숨을 불어 보세요 · 한 손가락으로 돌려 안쪽 불씨도 보세요' },
  credit: '국립중앙박물관 3D 스캔(공공누리 1유형) · 향 연기는 연출',
  height: 0.5,

  async preview() {
    const { group } = await loadBurner();
    return fitHeight(group, 0.5);
  },

  async mount(ctx) {
    const { group, lid } = await loadBurner();
    const holder = fitHeight(group, this.height);
    ctx.root.add(holder);
    holder.updateMatrixWorld(true); ctx.root.updateMatrixWorld(true);
    // 돌려 보기: 향로 전체의 경계상자 중심을 회전 중심으로(손을 떼면 제자리로). 연기는 회전과 상관없이 위로 오른다
    const bb = new THREE.Box3().setFromObject(holder); ctx.root.worldToLocal(bb.min); ctx.root.worldToLocal(bb.max);
    const C = bb.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group(); pivot.position.copy(C); ctx.root.add(pivot);
    ctx.root.remove(holder); holder.position.sub(C); pivot.add(holder);
    pivot.updateMatrixWorld(true);
    // 뚜껑 범위(ctx.root 좌표)
    const lb = new THREE.Box3().setFromObject(lid);
    ctx.root.worldToLocal(lb.min); ctx.root.worldToLocal(lb.max);
    const lidC = lb.getCenter(new THREE.Vector3()), lidS = lb.getSize(new THREE.Vector3());
    const topY = lb.max.y, lidR = Math.min(lidS.x, lidS.z) / 2;

    const noise = strandTexture();
    const smoke = makeSmoke(noise, ctx.role === 'lens');
    ctx.root.add(smoke.puffs, smoke.mesh);
    const { st } = smoke;
    const src0 = new THREE.Vector3(lidC.x, topY - 0.002, lidC.z);
    let srcX = src0.x, srcY = src0.y, srcZ = src0.z;
    const _hp = new THREE.Vector3(), _hd = new THREE.Vector3();
    /** 쉴 때 자리(장면 좌표) → 지금 회전한 자리 */
    const turned = (p, out) => out.copy(p).sub(C).applyQuaternion(pivot.quaternion).add(C);
    // 투각 구멍(뚜껑 OBJ 좌표 mm) → 장면 좌표. 무게 = 구멍 넓이 × 위쪽일수록 크게(뜨거운 연기는 위 구멍으로 많이 샌다)
    const holes = [];
    try {
      const hj = await fetch(assetURL('incense/lid_holes.json')).then(r => r.json());
      lid.updateMatrixWorld(true);
      const nm = new THREE.Matrix3().getNormalMatrix(lid.matrixWorld);
      let wsum = 0;
      const mm = ctx.root.worldToLocal(new THREE.Vector3(1, 0, 0).applyMatrix4(lid.matrixWorld)).distanceTo(ctx.root.worldToLocal(new THREE.Vector3(0, 0, 0).applyMatrix4(lid.matrixWorld))); // 실물 1mm → 장면 단위
      for (const h of hj.holes) {
        const p = ctx.root.worldToLocal(new THREE.Vector3(...h.p).applyMatrix4(lid.matrixWorld)), d = new THREE.Vector3(...h.d).applyMatrix3(nm).normalize();
        const r = Math.sqrt(Math.max(h.a, 4) / Math.PI) * mm;       // 구멍 반지름(넓이 a mm² → 같은 넓이 원)
        const w = h.a * Math.pow(0.15 + Math.max(0, d.y), 3); wsum += w; holes.push({ p, d, r, cw: wsum });
      }
      for (const h of holes) h.cw /= wsum;
    } catch (e) { console.warn('incense holes', e); }
    const pickHole = (avoid) => {
      let h = holes[0];
      for (let k = 0; k < 8; k++) {
        const r = Math.random(); let lo = 0, hi = holes.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (holes[m].cw < r) lo = m + 1; else hi = m; }
        h = holes[lo]; if (!avoid.has(h)) break;   // 줄기끼리 같은 구멍은 되도록 피한다
      }
      return h;
    };

    // 숨은 층(렌즈): 뚜껑 안에서 피어 있는 불 — 숯 덩이 몇 개 + 향 덩이(붉은 끝) + 은은한 빛무리·불빛(연출)
    //   뚜껑은 불투명하므로 칠보 투각 구멍 사이로만 보인다. 돌려 보면 안쪽이 들여다보인다. 깜박임은 느리게(0.3~1Hz)
    let fire = null, fireLight = null, glowSpr = null, tip = null; const coals = [], fireDispose = [];
    if (ctx.role === 'lens') {
      fire = new THREE.Group(); fire.position.set(lidC.x - C.x, lb.min.y + lidS.y * 0.1 - C.y, lidC.z - C.z); pivot.add(fire);
      const R0 = lidR;
      for (let k = 0; k < 6; k++) {
        const g = new THREE.IcosahedronGeometry(R0 * (0.1 + 0.05 * Math.random()), 0);
        const m = new THREE.MeshStandardMaterial({ color: 0x1c1612, roughness: 0.95, metalness: 0, emissive: 0xff4a10, emissiveIntensity: 0.8 });
        const c = new THREE.Mesh(g, m), a = k / 6 * 6.283 + Math.random() * 0.5, rr = R0 * (0.1 + 0.14 * Math.random());
        c.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr); c.rotation.set(Math.random() * 3, Math.random() * 3, 0); c.scale.y = 0.6;
        c.userData.ph = Math.random() * 10; fire.add(c); coals.push(c); fireDispose.push(g, m);
      }
      const coneG = new THREE.ConeGeometry(R0 * 0.07, R0 * 0.2, 14), coneM = new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.9 });
      const cone = new THREE.Mesh(coneG, coneM); cone.position.y = R0 * 0.12; fire.add(cone);
      const tipG = new THREE.SphereGeometry(R0 * 0.024, 10, 8), tipM = new THREE.MeshBasicMaterial({ color: 0xff8a3a });
      tip = new THREE.Mesh(tipG, tipM); tip.position.y = R0 * 0.22; fire.add(tip);
      const gc = document.createElement('canvas'); gc.width = gc.height = 128; const gx = gc.getContext('2d');
      const gr = gx.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,200,130,1)'); gr.addColorStop(0.35, 'rgba(255,120,40,0.45)'); gr.addColorStop(1, 'rgba(255,80,20,0)');
      gx.fillStyle = gr; gx.fillRect(0, 0, 128, 128);
      const gt = new THREE.CanvasTexture(gc); gt.colorSpace = THREE.SRGBColorSpace;
      const gm = new THREE.SpriteMaterial({ map: gt, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
      glowSpr = new THREE.Sprite(gm); glowSpr.scale.setScalar(R0 * 1.15); glowSpr.position.y = R0 * 0.1; fire.add(glowSpr);
      fireLight = new THREE.PointLight(0xff7a2a, 0.5, R0 * 7, 2); fireLight.position.y = R0 * 0.28; fire.add(fireLight);
      fireDispose.push(coneG, coneM, tipG, tipM, gt, gm);
    }
    const fireP0 = new THREE.Vector3(lidC.x, lb.min.y + lidS.y * 0.12, lidC.z), fireP = fireP0.clone();
    smoke.mat.uniforms.uEmber.value.copy(fireP0);
    // 돌리기 상태(렌즈 끌기 → 모니터도 같은 이벤트로 따라 돈다)
    const rot = { yaw: 0, pitch: 0, ty: 0, tp: 0, drag: false };

    // 바람: 목표(tx,tz) ← apply, 현재(x,z) ← update에서 attack 0.15s / release 0.8s
    const wind = { tx: 0, tz: 0, x: 0, z: 0, since: 99 };
    let captioned = false, simT = 0;
    // 줄기: 각자 한 구멍에서 5~14초 나오다 잦아들고 다른 구멍으로 옮겨 간다(불씨 위 뜨거운 공기가 늘 같은 구멍으로만 빠지지 않으므로)
    let genSeq = 0; const used = new Set();
    const strands = Array.from({ length: STR }, () => ({ head: 0, acc: Math.random(), gen: 0, hole: null, holeT: 0, amp: 0, ampT: 1, ph: Math.random() * 6.2832, seed: Math.random(), life: 7, tr: 0.15 }));
    const rehole = (sd, first) => {
      if (sd.hole) used.delete(sd.hole);
      sd.hole = holes.length ? pickHole(used) : null; if (sd.hole) used.add(sd.hole);
      sd.gen = ++genSeq; sd.holeT = (first ? Math.random() * 10 : 0) + 5 + Math.random() * 9;
      sd.ampT = 0.45 + 0.55 * Math.random(); sd.life = 6 + Math.random() * 2.2; sd.tr = 0.11 + Math.random() * 0.07; // 층류→난류 전이 11~18cm
      sd.amp = first ? sd.ampT : 0;
    };
    strands.forEach((sd) => rehole(sd, true));
    const emit = (s, sd, t) => {
      const i = s * M + sd.head; sd.head = (sd.head + 1) % M;
      const h = sd.hole;
      if (h) { // 구멍 바로 바깥에서, 구멍 방향으로 살짝 밀려 나와 곧 위로 선다(향로를 돌리면 구멍 자리·방향도 함께 돈다)
        const hp = turned(h.p, _hp), hd = _hd.copy(h.d).applyQuaternion(pivot.quaternion);
        st.px[i] = hp.x + hd.x * 0.0015; st.py[i] = hp.y + hd.y * 0.0015; st.pz[i] = hp.z + hd.z * 0.0015;
        st.vx[i] = hd.x * 0.008; st.vz[i] = hd.z * 0.008; st.vy[i] = RISE_LAM * 0.45 + Math.max(0, hd.y) * 0.02;
      } else {
        st.px[i] = srcX + (s - STR / 2) * 0.0012; st.py[i] = srcY; st.pz[i] = srcZ;
        st.vx[i] = 0; st.vz[i] = 0; st.vy[i] = RISE_LAM;
      }
      st.age[i] = 0; st.life[i] = sd.life + (Math.random() - 0.5) * 0.4; st.te[i] = t;
      st.tr[i] = sd.tr + 0.012 * Math.sin(t * 0.7 + sd.ph);
      st.fade[i] = 1; st.alive[i] = 1; st.gen[i] = sd.gen; st.em[i] = sd.amp;
      st.w0[i] = h ? h.r * 1.7 : 0.008;                                // 구멍 크기만큼 굵게 나온다
    };

    const step = (dt, t) => {
      // 바람 이징 + 신호 끊김 대비(0.6초 무소식이면 0으로)
      wind.since += dt; if (wind.since > 0.6) { wind.tx = 0; wind.tz = 0; }
      const tm = Math.hypot(wind.tx, wind.tz), cm = Math.hypot(wind.x, wind.z);
      const kw = 1 - Math.exp(-dt / (tm > cm ? 0.15 : 0.8));
      wind.x += (wind.tx - wind.x) * kw; wind.z += (wind.tz - wind.z) * kw;
      const s = Math.min(1, Math.hypot(wind.x, wind.z)), dxw = s > 1e-4 ? wind.x / s : 0, dzw = s > 1e-4 ? wind.z / s : 0;
      const lam = 0.35 + 0.65 * smooth((s - 0.6) / 0.25); // 센 바람(>0.7)이면 기둥 밑동부터 휜다
      const brk = Math.max(0, s - 0.5);                     // 층류가 깨지는 정도
      const disp = Math.max(0, s - 0.5) * 1.1;               // 흩어짐(빠른 소멸)

      // 방출은 바람과 무관하게 일정(줄기마다 초당 RATE 마디)
      for (let k = 0; k < STR; k++) {
        const sd = strands[k];
        sd.holeT -= dt;
        sd.amp += ((sd.holeT < 0.9 ? 0 : sd.ampT) - sd.amp) * Math.min(1, dt * 2.5);
        if (sd.holeT <= 0) rehole(sd, false);
        sd.acc += RATE * dt; let guard = 0;
        while (sd.acc >= 1 && guard++ < 8) { emit(k, sd, t); sd.acc -= 1; }
        if (sd.acc > 2) sd.acc = 2;
      }

      for (let i = 0; i < STR * M; i++) {
        if (!st.alive[i]) continue;
        const a = (st.age[i] += dt), life = st.life[i];
        if (a > life || st.fade[i] <= 0.01) { st.alive[i] = 0; continue; }
        const sd = strands[(i / M) | 0];
        const px = st.px[i], py = st.py[i], pz = st.pz[i], h = py - srcY, tr = st.tr[i];
        const L = 1 - smooth((h - tr + 0.04) / 0.08), T = 1 - L;     // 층류 가중치
        const hf = 0.4 + 0.8 * smooth(h / 0.35);                      // 높을수록 바람을 더 탄다
        const sdd = sd.seed * 6.2832;
        // 부드러운 소용돌이장(사인 합): 위치·시간의 연속 함수라 이웃 마디가 같이 휜다(줄기가 끊기지 않고 말린다)
        const cx = Math.sin(py * 23 + t * 0.9) * Math.cos(pz * 19 - t * 0.6) + 0.6 * Math.sin(py * 47 - t * 1.6 + px * 13);
        const cz = Math.cos(py * 21 - t * 0.8) * Math.sin(px * 17 + t * 0.5) + 0.6 * Math.cos(py * 43 + t * 1.4 + pz * 11);
        const ix = Math.sin(py * 67 - t * 1.9 + sdd * 2.1), iz = Math.cos(py * 61 + t * 1.7 + sdd * 0.7);
        const coh = 0.012 * L + 0.075 * T + s * (0.35 + 0.25 * T);
        const ind = 0.035 * T + T * s * 0.25 + L * brk * 0.12;
        const wk = WIND_G * hf * s * (L * lam + T);
        // 둘레 구멍에서 나온 가는 줄기들이 위로 오르며 가운데로 모인다(뜨거운 기둥에 빨려 듦). 바람이 세면 덜 모인다
        const pull = (h < 0.06 ? 0.9 : 0.25) * (1 - s);
        st.vx[i] += (cx * coh + ix * ind + dxw * wk + (srcX - px) * pull) * dt;
        st.vz[i] += (cz * coh + iz * ind + dzw * wk + (srcZ - pz) * pull) * dt;
        const drag = Math.exp(-dt * (1.2 + 0.8 * L));
        st.vx[i] *= drag; st.vz[i] *= drag;
        const vyT = (RISE_LAM * L + RISE_TURB * T) * (1 - 0.35 * s) * (1 - 0.3 * smooth(a / life));
        st.vy[i] += (vyT - st.vy[i]) * Math.min(1, dt * 3);
        st.px[i] = px + st.vx[i] * dt; st.py[i] = py + st.vy[i] * dt; st.pz[i] = pz + st.vz[i] * dt;
        // 줄기 흔들림: 방출 시각의 함수 → 마디와 함께 위로 실려 가며 물결처럼 보인다
        // 전이 높이에 가까워질수록 잔물결(구불거림)이 커지다가 말려 흩어진다
        const te = st.te[i], amp = 0.0008 + 0.07 * Math.min(Math.max(h, 0), 0.25), wig = 0.005 * smooth((h - 0.4 * tr) / (0.6 * tr));
        st.rx[i] = st.px[i] + amp * (0.6 * Math.sin(te * 1.15 + 0.3 + sd.ph) + 0.4 * Math.sin(te * 2.6 + 1.7 + sd.ph * 1.3)) + wig * Math.sin(te * 3.7 + sd.ph * 2);
        st.ry[i] = st.py[i];
        st.rz[i] = st.pz[i] + amp * (0.6 * Math.cos(te * 0.83 + sd.ph) + 0.4 * Math.sin(te * 1.9 + 0.4 + sd.ph * 0.7)) + wig * Math.cos(te * 3.1 + sd.ph);
        if (disp > 0) st.fade[i] -= dt * disp * (0.15 * L + T) * (0.4 + 0.6 * hf);
        // 굵기: 구멍 크기로 나와 곧바로 번지며(확산) 이웃 줄기와 합쳐지고, 말려 흩어지면 넓고 옅은 너울
        const g2 = smooth((h - tr + 0.04) / 0.3), w0 = st.w0[i];
        const w = w0 * (1 + 1.4 * smooth(a / 0.9)) + T * (0.01 + 0.035 * g2 * g2 + 0.015 * smooth(a / life)) + s * T * 0.025;
        st.w[i] = w; st.T[i] = T;
        const env = Math.min(1, a / 0.08) * (1 - smooth((a / life - 0.6) / 0.4));
        st.al[i] = 0.36 * st.em[i] * env * Math.max(0, st.fade[i]) * Math.min(1, Math.pow(w0 / w, 0.6));
      }
    };

    // 마디를 이어 카메라를 향한 띠로 만든다(이웃 마디가 같은 줄기·같은 구멍일 때만 잇는다)
    const seq = new Int32Array(M), ord = new Int32Array(M), side = new Float32Array(M * 3), asc = new Float32Array(M);
    const cam = new THREE.Vector3(), _db = new THREE.Vector2();
    const buildRibbons = () => {
      if (!ctx.camera) return;
      ctx.camera.getWorldPosition(cam); ctx.root.worldToLocal(cam);
      // 화면에서 2.2px보다 가는 띠는 굵기를 2.2px로 두고 그만큼 옅게(얇은 띠가 픽셀 사이를 오가며 반짝이는 것 방지)
      let kpx = 0; if (ctx.renderer && ctx.camera?.isPerspectiveCamera) { ctx.renderer.getDrawingBufferSize(_db); kpx = _db.y / (2 * Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov) / 2)); }
      const { pos, aA, aUV } = smoke; let q = 0;
      for (let k = 0; k < STR; k++) {
        const sd = strands[k], base = k * M; let n = 0;
        for (let o = 0; o < M; o++) { const j = base + (sd.head + o) % M; if (st.alive[j]) { seq[n] = j; ord[n] = o; n++; } } // 오래된 것 → 새것
        for (let m = 0; m < n; m++) {
          const j = seq[m];
          // 접선은 앞뒤 3마디까지 넓게 잡아 매끈하게(이어진 같은 줄기 안에서만)
          let mp = m, mn = m;
          for (let r = 0; r < 3 && mp > 0 && ord[mp - 1] === ord[mp] - 1 && st.gen[seq[mp - 1]] === st.gen[j]; r++) mp--;
          for (let r = 0; r < 3 && mn < n - 1 && ord[mn + 1] === ord[mn] + 1 && st.gen[seq[mn + 1]] === st.gen[j]; r++) mn++;
          const jp = seq[mp], jn = seq[mn];
          let tx = st.rx[jn] - st.rx[jp], ty = st.ry[jn] - st.ry[jp], tz = st.rz[jn] - st.rz[jp];
          if (tx * tx + ty * ty + tz * tz < 1e-12) { tx = 0; ty = 1; tz = 0; }
          const vx = cam.x - st.rx[j], vy = cam.y - st.ry[j], vz = cam.z - st.rz[j];
          let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
          const l = Math.hypot(sx, sy, sz) || 1;
          let wj = st.w[j]; asc[m] = 1;
          if (kpx > 0) { const dist = Math.hypot(vx, vy, vz) || 1, wpx = wj * kpx / dist; if (wpx < 2.2) { asc[m] = wpx / 2.2; wj = 2.2 * dist / kpx; } }
          let hw = wj * 0.5 / l;
          // 띠가 꼬여 나비넥타이 모양으로 접히지 않게, 옆 방향 부호를 앞 마디와 맞춘다
          if (m > 0 && sx * side[m * 3 - 3] + sy * side[m * 3 - 2] + sz * side[m * 3 - 1] < 0) hw = -hw;
          side[m * 3] = sx * hw; side[m * 3 + 1] = sy * hw; side[m * 3 + 2] = sz * hw;
        }
        for (let m = 0; m < n - 1; m++) {
          const ja = seq[m], jb = seq[m + 1];
          if (ord[m + 1] !== ord[m] + 1 || st.gen[ja] !== st.gen[jb]) continue;
          const d = Math.hypot(st.rx[jb] - st.rx[ja], st.ry[jb] - st.ry[ja], st.rz[jb] - st.rz[ja]);
          if (d > 0.03) continue;                               // 바람에 찢긴 곳은 잇지 않는다
          const thin = Math.min(1, Math.max(0.3, 0.008 / Math.max(d, 1e-6)));
          const A = st.al[ja] * thin * asc[m] * (1 - 0.8 * smooth((st.T[ja] - 0.3) / 0.5)), B = st.al[jb] * thin * asc[m + 1] * (1 - 0.8 * smooth((st.T[jb] - 0.3) / 0.5));
          if (A < 0.002 && B < 0.002) continue;
          const v0 = q * 4;
          for (let c = 0; c < 4; c++) {
            const jj = c < 2 ? ja : jb, mm = c < 2 ? m : m + 1, sg = c % 2 ? 1 : -1, vi = (v0 + c) * 3;
            pos[vi] = st.rx[jj] + side[mm * 3] * sg; pos[vi + 1] = st.ry[jj] + side[mm * 3 + 1] * sg; pos[vi + 2] = st.rz[jj] + side[mm * 3 + 2] * sg;
            aA[(v0 + c) * 2] = c < 2 ? A : B; aA[(v0 + c) * 2 + 1] = st.T[jj];
            aUV[(v0 + c) * 2] = st.te[jj] + sd.seed * 17; aUV[(v0 + c) * 2 + 1] = sg;
          }
          q++;
        }
      }
      // 김(점): 난류 쪽 마디만 크고 옅게
      const { pPos, pA, pS, pSeed } = smoke;
      for (let i = 0; i < STR * M; i++) {
        const tw = st.alive[i] ? smooth((st.T[i] - 0.25) / 0.5) : 0;
        pA[i] = st.al[i] * tw * 0.075;
        if (pA[i] <= 0) continue;
        pPos[i * 3] = st.rx[i]; pPos[i * 3 + 1] = st.ry[i]; pPos[i * 3 + 2] = st.rz[i];
        pS[i] = st.w[i] * 1.7 + 0.01; pSeed[i] = (st.te[i] * 0.37 + strands[(i / M) | 0].seed) % 1;
      }
      const pg = smoke.pg; pg.attributes.position.needsUpdate = true; pg.attributes.aAlpha.needsUpdate = true; pg.attributes.aSize.needsUpdate = true; pg.attributes.aSeed.needsUpdate = true;
      if (kpx > 0) smoke.pmat.uniforms.scale.value = kpx;
      const g = smoke.g; g.setDrawRange(0, q * 6);
      g.attributes.position.needsUpdate = true; g.attributes.aA.needsUpdate = true; g.attributes.aUV.needsUpdate = true;
    };
    for (let k = 0; k < 270; k++) { simT += 1 / 30; step(1 / 30, simT); } // 처음부터 연기가 서 있도록
    buildRibbons();

    const sendWind = (s, dx, dz) => {
      const l = Math.hypot(dx, dz) || 1;
      const ev = { type: 'wind', s: Math.round(clamp01(s) * 100) / 100, dx: Math.round(dx / l * 100) / 100, dz: Math.round(dz / l * 100) / 100 };
      api.apply({ ...ev, _local: true }); ctx.send({ ...ev, _local: true });
      if (!captioned && ev.s > 0 && ctx.role === 'lens') { captioned = true; ctx.ui.caption('<b>향연</b> · 투각 구멍 사이로 빠져나오는 연기는 연출입니다. 살짝 불면 기울고, 세게 불면 흩어지지만 향은 계속 피어오릅니다.'); }
    };
    // 렌즈 입력 → 현재 바람 세기(10Hz 송신)
    let micHold = 0, micHoldT = 0, windActive = false, lastWindSend = 0;
    // 입김 가이드(렌즈): iPad 마이크가 화면 위쪽에 있으므로 위 가장자리 가운데를 향해 불도록 안내. 한 번 흩어지면 사라지고 다시 안 나온다
    let guide = null, guideDone = false, scatterT = 0;
    if (ctx.role === 'lens' && typeof document !== 'undefined') {
      guide = document.createElement('div');
      guide.innerHTML = '<style>@keyframes incGuidePulse{0%,100%{opacity:.45}50%{opacity:1}}</style>'
        + '<div style="position:absolute;left:50%;top:0;transform:translateX(-50%);width:44vmin;height:22vmin;border:2px solid rgba(255,206,120,.75);border-top:none;border-radius:0 0 22vmin 22vmin;background:radial-gradient(ellipse at 50% 0%,rgba(255,200,110,.32),rgba(255,180,80,.08) 60%,transparent 75%);box-shadow:0 0 24px rgba(255,190,90,.45),inset 0 -6px 18px rgba(255,200,110,.25);animation:incGuidePulse 2.2s ease-in-out infinite"></div>'
        + '<div style="position:absolute;left:50%;top:calc(22vmin + 10px);transform:translateX(-50%);white-space:nowrap;color:rgba(255,226,170,.95);font-size:clamp(15px,2.6vmin,22px);letter-spacing:.06em;text-shadow:0 0 10px rgba(255,180,80,.6),0 1px 3px rgba(0,0,0,.7);animation:incGuidePulse 2.2s ease-in-out infinite">이쪽을 불어 보세요</div>';
      guide.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;transition:opacity 1.6s ease;opacity:1';
      document.body.appendChild(guide);
    }
    const guideFinish = () => {
      if (guideDone) return; guideDone = true;
      if (guide) { guide.style.opacity = '0'; const g = guide; setTimeout(() => g.remove(), 1800); }
      ctx.ui.done?.();
    };

    let drag = null, lastRotSend = 0, rotCaptioned = false, clock = 0;
    const api = {
      update(dt, t) {
        clock = t; dt = Math.min(dt, 0.05); simT += dt;
        // 돌리기: 끄는 동안은 손가락을 바로 따르고, 놓으면 0.8초쯤에 걸쳐 제자리로
        if (!rot.drag) { rot.ty = 0; rot.tp = 0; }
        const kr = Math.min(1, dt * (rot.drag ? 14 : 3.2));
        rot.yaw += (rot.ty - rot.yaw) * kr; rot.pitch += (rot.tp - rot.pitch) * kr;
        if (Math.abs(rot.yaw) < 1e-4 && !rot.drag) rot.yaw = 0; if (Math.abs(rot.pitch) < 1e-4 && !rot.drag) rot.pitch = 0;
        pivot.rotation.set(rot.pitch, rot.yaw, 0); pivot.updateMatrixWorld(true);
        turned(src0, _hp); srcX = _hp.x; srcY = _hp.y; srcZ = _hp.z;
        turned(fireP0, fireP); smoke.mat.uniforms.uEmber.value.copy(fireP);
        step(dt, simT);
        buildRibbons();
        if (fire) {
          const f = 0.55 + 0.22 * Math.sin(t * 1.7) + 0.13 * Math.sin(t * 3.1 + 1.3) + 0.06 * Math.sin(t * 6.3 + 2.1);   // 느린 숨쉬기
          for (const c of coals) { const ph = c.userData.ph; c.material.emissiveIntensity = 0.45 + 0.6 * (0.55 + 0.25 * Math.sin(t * 1.3 + ph) + 0.15 * Math.sin(t * 2.9 + ph * 1.7)); }
          fireLight.intensity = 0.35 + 0.3 * f; glowSpr.material.opacity = 0.35 + 0.25 * f; tip.material.color.setRGB(1, 0.45 + 0.15 * f, 0.18);
        }
        if (ctx.role === 'lens') {
          const mic = ctx.native?.mic || 0;
          const raw = clamp01((mic - 0.15) / 0.55);
          if (raw >= micHold) { micHold = raw; micHoldT = 0.25; }          // 짧은 피크 홀드
          else if (micHoldT > 0) micHoldT -= dt;
          else micHold = Math.max(raw, micHold - dt * 1.5);
          const s = micHold;   // 바람은 입김(마이크)만. 한 손가락 끌기는 돌려 보기
          const now = performance.now();
          if (s > 0.005) {
            if (now - lastWindSend >= 100) {
              lastWindSend = now; windActive = true;
              sendWind(s, 0.5 + 0.15 * Math.sin(t * 1.3), -0.85); // 입김은 화면 안쪽(-z)·오른쪽으로, 살짝 흔들림
            }
          } else if (windActive) { windActive = false; lastWindSend = now; sendWind(0, 0, -1); }
          // 흩어짐 판정: step()의 disp(바람 세기 s > 0.5)와 같은 기준. 0.3초 이상 이어지면 가이드 종료
          if (!guideDone) {
            const ws = Math.min(1, Math.hypot(wind.x, wind.z));
            scatterT = ws > 0.55 ? scatterT + dt : 0;
            if (scatterT > 0.3) guideFinish();
          }
        }
      },
      apply(ev) {
        if (ev.type === 'rot') { if (!(ctx.role === 'lens' && rot.drag)) { rot.ty = +ev.y || 0; rot.tp = +ev.p || 0; rot.drag = !!ev.d; } return; }
        if (ev.type !== 'wind') return;
        const s = clamp01(+ev.s || 0), dx = +ev.dx || 0, dz = +ev.dz || 0, l = Math.hypot(dx, dz) || 1;
        wind.tx = s * dx / l; wind.tz = s * dz / l; wind.since = 0;
      },
      input(type, p) {
        if (ctx.role !== 'lens') return;
        if (p.points && p.points.length > 1) return;            // 두 손가락은 쓰지 않는다
        const now = performance.now();
        const sendRot = (force) => { if (!force && now - lastRotSend < 66) return; lastRotSend = now; ctx.send({ type: 'rot', y: +rot.ty.toFixed(3), p: +rot.tp.toFixed(3), d: rot.drag, _local: true }); };
        if (type === 'down') { drag = { x: p.x, y: p.y, y0: rot.yaw, p0: rot.pitch }; rot.drag = true; rot.ty = rot.yaw; rot.tp = rot.pitch; return; }
        if (!drag) return;
        if (type === 'move') {
          rot.ty = drag.y0 + (p.x - drag.x) * Math.PI * 1.4;
          rot.tp = Math.max(-1.05, Math.min(1.05, drag.p0 + (p.y - drag.y) * Math.PI * 1.1));
          if (!rotCaptioned && Math.hypot(rot.ty, rot.tp) > 0.35) { rotCaptioned = true; ctx.ui.caption('<b>안쪽 불씨</b> · 칠보무늬 투각 사이로 보이는 불씨와 향, 연기는 연출입니다. 손을 떼면 향로가 제자리로 돌아옵니다.'); }
          sendRot(false);
        }
        if (type === 'up') { drag = null; rot.drag = false; sendRot(true); }
      },
      dispose() {
        guide?.remove(); guide = null;
        ctx.root.remove(pivot, smoke.mesh, smoke.puffs);
        fireDispose.forEach((d) => d.dispose?.()); fireLight?.dispose?.();
        group.traverse((m) => { if (m.isMesh) m.geometry.dispose(); });
        [group.children[0], group.children[1]].forEach((o) => { const mt = o.userData.mat; mt.map?.dispose(); mt.normalMap?.dispose(); mt.dispose(); });
        smoke.g.dispose(); smoke.mat.dispose(); smoke.pg.dispose(); smoke.pmat.dispose(); noise.dispose();
      },
    };
    return api;
  },
};
