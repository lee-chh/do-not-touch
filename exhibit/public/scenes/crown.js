// 천마총 금관 — 「쓰지 마시오」
// iPad 렌즈 앱의 전면 카메라(얼굴 추적)로 관객 머리에 금관을 씌운다. 고개를 움직이면 달개·곡옥·드리개가 흔들리고,
// 모니터의 금관도 같은 방향으로 기울며 흔들린다. 얼굴 추적이 없으면(옛 렌즈 앱·맥 브라우저) 손가락/기울기로 돌려 본다.
//
// 흔들림·소리: crown_phys.js — 달개·곡옥·드리개 조각마다 진자로 계산하고, 이웃끼리·판에 부딪히면 금속 소리를 낸다.
//   조각별 회전은 텍스처로 정점 셰이더에 넘긴다. 실제 재질을 잰 시뮬레이션이 아닌 그럴듯한 연출.
// 모델: 국가유산청 Sketchfab(CC BY 4.0) glTF → assets/crown/crown.glb (관테 바닥 중심 원점, +Y 위, +Z 정면, m 단위, 높이 0.325)
import * as THREE from 'three';
import { gltf } from '../shared/loaders.js';
import { analyze, CrownPhys, Jingle, eventSound, KIND } from './crown_phys.js';

const CROWN_H = 0.325;          // 관테 바닥 ~ 세움장식 꼭대기 (실물 32.5cm)
const STAND_H = 0.235;          // 받침: 드리개(관테 아래 약 21cm)가 좌대에 닿지 않게
const HEAD_C = 0.09;            // 모니터에서 금관이 기우는 중심(관테 바닥 아래 머리 중심쯤)
const params = new URLSearchParams(location.search);
const num = (k, d) => (params.has(k) && Number.isFinite(Number(params.get(k)))) ? Number(params.get(k)) : d;
// 얼굴 좌표(ARKit: +y 위, +z 얼굴 앞, m)에서 관테 바닥 중심의 자리. 현장에서 ?crownY=0.08&crownZ=-0.06&crownTilt=-10&crownS=1.05 로 조정
const FIT = { y: num('crownY', 0.07), z: num('crownZ', -0.065), tilt: num('crownTilt', -10) * Math.PI / 180, s: num('crownS', 1.0) };
const FAKE = params.get('fakeface') === '1';     // 맥 브라우저 시험: 마우스로 가짜 얼굴
const SHOW_HEAD = params.get('showhead') === '1'; // 가림용 머리 모형을 보이게(시험용)

// ---------------------------------------------------------------- 모델 준비(한 번)
let cache = null;
function loadCrown() {
  if (!cache) cache = gltf('crown/crown.glb').then((sc) => { prepare(sc); return sc; });
  return cache;
}

/** 조각 분석 → 정점마다 조각 번호·매단 점·떨림 가중치 */
function prepare(sceneRoot) {
  const meshes = []; sceneRoot.traverse(o => { if (o.isMesh) meshes.push(o); });
  const an = analyze(meshes.map(m => ({ P: m.geometry.attributes.position.array, N: m.geometry.attributes.normal?.array, I: m.geometry.index.array })));
  meshes.forEach((m, mi) => {
    const g = m.geometry, P = g.attributes.position.array, n = P.length / 3, po = an.pieceOf[mi];
    const piv = new Float32Array(n * 3), id = new Float32Array(n), flex = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = po[i]; id[i] = k;
      piv[3 * i] = an.piv[3 * k]; piv[3 * i + 1] = an.piv[3 * k + 1]; piv[3 * i + 2] = an.piv[3 * k + 2];
      if (an.kind[k] === KIND.fixed) flex[i] = Math.pow(Math.min(Math.max((P[3 * i + 1] - 0.045) / (CROWN_H - 0.045), 0), 1), 2); // 세움장식 끝이 살짝 떨림
    }
    g.setAttribute('aPivot', new THREE.BufferAttribute(piv, 3));
    g.setAttribute('aPiece', new THREE.BufferAttribute(id, 1));
    g.setAttribute('aFlex', new THREE.BufferAttribute(flex, 1));
  });
  sceneRoot.userData.an = an;
  window.__crownStats = an.stats;
}

// ---------------------------------------------------------------- 흔들림 셰이더: 조각별 회전(uQ)으로 매단 점 축을 돌리고, 드리개 조각은 사슬이 휜 만큼 옮긴다(uT)
const PARS = /* glsl */`
attribute vec3 aPivot; attribute float aPiece; attribute float aFlex;
uniform sampler2D uQ; uniform sampler2D uT; uniform vec2 uQSize; uniform vec3 uFlex;
vec3 crQRot(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
`;
const NORMAL_BLOCK = /* glsl */`
vec2 crUV = (vec2(mod(aPiece, uQSize.x), floor(aPiece / uQSize.x)) + 0.5) / uQSize;
vec4 crQ = texture(uQ, crUV);
vec3 crT = texture(uT, crUV).xyz;
objectNormal = crQRot(crQ, objectNormal);
`;
const POS_BLOCK = /* glsl */`
transformed = crQRot(crQ, transformed - aPivot) + aPivot + crT + uFlex * aFlex;
`;
function swayMaterial(src, uniforms, envMap) {
  const m = src.clone();
  m.envMap = envMap; m.envMapIntensity = 1.25;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + NORMAL_BLOCK)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + POS_BLOCK);
  };
  m.customProgramCacheKey = () => 'crown-sway3';
  m.needsUpdate = true;
  return m;
}

/** 금빛 반사용 환경(따뜻한 위쪽 + 밝은 판 셋). 장면마다 하나 만들고 나갈 때 버린다 */
function makeEnv(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = mix(vec3(0.035, 0.022, 0.015), vec3(0.85, 0.6, 0.38), smoothstep(-0.25, 0.95, h)); gl_FragColor = vec4(c, 1.0); }',
  }));
  s.add(sky);
  const panel = (w, h, pos, c) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0], c[1], c[2]), side: THREE.DoubleSide })); p.position.set(...pos); p.lookAt(0, 0, 0); s.add(p); return p; };
  panel(2.2, 1.4, [2.2, 3.0, 2.4], [7, 6, 5]);
  panel(1.6, 2.6, [-3.2, 1.2, 1.2], [2.4, 1.9, 1.5]);
  panel(3.0, 0.6, [0, 2.2, -3.4], [3.5, 2.6, 1.8]);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose(); s.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  return rt;
}

const V3 = THREE.Vector3;

/** 물리 + 조각 회전 텍스처 + 소리를 한 금관 인스턴스에 묶는다 */
function makeRig(an, ctx, master) {
  const phys = new CrownPhys(an);
  const dtex = (data) => { const t = new THREE.DataTexture(data, phys.W, phys.H, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  const qtex = dtex(phys.qdata), ttex = dtex(phys.tdata);
  const u = { uQ: { value: qtex }, uT: { value: ttex }, uQSize: { value: new THREE.Vector2(phys.W, phys.H) }, uFlex: { value: new V3() } };
  let jingle = null; try { if (ctx.audio) jingle = new Jingle(ctx.audio, { master }); } catch (e) { console.warn('jingle', e); }
  const _p = new V3(), _q = new THREE.Quaternion(), _s = new V3(), _w = new V3();
  return {
    phys, u, qtex,
    /** obj: 금관(관테 바닥 원점) Object3D. 화면 좌우(pan)를 위해 카메라·거울 여부를 받는다 */
    step(dt, obj, camera, mirrored = false) {
      obj.updateWorldMatrix(true, false); obj.matrixWorld.decompose(_p, _q, _s);
      const evs = phys.step(dt, _p, _q);
      qtex.needsUpdate = true; ttex.needsUpdate = true;
      const D = window.__crownDbg || (window.__crownDbg = { ev: 0, snd: 0, frames: 0 }); D.ev += evs.length; D.frames++; D.voices = jingle?.started || 0; D.audio = ctx.audio?.state; D.hits = (D.hits || 0) + evs.filter(e => e.t === 'hit').length;
      u.uFlex.value.copy(phys.flex);
      if (jingle && evs.length) {
        const list = [];
        for (const e of evs) {
          const s = eventSound(e, an); if (e.t === 'hit') { s.pri = 1; s.amp = Math.max(s.amp, 0.45); } if (s.amp < 0.02) continue;
          phys.pieceLocal(e.i, _w).applyMatrix4(obj.matrixWorld);
          if (camera) { _w.project(camera); s.pan = (mirrored ? -_w.x : _w.x) * 0.7; } else s.pan = 0;
          list.push(s);
        }
        jingle.play(list);
      }
      return evs.length;
    },
    dispose() { qtex.dispose(); ttex.dispose(); jingle?.dispose(); },
  };
}

// ---------------------------------------------------------------- 머리 가림(iPad에서 금관 안쪽 머리)
/** 금관 좌표(관테 바닥 원점)의 투명 머리: 관테 높이에서는 관테 안쪽 타원에 꼭 맞고, 위로는 정수리처럼 닫히고,
 *  아래로는 얼굴·턱 쪽으로 좁아진다(귀 옆 드리개는 정면에서 보이고 고개를 돌리면 머리 뒤로 숨는다) */
function makeHeadGeometry() {
  const BX = 0.092, BZ = 0.104; // 관테 바깥 반지름 0.0957 × 0.1077보다 조금 안
  const prof = [ // [y, rx, rz, 앞뒤 중심 z]
    [-0.135, 0.0, 0.0, -0.02], [-0.132, 0.03, 0.04, -0.02], [-0.115, 0.058, 0.075, -0.016], [-0.08, 0.072, 0.09, -0.01], [-0.04, 0.082, 0.098, -0.005],
    [0.0, BX, BZ, 0], [0.045, BX, BZ, 0], [0.062, BX * 0.95, BZ * 0.95, -0.002], [0.078, BX * 0.82, BZ * 0.83, -0.004],
    [0.09, BX * 0.62, BZ * 0.64, -0.006], [0.098, BX * 0.36, BZ * 0.38, -0.008], [0.101, 0.0, 0.0, -0.008],
  ];
  const N = 48, pos = [], idx = [];
  for (const [y, rx, rz, cz] of prof) for (let k = 0; k < N; k++) { const a = k / N * Math.PI * 2; pos.push(Math.sin(a) * rx, y, cz + Math.cos(a) * rz); }
  for (let r = 0; r < prof.length - 1; r++) for (let k = 0; k < N; k++) { const a = r * N + k, b = r * N + (k + 1) % N, c = a + N, d = b + N; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- 받침
function makeStand() {
  const g = new THREE.Group(); g.name = 'stand';
  const mat = new THREE.MeshStandardMaterial({ color: 0x0e0b09, roughness: 0.62, metalness: 0.05 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.012, 56), mat); base.position.y = 0.006;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.05, STAND_H - 0.012, 40), mat); col.position.y = 0.012 + (STAND_H - 0.012) / 2;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), mat); cap.scale.set(0.084, 0.072, 0.095); cap.position.y = STAND_H - 0.006;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.06, 0.03, 48, 1, true), mat); neck.scale.z = 0.095 / 0.084; neck.position.y = STAND_H - 0.021;
  for (const m of [base, col, cap, neck]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}

const CAPTION = `<div style="font-size:12px;letter-spacing:.04em;color:#ebe3d3">쓰지 마시오</div>
<div style="margin-top:6px">천마총 금관 · 국보 · 1973년 경주 천마총 출토</div>
<div style="margin-top:8px;color:#e6d3bb">높이 32.5cm. 앞의 出자 모양 세움장식 셋과 뒤의 사슴뿔 모양 장식 둘에 곡옥 58개와 얇은 금 달개가 매달려 있어, 작은 움직임에도 흔들리고 반짝입니다.</div>
<div style="margin-top:8px;color:#e6d3bb">이 금관을 살아 있는 사람이 머리에 썼는지, 장례 때 죽은 이의 얼굴을 덮었는지는 아직 학계의 논쟁거리입니다. 방금 당신이 쓴 것처럼, 누군가 정말 이것을 썼을까요?</div>`;

export default {
  id: 'crown',
  title: '천마총 금관',
  subtitle: '국보 · 신라 6세기 · 국립경주박물관',
  rule: '쓰지 마시오',
  sound: true, // 모니터에서 소리가 난다 → 시스템 소리가 꺼져 있으면 안내
  hint: { stage: 'iPad 앞에서 금관을 써 보세요', lens: '화면에 얼굴을 비추어 보세요' },
  credit: '국가유산청 3D 모델(Sketchfab, CC BY 4.0) · 흔들림은 움직임에 따른 가상 연출',
  height: STAND_H + CROWN_H,

  async preview(ctx) {
    const sc = await loadCrown();
    const g = new THREE.Group();
    const crown = sc.clone(true); crown.position.y = STAND_H;
    const env = ctx?.renderer ? makeEnv(ctx.renderer) : null, mats = new Map();
    crown.traverse(o => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
      if (env) { if (!mats.has(o.material)) { const m = o.material.clone(); m.envMap = env.texture; m.envMapIntensity = 1.25; mats.set(o.material, m); } o.material = mats.get(o.material); } });
    g.add(makeStand(), crown);
    const holder = new THREE.Group(); holder.add(g); g.scale.setScalar(0.8 / (STAND_H + CROWN_H));
    return holder;
  },

  async mount(ctx) {
    const sc = await loadCrown();
    const lens = ctx.role === 'lens';
    const env = makeEnv(ctx.renderer);
    if (ctx.audio && ctx.audio.state !== 'running') ctx.audio.resume().catch(() => {});
    const rig = makeRig(sc.userData.an, ctx, lens ? 0.4 : 0.55), u = rig.u;
    const mats = new Map();
    const crown = sc.clone(true);
    crown.traverse(o => {
      if (!o.isMesh) return;
      if (!mats.has(o.material)) mats.set(o.material, swayMaterial(o.material, u, env.texture));
      o.material = mats.get(o.material); o.castShadow = !lens; o.receiveShadow = !lens; o.frustumCulled = false;
    });

    // 받침 위 자리(모니터 · 얼굴이 없을 때의 iPad): pivot은 머리 중심쯤, crownSeat는 관테 바닥
    const stand = makeStand();
    const pivot = new THREE.Group(); pivot.position.y = STAND_H - HEAD_C;
    const seat = new THREE.Group(); seat.position.y = HEAD_C; pivot.add(seat);
    seat.add(crown);
    ctx.root.add(stand, pivot);

    // ---------------- 모니터(stage): iPad의 머리 움직임을 받아 기울고 흔들린다
    if (!lens) {
      const target = new THREE.Quaternion(); let lift = 0, liftT = 0, lastHead = -1e9, worn = false, grabT = -1e9;
      const setWorn = (on) => { if (worn === on) return; worn = on; ctx.ui.hint(on ? '지금 누군가 iPad 앞에서 금관을 쓰고 있습니다' : this.hint.stage); };
      return {
        update(dt, t) {
          const now = performance.now();
          if (now - lastHead > 1500) { target.identity(); setWorn(false); }
          liftT = worn ? 0.02 : 0; lift += (liftT - lift) * (1 - Math.exp(-dt * 4));
          pivot.position.y = STAND_H - HEAD_C + lift;
          pivot.quaternion.slerp(target, 1 - Math.exp(-dt * 9));
          if (rig.phys.grabbed && now - grabT > 1500) rig.phys.release(); // iPad 연결이 끊기면 놓는다
          rig.step(dt, crown, ctx.camera, false);
        },
        apply(ev) {
          if (ev.type === 'head' && Array.isArray(ev.q)) {
            const q = new THREE.Quaternion().fromArray(ev.q).normalize();
            const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
            if (ang > 0.65) target.copy(new THREE.Quaternion().slerp(q, 0.65 / ang)); else target.copy(q); // 받침 위에서 너무 넘어가지 않게
            lastHead = performance.now(); if (ev.worn) setWorn(true);
          }
          if (ev.type === 'wear') { setWorn(!!ev.on); if (!ev.on) lastHead = -1e9; }
          if (ev.type === 'kick') rig.phys.kick(ev.x || 0.5);
          if (ev.type === 'poke' && Array.isArray(ev.p) && Array.isArray(ev.v)) rig.phys.poke(new V3().fromArray(ev.p), new V3().fromArray(ev.v), ev.r || 0.03);
          if (ev.type === 'grab' && Array.isArray(ev.p)) { // iPad에서 드리개를 집고 있다
            const p = new V3().fromArray(ev.p), G = rig.phys.grabbed, now = performance.now();
            if (!G || G.ci !== ev.ci || G.k !== ev.k) rig.phys.grab(ev.ci, ev.k, p); else rig.phys.moveGrab(p, (now - grabT) / 1000);
            grabT = now;
          }
          if (ev.type === 'release') rig.phys.release();
        },
        input() {},
        dispose() { ctx.root.remove(stand, pivot); rig.dispose(); for (const m of mats.values()) m.dispose(); env.dispose(); stand.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); },
      };
    }

    // ---------------- iPad(lens)
    const cam = ctx.camera, native = ctx.native || {};
    const body = document.body;
    const faceAnchor = new THREE.Group(); faceAnchor.matrixAutoUpdate = false; ctx.root.add(faceAnchor);
    const fitGroup = new THREE.Group(); faceAnchor.add(fitGroup);
    // 머리 가림: 금관에 붙은 투명 머리(깊이만 씀). 고개를 돌려도 머리 뒤로 간 관테·장식은 가려지고 그 자리엔 카메라 속 실제 머리가 보인다
    const headMat = SHOW_HEAD ? new THREE.MeshStandardMaterial({ color: 0xc89a7a, roughness: 0.8, transparent: true, opacity: 0.55, side: THREE.DoubleSide }) : new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    const head = new THREE.Mesh(makeHeadGeometry(), headMat);
    head.renderOrder = -1; head.userData.noFrame = true; head.visible = false; head.frustumCulled = false;
    crown.add(head);
    // 손 위치 표시(손가락 끝 금빛 점): 손이 잡혔다는 걸 관객이 알 수 있게
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.6, depthTest: false });
    const dotGeo = new THREE.SphereGeometry(0.0055, 12, 8);
    const dots = Array.from({ length: 8 }, () => { const m = new THREE.Mesh(dotGeo, dotMat); m.visible = false; m.renderOrder = 10; m.userData.noFrame = true; ctx.root.add(m); return m; });
    const sun = new THREE.DirectionalLight(0xfff1dc, 0); ctx.root.add(sun, sun.target);
    const amb = new THREE.AmbientLight(0xffe6cc, 0); ctx.root.add(amb);

    let mode = 'fallback', faceAsked = 0, faceAskedAt = -1e9, faceSince = -1, faceLostAt = -1e9, putOn = 0, wornTime = 0, captionShown = false;
    let saved = null, flipVotes = 0, flipped = false, lastHeadSend = 0, wornSent = false, firstUpdate = true;
    const bodyCls = { nocam: body.classList.contains('nocam'), nonative: body.classList.contains('nonative') };
    const M = new THREE.Matrix4(), C = new THREE.Matrix4(), F = new THREE.Matrix4(), Ci = new THREE.Matrix4();
    const fitMat = new THREE.Matrix4().compose(new V3(0, FIT.y, FIT.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(FIT.tilt, 0, 0)), new V3(FIT.s, FIT.s, FIT.s));
    const hoverMat = new THREE.Matrix4().makeTranslation(0, 0.05, -0.62);
    const post = (msg) => { try { (ctx.post || ((m) => window.webkit?.messageHandlers?.lens?.postMessage(m)))(msg); } catch {} };

    const askFace = () => { faceAsked++; faceAskedAt = performance.now(); post({ action: 'face', on: true }); };
    if (native.ready || FAKE) askFace();

    function enterFace() {
      if (mode === 'face') return;
      mode = 'face';
      saved = saved || { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
      cam.matrixAutoUpdate = false;
      body.classList.remove('nocam', 'nonative'); body.classList.add('facecam');
      stand.visible = false; head.visible = true;
      seat.remove(crown); fitGroup.add(crown); rig.phys.reset();
      ctx.ui.hint('화면에 얼굴을 비추어 보세요');
    }
    function leaveFace(reason) {
      if (mode !== 'face') return;
      mode = 'fallback';
      cam.matrixAutoUpdate = true;
      if (saved) { cam.position.copy(saved.p); cam.quaternion.copy(saved.q); cam.fov = saved.fov; }
      cam.updateProjectionMatrix();
      body.classList.remove('facecam'); if (bodyCls.nocam) body.classList.add('nocam');
      ctx.renderer.domElement.style.transform = ''; flipped = false;
      stand.visible = true; head.visible = false; sun.intensity = 0; amb.intensity = 0;
      fitGroup.remove(crown); seat.add(crown); rig.phys.reset();
      if (wornSent) { ctx.send({ type: 'wear', on: false, _local: true }); wornSent = false; }
      ctx.ui.hint(reason || '얼굴을 비추면 금관을 써 볼 수 있습니다 · 지금은 손가락으로 돌려 보세요');
    }

    // 맥 시험용 가짜 얼굴: 카메라는 원점에서 -z를 보고, 얼굴은 0.45m 앞. 화면은 거울처럼 뒤집힌 것으로 흉내(c 좌표)
    let mx = 0.5, my = 0.45;
    const onMove = (e) => { mx = e.clientX / innerWidth; my = e.clientY / innerHeight; };
    if (FAKE) addEventListener('pointermove', onMove);
    function fakeFace(t) {
      const pc = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.01, 20); pc.updateProjectionMatrix();
      const yaw = (0.5 - mx) * 1.1 + Math.sin(t * 0.7) * 0.05, pitch = (my - 0.45) * 0.7, roll = Math.sin(t * 0.5) * 0.06;
      const f = new THREE.Matrix4().compose(new V3((mx - 0.5) * -0.16, -0.03 - (my - 0.45) * 0.06, -0.46), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')), new V3(1, 1, 1));
      const o = new V3().setFromMatrixPosition(f).project(pc);
      const sx = (o.x * 0.5 + 0.5) * innerWidth, sy = (0.5 - o.y * 0.5) * innerHeight;
      native.face = { P: pc.projectionMatrix.elements.slice(), C: new THREE.Matrix4().elements.slice(), F: f.elements.slice(), c: params.get('fakemirror') === '0' ? [sx, sy] : [innerWidth - sx, sy], w: innerWidth, h: innerHeight, li: 900, ld: [-0.3, -0.8, -0.5] };
      if (params.get('fakepinch') === '1') { // 오른쪽 드리개 가운데를 집어 들어 올렸다가 놓기(4초마다)
        const ph = t % 4, gap = ph > 0.6 && ph < 2.2 ? 0.01 : 0.07, up = ph < 0.6 ? 0 : ph < 2.2 ? Math.min(1, (ph - 0.6) / 1.2) : 1;
        const c = new V3(0.1, -0.035 + up * 0.08, 0.02 + up * 0.04).applyMatrix4(f), o = new V3(gap, 0, 0).applyMatrix4(new THREE.Matrix4().extractRotation(f));
        native.face.hands = [[c.x + o.x / 2, c.y + o.y / 2, c.z + o.z / 2, 0.9, c.x, c.y + 0.01, c.z, 0.5, c.x - o.x / 2, c.y - o.y / 2, c.z - o.z / 2, 0.9, c.x, c.y - 0.04, c.z, 0.9, 0, 0, 0, 0]];
        native.face.hands[0].fakeT = Math.floor(t * 20); // 검출 간격 흉내(20Hz마다 값이 바뀜)
        if (Math.floor(t * 20) === fakeFace._q) native.face.hands = fakeFace._h; else { fakeFace._q = Math.floor(t * 20); fakeFace._h = native.face.hands; }
      }
      if (params.get('fakehand') === '1') { // 얼굴 앞에서 손이 좌우로 휘저으며 귀 옆 드리개를 지나간다(검출은 초당 20번처럼 끊어서)
        const tq = Math.floor(t * 20) / 20, hx = 0.17 * Math.sin(tq * 2.2), w = new V3(hx, -0.02, 0.02).applyMatrix4(f);
        native.face.hands = [[w.x, w.y, w.z, 0.9, w.x, w.y - 0.01, w.z, 0.9, w.x + 0.02, w.y - 0.02, w.z, 0.8, w.x, w.y - 0.05, w.z, 0.9, 0, 0, 0, 0]];
      }
      native.faceAt = performance.now();
    }

    // ---- 화면 위에서 맞았는지 판정: 손·손가락(또는 터치)이 화면에서 지나간 선분 근처에 보이는 조각·사슬 마디를 친다
    //      (손의 깊이는 얼굴 평면으로 가정한 추정이라 3D로 재면 빗나간다. 화면에서 겹쳐 보이면 맞은 것으로 본다)
    const invW = new THREE.Matrix4(), hp = new V3(), hv = new V3(), sw = new V3(), sl = new V3(), camPos = new V3();
    function pickAlong(ax, ay, bx, by, rM) {
      crown.updateWorldMatrix(true, false); cam.updateMatrixWorld(); camPos.setFromMatrixPosition(cam.matrixWorld);
      const focal = cam.projectionMatrix.elements[5] * innerHeight / 2, phys = rig.phys;
      const sx = bx - ax, sy = by - ay, sl2 = sx * sx + sy * sy || 1e-6;
      const test = (local) => {
        sw.copy(local).applyMatrix4(crown.matrixWorld); const depth = sw.distanceTo(camPos); sw.project(cam);
        if (sw.z > 1) return 0;
        const px = (sw.x * 0.5 + 0.5) * innerWidth, py = (0.5 - sw.y * 0.5) * innerHeight;
        const u = Math.max(0, Math.min(1, ((px - ax) * sx + (py - ay) * sy) / sl2));
        const d = Math.hypot(ax + sx * u - px, ay + sy * u - py), rpx = Math.max(14, rM * focal / Math.max(0.1, depth));
        return d < rpx ? 1 - d / rpx : 0;
      };
      const items = [], nodes = [];
      for (let a = 0; a < phys.active.length; a++) { const i = phys.active[a]; const w = test(phys.pieceLocal(i, sl)); if (w > 0) items.push([i, w]); }
      phys.ch.forEach((C, ci) => { if (C) for (let k = 1; k <= C.M; k++) { const w = test(C.x[k]); if (w > 0) nodes.push([ci, k, w]); } });
      return { items, nodes };
    }
    const toScreen = (world) => { sw.copy(world).project(cam); return [(sw.x * 0.5 + 0.5) * innerWidth, (0.5 - sw.y * 0.5) * innerHeight]; };
    let lastPokeSend = 0, pokes = 0;
    function hitWith(pick, vLocal) {
      const n = rig.phys.pokeList(pick.items, pick.nodes, vLocal);
      if (!n) return 0;
      pokes++; window.__crownDbg && (window.__crownDbg.pokes = pokes);
      const now = performance.now();
      if (now - lastPokeSend > 80 && pick.items.length) { // 모니터에도: 가장 세게 맞은 조각 자리에서 같은 속도로
        lastPokeSend = now; const best = pick.items.reduce((m, x) => x[1] > m[1] ? x : m); const pl = rig.phys.pieceLocal(best[0], new V3());
        ctx.send({ type: 'poke', p: pl.toArray().map(x => +x.toFixed(4)), v: vLocal.toArray().map(x => +x.toFixed(3)), r: 0.03, _local: true });
      }
      return n;
    }

    // ---- 드리개 집기: 화면에서 가장 가까운 사슬 마디를 잡고, 손(또는 손가락 터치)을 따라 그 마디 깊이의 평면 위로 움직인다
    const grabRay = new THREE.Raycaster(), grabPlane = new THREE.Plane(), fwdV = new V3();
    function unprojectAt(sx, sy, wp) {
      cam.updateMatrixWorld();
      grabRay.setFromCamera(new THREE.Vector2(sx / innerWidth * 2 - 1, -(sy / innerHeight * 2 - 1)), cam);
      fwdV.set(0, 0, -1).transformDirection(cam.matrixWorld); grabPlane.setFromNormalAndCoplanarPoint(fwdV, wp);
      const out = new V3(); return grabRay.ray.intersectPlane(grabPlane, out) ? out : null;
    }
    let grab = null, lastGrabSend = 0, grabHinted = false;
    function nearestNode(sx, sy, maxPx) {
      crown.updateWorldMatrix(true, false); let best = null;
      for (const [ci, k, xl] of rig.phys.chainNodes()) {
        const w = xl.clone().applyMatrix4(crown.matrixWorld), [px, py] = toScreen(w.clone()), d = Math.hypot(px - sx, py - sy);
        if (d < maxPx && (!best || d < best.d)) best = { ci, k, d, w };
      }
      return best;
    }
    function sendGrab(force) { const now = performance.now(); if (!force && now - lastGrabSend < 66) return; lastGrabSend = now; const G = rig.phys.grabbed; if (G) ctx.send({ type: 'grab', ci: G.ci, k: G.k, p: G.p.toArray().map(x => +x.toFixed(4)), _local: true }); }
    function startGrab(by, hi, sx, sy, maxPx) {
      const n = nearestNode(sx, sy, maxPx); if (!n) return false;
      const wp = unprojectAt(sx, sy, n.w) || n.w; crown.updateWorldMatrix(true, false); invW.copy(crown.matrixWorld).invert();
      if (!rig.phys.grab(n.ci, n.k, wp.clone().applyMatrix4(invW))) return false;
      grab = { by, hi, depthPt: n.w.clone(), t: performance.now() }; sendGrab(true);
      if (!grabHinted) { grabHinted = true; ctx.ui.hint('드리개를 집었습니다 · 들어 올렸다가 놓아 보세요'); }
      window.__crownDbg && (window.__crownDbg.grabs = (window.__crownDbg.grabs || 0) + 1);
      return true;
    }
    function moveGrabTo(sx, sy) {
      if (!grab) return; const now = performance.now(), wp = unprojectAt(sx, sy, grab.depthPt); if (!wp) return;
      crown.updateWorldMatrix(true, false); invW.copy(crown.matrixWorld).invert();
      rig.phys.moveGrab(wp.applyMatrix4(invW), (now - grab.t) / 1000); grab.t = now; sendGrab(false);
    }
    function endGrab() { if (!grab) return; rig.phys.release(); ctx.send({ type: 'release', _local: true }); grab = null; }
    window.__crownNode = (ci, k) => { const C = rig.phys.ch[ci]; if (!C) return null; crown.updateWorldMatrix(true, false); const [x, y] = toScreen(C.x[k].clone().applyMatrix4(crown.matrixWorld)); return [flipped ? innerWidth - x : x, y]; }; // 시험용
    const pinch = new Map(); // 손마다 집고 있는지(엄지·검지 끝이 3cm 안이면 집기, 5.5cm보다 벌어지면 놓기)

    // ---- 손 추적: 네이티브가 보낸 손가락 끝·손바닥(월드 3D, 얼굴 깊이 평면 위). 화면에서 지나간 길 근처를 그 속도로 친다
    const handPrev = new Map();
    let handSig = '', handSeenAt = -1e9, handHinted = false;
    function handsUpdate(hands, now) {
      let nd = 0;
      const sig = JSON.stringify(hands).slice(0, 120); const fresh = sig !== handSig; handSig = sig;
      crown.updateWorldMatrix(true, false); invW.copy(crown.matrixWorld).invert();
      hands.forEach((h, hi) => {
        const tip = [];
        for (let j = 0; j < 4; j++) { // 검지끝·중지끝·엄지끝·손바닥
          const c = h[4 * j + 3], key = hi * 10 + j;
          if (!(c > 0.3)) { handPrev.delete(key); continue; }
          hp.set(h[4 * j], h[4 * j + 1], h[4 * j + 2]); tip[j] = hp.clone();
          if (nd < dots.length) { dots[nd].position.copy(hp); dots[nd].visible = true; dots[nd].scale.setScalar(pinch.get(hi)?.on && (j === 0 || j === 2) ? 1.9 : 1); nd++; }
          if (!fresh) continue; // 같은 검출 결과가 여러 프레임 반복된다(손 추적은 초당 약 20번)
          const pl = hp.clone().applyMatrix4(invW), scr = toScreen(hp), pr = handPrev.get(key);
          if (pr && now - pr.t < 250) {
            const dtt = Math.max(0.02, (now - pr.t) / 1000); hv.copy(pl).sub(pr.p).divideScalar(dtt);
            if (hv.length() > 0.08 && !(grab && grab.by === 'hand' && grab.hi === hi)) hitWith(pickAlong(pr.s[0], pr.s[1], scr[0], scr[1], j === 3 ? 0.055 : 0.035), hv.multiplyScalar(1.3).clampLength(0, 2.5));
          }
          handPrev.set(key, { p: pl, s: scr, t: now });
        }
        // 집기: 엄지·검지 끝이 모이면 가장 가까운 드리개 마디를 잡고, 벌리면 놓는다
        if (fresh && tip[0] && tip[2]) {
          const d = tip[0].distanceTo(tip[2]), st = pinch.get(hi) || { on: false };
          const on = st.on ? d < 0.055 : d < 0.03; pinch.set(hi, { on });
          const mid = tip[0].clone().add(tip[2]).multiplyScalar(0.5), [mx2, my2] = toScreen(mid.clone());
          const depth = mid.distanceTo(camPos.setFromMatrixPosition(cam.matrixWorld)), focal = cam.projectionMatrix.elements[5] * innerHeight / 2;
          if (on && !st.on && !grab) startGrab('hand', hi, mx2, my2, Math.max(40, 0.06 * focal / depth));
          else if (on && grab && grab.by === 'hand' && grab.hi === hi) moveGrabTo(mx2, my2);
          else if (!on && grab && grab.by === 'hand' && grab.hi === hi) endGrab();
        }
      });
      for (let k = nd; k < dots.length; k++) dots[k].visible = false;
      if (nd) { handSeenAt = now; if (!handHinted) { handHinted = true; ctx.ui.hint('손으로 귀 옆 드리개나 달개를 쳐 보세요'); } }
    }

    // ---- 터치: 화면을 손가락으로 톡 치거나 쓸면 그 자리에 보이는 조각을 친다(손 추적이 안 잡힐 때의 대신)
    let touchPrev = null;
    function touchPoke(type, p) {
      const x = (flipped ? 1 - p.x : p.x) * innerWidth, y = p.y * innerHeight, now = performance.now();
      crown.updateWorldMatrix(true, false); invW.copy(crown.matrixWorld).invert(); cam.updateMatrixWorld();
      if (type === 'down' && startGrab('touch', -1, x, y, 45)) { touchPrev = { x, y, t: now }; return; } // 드리개 근처를 누르면 집기
      if (grab && grab.by === 'touch') { if (type === 'move') moveGrabTo(x, y); if (type === 'up') endGrab(); touchPrev = type === 'up' ? null : { x, y, t: now }; return; }
      if (type === 'down') {
        const fwd = new V3(0, 0, -1).transformDirection(cam.matrixWorld).transformDirection(invW).multiplyScalar(0.8); // 화면 안쪽으로 톡
        hitWith(pickAlong(x, y, x, y, 0.022), fwd);
      } else if (type === 'move' && touchPrev) {
        const dtt = Math.max(0.016, (now - touchPrev.t) / 1000), dx = x - touchPrev.x, dy = y - touchPrev.y;
        crown.getWorldPosition(sw); const depth = sw.distanceTo(camPos.setFromMatrixPosition(cam.matrixWorld)), focal = cam.projectionMatrix.elements[5] * innerHeight / 2;
        const right = new V3(1, 0, 0).transformDirection(cam.matrixWorld), up = new V3(0, 1, 0).transformDirection(cam.matrixWorld);
        const vW = right.multiplyScalar(dx).addScaledVector(up, -dy).multiplyScalar(depth / focal / dtt); // 화면에서 쓴 만큼의 실제 속도
        const vL = vW.transformDirection(invW); // 방향만(크기는 아래 speed)
        const speed = Math.hypot(dx, dy) * depth / focal / dtt;
        if (speed > 0.1) hitWith(pickAlong(touchPrev.x, touchPrev.y, x, y, 0.02), vL.multiplyScalar(Math.min(2.5, speed)));
      }
      touchPrev = type === 'up' ? null : { x, y, t: now };
    }

    // 손가락으로 돌리기(얼굴이 없을 때)
    let yawT = 0, pitchT = 0;
    return {
      update(dt, t) {
        const now = performance.now();
        if (firstUpdate) { firstUpdate = false; saved = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov }; if (!native.ready && !FAKE) ctx.ui.hint('iPad 렌즈 앱에서 얼굴을 비추면 금관을 써 볼 수 있습니다'); }
        if (!faceAsked && native.ready) askFace();
        if (FAKE) fakeFace(t);
        const d = native.face, fresh = d && now - (native.faceAt || 0) < 400;
        // 얼굴 추적 응답이 없으면(옛 앱·미지원 기기) 몇 번 다시 묻고 손가락 모드로
        if (mode === 'fallback' && faceAsked && !fresh && !native.faceUnsupported && now - faceAskedAt > 2500 && faceAsked < 4) askFace();
        if (native.faceUnsupported && mode === 'face') leaveFace('이 iPad는 얼굴 추적을 지원하지 않습니다 · 손가락으로 돌려 보세요');
        if (fresh && !native.faceUnsupported) enterFace();
        else if (mode === 'face' && now - (native.faceAt || 0) > 2500) leaveFace();

        if (mode === 'face' && fresh) {
          cam.projectionMatrix.fromArray(d.P); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
          C.fromArray(d.C); cam.matrix.copy(C); cam.matrixWorld.copy(C); cam.matrixWorldInverse.copy(C).invert();
          // 빛: ARKit 추정(주광 방향·세기)을 따른다
          const li = Number.isFinite(d.li) ? d.li : 1000;
          amb.intensity = 0.35 * li / 1000; sun.intensity = 2.2 * li / 1000;
          if (Array.isArray(d.ld)) { const ld = new V3().fromArray(d.ld).normalize(); sun.target.position.setFromMatrixPosition(C).add(new V3(0, 0, -0.5).applyMatrix4(new THREE.Matrix4().extractRotation(C))); sun.position.copy(sun.target.position).addScaledVector(ld, -1); }
          else { sun.position.setFromMatrixPosition(C).add(new V3(0.3, 0.6, 0.2)); sun.target.position.setFromMatrixPosition(C).add(new V3(0, 0, -0.5)); }
          if (d.F) {
            F.fromArray(d.F);
            if (faceSince < 0) { faceSince = now; putOn = 0; ctx.ui.hint('고개를 천천히 돌려 보세요 · 달개가 흔들립니다'); }
            faceLostAt = -1e9;
            putOn = Math.min(1, putOn + dt / 0.9);
            const e = 1 - Math.pow(1 - putOn, 3);
            const drop = new THREE.Matrix4().makeTranslation(0, (1 - e) * 0.16, 0);
            M.multiplyMatrices(F, drop).multiply(fitMat); faceAnchor.matrix.copy(M);
            head.visible = true;
            // 화면이 거울처럼 뒤집혀 보이는지: 네이티브가 실제 화면 좌표(c)를 알려 준다 → 캔버스를 똑같이 뒤집는다
            if (Array.isArray(d.c)) {
              const o = new V3().setFromMatrixPosition(F).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
              const sx = (o.x * 0.5 + 0.5) * innerWidth, dx = Math.abs(sx - d.c[0]), dm = Math.abs((innerWidth - sx) - d.c[0]);
              if (Math.abs(dx - dm) > 12) { flipVotes = Math.max(-12, Math.min(12, flipVotes + (dm < dx ? 1 : -1))); }
              const want = flipVotes > 4 ? true : flipVotes < -4 ? false : flipped;
              if (want !== flipped) { flipped = want; ctx.renderer.domElement.style.transform = flipped ? 'scaleX(-1)' : ''; }
            }
            if (Array.isArray(d.hands) && d.hands.length) handsUpdate(d.hands, now); else for (const m of dots) m.visible = false;
            if (grab && grab.by === 'hand' && now - handSeenAt > 400) endGrab(); // 손이 사라지면 놓는다
            if (wornTime > 5 && wornTime - dt <= 5 && now - handSeenAt > 3000) ctx.ui.hint('손으로 귀 옆 드리개를 쳐 보거나, 화면을 손가락으로 튕겨 보세요');
            wornTime += dt;
            if (!captionShown && wornTime > 9) { captionShown = true; ctx.ui.caption(CAPTION); setTimeout(() => { try { ctx.ui.caption(''); } catch {} }, 22000); }
            // 모니터로 머리 방향(카메라 기준, 화면이 뒤집혔으면 거울로) 15Hz
            if (now - lastHeadSend > 66) {
              lastHeadSend = now;
              Ci.copy(C).invert(); const rel = new THREE.Matrix4().multiplyMatrices(Ci, F);
              const q = new THREE.Quaternion().setFromRotationMatrix(rel);
              if (flipped) { q.y = -q.y; q.z = -q.z; }
              ctx.send({ type: 'head', q: q.toArray().map(v => +v.toFixed(4)), worn: true, _local: true });
              if (!wornSent) { wornSent = true; ctx.send({ type: 'wear', on: true, _local: true }); }
            }
          } else {
            // 카메라는 있는데 얼굴이 없다: 금관은 화면 위쪽에 떠서 기다린다
            if (faceSince >= 0 && faceLostAt < 0) faceLostAt = now;
            if (faceSince >= 0 && now - faceLostAt > 900) { faceSince = -1; putOn = 0; ctx.ui.hint('화면에 얼굴을 비추어 보세요'); if (wornSent) { ctx.send({ type: 'wear', on: false, _local: true }); wornSent = false; } }
            if (faceSince < 0) { faceAnchor.matrix.multiplyMatrices(C, hoverMat); head.visible = false; for (const m of dots) m.visible = false; }
          }
        } else if (mode === 'fallback') {
          // 손가락 + iPad 기울기로 받침 위 금관을 돌린다
          const m = native.motion; let tiltX = 0, tiltZ = 0;
          if (m && Number.isFinite(m.gx)) { tiltZ = Math.max(-0.4, Math.min(0.4, m.gx * 0.6)); tiltX = Math.max(-0.3, Math.min(0.3, (m.gz || 0) * 0.5)); }
          const qT = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitchT + tiltX, yawT, tiltZ, 'YXZ'));
          pivot.quaternion.slerp(qT, 1 - Math.exp(-dt * 8));
          if (now - lastHeadSend > 80 && (Math.abs(yawT) + Math.abs(pitchT) + Math.abs(tiltX) + Math.abs(tiltZ) > 0.01)) { lastHeadSend = now; ctx.send({ type: 'head', q: pivot.quaternion.toArray().map(v => +v.toFixed(4)), _local: true }); }
          yawT *= Math.exp(-dt * 0.6); pitchT *= Math.exp(-dt * 1.2);
        }
        rig.step(dt, crown, cam, flipped);
      },
      apply() {},
      input(type, p) {
        if (p.points && p.points.length > 1) return;
        if (mode === 'face') { touchPoke(type, p); return; }
        // 받침 위(얼굴 없음): 톡 치면 그 자리를 치고, 끌면 돌린다
        if (type === 'down' || type === 'up' || (grab && grab.by === 'touch')) { touchPoke(type, p); if (grab || type !== 'move') return; }
        if (type === 'move') { yawT += p.dx * 4.0; pitchT = Math.max(-0.5, Math.min(0.5, pitchT + p.dy * 2.0)); }
      },
      dispose() {
        endGrab();
        post({ action: 'face', on: false });
        if (wornSent) ctx.send({ type: 'wear', on: false, _local: true });
        if (FAKE) removeEventListener('pointermove', onMove);
        leaveFace(); cam.matrixAutoUpdate = true; cam.updateProjectionMatrix();
        body.classList.remove('facecam'); if (bodyCls.nocam) body.classList.add('nocam'); if (bodyCls.nonative) body.classList.add('nonative');
        ctx.renderer.domElement.style.transform = '';
        ctx.ui.caption('');
        ctx.root.remove(stand, pivot, faceAnchor, sun, sun.target, amb, ...dots); crown.remove(head);
        rig.dispose(); for (const m of mats.values()) m.dispose(); env.dispose(); headMat.dispose(); head.geometry.dispose(); dotGeo.dispose(); dotMat.dispose();
        stand.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      },
    };
  },
};
