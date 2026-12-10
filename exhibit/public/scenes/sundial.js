// 앙부일구(국립중앙박물관 3D 데이터 「동제 일시계」, 파일 jub000694 — 소장품번호는 공개 자료에서 확인 안 됨) — 「해를 옮기지 마시오」
// iPad(렌즈): 금빛 시각선·진주빛 절기선에 이름표를 달고, "이 절기·이 시각에 그림자 끝을 맞춰 보세요" 문제를 낸다.
//   손가락으로 끌거나 iPad를 기울이면 해의 자리가 바뀌어 영침 그림자 끝이 실제 스캔 곡면 위를 지나간다.
//   맞히면(허용 범위 안에서 0.8초 머물면) 그 절기의 뜻·양력 날짜·절기선 위치를 설명하고 다음 문제를 권한다.
// 모니터(stage): 글자 없이 'sun' 이벤트로 같은 그림자를 따라가고, 'match' 때 햇빛이 잠깐 따뜻해진다.
// 천문·보정·곡면 투사는 DoNotTouch/Resources/HeritageLab/sundial-exhibit 에서 복사한 scenes/sundial/*.
import * as THREE from 'three';
import { texture, fitHeight, assetURL } from '../shared/loaders.js';
import { buildDialScan } from './sundial/scan.js';
import { dialSun, hourCurveDirections, seasonCurveDirections, SEASON_LINES, OBLIQUITY } from './sundial/astronomy.js';
import { calibration } from './sundial/calibration.js';
import { ribbon, label } from './sundial/overlay.js';
import { TERMS, lineNames, lineSentence } from './sundial/terms.js';
import { createTilt } from './sundial/tilt.js';

const RAD = Math.PI / 180;
const HOURS = Array.from({ length: 13 }, (_, i) => 6 + i); // 06–18 정시 (지방 태양시)
const HALVES = Array.from({ length: 12 }, (_, i) => 6.5 + i);
const SWEEP = 0.35;                                    // 시각선 한 줄을 흰 빛이 훑는 시간(초)
const OFFSET = 1 / calibration.innerRadius;           // 실물 1 mm (보정 좌표 단위 = 내반경)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// 절기 눈금 u: 0=동지 … 6=춘분·추분 … 12=하지. 정수 u는 13개 절기선(SEASON_LINES[u])과 같고,
// 사잇값은 황경을 고르게 나눈 날이다(astronomy.js의 절기선 적위식과 같은 식). 이벤트의 season = u/12.
const declOfU = (u) => Math.asin(Math.sin(OBLIQUITY * RAD) * Math.sin((u - 6) * 15 * RAD)) / RAD;
// 문제와 판정
const Q_MIN_ALT = Math.sin(15 * RAD);   // 문제 시각은 해 높이 15° 이상(스치듯 낮은 해 제외)
const DAY_MIN_ALT = Math.sin(2 * RAD);  // 옮길 수 있는 범위: 해 높이 2° 이상(그림자 끝이 그릇 안에 남는다)
const TOL_MIN = 8;                      // 시각 허용: ±8분 (시각선을 따라)
const TOL_U = 0.35;                     // 날짜 허용: 절기선 간격의 ±0.35 (절기선을 가로질러)
const HOLD = 0.8;                       // 허용 범위 안에서 머물러야 하는 시간(초)
const AUTO_NEXT = 20;                   // 정답 설명 뒤 다음 문제로 저절로 넘어가기까지(초)
// 입력 이득
const DRAG_H = 10, DRAG_U = 13;         // 손가락: 화면 폭 전체 = 10시간, 화면 높이 전체 = 절기선 13칸
const TILT_H = 2.4, TILT_U = 3.2;       // 기울기: 최대(약 ±27°)일 때 초당 2.4시간 · 절기선 3.2칸
const SEND_MS = 60;                     // 모니터로 보내는 간격(약 16Hz)
const WARM = new THREE.Color(0xffd29a), WHITE = new THREE.Color(0xffffff);

/** 지방 태양시 → "오후 2시 30분" (step분 단위로 반올림) */
function fmtTime(hour, step = 1) {
  const m = Math.round(hour * 60 / step) * step, h = Math.floor(m / 60), mm = m % 60;
  return `${h < 12 ? '오전' : h === 12 ? '낮' : '오후'} ${h % 12 || 12}시${mm ? ' ' + mm + '분' : ''}`;
}
const hourName = (h) => `${h > 12 ? h - 12 : h}시`;

async function loadScan() {
  const [data, colorMap, normalMap] = await Promise.all([
    fetch(assetURL('sundial/sundial.json')).then(r => r.json()),
    texture('sundial/sundial_col.jpg'), texture('sundial/sundial_nor.jpg', { srgb: false }),
  ]);
  return buildDialScan(data, { colorMap, normalMap });
}

export default {
  id: 'sundial',
  title: '앙부일구 (동제 일시계)',
  subtitle: '국립중앙박물관 3D 데이터 「동제 일시계」 · 앙부일구 계열',
  rule: '플래시 비추지 마시오',
  hint: { stage: 'iPad로 비추어 보세요', lens: '손가락으로 끌거나 iPad를 천천히 기울여 그림자 끝을 옮겨 보세요' },
  credit: '국립중앙박물관 3D 스캔(공공누리 1유형) · 시각선·절기선은 영침 끝에서 쏜 빛이 실제 곡면과 만나는 점을 이은 보조 표시 · 시각은 서울 위도의 지방 태양시',
  height: 0.42,
  frame: 'own',

  async preview() {
    const scan = await loadScan();
    return fitHeight(scan.mesh, 0.42);
  },

  async mount(ctx) {
    const lens = ctx.role === 'lens';
    if (lens && ctx.renderer && !ctx.renderer.shadowMap.enabled) { ctx.renderer.shadowMap.enabled = true; ctx.renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
    const scan = await loadScan();
    const dial = new THREE.Group(); dial.add(scan.mesh);       // 보정 좌표계(+x 동, +y 위, +z 남, 내반경=1)
    const holder = fitHeight(dial, this.height);               // 선·표식도 dial에 넣어 같은 변환을 공유
    ctx.root.add(holder);
    const size = holder.userData.size;
    const center = new THREE.Vector3(0, size.y * 0.5, 0);
    // 그릇 안쪽(그림자·선)이 보이도록 카메라를 남쪽 위로 올려 내려다본다(퇴장 시 복원)
    const cam = ctx.camera, camPos = cam?.position.clone(), camQuat = cam?.quaternion.clone();
    let camAspect = 0;
    const fitCam = () => {
      camAspect = cam.aspect || 1;
      ctx.root.updateMatrixWorld(true);
      if (!lens) {
        // 모니터: 남쪽 위에서 비스듬히 내려다본다. 그릇 안이 더 잘 보이도록 올려본 각을 예전(약 33°)보다 12° 높인 45°로.
        // 바라보는 점과 거리는 예전과 같게 두어(약 2.1 m) 일시계가 화면 가운데에 같은 크기로 남는다
        const look = new THREE.Vector3(0, size.y * 0.5, -0.02), EL = 45 * RAD, D = 2.08;
        cam.position.copy(ctx.root.localToWorld(look.clone().add(new THREE.Vector3(0, Math.sin(EL) * D, Math.cos(EL) * D))));
        cam.lookAt(ctx.root.localToWorld(look)); return;
      }
      // 렌즈: 「그림자 한 점」처럼 거의 위에서(남쪽으로 조금 기울여) 그릇 안을 내려다본다. 세로 화면이면 폭에 맞춘다
      const vfov = THREE.MathUtils.degToRad(cam.fov || 50), hfov = 2 * Math.atan(Math.tan(vfov / 2) * camAspect);
      const half = Math.max(size.x, size.z) * 0.5 * 1.1;
      const d = Math.max(half / Math.tan(vfov / 2), half / Math.tan(hfov / 2));
      const look = new THREE.Vector3(0, size.y * 0.62, 0);
      const eye = look.clone().add(new THREE.Vector3(0, 0.95, 0.31).normalize().multiplyScalar(d));
      cam.up.set(0, 1, 0);
      cam.position.copy(ctx.root.localToWorld(eye)); cam.lookAt(ctx.root.localToWorld(look));
      cam.updateMatrixWorld(true);
    };
    if (cam) fitCam();

    // 해: 흰 평행광. 그림자 카메라는 일시계에 꼭 맞춘다
    const sun = new THREE.DirectionalLight(0xffffff, lens ? 3.2 : 3.0);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const R = Math.max(size.x, size.z) * 0.62;
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.05, far: 3 });
    sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004;
    sun.target.position.copy(center); ctx.root.add(sun, sun.target);

    // 해의 자리: hour(지방 태양시) + u(절기 눈금). cur는 tgt를 부드럽게 따라간다
    const cur = { hour: 10, u: 6 }, tgt = { hour: 10, u: 6 };
    const dir = new THREE.Vector3();
    let glowT = -1, glowEnv = 0;                                 // 'match' 때 햇빛이 잠깐 따뜻해지는 반응(양쪽)
    const placeSun = () => {
      dir.fromArray(dialSun(cur.hour, declOfU(cur.u)));
      const up = clamp(dir.y / 0.06, 0, 1);                    // 해가 지평선 아래면 빛을 끈다
      sun.intensity = (lens ? 3.2 : 3.0) * up * (1 + 0.55 * glowEnv);
      sun.color.copy(WHITE).lerp(WARM, 0.7 * glowEnv);
      sun.position.copy(center).addScaledVector(dir, 1.5);
    };
    placeSun();
    /** 그 날(u)에 해가 2° 넘게 떠 있는 시각 범위(06–18시 안) */
    const dayRange = (u) => {
      const d = declOfU(u);
      if (dialSun(12, d)[1] < DAY_MIN_ALT) return [12, 12];
      let lo = 0, hi = 12;
      for (let k = 0; k < 22; k++) { const mid = (lo + hi) / 2; if (dialSun(mid, d)[1] >= DAY_MIN_ALT) hi = mid; else lo = mid; }
      return [Math.max(6, hi), Math.min(18, 24 - hi)];        // 지방 태양시는 정오를 기준으로 대칭
    };
    const clampSun = (s) => { s.u = clamp(s.u, 0, 12); const [a, b] = dayRange(s.u); s.hour = clamp(s.hour, a, b); return s; };

    // 모니터 전용: 맞혔을 때 그림자 끝 둘레에 아주 옅은 금빛 윤기(글자·선 없음)
    let glint = null, glintOn = false;
    if (!lens) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,226,170,0.9)'); gr.addColorStop(0.35, 'rgba(255,200,120,0.35)'); gr.addColorStop(1, 'rgba(255,180,90,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      // 비스듬한 벽에 붙은 판이라 깊이 검사를 끄고, 대신 맞힌 순간 모니터 카메라에서 가려지는지(가까운 테두리 뒤) 따로 확인한다
      glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
      glint.scale.setScalar(0.26); glint.visible = false; glint.renderOrder = 3; glint.userData.noFrame = true; dial.add(glint);
    }

    // ---- 렌즈 전용: 숨은 층(금빛 시각선·시 이름표·진주빛 절기선·절기 이름표·그림자 끝) + 문제
    let tip = null, arc = null, flash = null, flashT = 0, hiLine = null, leaders = null, readout = null, lastRead = '';
    let sweepT = -1, started = false, lastSend = 0, sent = { hour: NaN, u: NaN }, dragging = false;
    let state = 'intro', question = null, holdT = 0, wonT = 0, lastHold = -1, labelsOn = false, sgnH = 1, sgnU = 1, solved = 0;
    const sweeps = [], seasonMeshes = [], labels = [], sLabels = [], tags = [], disposables = [], segsByLine = [];
    const scale = dial.getWorldScale(new THREE.Vector3()).x;   // 보정 단위(내반경=1) → m
    const tilt = createTilt();
    const debug = lens && /[?&]debug=1/.test(location.search);
    const onClick = (e) => { if (e.target?.closest?.('[data-sd-next]')) { e.preventDefault(); nextQuestion(); } };
    const onResize = () => tilt.calibrate();
    if (lens) {
      const ptip = scan.tip;
      for (const h of [...HOURS, ...HALVES]) {
        const segs = scan.trace(hourCurveDirections(h), { offset: OFFSET });
        const whole = Number.isInteger(h);
        const m = ribbon(segs, ptip, whole ? 0.0075 : 0.0042, { color: whole ? 0xf2bf55 : 0xd9a548, opacity: whole ? 0.95 : 0.6, additive: false });
        if (!m) continue;
        dial.add(m); disposables.push(m.geometry, m.material);
        if (whole) {
          sweeps.push(m);
          // 시 이름표는 시각선의 겨울(북쪽) 끝, 테두리 쪽에 둔다(renderer.js와 같은 기준)
          const pts = segs.flat(); const anchor = pts.reduce((p, q) => (q.z < p.z ? q : p));
          const sp = label(hourName(h), 0.022 / scale, { color: '#ebe3d3' });
          sp.position.copy(anchor).add(new THREE.Vector3(anchor.x, 0, anchor.z).normalize().multiplyScalar(0.05));
          sp.position.y += 0.03; sp.visible = false; sp.userData.line = m; sp.userData.hour = h;
          dial.add(sp); labels.push(sp);
        } else { m.material.uniforms.progress.value = 1.12; m.material.uniforms.head.value = 0; m.visible = false; seasonMeshes.push(m); }
      }
      // 오전·오후 꼬리표(시 이름표 위쪽, 자리는 layoutLabels에서 화면 기준으로 정한다)
      for (const t of ['오전', '오후']) { const sp = label(t, 1, { color: '#e8c987' }); sp.visible = false; dial.add(sp); tags.push(sp); }
      for (const [i, s] of SEASON_LINES.entries()) {
        const principal = i === 0 || i === 6 || i === 12;
        const segs = scan.trace(seasonCurveDirections(s.declination), { offset: OFFSET * 0.9 });
        segsByLine[i] = segs;
        const m = ribbon(segs, ptip, principal ? 0.0045 : 0.003, { color: principal ? 0xf4fbf8 : 0xe6ece8, opacity: principal ? 0.7 : 0.45 });
        if (!m) continue;
        m.material.uniforms.head.value = 0.6; dial.add(m); seasonMeshes.push(m); disposables.push(m.geometry, m.material);
        // 절기 이름표: 한 선을 두 절기가 함께 쓰므로 서쪽(왼쪽) 끝에 동지→하지 사이 절기, 동쪽(오른쪽) 끝에 하지→동지 사이 절기
        const pts = segs.flat();
        const west = pts.reduce((p, q) => (q.x < p.x ? q : p)), east = pts.reduce((p, q) => (q.x > p.x ? q : p));
        const [nw, ne] = lineNames(i);
        for (const [side, name, anchor] of [['w', nw, west], ['e', ne, east]]) {
          const sp = label(name, 1, { color: principal ? '#ffffff' : '#e3eeea' }), hi = label(name, 1, { color: '#8fdcff' });
          sp.visible = hi.visible = false; dial.add(sp, hi);
          sLabels.push({ sp, hi, side, line: i, name, anchor: anchor.clone(), aspect: sp.scale.x / sp.scale.y });
        }
      }
      // 이름표와 선 끝을 잇는 가는 지시선
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(sLabels.length * 6), 3));
      lg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(sLabels.length * 6), 3));
      leaders = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, toneMapped: false }));
      leaders.renderOrder = 5; leaders.frustumCulled = false; leaders.visible = false; dial.add(leaders); disposables.push(lg, leaders.material);
      for (const m of sweeps) m.visible = false;
      // 그림자 끝 표식 + 머무름 진행 고리
      tip = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.014, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest: false }));
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff1c8, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }));
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.055, 0.066, 40), new THREE.MeshBasicMaterial({ color: 0xfffbea, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false, toneMapped: false }));
      arc = new THREE.Mesh(new THREE.RingGeometry(0.074, 0.088, 48), new THREE.ShaderMaterial({
        uniforms: { p: { value: 0 }, color: { value: new THREE.Color(0xffd36a) } },
        transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        vertexShader: `varying vec2 vP;
          void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `uniform float p; uniform vec3 color; varying vec2 vP;
          void main(){
            float a = atan(vP.x, vP.y) / 6.2831853; if (a < 0.) a += 1.;
            if (a > p) discard;
            gl_FragColor = vec4(color, .95);
            #include <colorspace_fragment>
          }`,
      }));
      core.renderOrder = halo.renderOrder = ring.renderOrder = arc.renderOrder = 7;
      ring.add(arc); tip.add(core, halo, ring); tip.userData.ring = ring; dial.add(tip);
      disposables.push(core.geometry, core.material, halo.geometry, halo.material, ring.geometry, ring.material, arc.geometry, arc.material);
      readout = document.createElement('div');
      Object.assign(readout.style, { position: 'fixed', left: '50%', top: 'calc(env(safe-area-inset-top, 0px) + 64px)', transform: 'translateX(-50%)', zIndex: 30,
        padding: '6px 14px', borderRadius: '2px', background: 'rgba(20,22,18,.72)', color: '#ebe3d3', pointerEvents: 'none',
        font: '600 17px/1.2 system-ui,-apple-system,sans-serif', fontVariantNumeric: 'tabular-nums', letterSpacing: '.02em', whiteSpace: 'nowrap', textShadow: '0 1px 2px #000' });
      document.body.appendChild(readout);
      document.addEventListener('click', onClick, true);
      addEventListener('resize', onResize);
    }

    /** 이름표 자리: 화면에서 선 끝 바깥쪽에 두고, 겹치면 위아래로 벌린 뒤 지시선으로 잇는다(카메라가 고정이라 맞출 때만 계산) */
    const layoutLabels = () => {
      if (!lens || !cam) return;
      ctx.root.updateMatrixWorld(true); cam.updateMatrixWorld(true);
      const sz = ctx.renderer.getSize(new THREE.Vector2()), W = sz.x || innerWidth, H = sz.y || innerHeight;
      const toS = (v) => { const p = dial.localToWorld(v.clone()).project(cam); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, z: p.z }; };
      const fromS = (x, y, z) => dial.worldToLocal(new THREE.Vector3(x / W * 2 - 1, 1 - y / H * 2, z).unproject(cam));
      const PX = clamp(Math.min(W, H) * 0.021, 14, 19), GAP = PX + 3;      // 이름표 높이(px)
      const pos = leaders.geometry.attributes.position;
      // 오전·오후 꼬리표: 9시·3시 이름표 위
      for (const [k, h] of [[0, 9], [1, 15]]) {
        const sp = labels.find(l => l.userData.hour === h); if (!sp) continue;
        const a = toS(sp.position), y = a.y - PX * 1.55, c = fromS(a.x, y, a.z), unit = fromS(a.x, y + 1, a.z).distanceTo(c);
        const t = tags[k], asp = t.userData.aspect || (t.userData.aspect = t.scale.x / t.scale.y);
        t.position.copy(c); t.scale.set(PX * 0.9 * unit * asp, PX * 0.9 * unit, 1);
      }
      // 시 이름표·꼬리표 자리(화면 사각형): 절기 이름표가 이것들을 피해 바깥쪽으로 비켜 선다
      const obst = [...labels, ...tags].map(sp => {
        const a = toS(sp.position), unit = fromS(a.x, a.y + 1, a.z).distanceTo(fromS(a.x, a.y, a.z));
        const w = sp.scale.x / unit, h = sp.scale.y / unit;
        return { l: a.x - w / 2, r: a.x + w / 2, t: a.y - h / 2, b: a.y + h / 2 };
      });
      let li = 0;
      for (const side of ['w', 'e']) {
        const dirX = side === 'w' ? -1 : 1;
        const list = sLabels.filter(l => l.side === side).map(l => {
          const a = toS(l.anchor), w = PX * l.aspect;
          return { l, a, w, x: a.x + dirX * (w / 2 + PX * 1.1), y: a.y };
        }).sort((p, q) => p.y - q.y);
        // 겹치지 않게 위아래로 벌린다(1차원 이완)
        for (let it = 0; it < 80; it++) {
          let moved = false;
          for (let k = 1; k < list.length; k++) {
            const d = list[k].y - list[k - 1].y;
            if (d < GAP) { const push = (GAP - d) / 2 + 0.01; list[k].y += push; list[k - 1].y -= push; moved = true; }
          }
          if (!moved) break;
        }
        // 촘촘한 묶음(동지·하지 근처)은 바깥으로 조금 더 밀어 지시선이 겹치지 않게
        const outX = Math.min(...list.map(o => dirX * o.x)) * dirX;
        for (const o of list) {
          if (Math.abs(o.y - o.a.y) > PX * 0.6) o.x = dirX < 0 ? Math.min(o.x, outX - PX * 0.4) : Math.max(o.x, outX + PX * 0.4);
          for (let it = 0; it < 6; it++) {                       // 시 이름표와 겹치면 그 바깥으로
            let hit = false;
            for (const r of obst) {
              if (o.y + PX / 2 + 2 > r.t && o.y - PX / 2 - 2 < r.b && o.x + o.w / 2 + 3 > r.l && o.x - o.w / 2 - 3 < r.r) {
                o.x = dirX < 0 ? r.l - 4 - o.w / 2 : r.r + 4 + o.w / 2; hit = true;
              }
            }
            if (!hit) break;
          }
          o.x = clamp(o.x, o.w / 2 + 4, W - o.w / 2 - 4); o.y = clamp(o.y, PX, H - PX);
          const c = fromS(o.x, o.y, o.a.z), unit = fromS(o.x, o.y + 1, o.a.z).distanceTo(c);
          o.l.sp.position.copy(c); o.l.hi.position.copy(c);
          o.l.sp.scale.set(PX * unit * o.l.aspect, PX * unit, 1);
          o.l.hi.scale.set(PX * 1.2 * unit * o.l.aspect, PX * 1.2 * unit, 1);
          const edge = fromS(o.x - dirX * o.w / 2, o.y, o.a.z);
          o.l.li = li;
          pos.setXYZ(li * 2, o.l.anchor.x, o.l.anchor.y, o.l.anchor.z); pos.setXYZ(li * 2 + 1, edge.x, edge.y, edge.z);
          li++;
        }
      }
      pos.needsUpdate = true; paintLeaders();
      // 손가락·기울기 방향: 시각이 늘면 그림자가 화면 어느 쪽으로, 하지 쪽으로 가면 어느 쪽으로 가는지
      const sOf = (hour, u) => { const hh = scan.surfaceHit(dialSun(hour, declOfU(u))); return hh ? toS(hh.point) : null; };
      const a = sOf(11.5, 6), b = sOf(12.5, 6), c = sOf(12, 5), d = sOf(12, 7);
      sgnH = a && b && b.x < a.x ? -1 : 1; sgnU = c && d && d.y < c.y ? -1 : 1;
    };
    const paintLeaders = () => {
      if (!leaders) return;
      const col = leaders.geometry.attributes.color, base = new THREE.Color(0xcfdcd8), hi = new THREE.Color(0x8fdcff);
      for (const l of sLabels) { if (l.li == null) continue; const c = isHi(l) ? hi : base; col.setXYZ(l.li * 2, c.r, c.g, c.b); col.setXYZ(l.li * 2 + 1, c.r, c.g, c.b); }
      col.needsUpdate = true;
    };
    const isHi = (l) => !!question && l.line === question.term.line && l.name === question.term.name;
    const showLabels = () => {
      for (const l of sLabels) { const h = isHi(l); l.sp.visible = labelsOn && !h; l.hi.visible = labelsOn && h; }
      if (leaders) leaders.visible = labelsOn;
      paintLeaders();
    };
    if (lens && cam) layoutLabels();

    // ---- 문제
    const QTIMES = Array.from({ length: (17.75 - 6.25) * 4 + 1 }, (_, i) => 6.25 + i * 0.25); // 06:15–17:45, 15분 간격
    const pickQuestion = () => {
      const prev = question;
      const pool = TERMS.filter(t => !prev || t.line !== prev.term.line);
      for (let tries = 0; tries < 60; tries++) {
        const term = pool[Math.floor(Math.random() * pool.length)], d = SEASON_LINES[term.line].declination;
        const hs = QTIMES.filter(h => dialSun(h, d)[1] >= Q_MIN_ALT && (Math.abs(h - cur.hour) >= 1 || Math.abs(term.line - cur.u) >= 3));
        if (!hs.length) continue;
        const hour = hs[Math.floor(Math.random() * hs.length)];
        if (!scan.surfaceHit(dialSun(hour, d))) continue;
        return { term, hour };
      }
      return { term: TERMS.find(t => t.name === '춘분'), hour: 14 };
    };
    const setHiLine = () => {
      if (hiLine) { dial.remove(hiLine); hiLine.geometry.dispose(); hiLine.material.dispose(); hiLine = null; }
      if (!question) return;
      hiLine = ribbon(segsByLine[question.term.line] || [], scan.tip, 0.0085, { color: 0x7fd4ff, opacity: 0.85, additive: false });
      if (hiLine) { hiLine.material.uniforms.progress.value = 1.12; hiLine.material.uniforms.head.value = 0; hiLine.renderOrder = 5; dial.add(hiLine); }
    };
    // 전시 무드 단추(어두운 갈색 반투명 + 금빛 얇은 테두리), 한국어는 단어 단위로 줄바꿈
    const BTN = 'pointer-events:auto;font:600 15px/1 system-ui,-apple-system,sans-serif;color:#ebe3d3;background:rgba(32,20,12,.88);border:1px solid rgba(235,227,211,.18);border-radius:2px;padding:11px 20px;letter-spacing:.04em';
    const KA = 'word-break:keep-all;overflow-wrap:break-word';
    const askHTML = (q) => `<div style="${KA}"><div style="font-size:12px;letter-spacing:.04em;color:#ebe3d3">문제 ${solved + 1}</div>
      <div style="font-size:21px;line-height:1.45;margin:2px 0 4px">그림자 끝을 <b style="color:#8fdcff">${q.term.name}</b> · <b style="color:#ebe3d3">${fmtTime(q.hour)}</b>에 맞춰 보세요</div>
      <div style="font-size:13.5px;line-height:1.55;color:#d9c3a8">파란 선이 ${q.term.name} 날 그림자 끝이 지나는 절기선, 금빛 세로줄이 시각선입니다. 맞는 자리에서 잠시 멈추세요.</div>
      <div style="margin-top:8px;height:4px;border-radius:2px;background:rgba(255,255,255,.14);overflow:hidden"><i id="sdHold" style="display:block;height:100%;width:0;background:#ebe3d3"></i></div></div>`;
    // 세 문제를 맞히면 칭찬과 함께 다른 작품으로 가 보라고 안내한다(더 풀고 싶으면 이어서 풀 수 있다)
    const praiseHTML = () => `<div style="margin:10px 0 2px;padding:12px 14px;border:1px solid rgba(235,227,211,.18);border-radius:2px;background:rgba(60,36,18,.55)">
        <div style="font-size:18px;color:#ebe3d3;margin-bottom:2px">세 문제를 모두 맞혔습니다</div>
        <div style="font-size:14.5px;line-height:1.6;color:#e8d3b6">이제 다른 작품도 체험해 보세요.<br>모니터 앞 트랙패드를 <b style="color:#ebe3d3">두 손가락으로 옆으로 쓸면</b> 다음 작품으로 넘어갑니다.</div></div>`;
    const wonHTML = (q) => `<div style="${KA}"><div style="font-size:12px;letter-spacing:.04em;color:#ebe3d3">맞았습니다 · ${solved}문제</div>
      <div style="font-size:20px;line-height:1.45;margin:2px 0 6px"><b style="color:#8fdcff">${q.term.name}</b>(${q.term.hanja}) · ${fmtTime(q.hour)} <span style="font-size:14px;color:#d9c3a8">· 양력 ${q.term.date} 무렵</span></div>
      <div style="font-size:15px;line-height:1.65">${q.term.text} ${lineSentence(q.term)}</div>
      ${solved === 3 ? praiseHTML() : ''}
      <div style="margin-top:10px;text-align:right"><button data-sd-next style="${BTN}">${solved >= 3 ? '한 문제 더 풀기' : '다음 문제'}</button></div></div>`;
    const nextQuestion = () => {
      question = pickQuestion(); state = 'ask'; holdT = 0; lastHold = -1;
      setHiLine(); showLabels();
      ctx.ui.caption(askHTML(question));
      ctx.ui.hint('손가락으로 끌거나 iPad를 천천히 기울여 그림자 끝을 옮기세요');
      tilt.calibrate();                                         // 문제를 낼 때마다 지금 자세를 기울기 기준으로
    };
    const success = () => {
      state = 'won'; wonT = 0; solved++;
      if (flash) { dial.remove(flash); flash.geometry.dispose(); flash.material.dispose(); }
      flash = ribbon(scan.trace(hourCurveDirections(question.hour), { offset: OFFSET * 1.3 }), scan.tip, 0.016, { color: 0xffc94a, opacity: 1, additive: false });
      if (flash) { flash.renderOrder = 5; dial.add(flash); } flashT = 0;
      const ev = { type: 'match', hour: +question.hour.toFixed(3), season: +(question.term.line / 12).toFixed(4), _local: true };
      self.apply(ev); ctx.send(ev);
      ctx.ui.caption(wonHTML(question));
      ctx.ui.hint(solved === 3 ? '모니터에서 두 손가락으로 옆으로 쓸면 다음 작품으로 넘어갑니다' : '‘다음 문제’를 누르면 새 문제가 나옵니다');
    };
    /** 해의 자리를 바꾸고(로컬 즉시), 모니터에는 약 16Hz로 보낸다 */
    const moveSun = (hour, u, force = false) => {
      const s = clampSun({ hour, u });
      self.apply({ type: 'sun', hour: s.hour, season: s.u / 12, _local: true });
      const now = performance.now();
      if ((force || now - lastSend > SEND_MS) && (Math.abs(s.hour - sent.hour) > 0.002 || Math.abs(s.u - sent.u) > 0.004 || !Number.isFinite(sent.hour))) {
        lastSend = now; sent = { hour: s.hour, u: s.u };
        ctx.send({ type: 'sun', hour: +s.hour.toFixed(3), season: +(s.u / 12).toFixed(4), _local: true });
      }
    };

    const self = {
      update(dt) {
        const k = 1 - Math.exp(-dt * 6);
        let moved = false;
        if (Math.abs(tgt.hour - cur.hour) + Math.abs(tgt.u - cur.u) > 1e-5) { cur.hour += (tgt.hour - cur.hour) * k; cur.u += (tgt.u - cur.u) * k; moved = true; }
        if (glowT >= 0) {
          glowT += dt;
          const e = glowT < 0.35 ? glowT / 0.35 : Math.max(0, 1 - (glowT - 0.35) / 2.2);
          glowEnv = e * e * (3 - 2 * e); moved = true;
          if (glint) { glint.material.opacity = 0.8 * glowEnv; glint.visible = glintOn && glowEnv > 0.01; }
          if (glowT > 2.6) { glowT = -1; glowEnv = 0; if (glint) glint.visible = false; }
        }
        if (moved) placeSun();
        if (!lens) return;
        if (cam && Math.abs((cam.aspect || 1) - camAspect) > 1e-3) { fitCam(); layoutLabels(); }
        if (!started) {
          started = true; sweepT = 0;
          ctx.ui.caption('<div style="word-break:keep-all">앙부일구 안의 <b style="color:#ebe3d3">세로줄</b>은 시각선, <b style="color:#eef6f3">가로줄 13개</b>는 절기선입니다.<br>절기마다 해가 지나는 높이가 달라, 그림자 끝이 지나는 가로줄도 달라집니다.</div>');
          ctx.ui.hint('절기선을 비추는 중…');
          moveSun(cur.hour, cur.u, true);                        // 모니터를 지금 자리로 맞춘다
        }
        // 흰 빛 훑기: 06→18시 차례로 한 줄씩, 이어서 절기선 → 이름표 → 첫 문제
        if (sweepT >= 0) {
          sweepT += dt;
          sweeps.forEach((m, i) => { const p = clamp((sweepT - i * SWEEP) / SWEEP, 0, 1.12); m.visible = p > 0; m.material.uniforms.progress.value = p; });
          labels.forEach(sp => { sp.visible = sp.userData.line.material.uniforms.progress.value > 0.4; });
          for (const t of tags) t.visible = labels.find(l => l.userData.hour === 12)?.visible || false;
          const ps = clamp((sweepT - sweeps.length * SWEEP) / 1.1, 0, 1.12);
          for (const m of seasonMeshes) { m.visible = ps > 0; if (m.material.uniforms.head.value > 0) m.material.uniforms.progress.value = ps; }
          if (!labelsOn && ps > 0.9) { labelsOn = true; showLabels(); }
          if (ps >= 1.12) { sweepT = -1; for (const m of sweeps) m.material.uniforms.head.value = 0; if (state === 'intro') nextQuestion(); }
        }
        // 기울기 → 그림자 끝 (손가락으로 끄는 동안은 손가락이 우선)
        const r = state !== 'intro' && !dragging ? tilt.update(ctx.native?.motion, dt) : null;
        if (r && (r.x || r.y)) moveSun(tgt.hour + r.x * TILT_H * sgnH * dt, tgt.u + r.y * TILT_U * sgnU * dt);
        else if (!dragging && (Math.abs(tgt.hour - sent.hour) > 0.002 || Math.abs(tgt.u - sent.u) > 0.004)) moveSun(tgt.hour, tgt.u, true); // 멈춘 자리를 마저 보낸다
        // 그림자 끝
        const hit = dir.y > 0.02 ? scan.surfaceHit(dir) : null;
        tip.visible = !!hit;
        if (hit) { tip.position.copy(hit.point).addScaledVector(hit.normal, OFFSET * 2); if (cam) tip.userData.ring.quaternion.copy(cam.quaternion).premultiply(dial.getWorldQuaternion(new THREE.Quaternion()).invert()); }
        const li = Math.round(cur.u);
        const txt = hit ? `지금 · ${fmtTime(cur.hour, 5)} · ${SEASON_LINES[li].label.replace(' · ', '·')} 선${Math.abs(cur.u - li) > 0.3 ? ' 근처' : ''}` : '해가 지평선 아래';
        if (txt !== lastRead) { lastRead = txt; readout.textContent = txt; }
        if (flash) {
          flashT += dt; const u = flash.material.uniforms;
          u.progress.value = clamp(flashT / 0.5, 0, 1.12);
          u.opacity.value = flashT < 0.5 ? 1 : Math.max(0, 1 - (flashT - 0.5) / 3) * (0.65 + 0.35 * Math.cos((flashT - 0.5) * 10));
          if (flashT > 3.5) { dial.remove(flash); flash.geometry.dispose(); flash.material.dispose(); flash = null; }
        }
        if (hiLine) hiLine.material.uniforms.opacity.value = state === 'won' ? 0.95 : 0.62 + 0.25 * Math.sin(performance.now() / 380);
        // 판정: 절기선(날짜)과 시각선(시각) 양쪽 허용 범위 안에서 0.8초
        if (state === 'ask' && question) {
          const ok = hit && Math.abs(cur.u - question.term.line) <= TOL_U && Math.abs(cur.hour - question.hour) * 60 <= TOL_MIN;
          holdT = ok ? holdT + dt : Math.max(0, holdT - dt * 2);
          const p = clamp(holdT / HOLD, 0, 1);
          arc.material.uniforms.p.value = p; tip.userData.ring.material.color.set(ok ? 0xffd36a : 0xfffbea);
          if (Math.abs(p - lastHold) > 0.02) { lastHold = p; const bar = document.getElementById('sdHold'); if (bar) bar.style.width = `${Math.round(p * 100)}%`; }
          if (holdT >= HOLD) success();
        } else if (state === 'won') {
          arc.material.uniforms.p.value = 1; tip.userData.ring.material.color.set(0xffd36a);
          wonT += dt; if (wonT > AUTO_NEXT && solved !== 3) nextQuestion();   // 세 문제째 칭찬은 저절로 넘기지 않는다
        } else arc.material.uniforms.p.value = 0;
      },
      apply(ev) {
        if (ev.type === 'sun') {
          if (Number.isFinite(ev.hour)) tgt.hour = clamp(ev.hour, 5, 19);
          if (Number.isFinite(ev.season)) tgt.u = clamp(ev.season, 0, 1) * 12;
        } else if (ev.type === 'match') {
          glowT = 0;
          glintOn = false;
          if (glint && cam && Number.isFinite(ev.hour) && Number.isFinite(ev.season)) {
            const h = scan.surfaceHit(dialSun(clamp(ev.hour, 5, 19), declOfU(clamp(ev.season, 0, 1) * 12)));
            if (h) {
              glint.position.copy(h.point).addScaledVector(h.normal, 0.03);
              ctx.root.updateMatrixWorld(true);
              const wp = dial.localToWorld(h.point.clone()), from = cam.getWorldPosition(new THREE.Vector3());
              const rc = new THREE.Raycaster(from, wp.clone().sub(from).normalize(), 0, Math.max(0, from.distanceTo(wp) - 0.01));
              glintOn = rc.intersectObject(scan.mesh, false).length === 0;
            }
          }
        }
      },
      input(type, p) {
        if (type === 'down') { dragging = true; return; }
        if (type === 'up') { if (dragging) { moveSun(tgt.hour, tgt.u, true); tilt.calibrate(); } dragging = false; return; } // 손을 뗀 자세를 새 기울기 기준으로
        if (type !== 'move' || !dragging || !Number.isFinite(p.dx) || !Number.isFinite(p.dy)) return;
        if ((p.points?.length || 1) > 1) return;
        moveSun(tgt.hour + p.dx * DRAG_H * sgnH, tgt.u + p.dy * DRAG_U * sgnU);
      },
      dispose() {
        ctx.root.remove(holder, sun, sun.target); sun.shadow.map?.dispose(); sun.dispose?.();
        for (const sp of [...labels, ...tags]) sp.userData.dispose();
        for (const l of sLabels) { l.sp.userData.dispose(); l.hi.userData.dispose(); }
        if (flash) { flash.geometry.dispose(); flash.material.dispose(); }
        if (hiLine) { hiLine.geometry.dispose(); hiLine.material.dispose(); }
        if (glint) { glint.material.map.dispose(); glint.material.dispose(); }
        readout?.remove();
        if (lens) { document.removeEventListener('click', onClick, true); removeEventListener('resize', onResize); }
        for (const d of disposables) d.dispose();
        scan.dispose();
        if (lens) { ctx.ui.caption(''); ctx.ui.hint(''); }
        if (debug) delete window.__sundial;
        if (cam && camPos) { cam.position.copy(camPos); cam.quaternion.copy(camQuat); cam.up.set(0, 1, 0); }
      },
    };
    // 시험용(렌즈 ?debug=1): 상태 읽기·화면 좌표 계산
    if (debug) {
      window.__sundial = {
        get state() { return { state, cur: { ...cur }, tgt: { ...tgt }, question: question && { term: question.term.name, line: question.term.line, hour: question.hour }, holdT, sgnH, sgnU, tilt: { ...tilt.out }, labelsOn }; },
        screenOf(hour, u) { const h = scan.surfaceHit(dialSun(hour, declOfU(u))); if (!h) return null; const p = dial.localToWorld(h.point.clone()).project(cam); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; },
        next: () => nextQuestion(),
        solve: () => { if (question && state === 'ask') success(); },   // 시험용: 지금 문제를 맞힌 것으로
      };
    }
    return self;
  },
};
