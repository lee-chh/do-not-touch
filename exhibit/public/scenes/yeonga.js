// 연가7년명 금동여래입상 — 「돌리지 마시오」: iPad에서 돌려 광배 뒷면을 보면 명문 47자가 한 자씩 떠오른다
import * as THREE from 'three';
import { ply, texture, fitHeight, assetURL } from '../shared/loaders.js';

const COLS = ['延嘉七年歲在己未高麗國樂良', '東寺主敬弟子僧演師徒卌人共', '造賢劫千佛流布第廿九因現義', '佛比丘法穎所供養'];
const CAPTION = '<b>연가 7년 기미년</b>(539년으로 추정), 고구려 낙랑 동사(東寺)의 주지 경(敬)과 제자 승려 연(演)을 비롯한 사도 40인이 함께 현겁천불(賢劫千佛)을 만들어 세상에 널리 펴기로 하였다. 그 스물아홉 번째 인현의불(因現義佛)은 비구 법영(法穎)이 공양한 것이다.<br><span style="font-size:12px;color:#b8a089">제작 연대를 알 수 있는 가장 오래된 한국 불상 · 판독에는 이설이 있습니다</span>';
// 광배(파일 좌표 mm, Z-up). 몸체는 -y(앞), 광배 판은 +y(뒤)
const HALO = { cx: 0.7, w: 81, z0: 39, h: 121 };
const GLYPH_MM = 5.5;
const STEP = 0.06; // 한 글자씩 밝혀지는 간격(초). 11-26: 0.14→0.06(47자 약 6.6초→2.8초)
// 사진에서 추출한 실제 새김선(inscription_mask.png)을 글자 상자 순서대로 금빛으로 밝힌다
const INK_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const INK_FS = `precision highp float;
uniform sampler2D uMask; uniform sampler2D uMaskBlur; uniform vec4 uBox[47]; uniform float uProg[47]; uniform float uFlash[47]; uniform float uAlpha;
varying vec2 vUv;
void main(){
  vec2 p = vec2(vUv.x, 1.0 - vUv.y); // 사진 좌표(좌상단 원점)
  float lit = 0.0, fl = 0.0;
  for (int i = 0; i < 47; i++) {
    vec4 b = uBox[i];
    vec2 q = (p - b.xy) / (b.zw - b.xy);
    if (q.x > -0.08 && q.x < 1.08 && q.y > -0.08 && q.y < 1.08) {
      float front = uProg[i] * 1.35;            // 위에서 아래로 훑어 내려가며 켜짐
      lit = max(lit, smoothstep(front, front - 0.35, q.y));
      fl = max(fl, uFlash[i]);
    }
  }
  float m = texture2D(uMask, vUv).r, mb = texture2D(uMaskBlur, vUv).r;
  vec3 gold = vec3(1.0, 0.74, 0.32);
  vec3 c = gold * (m * (1.1 + 1.4 * fl) + mb * (0.22 + 0.5 * fl)) * lit + vec3(1.0, 0.95, 0.85) * m * fl * 0.8 * lit;
  gl_FragColor = vec4(c * uAlpha, 1.0);
}`;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function glyphTexture(ch) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.font = '600 104px "Songti SC","Noto Serif CJK KR",serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(255,190,90,0.9)'; x.shadowBlur = 14; x.fillStyle = '#fff3d6'; x.fillText(ch, 64, 68);
  x.shadowBlur = 0; x.fillText(ch, 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export default {
  id: 'yeonga',
  title: '연가7년명 금동여래입상',
  subtitle: '국보 · 고구려 539년(연가 7년으로 봄) · 국립중앙박물관',
  rule: '돌리지 마시오',
  hint: { stage: 'iPad로 비추어 보세요', lens: '옆으로 밀어 뒤를 돌려 보세요' },
  credit: '국립중앙박물관 3D 스캔(공공누리 1유형) · 명문 사진: 국립중앙박물관 · 색은 연출',
  height: 0.7,

  async preview() {
    const g = await ply('yeonga/yeonga.ply');
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xc9a35a, metalness: 0.85, roughness: 0.38 }));
    m.rotation.x = -Math.PI / 2;
    return fitHeight(m, this.height);
  },

  async mount(ctx) {
    const lens = ctx.role === 'lens';
    // 11-26: 사진 판의 회색 배경(사진 속 배경)과, 글자가 나올 때 어두워지며 생기던 검은 면을 없앤다.
    //   back_alpha.png = 사진에서 광배만 오려 낸 마스크(금빛 vs 회청색 배경, 틈 메움, 가장자리 3px 안쪽),
    //   back_edges.json = 줄마다 사진 속 광배의 좌우 끝 → 3D 광배의 실제 좌우 끝에 맞춰 판을 줄별로 늘이고 줄인다.
    const [geo, photo, alpha, edges] = await Promise.all([ply('yeonga/yeonga.ply'), texture('yeonga/back_crop.jpg'),
      texture('yeonga/back_alpha.png', { srgb: false }), fetch(assetURL('yeonga/back_edges.json')).then(r => r.json()).catch(() => null)]);
    const [inkMask, inkBlur, boxes] = lens ? await Promise.all([texture('yeonga/inscription_mask.png', { srgb: false }), texture('yeonga/inscription_mask_blur.png', { srgb: false }), fetch(assetURL('yeonga/inscription_layout.json')).then(r => r.json())]) : [null, null, null];
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9a35a, metalness: 0.85, roughness: 0.38 });
    const baseColor = mat.color.clone();
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;
    const art = new THREE.Group(); art.add(mesh); art.rotation.x = -Math.PI / 2; // 파일 좌표 그대로 담는 그룹
    const holder = fitHeight(art, this.height);
    ctx.root.add(holder);
    const S = holder.userData.fitScale;

    // 광배 뒷면 높이별 윤곽(파일 y의 최댓값) — 사진 판을 뒷면 곡률에 맞춰 휜다
    const pos = geo.attributes.position, BINS = 40, prof = new Float32Array(BINS + 1).fill(-1e9);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i); if (z < HALO.z0 - 2) continue;
      const b = Math.min(BINS, Math.max(0, Math.round((z - HALO.z0) / HALO.h * BINS)));
      if (Math.abs(pos.getX(i) - HALO.cx) < HALO.w * 0.45 && pos.getY(i) > prof[b]) prof[b] = pos.getY(i);
    }
    for (let b = 0; b <= BINS; b++) if (prof[b] < -1e8) prof[b] = b ? prof[b - 1] : 16;
    const backY = (v) => { const f = Math.min(BINS, Math.max(0, v * BINS)), i = Math.floor(f), j = Math.min(BINS, i + 1); return prof[i] + (prof[j] - prof[i]) * (f - i) + 1.5; };
    // 높이별 3D 광배 뒷면의 실제 좌우 끝(파일 x). 뒷면 가까이(prof-8mm 안쪽)의 꼭짓점만 본다(앞의 불신은 빠진다)
    const xMax = new Float32Array(BINS + 1).fill(-1e9), xMin = new Float32Array(BINS + 1).fill(1e9);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i); if (z < HALO.z0 - 2 || z > HALO.z0 + HALO.h + 2) continue;
      const b = Math.min(BINS, Math.max(0, Math.round((z - HALO.z0) / HALO.h * BINS)));
      if (pos.getY(i) < prof[b] - 8) continue;
      const x = pos.getX(i); if (x > xMax[b]) xMax[b] = x; if (x < xMin[b]) xMin[b] = x;
    }
    for (let b = 0; b <= BINS; b++) if (xMax[b] < -1e8) { xMax[b] = b ? xMax[b - 1] : HALO.cx + HALO.w * 0.3; xMin[b] = b ? xMin[b - 1] : HALO.cx - HALO.w * 0.3; }
    const med3 = (a) => Float32Array.from(a, (_, i) => { const w = [a[Math.max(0, i - 1)], a[i], a[Math.min(a.length - 1, i + 1)]].sort((p, q) => p - q); return w[1]; });
    const xHi = med3(xMax).map(x => x - 0.6), xLo = med3(xMin).map(x => x + 0.6);   // 0.6mm 안쪽: 사진이 광배 밖으로 삐져나오지 않게
    const pe = (edges?.rows || []).slice();
    for (let r = 0; r <= BINS; r++) if (!pe[r]) pe[r] = pe[r - 1] || pe.find(Boolean) || [0, 1];
    for (let r = BINS; r >= 0; r--) if (!edges?.rows?.[r] && r < BINS && edges?.rows?.[r + 1]) pe[r] = edges.rows[r + 1];
    /** 사진 좌표(u, v) → 판 위 파일 x: 그 줄의 사진 속 광배 끝(uL~uR)을 3D 광배 끝(xHi~xLo)에 맞춘다 */
    const xAt = (u, v) => {
      const f = Math.min(BINS, Math.max(0, v * BINS)), i = Math.floor(f), j = Math.min(BINS, i + 1), k = f - i;
      const at = (r) => { const [uL, uR] = pe[r], t = (u - uL) / Math.max(1e-3, uR - uL); return xHi[r] - (xHi[r] - xLo[r]) * t; };
      return at(i) * (1 - k) + at(j) * k;
    };

    // 사진 판(파일 +y를 향함). 뒤에서 볼 때 오른쪽 = 파일 -x. 줄마다 사진의 광배 폭을 3D 광배 폭에 맞춰 놓는다
    const SX = 16, SY = BINS, vtx = [], uvs = [], idx = [];
    for (let r = 0; r <= SY; r++) for (let c = 0; c <= SX; c++) {
      const v = r / SY, [uL, uR] = pe[r], u = uL + (uR - uL) * (c / SX);
      vtx.push(xHi[r] - (xHi[r] - xLo[r]) * (c / SX), backY(v), HALO.z0 + v * HALO.h); uvs.push(u, v);
    }
    for (let r = 0; r < SY; r++) for (let c = 0; c < SX; c++) { const a = r * (SX + 1) + c, b = a + 1, d = a + SX + 1, e = d + 1; idx.push(a, b, d, b, e, d); } // 법선 +y(뒤쪽)
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(vtx, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); pg.setIndex(idx); pg.computeVertexNormals();
    const pmat = new THREE.MeshStandardMaterial({ map: photo, alphaMap: alpha, transparent: true, opacity: 0.95, roughness: 0.7, metalness: 0.2, side: THREE.FrontSide, depthWrite: false }); // 앞에서는 안 보이게(배경 없는 마스크)
    pmat.color.setScalar(0.86);   // 배경을 뺀 사진이 판 전체를 덮으므로 살짝 눌러 금속 광택과 어울리게
    const back = new THREE.Mesh(pg, pmat); art.add(back);
    // 뒤쪽 은은한 테두리 빛(양쪽 공통, 정적)
    const rim = new THREE.PointLight(0xffc98a, 0.5, 1.2, 2); rim.position.set(0, this.height * 0.65, -0.35); ctx.root.add(rim);

    const photoBase = pmat.color.clone(); let dim = 0, dimTarget = 0;
    let target = 0;
    // 11-28: 첫 드래그 → 자동 180° 회전(입력 무시) → 명문 모션 → 이후 자유 회전. auto: 'pending' | 'spin' | 'free'
    let auto = 'pending', doneCalled = false;
    const disposables = [geo, mat, pg, pmat, photo, alpha];
    const cleanup = [() => ctx.root.remove(holder), () => ctx.root.remove(rim)];

    // ---------- lens 전용 숨은 층 ----------
    let ring = null, ringT = 0, dragged = false, backT = 0, phase = 'idle', phT = 0, shown = 0, lastSend = 0;
    let down = null; const glyphs = []; let dark = null, ink = null;
    const boxAt = (ci, ri) => boxes.find(b => b.col === ci + 1 && b.row === ri + 1);
    if (lens) {
      // 바닥 회전 화살표 힌트
      const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
      x.strokeStyle = '#f3d9a4'; x.lineWidth = 7; x.lineCap = 'round';
      x.beginPath(); x.arc(128, 128, 104, 0.3, Math.PI * 1.75); x.stroke();
      const ax = 128 + 104 * Math.cos(Math.PI * 1.75), ay = 128 + 104 * Math.sin(Math.PI * 1.75);
      x.beginPath(); x.moveTo(ax - 22, ay - 6); x.lineTo(ax + 4, ay + 2); x.lineTo(ax - 4, ay + 26); x.stroke();
      const rt = new THREE.CanvasTexture(c); rt.colorSpace = THREE.SRGBColorSpace;
      ring = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshBasicMaterial({ map: rt, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.003; ctx.root.add(ring);
      disposables.push(rt, ring.geometry, ring.material); cleanup.push(() => ctx.root.remove(ring));

      // 실제 새김선 발광 판(사진 판과 같은 형상·UV)
      const order = []; COLS.forEach((col, ci) => [...col].forEach((_, ri) => order.push(boxAt(ci, ri))));
      ink = new THREE.Mesh(pg, new THREE.ShaderMaterial({
        uniforms: { uMask: { value: inkMask }, uMaskBlur: { value: inkBlur }, uAlpha: { value: 0 },
          uBox: { value: order.map(b => new THREE.Vector4(b.x0, b.y0, b.x1, b.y1)) }, uProg: { value: new Array(47).fill(0) }, uFlash: { value: new Array(47).fill(0) } },
        vertexShader: INK_VS, fragmentShader: INK_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      ink.renderOrder = 5; ink.visible = false; art.add(ink);
      disposables.push(inkMask, inkBlur, ink.material);
      // 글자 47개(날아오를 글자: 각자 사진 속 새긴 자리·크기에서 출발)
      const gGeo = new THREE.PlaneGeometry(1, 1); disposables.push(gGeo);
      COLS.forEach((col, ci) => [...col].forEach((ch, ri) => {
        const t = glyphTexture(ch);
        const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
        const g = new THREE.Mesh(gGeo, m); g.renderOrder = 999; g.visible = false;
        const b = boxAt(ci, ri), u = (b.x0 + b.x1) / 2, v = 1 - (b.y0 + b.y1) / 2;
        const size = Math.max((b.x1 - b.x0) * HALO.w * 0.95, (b.y1 - b.y0) * HALO.h) * 1.1;
        g.userData = { ci, ri, v, xf: xAt(u, v), size };
        glyphs.push(g); disposables.push(t, m);
      }));
      // 배경을 어둡게 하는 카메라 앞 판
      dark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
      dark.renderOrder = 998; dark.visible = false; ctx.scene.add(dark);
      disposables.push(dark.geometry, dark.material); cleanup.push(() => ctx.scene.remove(dark));
    }
    const placeOnHalo = (g) => {
      const { v, xf } = g.userData; if (g.parent !== art) art.add(g);
      g.position.set(xf, backY(v) + 0.3, HALO.z0 + v * HALO.h);
      // 평면(+z 법선)을 파일 +y로, 뒤에서 보아 똑바로
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)));
      g.scale.setScalar(g.userData.size || GLYPH_MM);
    };
    const startReveal = () => {
      if (!lens || phase !== 'idle') return;
      auto = 'free';
      phase = 'reveal'; phT = 0; shown = 0;
      glyphs.forEach(g => { placeOnHalo(g); g.visible = false; g.material.opacity = 0; });
      dimTarget = 1; ink.visible = true; ink.material.uniforms.uAlpha.value = 1; ink.material.uniforms.uProg.value.fill(0); ink.material.uniforms.uFlash.value.fill(0);
      ctx.ui.hint('광배 뒷면에 새긴 글자 47자');
    };
    // 비행 목표: 카메라 앞 현대식 가로쓰기(4줄 13/13/13/8)
    const cam = ctx.camera, tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
    const layout = () => {
      cam.updateMatrixWorld();
      const rootW = ctx.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, this.height * 0.5, 0));
      const camP = cam.getWorldPosition(new THREE.Vector3()), q = cam.getWorldQuaternion(new THREE.Quaternion());
      const d = Math.max(0.3, camP.distanceTo(rootW) - 0.35);
      const viewH = 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov || 50) / 2), viewW = viewH * (cam.aspect || 1);
      const size = Math.min(0.78 * viewW / 13.6, 0.55 * viewH / (4 * 1.25));
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q), right = new THREE.Vector3(1, 0, 0).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const out = glyphs.map(g => {
        const { ci, ri } = g.userData, n = COLS[ci].length;
        const xx = (ri - (n - 1) / 2) * size * 1.05, yy = (1.5 - ci) * size * 1.25 + viewH * 0.12;
        return camP.clone().addScaledVector(fwd, d).addScaledVector(right, xx).addScaledVector(up, yy);
      });
      return { out, q, size, d, camP, fwd, viewW, viewH };
    };
    const startFly = () => {
      phase = 'fly'; phT = 0;
      glyphs.forEach(g => { g.visible = true; g.material.opacity = 0; ctx.scene.attach(g); g.userData.p0 = g.position.clone(); g.userData.q0 = g.quaternion.clone(); g.userData.s0 = g.scale.x; });
      dark.visible = true;
    };
    const reset = () => {
      phase = 'fade'; phT = 0; dimTarget = 0; ctx.ui.caption(''); ctx.ui.hint('옆으로 밀어 뒤를 돌려 보세요');
      target = 0; const ev = { type: 'rotate', y: 0 }; ctx.send({ ...ev, _local: true });
    };

    return {
      update(dt, t) {
        holder.rotation.y += (target - holder.rotation.y) * Math.min(1, dt * 5);
        if (lens) { dim += (dimTarget - dim) * Math.min(1, dt * 3); pmat.color.copy(photoBase).multiplyScalar(1 - 0.5 * dim); }
        if (!lens) return;
        ringT += dt;
        if (ring) { const o = dragged ? Math.max(0, ring.material.opacity - dt) : Math.min(0.55, ringT * 0.5) * (0.75 + 0.25 * Math.sin(t * 2)); ring.material.opacity = o; ring.rotation.z = t * 0.6; ring.visible = o > 0.01; }
        if (phase === 'idle') {
          if (Math.abs(wrap(holder.rotation.y)) > THREE.MathUtils.degToRad(150)) { backT += dt; if (backT > 0.8) { backT = 0; ctx.send({ type: 'reveal', _local: true }); startReveal(); } } else backT = 0;
        } else if (phase === 'reveal') {
          phT += dt;
          const U = ink.material.uniforms;
          for (let i = 0; i < 47; i++) {
            const a = phT - i * STEP;
            U.uProg.value[i] = Math.min(1, Math.max(0, a / 0.3));
            U.uFlash.value[i] = a > 0 ? Math.exp(-Math.pow((a - 0.15) / 0.1, 2)) : 0; // 짧은 '먹빛 번쩍'
          }
          shown = Math.min(47, Math.floor(phT / STEP) + 1);
          if (phT > 47 * STEP + 0.6) startFly();
        } else if (phase === 'fly' || phase === 'read') {
          phT += dt; const k = Math.min(1, phT / 1.6), e = k * k * (3 - 2 * k);
          const L = layout();
          glyphs.forEach((g, i) => {
            const kk = Math.min(1, Math.max(0, (phT - i * 0.012) / 1.6)), ee = kk * kk * (3 - 2 * kk);
            g.position.lerpVectors(g.userData.p0, L.out[i], ee); tmpQ.copy(g.userData.q0).slerp(L.q, ee); g.quaternion.copy(tmpQ);
            g.scale.setScalar(THREE.MathUtils.lerp(g.userData.s0, L.size, ee)); g.material.opacity = Math.min(1, Math.max(0, (phT - i * 0.012) / 0.35));
          });
          dark.position.copy(L.camP).addScaledVector(L.fwd, L.d + 0.05); dark.quaternion.copy(L.q); dark.scale.set(L.viewW * 3, L.viewH * 3, 1);
          ink.material.uniforms.uAlpha.value = Math.max(0, 1 - phT / 1.2); if (phT > 1.6) ink.visible = false;
          dark.material.opacity = 0.85 * e; mat.color.copy(baseColor).multiplyScalar(1 - 0.6 * e);
          if (phase === 'fly' && k >= 1) { phase = 'read'; ctx.ui.caption(CAPTION); ctx.ui.hint('화면을 누르면 돌아갑니다'); if (!doneCalled) { doneCalled = true; ctx.ui.done?.(); } }
        } else if (phase === 'fade') {
          phT += dt; const k = Math.min(1, phT / 0.8);
          glyphs.forEach(g => { g.material.opacity = 1 - k; });
          dark.material.opacity = 0.85 * (1 - k); mat.color.copy(baseColor).multiplyScalar(0.4 + 0.6 * k);
          if (k >= 1) { glyphs.forEach(g => { g.visible = false; g.parent?.remove(g); }); dark.visible = false; mat.color.copy(baseColor); phase = 'idle'; backT = -1.5; }
        }
      },
      apply(ev) {
        if (ev.type === 'rotate' && typeof ev.y === 'number') target = ev.y;
        if (ev.type === 'reveal' && lens && !ev._local) startReveal();
        if (ev.type === 'autoSpin' && typeof ev.y === 'number' && !(lens && ev._local)) { target = ev.y; if (auto === 'pending') auto = 'spin'; }
      },
      input(type, p) {
        if (!lens) return;
        if (type === 'down') { down = { x: p.x, y: p.y, moved: 0 }; return; }
        if (type === 'up') { if (down && down.moved < 0.02 && phase === 'read') reset(); down = null; return; }
        if (type !== 'move' || !down) return;
        down.moved += Math.abs(p.dx) + Math.abs(p.dy);
        if (phase !== 'idle' || auto === 'spin') return;
        dragged = true;
        if (auto === 'pending') {
          if (Math.abs(p.dx) < 1e-4) return;
          auto = 'spin'; target += Math.PI * Math.sign(p.dx);
          ctx.send({ type: 'autoSpin', y: target, _local: true });
          return;
        }
        target += p.dx * Math.PI * 2.2;
        const now = performance.now();
        if (now - lastSend > 50) { lastSend = now; ctx.send({ type: 'rotate', y: target, _local: true }); }
      },
      dispose() {
        cleanup.forEach(f => f()); glyphs.forEach(g => g.parent?.remove(g));
        disposables.forEach(d => d.dispose?.());
        if (lens) ctx.ui.caption('');
      },
    };
  },
};
