// 천상열차분야지도 각석 — 「별을 만지지 마시오」: 검은 돌의 새김은 거의 보이지 않는다. iPad로 비추면 이 돌의 3D 스캔에 남은
// 새김 자국(별·둘레 원·제목)이 금빛으로 떠오른다. 두 손가락으로 벌리면 돌과 금빛 층이 함께 확대되고,
// iPad 화면에 보이는 사각 영역을 모니터의 각석 앞면에 같은 사각형의 따뜻한 빛으로 비춘다.
//
// 정렬: 금빛 층은 원본 스캔의 8192px 노멀맵(새김 홈의 기울기)을 고역통과·임계 처리해 스캔 UV 공간 그대로 만든
// assets/chart_orig/lines_from_scan.png 를 같은 메시·같은 UV에 덧입힌다 → 위치가 구조적으로 일치한다.
// 스캔에서 잰 천문도 둘레 원: 중심 (모델 x=127.2, y=1801.0 mm), 반지름 381.8 mm(지름 76.3 cm), UV 중심 (0.3627, 0.1586).
// 천문도·제목(天象列次分野之圖, 원 아래)이 있는 면은 스캔 모델의 -z 면이다 → 180° 돌려 카메라(+z) 쪽으로 세운다.
import * as THREE from 'three';
import { gltf, texture, fitHeight, shadows } from '../shared/loaders.js';

const ORIG = 'chart_orig/scene.gltf', REPRO = 'chart/scene.gltf';
const DIFFUSE = 'chart_orig/textures/Celestial_Chart_Stone_diffuse.jpeg';
const LINES = 'chart_orig/lines_from_scan.png';
// 11-26: 교토대 태조본 초각 탁본을 앞면 좌표에 정렬해 펼친 텍스처(위·아래 반쪽). R=새김 선, G=번짐, B=탁본 농담. 만든 방법: rubbing_face_README.txt
const RUB_TOP = 'chart_orig/rubbing_face_top.png', RUB_BOT = 'chart_orig/rubbing_face_bot.png';
// 제목 「天象列次分野之圖」 여덟 글자: 앞면 좌표(u 가로, v 위→아래)는 스캔 새김 지도에서 잰 자리(오른쪽에서 왼쪽으로 읽는다)
const TITLE_V = 0.808, TITLE = [
  { ch: '天', u: 0.7019, hun: '하늘 천', mean: '하늘' },
  { ch: '象', u: 0.6181, hun: '모양 상', mean: '모양' },
  { ch: '列', u: 0.5369, hun: '벌일 렬', mean: '벌이다' },
  { ch: '次', u: 0.4487, hun: '버금 차', mean: '차례' },
  { ch: '分', u: 0.3650, hun: '나눌 분', mean: '나누다' },
  { ch: '野', u: 0.2810, hun: '들 야', mean: '들·땅' },
  { ch: '之', u: 0.1970, hun: '갈 지', mean: '~의' },
  { ch: '圖', u: 0.1094, hun: '그림 도', mean: '그림' },
];
const RUB_VERT = `
varying vec3 vP; varying vec3 vN;
uniform mat4 uZInv;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = (uZInv * w).xyz;
  vN = normalize(mat3(uZInv) * (mat3(modelMatrix) * normal));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// 야광팔찌처럼: 선 가운데는 희고 둘레는 연둣빛으로 은은하게 번지며 천천히 숨 쉬듯 밝아졌다 어두워진다
const RUB_FRAG = `
varying vec3 vP; varying vec3 vN;
uniform sampler2D uTop; uniform sampler2D uBot; uniform float uOn; uniform float uTime;
uniform vec3 uP0; uniform vec3 uT; uniform vec3 uN; uniform vec4 uFace; // (x0, w, sTop, faceH)
void main() {
  float u = (vP.x - uFace.x) / uFace.y;
  float v = (uFace.z - dot(vP - uP0, uT)) / uFace.w;
  if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) discard;
  vec4 c = v < 0.5 ? texture2D(uTop, vec2(u, v * 2.0)) : texture2D(uBot, vec2(u, v * 2.0 - 1.0));
  float face = smoothstep(0.3, 0.6, dot(normalize(vN), uN));
  float breath = 0.78 + 0.22 * sin(uTime * 1.3);
  vec3 core = vec3(0.86, 1.0, 0.9) * c.r;
  vec3 halo = vec3(0.32, 1.0, 0.62) * c.g * 0.5;
  vec3 paper = vec3(0.95, 0.9, 0.8) * c.b * 0.045;
  gl_FragColor = vec4((core * 0.62 + halo * 0.8) * breath * uOn * face + paper * uOn * face, 1.0);
  #include <colorspace_fragment>
}`;
const CIRCLE_MODEL = { x: 127.15, y: 1801.0, r: 381.75 }; // 스캔 노멀맵에서 측정(정사영 1.5 mm/px, 반경 프로파일 최대)
const FRONT_FLIP = true; // 천문도 면(-z)을 카메라 쪽으로

// 가산 혼합이되 캔버스 알파는 건드리지 않는다(투명 캔버스 뒤 배경이 검게 뚫리지 않게)
const additive = (m) => { m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; return m; };

/** 돌 메시마다 같은 지오메트리·같은 UV를 쓰는 덧칠 메시를 자식으로 붙인다(정렬은 구조적으로 보장) */
function overlay(holder, makeMat) {
  const out = [];
  holder.traverse(o => { if (o.isMesh && !o.userData.overlay) out.push(o); });
  return out.map(o => { const m = new THREE.Mesh(o.geometry, makeMat(o)); m.userData.overlay = true; m.userData.noFrame = true; m.renderOrder = 2; o.add(m); return m; });
}

async function loadStone() {
  let obj, orig = true;
  try { obj = await gltf(ORIG); } catch (e) { console.warn('chart: original stone failed, using reproduction', e); obj = await gltf(REPRO); orig = false; }
  if (orig) {
    // KHR_materials_pbrSpecularGlossiness는 three r180에서 미지원 → 확산 텍스처를 직접 입힌다
    let map = null; try { map = await texture(DIFFUSE, { flipY: false }); } catch (e) { console.warn('chart: diffuse failed', e); }
    obj.traverse(o => { if (o.isMesh) { const m = o.material; if (map && !m.map) m.map = map; m.color?.set(0x6e6a66); m.metalness = 0; m.roughness = 0.55; /* 검은 오석: 스캔 색을 약간 어둡게 */ m.side = THREE.FrontSide; m.needsUpdate = true; } });
  }
  if (FRONT_FLIP) obj.rotation.y = Math.PI;
  shadows(obj);
  return { obj, orig };
}

/** fitHeight 이후 root 좌표에서 돌 판(좌대 제외)의 앞면 정보를 측정 */
function measureFront(holder, orig) {
  holder.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const pts = []; const v = new THREE.Vector3();
  holder.traverse(o => {
    if (!o.isMesh) return; const p = o.geometry.attributes.position; const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pts.push(v.x, v.y, v.z); }
  });
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 1; i < pts.length; i += 3) { ymin = Math.min(ymin, pts[i]); ymax = Math.max(ymax, pts[i]); }
  const H = ymax - ymin;
  const band = (f0, f1) => { const r = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, n: 0 };
    for (let i = 0; i < pts.length; i += 3) { const f = (pts[i + 1] - ymin) / H; if (f < f0 || f > f1) continue; r.n++; r.x0 = Math.min(r.x0, pts[i]); r.x1 = Math.max(r.x1, pts[i]); r.z0 = Math.min(r.z0, pts[i + 2]); r.z1 = Math.max(r.z1, pts[i + 2]); }
    return r; };
  // 원본 각석: 좌대(아래 약 15%)는 폭·깊이가 크다. 깊이가 판 두께의 2배 이상인 아래 띠를 좌대로 본다.
  const top = band(0.8, 0.95);
  const thick = top.z1 - top.z0; let base = ymin;
  if (orig) { for (let f = 0.0; f < 0.4; f += 0.01) { const b = band(f, f + 0.01); if (b.n && b.z1 - b.z0 < thick * 1.6) { base = ymin + (f + 0.01) * H; break; } } }
  const sH = ymax - base; const mid = band((base - ymin) / H + 0.05, 0.98);
  const lo = band((base - ymin) / H + 0.05, (base - ymin) / H + 0.12), hi = band(0.88, 0.96);
  const ylo = base + sH * 0.085, yhi = ymin + H * 0.92;
  const tilt = Math.atan2(hi.z1 - lo.z1, yhi - ylo); // 앞면이 위로 갈수록 +z면 양수
  const yc = base + sH * 0.6; // 면 좌표계 기준점(아무 점이나 됨)
  const zc = lo.z1 + (hi.z1 - lo.z1) * (yc - ylo) / (yhi - ylo);
  return { x: (mid.x0 + mid.x1) / 2, w: mid.x1 - mid.x0, base, top: ymax, h: sH, yc, zc, tilt };
}


const HL_VERT = `
varying vec2 vUv; varying vec3 vP; varying vec3 vN;
uniform mat4 uRootInv;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = (uRootInv * w).xyz;
  vN = normalize(mat3(uRootInv) * (mat3(modelMatrix) * normal));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); // 돌과 똑같은 경로(깊이 일치)
}`;
const HL_FRAG = `
varying vec2 vUv; varying vec3 vP; varying vec3 vN;
uniform sampler2D uMap; uniform vec4 uRect; uniform float uOn; uniform vec3 uColor;
uniform vec3 uP0; uniform vec3 uT; uniform vec3 uN; uniform vec4 uFace; // (x0, w, sTop, sTop-sBot)
void main() {
  float u = (vP.x - uFace.x) / uFace.y;
  float v = (uFace.z - dot(vP - uP0, uT)) / uFace.w;
  float fx = max(0.004, 0.06 * (uRect.z - uRect.x)), fy = max(0.004, 0.06 * (uRect.w - uRect.y));
  float m = smoothstep(uRect.x - fx, uRect.x + fx, u) * (1.0 - smoothstep(uRect.z - fx, uRect.z + fx, u))
          * smoothstep(uRect.y - fy, uRect.y + fy, v) * (1.0 - smoothstep(uRect.w - fy, uRect.w + fy, v));
  m *= smoothstep(0.3, 0.6, dot(normalize(vN), uN)) * uOn;
  vec3 base = texture2D(uMap, vUv).rgb;
  gl_FragColor = vec4((base * 0.6 * uColor + uColor * 0.07) * m, 1.0);
  #include <colorspace_fragment>
}`;

export default {
  id: 'chart',
  title: '천상열차분야지도 각석',
  subtitle: '국보 · 조선 1395년 · 국립고궁박물관',
  rule: '만지지 마시오',
  hint: { stage: 'iPad로 비추어 보세요', lens: '글자 쪽을 두 손가락으로 벌려 보세요' },
  credit: '3D: 국가유산청 Korea Heritage Service, CC BY 4.0 · 금빛 표시는 3D 스캔의 새김 자국에서 추출한 보조 표시 · 탁본: Kyoto University Rare Materials Digital Archive (Kyoto University Library) / Adapted',
  height: 1.9,

  async preview() {
    const { obj } = await loadStone();
    return fitHeight(obj, this.height);
  },

  async mount(ctx) {
    const { obj, orig } = await loadStone();
    const Z = new THREE.Group(); ctx.root.add(Z); // 확대용: 돌과 금빛 층이 함께 들어 있다
    const holder = fitHeight(obj, this.height);
    Z.add(holder);
    const F = measureFront(holder, orig);
    const c = Math.cos(F.tilt), s_ = Math.sin(F.tilt);
    const T = new THREE.Vector3(0, c, s_), N = new THREE.Vector3(0, -s_, c), P0 = new THREE.Vector3(F.x, F.yc, F.zc);
    const sTop = (F.top - F.yc) / c, sBot = (F.base - F.yc) / c;
    const toFace = (p) => ({ u: (p.x - (F.x - F.w / 2)) / F.w, v: (sTop - p.clone().sub(P0).dot(T)) / (sTop - sBot) }); // Z-로컬 점 → 앞면 (u,v), v는 위→아래
    // 측정한 둘레 원을 앞면 좌표로(보고·디버그용)
    if (orig) {
      obj.updateMatrixWorld(true); Z.updateMatrixWorld(true);
      const cw = obj.localToWorld(new THREE.Vector3(CIRCLE_MODEL.x, CIRCLE_MODEL.y, 0)); const cl = Z.worldToLocal(cw);
      const cf = toFace(cl); const rM = CIRCLE_MODEL.r * holder.userData.fitScale;
      window.__chart = { face: F, circle: { u: +cf.u.toFixed(4), v: +cf.v.toFixed(4), r_m: +rM.toFixed(4), r_u: +(rM / F.w).toFixed(4), r_v: +(rM / (F.h / c)).toFixed(4) } };
    }
    const disposables = [];
    const stoneMap = (() => { let m = null; holder.traverse(o => { if (o.isMesh && !m) m = o.material.map; }); return m; })();

    // ── stage: 사각 초점 빛. focus 이벤트로만 켜진다 ──
    const hl = { on: 0, want: 0, rect: new THREE.Vector4(0.4, 0.4, 0.6, 0.6), goal: new THREE.Vector4(0.4, 0.4, 0.6, 0.6), first: true };
    let hlMats = [];
    if (ctx.role === 'stage' && stoneMap) {
      ctx.root.updateMatrixWorld(true);
      const U = {
        uMap: { value: stoneMap }, uRect: { value: hl.rect }, uOn: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.78, 0.5) },
        uP0: { value: P0 }, uT: { value: T }, uN: { value: N }, uFace: { value: new THREE.Vector4(F.x - F.w / 2, F.w, sTop, sTop - sBot) },
        uRootInv: { value: ctx.root.matrixWorld.clone().invert() },
      };
      hlMats = overlay(holder, () => { const m = new THREE.ShaderMaterial({ uniforms: U, vertexShader: HL_VERT, fragmentShader: HL_FRAG, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); additive(m); return m; });
      hlMats.forEach(m => m.visible = false);
      hlMats.U = U;
    }
    const applyFocus = (ev) => {
      if (!ev.zoom || ev.zoom <= 1.02 || !Array.isArray(ev.rect)) { hl.want = 0; return; }
      const [a, b, cc, d] = ev.rect.map(Number);
      hl.goal.set(Math.min(a, cc), Math.min(b, d), Math.max(a, cc), Math.max(b, d));
      if (hl.on < 0.02) hl.rect.copy(hl.goal); // 꺼져 있다가 켜질 땐 그 자리에서 바로
      hl.want = 1;
    };

    // ── lens 전용: 스캔에서 추출한 금빛 층 ──
    let glowMats = [];
    const st = { t0: null, s: 1, pos: new THREE.Vector3(), sGoal: 1, posGoal: new THREE.Vector3(), resetting: false, pinching: false, sBase: 1, A0: null, Lp: null, lastTap: 0, lastSend: 0, captioned: false, sentZero: true };
    if (ctx.role === 'lens') {
      let map = null; try { map = await texture(LINES, { flipY: false, srgb: false }); disposables.push(map); } catch (e) { console.warn('chart: lines_from_scan failed', e); }
      if (map) {
        map.anisotropy = 8; map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter;
        glowMats = overlay(holder, () => additive(new THREE.MeshBasicMaterial({ map, color: 0xffc466, transparent: true, opacity: 0, depthWrite: false, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })));
      }
    }

    // ── lens 전용: 확대하면 나타나는 탁본 층(앞면 좌표로 투영 → 새김 자리에 맞춰 겹친다) ──
    let rubMats = [], rubU = null, rubCaptioned = false;
    if (ctx.role === 'lens') {
      try {
        const [tt, tb] = await Promise.all([texture(RUB_TOP, { flipY: false, srgb: false }), texture(RUB_BOT, { flipY: false, srgb: false })]);
        for (const t of [tt, tb]) { t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; disposables.push(t); }
        rubU = { uTop: { value: tt }, uBot: { value: tb }, uOn: { value: 0 }, uTime: { value: 0 }, uZInv: { value: new THREE.Matrix4() },
          uP0: { value: P0 }, uT: { value: T }, uN: { value: N }, uFace: { value: new THREE.Vector4(F.x - F.w / 2, F.w, sTop, sTop - sBot) } };
        rubMats = overlay(holder, () => additive(new THREE.ShaderMaterial({ uniforms: rubU, vertexShader: RUB_VERT, fragmentShader: RUB_FRAG, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
        rubMats.forEach(m => { m.visible = false; m.renderOrder = 3; });
      } catch (e) { console.warn('chart: rubbing failed', e); }
    }

    // ── lens 전용: 제목 글자 풀이(확대해서 손가락이나 화면 가운데가 제목 근처로 오면 글자마다 밑에 훈음·뜻) ──
    let tl = null;
    if (ctx.role === 'lens') {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:6;opacity:0;transition:opacity .35s';
      const items = TITLE.map((c) => {
        const d = document.createElement('div');
        d.style.cssText = 'position:absolute;transform:translate(-50%,0);text-align:center;padding:5px 8px 6px;border-radius:10px;background:rgba(12,8,5,.72);border:1px solid rgba(235,227,211,.18);color:#f3e6d3;white-space:nowrap;transition:transform .2s,border-color .2s,background .2s';
        d.innerHTML = `<div style="font:500 24px/1.1 'Songti SC','Noto Serif CJK KR',serif;color:#ebe3d3">${c.ch}</div><div style="font-size:12px;margin-top:2px;color:#f6e7cf">${c.hun}</div><div class="m" style="font-size:11px;margin-top:1px;color:#c9b296;max-width:150px;white-space:normal;word-break:keep-all">${c.mean}</div>`;
        box.appendChild(d); return d;
      });
      // 읽는 방향 안내: 글자 풀이가 나타날 때 오른쪽(天)에서 왼쪽(圖)으로 얇은 화살표가 그려졌다가 사라진다
      const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;opacity:0');
      svg.innerHTML = `<defs><marker id="chArrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10" fill="none" stroke="#ebe3d3" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
        <path id="chArrowPath" d="M0 0 L0 0" fill="none" stroke="#ebe3d3" stroke-width="2.2" stroke-linecap="round" marker-end="url(#chArrow)" style="filter:drop-shadow(0 0 4px rgba(0,0,0,.8))"/>
        <text id="chArrowTxt" x="0" y="0" text-anchor="end" style="font:600 13px system-ui,-apple-system,sans-serif;fill:#ebe3d3;letter-spacing:.12em;paint-order:stroke;stroke:rgba(0,0,0,.65);stroke-width:3px">읽는 방향</text>`;
      box.appendChild(svg);
      document.body.appendChild(box);
      tl = { box, items, svg, path: svg.querySelector('#chArrowPath'), txt: svg.querySelector('#chArrowTxt'), arrowT: -1, lastArrow: -1e9, on: false, ptr: null, ptrAt: -1e9, captioned: false };
    }
    // ── lens 전용: 처음 안내(제목 글자 자리에 은은히 깜빡이는 테두리 + 두 손가락 아이콘). 1.5배 이상 한 번 확대하면 사라지고 2초 뒤 ui.done 한 번 ──
    let guide = null;
    if (ctx.role === 'lens') {
      const g = document.createElement('div');
      g.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:5;border:1.5px solid rgba(255,214,150,.8);border-radius:12px;box-shadow:0 0 14px rgba(255,196,102,.35);opacity:0;transition:opacity .6s';
      g.innerHTML = '<div style="position:absolute;left:50%;top:100%;transform:translate(-50%,10px);display:flex;align-items:center;gap:8px;white-space:nowrap;padding:6px 12px;border-radius:999px;background:rgba(12,8,5,.7);color:#f3e6d3;font:500 14px system-ui,-apple-system,sans-serif"><svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="#ffd696" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="17" r="2.6"/><circle cx="17" cy="9" r="2.6"/><path d="M6 20 L2.5 23.5 M2.5 19.5 V23.5 H6.5 M20 6 L23.5 2.5 M19.5 2.5 H23.5 V6.5"/></svg>글자 쪽을 두 손가락으로 벌려 보세요</div>';
      document.body.appendChild(g);
      guide = { el: g, gone: false, doneAt: -1, called: false };
    }
    const facePoint = (u, v) => { const sv = sTop - v * (sTop - sBot); return new THREE.Vector3(F.x - F.w / 2 + u * F.w, P0.y + T.y * sv, P0.z + T.z * sv).addScaledVector(N, 0.003); };

    // ── lens: 확대·이동 (Z 그룹 전체를 배율 s, 위치 pos) ──
    const ray = new THREE.Raycaster(), plane = new THREE.Plane(), tmp = new THREE.Vector3();
    const rootRay = (x, y) => { // 화면(0..1) → ctx.root 로컬 광선
      ray.setFromCamera(new THREE.Vector2(x * 2 - 1, -(y * 2 - 1)), ctx.camera);
      ctx.root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(ctx.root.matrixWorld).invert();
      return ray.ray.clone().applyMatrix4(inv);
    };
    const frontPlane = () => plane.setFromNormalAndCoplanarPoint(N, tmp.copy(P0).multiplyScalar(Z.scale.x).add(Z.position));
    const hitPlane = (x, y, pl = frontPlane()) => rootRay(x, y).intersectPlane(pl, new THREE.Vector3());
    const applyZ = () => { Z.scale.setScalar(st.s); Z.position.copy(st.pos); Z.updateMatrixWorld(true); };
    // 시험용(렌즈 ?debug=1): 앞면 (u,v) 자리를 화면 가운데에 두고 s배로 확대
    if (ctx.role === 'lens' && /[?&]debug=1/.test(location.search)) window.__chartTest = {
      zoomAt(s, u, v) {
        st.resetting = false; st.pinching = false;
        const C = rootRay(0.5, 0.5).intersectPlane(plane.setFromNormalAndCoplanarPoint(N, P0.clone()), new THREE.Vector3());
        if (!C) return false;
        st.s = st.sGoal = s; st.pos.copy(C).addScaledVector(facePoint(u, v), -s); st.posGoal.copy(st.pos); applyZ(); return true;
      },
    };
    const visibleRect = () => {
      let u0 = 1, v0 = 1, u1 = 0, v1 = 0; const pl = frontPlane();
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const h = hitPlane(x, y, pl); if (!h) return null;
        const f = toFace(h.sub(Z.position).divideScalar(st.s)); // root 로컬 → Z 로컬(배율 이전) → 앞면 (u,v)
        u0 = Math.min(u0, f.u); u1 = Math.max(u1, f.u); v0 = Math.min(v0, f.v); v1 = Math.max(v1, f.v);
      }
      const cl = (q) => Math.min(1, Math.max(0, q));
      return [cl(u0), cl(v0), cl(u1), cl(v1)].map(q => +q.toFixed(4));
    };
    const sendFocus = (force) => {
      if (ctx.role !== 'lens') return;
      const now = performance.now(); if (!force && now - st.lastSend < 100) return; // ≤10 Hz
      st.lastSend = now;
      if (st.s <= 1.02) { if (!st.sentZero || force) ctx.send({ type: 'focus', zoom: 0 }); st.sentZero = true; return; }
      const rect = visibleRect(); if (!rect) return;
      const ev = { type: 'focus', rect, zoom: +st.s.toFixed(2) }; window.__chartFocus = ev; ctx.send(ev); st.sentZero = false;
    };
    const reset = () => { st.resetting = true; st.sGoal = 1; st.posGoal.set(0, 0, 0); st.pinching = false; ctx.ui.hint('두 손가락으로 벌려 별을 가까이 보세요'); };

    return {
      update(dt, t) {
        // stage 사각 초점 빛
        if (hlMats.length) {
          hl.on += (hl.want - hl.on) * Math.min(1, dt * 4);
          hl.rect.lerp(hl.goal, Math.min(1, dt * 6));
          hlMats.U.uOn.value = hl.on; hlMats.forEach(m => m.visible = hl.on > 0.005);
        }
        if (ctx.role !== 'lens') return;
        if (guide && !guide.called) {
          const now = performance.now();
          if (!guide.gone) {
            if (st.s >= 1.5) { guide.gone = true; guide.doneAt = now + 2000; guide.el.style.transition = 'opacity .6s'; guide.el.style.opacity = '0'; }
            else {
              Z.updateMatrixWorld(true);
              const us = TITLE.map(c => c.u), u0 = Math.min(...us) - 0.045, u1 = Math.max(...us) + 0.045;
              const pts = [[u0, TITLE_V - 0.045], [u1, TITLE_V - 0.045], [u0, TITLE_V + 0.055], [u1, TITLE_V + 0.055]].map(([u, v]) => { const q = Z.localToWorld(facePoint(u, v)).project(ctx.camera); return [(q.x * 0.5 + 0.5) * innerWidth, (0.5 - q.y * 0.5) * innerHeight]; });
              const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
              Object.assign(guide.el.style, { left: x0.toFixed(1) + 'px', top: y0.toFixed(1) + 'px', width: (Math.max(...xs) - x0).toFixed(1) + 'px', height: (Math.max(...ys) - y0).toFixed(1) + 'px', transition: 'none' });
              guide.el.style.opacity = String(0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.4)));
            }
          } else if (now >= guide.doneAt) { guide.called = true; ctx.ui.done?.(); }
        }
        if (st.resetting) {
          const k = Math.min(1, dt * 8); st.s += (st.sGoal - st.s) * k; st.pos.lerp(st.posGoal, k); applyZ();
          if (Math.abs(st.s - 1) < 0.002 && st.pos.length() < 1e-4) { st.s = 1; st.pos.set(0, 0, 0); applyZ(); st.resetting = false; sendFocus(true); }
          else sendFocus(false);
        }
        // 탁본 층: 1.3배부터 나타나 2.2배에서 다 보인다. 금빛 스캔 층은 그만큼 물러난다
        const rubOn = rubU ? THREE.MathUtils.smoothstep(st.s, 1.3, 2.2) : 0;
        if (rubU) {
          rubU.uOn.value = rubOn; rubU.uTime.value = t; Z.updateMatrixWorld(true); rubU.uZInv.value.copy(Z.matrixWorld).invert();
          rubMats.forEach(m => m.visible = rubOn > 0.003);
          if (!rubCaptioned && rubOn > 0.5) { rubCaptioned = true; ctx.ui.caption('<div style="word-break:keep-all"><b>탁본을 겹쳐 봅니다</b><br>교토대학이 소장한 태조 때 처음 새긴 각석의 탁본을, 이 돌의 3D 스캔에 남은 별·둘레 원·제목 자리에 맞춰 겹쳤습니다.<br>빛나는 선은 탁본에 찍힌 새김을 따라간 보조 표시이며(돌의 긁힌 자국도 함께 찍혀 있습니다), 임의로 그은 선은 없습니다.<br><span style="font-size:12px;color:#b8a089">탁본: Kyoto University Rare Materials Digital Archive (Kyoto University Library) / Adapted</span></div>'); }
        }
        if (tl) {
          // 가리키는 곳: 최근 3초 안의 손가락 자리, 없으면 화면 가운데
          let fu = null, fv = null;
          const src = performance.now() - tl.ptrAt < 3000 && tl.ptr ? tl.ptr : { x: 0.5, y: 0.5 };
          const h = hitPlane(src.x, src.y); if (h) { const f = toFace(h.sub(Z.position).divideScalar(st.s)); fu = f.u; fv = f.v; }
          // 11-26: 문턱을 1.6배 → 1.2배로 낮춤(덜 확대해도 보인다). 낮은 배율에서는 가리킨 글자만 뜻까지 보인다
          const near = st.s >= 1.2 && fv != null && Math.abs(fv - TITLE_V) < (st.s < 1.6 ? 0.09 : 0.07) && fu > 0.04 && fu < 0.78;
          if (near !== tl.on) {
            tl.on = near; tl.box.style.opacity = near ? 1 : 0;
            if (near && performance.now() - tl.lastArrow > 5000) { tl.arrowT = 0; tl.lastArrow = performance.now(); }   // arrowT는 실제 시간(초)으로 센다
          }
          if (near) {
            let best = -1, bd = 9; TITLE.forEach((c, i) => { const d = Math.abs(c.u - fu); if (d < bd) { bd = d; best = i; } });
            Z.updateMatrixWorld(true);
            TITLE.forEach((c, i) => {
              const p = Z.localToWorld(facePoint(c.u, TITLE_V + 0.032)).project(ctx.camera), el = tl.items[i];
              el.style.left = ((p.x * 0.5 + 0.5) * innerWidth).toFixed(1) + 'px'; el.style.top = ((0.5 - p.y * 0.5) * innerHeight).toFixed(1) + 'px';
              el.style.transform = `translate(-50%,0) scale(${i === best ? 1.12 : 0.92})`; el.style.borderColor = i === best ? 'rgba(255,214,150,.85)' : 'rgba(235,227,211,.18)';
              el.style.background = i === best ? 'rgba(40,24,10,.86)' : 'rgba(12,8,5,.66)';
              el.querySelector('.m').style.display = i === best || st.s >= 1.7 ? '' : 'none';
              el.style.zIndex = i === best ? 2 : 1;
            });
            // 화살표: 제목 위쪽에 天(오른쪽) → 圖(왼쪽). 1.1초에 걸쳐 그려지고 0.5초 머문 뒤 0.6초에 사라진다
            if (tl.arrowT >= 0) {
              tl.arrowT = (performance.now() - tl.lastArrow) / 1000;   // 프레임이 느려도 같은 빠르기
              const a = Z.localToWorld(facePoint(TITLE[0].u + 0.035, TITLE_V - 0.05)).project(ctx.camera), b = Z.localToWorld(facePoint(TITLE[TITLE.length - 1].u - 0.035, TITLE_V - 0.05)).project(ctx.camera);
              const ax = (a.x * 0.5 + 0.5) * innerWidth, ay = (0.5 - a.y * 0.5) * innerHeight, bx = (b.x * 0.5 + 0.5) * innerWidth, by = (0.5 - b.y * 0.5) * innerHeight;
              const k = Math.min(1, tl.arrowT / 1.1), e = 1 - (1 - k) ** 3;
              tl.path.setAttribute('d', `M${ax.toFixed(1)} ${ay.toFixed(1)} L${(ax + (bx - ax) * e).toFixed(1)} ${(ay + (by - ay) * e).toFixed(1)}`);
              tl.txt.setAttribute('x', ax.toFixed(1)); tl.txt.setAttribute('y', (ay - 10).toFixed(1));
              const fadeOut = tl.arrowT < 1.6 ? 1 : Math.max(0, 1 - (tl.arrowT - 1.6) / 0.6);
              tl.svg.style.opacity = String(Math.min(1, tl.arrowT / 0.15) * fadeOut);
              if (tl.arrowT > 2.2) { tl.arrowT = -1; tl.svg.style.opacity = '0'; }
            }
            if (!tl.captioned) { tl.captioned = true; ctx.ui.caption('<div style="word-break:keep-all"><b>天象列次分野之圖 · 천상열차분야지도</b><br>하늘의 모습(天象)을 열두 구역(次)의 차례로 벌여 놓고(列次), 그 구역마다 짝지은 땅의 나라·지역(分野)을 함께 보인 그림(圖)이라는 뜻입니다.<br><span style="color:#ebe3d3">오른쪽 天에서 왼쪽 圖로 읽습니다.</span></div>'); }
          }
        }
        if (!glowMats.length) return;
        if (st.t0 === null) st.t0 = t;
        const fade = Math.min(1, (t - st.t0) / 1.2);
        const op = fade * (fade < 1 ? 0.9 : 0.85 + 0.1 * Math.sin(t * 1.1)) * (1 - 0.6 * rubOn);
        glowMats.forEach(m => m.material.opacity = op);
      },
      apply(ev) {
        if (ev.type === 'focus') applyFocus(ev);
      },
      input(type, p) {
        if (ctx.role !== 'lens') return;
        const n = p.points ? p.points.length : 1;
        if (tl && n < 2 && (type === 'down' || type === 'move')) { tl.ptr = { x: p.x, y: p.y }; tl.ptrAt = performance.now(); }
        if (type === 'down') {
          if (n >= 2) { st.pinching = false; return; } // 첫 pinch 이벤트에서 기준을 잡는다
          const now = performance.now();
          if (now - st.lastTap < 300) { st.lastTap = 0; if (st.s > 1.001) reset(); return; }
          st.lastTap = now; return;
        }
        if (type === 'pinch') {
          st.resetting = false;
          if (!st.pinching) { // 기준: 두 손가락 가운데 아래의 앞면 점을 고정
            st.pinching = true; st.sBase = st.s;
            const A = hitPlane(p.x, p.y); if (!A) return;
            st.A0 = A; st.Lp = A.clone().sub(st.pos).divideScalar(st.s); st.pl = frontPlane().clone();
          }
          if (!st.Lp) return;
          const s2 = Math.min(4, Math.max(1, st.sBase * p.scale));
          const A = hitPlane(p.x, p.y, st.pl) || st.A0; // 가운데가 움직이면 함께 끌린다
          st.s = s2; st.pos.copy(A).addScaledVector(st.Lp, -s2);
          if (s2 <= 1.0001) st.pos.multiplyScalar(0.9);
          applyZ();
          if (!st.captioned && s2 > 1.05) { st.captioned = true; ctx.ui.caption('<b>1,467개의 별</b> · 금빛 표시는 이 돌의 3D 스캔에 남은 새김 자국(별·둘레 원·제목)을 추출한 보조 표시입니다.'); ctx.ui.hint('한 손가락으로 끌어 옮기고, 두 번 톡 치면 처음으로 돌아갑니다'); }
          sendFocus(false); return;
        }
        if (type === 'move' && n < 2 && !st.pinching && st.s > 1.02 && (p.dx || p.dy)) {
          const pl = frontPlane();
          const a = hitPlane(p.x - p.dx, p.y - p.dy, pl), b = hitPlane(p.x, p.y, pl);
          if (a && b) { st.pos.add(b.sub(a)); applyZ(); }
          sendFocus(false); return;
        }
        if (type === 'up') {
          if (st.pinching && n < 2) {
            st.pinching = false; st.Lp = null;
            if (st.s < 1.05) reset(); else sendFocus(true);
          } else if (n === 0) sendFocus(true);
        }
      },
      dispose() {
        if (tl) tl.box.remove();
        if (guide) guide.el.remove();
        ctx.root.remove(Z);
        if (ctx.role === 'lens') ctx.send({ type: 'focus', zoom: 0 });
        holder.traverse(o => { if (o.isMesh) { if (o.userData.overlay) { o.material.dispose(); return; } o.geometry.dispose(); const m = o.material; ['map', 'normalMap', 'aoMap', 'roughnessMap', 'metalnessMap'].forEach(k => m[k]?.dispose()); m.dispose(); } });
        disposables.forEach(t => t.dispose());
      },
    };
  },
};
