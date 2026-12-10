// 성덕대왕신종 — 「치지 마시오」: 당목이 종을 치면 맥놀이(약 3초 주기의 울림)가 화면 전체로 퍼진다
import * as THREE from 'three';
import { gltf, fitHeight, shadows, assetURL } from '../shared/loaders.js';

const H = 2.3;                 // 표시 높이(m) — 실물 3.66 m의 약 0.63배 연출
const K = H / 3.66;            // 표시 배율
const MOUTH = 0.15;            // 종구가 좌대 윗면에서 뜬 높이
const TOP = MOUTH + H;         // 용뉴 꼭대기
const BEAM_LEN = 2.4 * K;      // 당목 길이(같은 배율)
const BEAT = 0.32;             // 64.38-64.06 Hz
const HIT_DELAY = 0.7;         // 재타종 차단(결정적 규칙)
const DEG = Math.PI / 180, PULL_MAX = 40 * DEG, PULL_FULL = 35 * DEG, PULL_MIN = 4 * DEG;
const fwdDur = (p) => 0.45 - 0.2 * p;   // 앞으로 휘두르는 시간 0.25–0.45 s
const RING_PERIOD = 3.1, RING_LIFE = 30;

let audioBufP = null;          // 원본 음원은 한 번만 디코드(자르기·반복·변조 없음)
function loadBell(ac) {
  if (!audioBufP) audioBufP = fetch(assetURL('bell/bell2.mp3')).then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b)).catch(e => { audioBufP = null; console.warn('bell audio', e); return null; });
  return audioBufP;
}

export default {
  id: 'bell',
  title: '성덕대왕신종',
  subtitle: '국보 · 통일신라 771년 · 국립경주박물관',
  rule: '치지 마시오',
  sound: true, // 모니터에서 소리가 난다 → 시스템 소리가 꺼져 있으면 안내
  hint: { stage: 'iPad로 비추어 보세요', lens: '당목을 뒤로 당겼다 놓으세요' },
  credit: '3D: 국가유산청 Korea Heritage Service, CC BY 4.0 · 소리: 국립경주박물관 종소리 음원(원본 그대로)',
  height: H,

  async preview() {
    return fitHeight(shadows(await gltf('bell/scene.gltf')), 1.0);
  },

  async mount(ctx) {
    const lens = ctx.role === 'lens';
    const group = new THREE.Group(); ctx.root.add(group);
    const disposables = [];
    const own = (o) => { disposables.push(o); return o; };

    // ---- 종 ----
    const [bellScene, beamScene] = await Promise.all([gltf('bell/scene.gltf'), gltf('beam/scene.gltf')]);
    shadows(bellScene); shadows(beamScene);
    const bellHolder = fitHeight(bellScene, H);            // 바닥 y=0, XZ 중심
    const bellPivot = new THREE.Group(); bellPivot.position.y = TOP; group.add(bellPivot);  // 용뉴에서 매달림
    const bellPulse = new THREE.Group(); bellPulse.position.y = -TOP; bellPivot.add(bellPulse);
    bellHolder.position.y = MOUTH; bellHolder.rotation.y = Math.PI / 2; bellPulse.add(bellHolder); // 연꽃 당좌(모델 정면)를 +x로 돌려 당목과 마주보게, 비천상 면이 관객 쪽
    const bellMeshes = []; bellScene.traverse(o => { if (o.isMesh) bellMeshes.push(o); });
    group.updateMatrixWorld(true);

    // 당좌 위치: 모델의 연꽃 당좌 높이(종구에서 약 1/4~1/3), +x 쪽 표면 (레이캐스트로 실측)
    const strikeY = MOUTH + H * 0.26;
    let surfX = 0.7;
    {
      const o = group.localToWorld(new THREE.Vector3(5, strikeY, 0));
      const d = group.localToWorld(new THREE.Vector3(0, strikeY, 0)).sub(o).normalize();
      const h = new THREE.Raycaster(o, d).intersectObjects(bellMeshes, true)[0];
      if (h) surfX = group.worldToLocal(h.point.clone()).x;
    }
    const strikePt = new THREE.Vector3(surfX, strikeY, 0);

    // ---- 종각 틀(어두운 나무) ----
    const wood = own(new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.85, metalness: 0.0 }));
    const postX = surfX + 0.04 + BEAM_LEN + 0.42, postW = 0.2, base = -0.85, beamTopY = TOP + 0.12;
    for (const sx of [-1, 1]) {
      const g = own(new THREE.BoxGeometry(postW, beamTopY + 0.12 - base, postW));
      const m = new THREE.Mesh(g, wood); m.position.set(sx * postX, (beamTopY + 0.12 + base) / 2, 0); m.castShadow = m.receiveShadow = true; m.userData.noFrame = true; group.add(m);
    }
    { const g = own(new THREE.BoxGeometry(postX * 2 + 0.5, 0.24, 0.26)); const m = new THREE.Mesh(g, wood); m.position.set(0, beamTopY + 0.12, 0); m.castShadow = true; m.userData.noFrame = true; group.add(m); }
    { const g = own(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 10)); const m = new THREE.Mesh(g, wood); m.position.set(0, TOP + 0.03, 0); group.add(m); } // 용뉴 고리

    // ---- 당목: 밧줄 두 가닥으로 수평으로 매달림, 끝이 당좌를 겨눔 ----
    const beamFit = fitHeight(beamScene, 1, { center: true });  // 임시: 길이로 다시 맞춤
    const bsz = beamFit.userData.size; const lenNow = Math.max(bsz.z, bsz.x);
    beamFit.scale.multiplyScalar(BEAM_LEN / lenNow);
    beamFit.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(beamFit), bc = bb.getCenter(new THREE.Vector3());
    beamFit.position.sub(bc);                                   // 중심을 원점으로
    const beamAlong = new THREE.Group(); beamAlong.add(beamFit); beamAlong.rotation.y = Math.PI / 2; // Z → X
    const ropeLen = beamTopY - strikeY;
    const beamPivot = new THREE.Group();
    const beamCx = surfX + 0.04 + BEAM_LEN / 2;
    beamPivot.position.set(beamCx, beamTopY, 0); group.add(beamPivot);
    // 밧줄 두 가닥(평행사변형 진자): 당목 중심은 밧줄 고정점을 축으로 원을 그리고, 몸통은 수평을 유지
    const beamLevel = new THREE.Group(); beamLevel.position.set(0, -ropeLen, 0); beamPivot.add(beamLevel);
    beamLevel.add(beamAlong);
    const ropeMat = own(new THREE.LineBasicMaterial({ color: 0x8a7458 }));
    const ropes = [-0.3, 0.3].map(f => {
      const g = own(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
      const l = new THREE.Line(g, ropeMat); l.userData.f = f; l.frustumCulled = false; group.add(l); return l;
    });
    const setBeam = (rot) => {
      beamPivot.rotation.z = rot; beamLevel.rotation.z = -rot;
      const sx = ropeLen * Math.sin(rot), sy = -ropeLen * Math.cos(rot);
      for (const l of ropes) {
        const a = l.geometry.attributes.position, x0 = beamCx + l.userData.f * BEAM_LEN;
        a.setXYZ(0, x0, beamTopY, 0); a.setXYZ(1, x0 + sx, beamTopY + sy, 0); a.needsUpdate = true;
      }
    };
    setBeam(0);
    const beamMeshes = []; beamScene.traverse(o => { if (o.isMesh) beamMeshes.push(o); });

    // ---- 종 안의 금빛(맥놀이와 함께 숨쉼) ----
    const inner = new THREE.PointLight(0xffc066, 0, 2.2, 2); inner.position.set(0, MOUTH + 0.35, 0); group.add(inner);

    // ---- 렌즈 전용 숨은 층 ----
    const ringMat = (op) => own(new THREE.MeshBasicMaterial({ color: 0xffc35a, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    let target = null, ripples = [], ripGeo = null;
    const faceDir = new THREE.Vector3(1, 0, 0.9).normalize();   // 당좌는 +x, 카메라(+z)에서 보이도록 기울여 표시
    if (lens) {
      target = new THREE.Group(); target.position.copy(strikePt).addScaledVector(new THREE.Vector3(1, 0, 0), 0.02);
      group.add(target); target.lookAt(group.localToWorld(strikePt.clone().add(faceDir)));
      const r1 = new THREE.Mesh(own(new THREE.RingGeometry(0.15, 0.17, 64)), ringMat(0.7));
      const r2 = new THREE.Mesh(own(new THREE.RingGeometry(0.075, 0.09, 48)), ringMat(0.6));
      const petals = new THREE.Mesh(own(new THREE.RingGeometry(0.1, 0.13, 8, 1)), ringMat(0.25)); // 연꽃 꽃잎 느낌의 팔각 띠
      target.add(r1, r2, petals); [r1, r2, petals].forEach(m => m.renderOrder = 10);
      ripGeo = own(new THREE.RingGeometry(0.96, 1.0, 96));
    }


    // 렌즈 전용 안내: 당목 끝에서 종 반대쪽(+x)으로 당기라는 금빛 호와 화살촉
    let cue = null;
    const pivotW = new THREE.Vector3(beamCx, beamTopY, 0);
    const farR = ropeLen, farA0 = 0;                           // 수평 유지 진자: 먼 끝은 (고정점+반 길이)를 중심으로 밧줄 길이만큼의 원
    if (lens) {
      cue = new THREE.Group(); cue.position.copy(pivotW); cue.position.x += BEAM_LEN / 2 + 0.05; cue.position.z = 0.06; group.add(cue);
      const arcLen = 26 * DEG, a0 = -Math.PI / 2 + farA0 + 5 * DEG;
      const arc = new THREE.Mesh(own(new THREE.RingGeometry(farR - 0.012, farR + 0.012, 40, 1, a0, arcLen)), ringMat(0.6));
      const head = new THREE.Shape(); head.moveTo(0, 0.07); head.lineTo(0, -0.07); head.lineTo(0.1, 0); head.closePath();
      const tip = new THREE.Mesh(own(new THREE.ShapeGeometry(head)), ringMat(0.7));
      const ae = a0 + arcLen; tip.position.set(farR * Math.cos(ae), farR * Math.sin(ae), 0); tip.rotation.z = ae + Math.PI / 2;
      cue.add(arc, tip); [arc, tip].forEach(m => { m.renderOrder = 11; m.userData.noFrame = true; });
    }

    // ---- 상태 ----
    // pull: 당긴 목표각(이벤트로 결정) → pullCur가 따라감. strike: 현재 당긴 각에서 앞으로 휘둘러 친다.
    const strikes = [];        // {t0, power, from, dur, hit:false, ht}
    let clock = 0, lastStrike = -9, captionShown = false, struckOnce = false;
    let pullTarget = 0, pullCur = 0, pullAt = -9;
    const press = { on: false, ax: 0, ay: 0, dir: [1, 0], scale: 1, angle: 0, sentAt: -9, sentAngle: -1 };

    const liveSounds = []; // 방을 나가면 모두 멈춘다
    const stopAllSounds = () => { const ac = ctx.audio; for (const e of liveSounds.slice()) { try { if (ac) { e.g.gain.cancelScheduledValues(ac.currentTime); e.g.gain.setValueAtTime(e.g.gain.value, ac.currentTime); e.g.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 0.25); e.src.stop(ac.currentTime + 0.26); } else e.src.stop(); } catch {} } };
    if (ctx.audio) loadBell(ctx.audio);
    const playBell = async (power) => {
      const ac = ctx.audio; if (!ac) return;
      if (ac.state === 'suspended') { try { await ac.resume(); } catch {} }
      const buf = await loadBell(ac); if (!buf) return;
      const src = ac.createBufferSource(); src.buffer = buf;           // 원본 파일 그대로, 반복 없음
      const g = ac.createGain(); g.gain.value = lens ? 0.0 : 1.0; // 소리는 모니터에서 한 번만(iPad는 무음, 사용자 11-08)
      src.connect(g).connect(ac.destination);
      const entry = { src, g }; liveSounds.push(entry);
      src.onended = () => { src.disconnect(); g.disconnect(); const i = liveSounds.indexOf(entry); if (i >= 0) liveSounds.splice(i, 1); };
      // 파일 맨 앞 0.4초는 거의 무음이고 타격음은 0.405초에 시작한다 → 그 직전(0.39초)부터 재생해 치는 순간 바로 울리게(파일은 그대로)
      const OFFSET = 0.39;
      src.start(0, OFFSET);
      // 이 음원에는 타종이 0·12·26초에 세 번 담겨 있다(변경금지라 파일은 못 자름). 두 번째 타종 직전에 재생만 부드럽게 멈춘다
      const t0 = ac.currentTime; g.gain.setValueAtTime(g.gain.value, t0 + 9.8 - OFFSET); g.gain.linearRampToValueAtTime(0.0001, t0 + 11.6 - OFFSET);
      try { src.stop(t0 + 11.65 - OFFSET); } catch {}
    };
    const onHit = (s) => {
      s.hit = true; s.ht = clock; playBell(s.power);
      if (lens && !captionShown) { captionShown = true; ctx.ui.caption('<b>맥놀이</b> · 64.06Hz와 64.38Hz, 두 음이 어긋나며 약 3초마다 숨 쉬듯 커졌다 작아집니다. 1992년 이후 실제 종은 치지 않습니다.'); }
    };
    const emit = (ev) => { ev._local = true; handle.apply(ev); ctx.send(ev); };
    const sendPull = (angleRad, force) => {
      const deg = Math.round(angleRad / DEG * 10) / 10;
      if (!force && (clock - press.sentAt < 0.05 || (deg === press.sentAngle && clock - press.sentAt < 0.5))) return; // ≤20 Hz, 정지 중엔 0.5 s마다 유지 신호
      press.sentAt = clock; press.sentAngle = deg; emit({ type: 'pull', angle: deg });
    };
    const busy = () => { const l = strikes[strikes.length - 1]; return !!l && !l.hit; };
    // 화면 투영(정규화 0..1) 도우미
    const toScreen = (v) => { const w = group.localToWorld(v.clone()).project(ctx.camera); return [(w.x + 1) / 2, (1 - w.y) / 2]; };
    const aspect = () => (ctx.size?.w || 1) / (ctx.size?.h || 1);
    if (lens) globalThis.__bell = { beam: () => ({ near: toScreen(new THREE.Vector3(surfX + 0.04, strikeY, 0)), far: toScreen(new THREE.Vector3(surfX + 0.04 + BEAM_LEN, strikeY, 0)) }), angle: () => beamPivot.rotation.z / DEG }; // 시험용
    else globalThis.__bellStage = { angle: () => beamPivot.rotation.z / DEG };

    const handle = {
      update(dt, t) {
        clock += dt;
        // 손을 놓친 채 유지 신호가 끊기면(3 s) 천천히 제자리로
        if (pullTarget > 0 && clock - pullAt > 3 && !(lens && press.on)) pullTarget = 0;
        const k = 1 - Math.exp(-dt * (pullTarget >= pullCur ? 22 : 7));
        pullCur += (pullTarget - pullCur) * k;
        // 당목 진자: 당긴 각 → 앞으로 휘두름 → 타격 → 튕김
        let beamRot = pullCur;
        const s = strikes[strikes.length - 1];
        if (s) {
          const a = clock - s.t0;
          if (a < s.dur) beamRot = s.from * Math.cos((a / s.dur) * Math.PI / 2);   // 진자처럼 점점 빨라지며 내려옴
          else {
            if (!s.hit) onHit(s);
            const b = a - s.dur;
            if (b < 3) beamRot = Math.max(pullCur, (0.06 + 0.05 * s.power) * Math.abs(Math.sin(b * 2.4)) * Math.exp(-b * 1.6));
          }
        }
        setBeam(beamRot);   // +z 회전 = 종에서 멀어지는 쪽
        // 종: 흔들림 + 맥놀이 표면 맥동
        let swing = 0, pulse = 0, glow = 0;
        for (const s of strikes) {
          if (!s.hit) continue; const b = clock - s.ht;
          if (b < 8) swing += -0.012 * s.power * Math.sin(b * 2 * Math.PI / 2.4) * Math.exp(-b / 2.2) * (1 - b / 8);
          const env = Math.abs(Math.cos(Math.PI * BEAT * b)) * Math.exp(-b / 25);
          pulse += 0.006 * s.power * env * (b < 0.05 ? b / 0.05 : 1);
          glow += s.power * env;
        }
        bellPivot.rotation.z = swing;
        bellPulse.scale.set(1 + pulse, 1, 1 + pulse);
        inner.intensity = Math.min(3, glow) * (lens ? 1.6 : 2.4);
        // 오래된 타종 정리(소리는 끝까지 재생됨 — 시각만 정리)
        while (strikes.length > 1 && strikes[0].hit && clock - strikes[0].ht > 95) strikes.shift();

        if (lens) {
          const br = 0.5 + 0.5 * Math.sin(t * 1.3);
          target.children[0].material.opacity = 0.35 + 0.4 * br;
          target.children[1].material.opacity = 0.3 + 0.35 * (1 - br);
          target.scale.setScalar(1 + 0.04 * br);
          // 당기기 안내: 쉬고 있을 때만, 바깥쪽으로 밀려 나가듯 맥동
          const idle = !press.on && !busy() && beamRot < 0.02;
          const cu = (t * 0.8) % 1, want = idle ? 1 : 0;
          cue.userData.v = (cue.userData.v ?? 1) + (want - (cue.userData.v ?? 1)) * (1 - Math.exp(-dt * 6));
          cue.rotation.z = beamRot + cu * 6 * DEG;
          const op = cue.userData.v * (0.25 + 0.6 * Math.sin(cu * Math.PI));
          for (const m of cue.children) m.material.opacity = op;
          cue.visible = cue.userData.v > 0.01;
          // 맥놀이 빛 고리: 3.1 s마다 당좌에서 퍼짐(30 s)
          for (const s of strikes) {
            if (!s.hit) continue; const b = clock - s.ht;
            if (b > RING_LIFE) continue;
            const n = Math.floor(b / RING_PERIOD);
            if ((s.emitted ?? -1) < n) { s.emitted = n; spawnRipple(s.power * Math.exp(-b / 25)); }
          }
          for (let i = ripples.length - 1; i >= 0; i--) {
            const r = ripples[i]; r.age += dt; const u = r.age / 2.8;
            if (u >= 1) { group.remove(r.mesh); r.mesh.material.dispose(); ripples.splice(i, 1); continue; }
            r.mesh.scale.setScalar(0.12 + u * 1.5);
            r.mesh.material.opacity = r.amp * (1 - u) * (u < 0.08 ? u / 0.08 : 1) * 0.8;
          }
        }
      },
      apply(ev) {
        if (ev.type === 'pull') {
          if (busy()) return;                                   // 휘두르는 중엔 당기기 무시
          pullTarget = Math.max(0, Math.min(PULL_MAX, (+ev.angle || 0) * DEG)); pullAt = clock;
          return;
        }
        if (ev.type !== 'strike') return;
        const p = Math.max(0.15, Math.min(1, +ev.power || 0.8));
        // 직전 타종 0.7 s 이내면 무시(결정적 규칙)
        const last = strikes[strikes.length - 1];
        if (last && clock - last.t0 < HIT_DELAY) return;
        if (last && !last.hit) return;
        // 현재 당겨진 각에서 출발(당기기 신호를 못 받았으면 power로 복원)
        const from = Math.max(pullCur, beamPivot.rotation.z, p * PULL_FULL);
        strikes.push({ t0: clock, power: p, from, dur: fwdDur(p), hit: false, ht: 0 });
        pullTarget = 0; pullCur = 0; lastStrike = clock;
        if (strikes.length > 12) strikes.shift();
      },
      input(type, p) {
        if (!lens) return;
        if (type === 'down') {
          if (press.on || busy() || clock - lastStrike < HIT_DELAY) return;
          // 당목 맞히기: 레이 피킹 또는 화면에 투영한 당목 선분에서 8% 이내
          let hit = ctx.pick(p.x, p.y, beamMeshes).length > 0;
          group.updateMatrixWorld(true);
          const near = toScreen(new THREE.Vector3(surfX + 0.04, strikeY, 0));
          const far = toScreen(new THREE.Vector3(surfX + 0.04 + BEAM_LEN, strikeY, 0));
          const A = aspect(), sx = (v) => v * A;                   // 가로를 세로 단위로 환산
          const ex = sx(far[0] - near[0]), ey = far[1] - near[1], L = Math.hypot(ex, ey) || 1e-6;
          if (!hit) {
            const px = sx(p.x - near[0]), py = p.y - near[1];
            const u = Math.max(0, Math.min(1, (px * ex + py * ey) / (L * L)));
            hit = Math.hypot(px - ex * u, py - ey * u) < 0.08 * Math.max(1, A);
          }
          if (!hit) return;
          press.on = true; press.ax = p.x; press.ay = p.y; press.dir = [ex / L, ey / L]; press.angle = 0; press.sentAngle = -1;
          // 화면 거리 → 각도: 당목이 손가락을 따라오도록(밧줄 길이 × sinθ), 40°까지 화면 높이의 35%를 넘지 않게
          const pxPerM = L / BEAM_LEN;
          press.scale = Math.min(Math.max(1e-3, pxPerM * ropeLen), 0.35 / Math.sin(PULL_MAX));
          return;
        }
        if (!press.on) return;
        if (type === 'move') {
          const d = (p.x - press.ax) * aspect() * press.dir[0] + (p.y - press.ay) * press.dir[1];  // 종에서 멀어지는 성분
          press.angle = Math.asin(Math.max(0, Math.min(Math.sin(PULL_MAX), d / press.scale)));
          pullTarget = press.angle; pullAt = clock;            // 손가락에 즉시 반응
          sendPull(press.angle, false);
          return;
        }
        if (type === 'up') {
          press.on = false;
          const ang = press.angle;
          if (ang < PULL_MIN) { sendPull(0, true); return; }    // 덜 당김 → 치지 않고 제자리로
          const power = +Math.max(0.15, Math.min(1, ang / PULL_FULL)).toFixed(2);
          emit({ type: 'strike', power });
          if (!struckOnce) { struckOnce = true; ctx.ui.hint('더 세게 당길수록 크게 울립니다'); }
        }
      },
      dispose() {
        stopAllSounds();
        ctx.root.remove(group);
        for (const r of ripples) r.mesh.material.dispose();
        const seen = new Set();
        group.traverse(o => { if (o.isMesh) { o.geometry?.dispose(); for (const m of [].concat(o.material)) { if (seen.has(m)) continue; seen.add(m); for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) m[k]?.dispose?.(); m.dispose(); } } });
        disposables.forEach(d => d.dispose?.());
        if (lens) ctx.ui.caption('');
        delete globalThis.__bell; delete globalThis.__bellStage;
      },
    };
    function spawnRipple(amp) {
      const m = new THREE.Mesh(ripGeo, ringMat(0)); disposables.pop();
      m.position.copy(strikePt); m.position.x += 0.02; group.add(m); m.lookAt(group.localToWorld(strikePt.clone().add(faceDir)));
      m.renderOrder = 9; ripples.push({ mesh: m, age: 0, amp: Math.max(0.15, amp) });
    }
    return handle;
  },
};
