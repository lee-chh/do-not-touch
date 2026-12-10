// 금동 반가사유상 — 「만지지 마시오」: iPad에서 문지른 자리가 손때로 닦여 반질반질 광이 난다(모니터에도 반영)
// 붓은 네이티브 앱 「01 손길의 시간」(SurfaceTrace)과 같다: 512px 흑백 UV 마스크에 반지름 8px·알파 0.11 방사형 붓을 2px 간격으로 덧칠(누적).
// 11-26 사용자: 하얗게 바래지 말고 광이 나게 → 마스크 값만큼 거칠기 0.58→0.14, 금속성 0.35→0.92, 도금색은 더 짙은 금빛(흰빛 X),
//   닦인 곳은 녹 아래 도금 금빛(원래 밝기 비례)으로, 은은한 따뜻한 반사 환경(PMREM)을 깔고 닦인 곳만 반사를 3.5배 더 받는다. 세부 법선은 살짝(25%)만 고르게.
import * as THREE from 'three';
import { packedMesh, fitHeight } from '../shared/loaders.js';

const SIZE = 512, BRUSH = 8 / 512, STRENGTH = 0.11;

function makeWear() {
  const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, SIZE, SIZE);
  const tex = new THREE.CanvasTexture(c); tex.flipY = true; tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  return { c, x, tex };
}

// MeshStandardMaterial에 Swift wearShader와 같은 식을 끼워 넣는다
function addWear(material, wearTex) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uWear = { value: wearTex };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uWear;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float worn = smoothstep(0.0, 0.85, texture2D(uWear, vMapUv).r);
        // 닦인 금: 녹·때가 벗겨져 도금의 금빛이 드러난다(흰빛이 아니라 원래 밝기를 따른 금색). 금속이라 이 색이 반사색이 된다
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 gold = vec3(0.86, 0.64, 0.30) * (0.55 + 0.9 * lum);
        diffuseColor.rgb = mix(diffuseColor.rgb, gold, worn * 0.75);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.14, worn);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.92, worn);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, worn * 0.25));')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\nradiance *= 1.0 + 3.5 * worn;\n#endif');
  };
  material.customProgramCacheKey = () => 'bangasa-polish';
  material.needsUpdate = true;
}

export default {
  id: 'bangasa',
  title: '금동 반가사유상',
  subtitle: '국보 · 삼국시대 6세기 중엽 무렵 · 국립중앙박물관 사유의 방',
  rule: '만지지 마시오',
  hint: { stage: 'iPad로 비추어 보세요', lens: '한 손가락으로 천천히 문질러 보세요' },
  credit: '국립중앙박물관 3D 스캔(공공누리 1유형) · 문질러 광이 난 자리는 관객의 손길이 남긴 가상 흔적',
  height: 0.9,

  async preview() {
    const mesh = await packedMesh('bangasa/bangasa.json', { color: 'bangasa/bangasa_col.jpg', normal: 'bangasa/bangasa_nor.jpg', zUp: true, material: { metalness: 0.55, roughness: 0.6 } });
    return fitHeight(mesh, 0.9);
  },

  async mount(ctx) {
    const wear = makeWear();
    const mesh = await packedMesh('bangasa/bangasa.json', { color: 'bangasa/bangasa_col.jpg', normal: 'bangasa/bangasa_nor.jpg', zUp: true, material: { metalness: 0.35, roughness: 0.58 } });
    addWear(mesh.material, wear.tex);
    // 은은한 따뜻한 반사 환경: 닦인(광난) 자리가 반짝이도록. 문지르지 않은 곳은 거칠기가 높아 거의 그대로 보인다
    let env = null;
    if (ctx.renderer) {
      const pm = new THREE.PMREMGenerator(ctx.renderer), es = new THREE.Scene();
      es.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(vec3(0.02, 0.012, 0.008), vec3(0.42, 0.30, 0.2), smoothstep(-0.3, 0.9, h)), 1.0); }' })));
      for (const [w, h, p, c] of [[2.2, 1.0, [1.8, 3, 2.6], [3.2, 2.5, 1.8]], [1.0, 2.2, [-3, 1.6, 1.4], [1.4, 1.05, 0.7]], [2.8, 0.4, [0, 2.6, -3.2], [1.6, 1.2, 0.8]]]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); es.add(m);
      }
      env = pm.fromScene(es, 0.03); pm.dispose(); es.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      mesh.material.envMap = env.texture; mesh.material.envMapIntensity = 0.45; mesh.material.needsUpdate = true;
    }
    const holder = fitHeight(mesh, this.height);
    ctx.root.add(holder);
    let rotTarget = 0, lastRotSend = 0;

    // 붓: 흰색 알파 0.11 → 투명, 반지름 8px. 이전 점과 가까우면 2px 간격으로 이어 칠한다(Swift SurfaceTrace.paint)
    let strokes = 0, lastSend = 0, dragging = false, prev = null, prevT = 0;
    const dab = (px, py, rad) => {
      const g = wear.x.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, `rgba(255,255,255,${STRENGTH})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      wear.x.fillStyle = g; wear.x.beginPath(); wear.x.arc(px, py, rad, 0, Math.PI * 2); wear.x.fill();
    };
    const paint = (u, v, r) => {
      const now = performance.now();
      const rad = Math.max(2, r * SIZE);
      const tx = u * SIZE, ty = (1 - v) * SIZE;
      if (prev && now - prevT < 250 && Math.hypot(prev.u - u, prev.v - v) < 0.08) {
        const sx = prev.u * SIZE, sy = (1 - prev.v) * SIZE;
        const steps = Math.max(1, Math.floor(Math.hypot(tx - sx, ty - sy) / 2));
        for (let i = 1; i <= steps; i++) { const t = i / steps; dab(sx + (tx - sx) * t, sy + (ty - sy) * t, rad); }
      } else dab(tx, ty, rad);
      prev = { u, v }; prevT = now;
      wear.tex.needsUpdate = true; strokes++;
    };
    const hitAt = (p) => { const h = ctx.pick(p.x, p.y, [mesh])[0]; return h && h.uv ? h : null; };
    if (ctx.role === 'lens' && /[?&]debug=1/.test(location.search)) window.__bangasa = { get strokes() { return strokes; } }; // 시험용
    return {
      update(dt) { // 두 손가락 수평 회전: 받은 목표 각도로 부드럽게(모니터·iPad 같이)
        const y = holder.rotation.y; holder.rotation.y = y + (rotTarget - y) * (1 - Math.exp(-dt * 10));
      },
      apply(ev) {
        if (ev.type === 'rub') paint(ev.u, ev.v, ev.r || BRUSH);
        if (ev.type === 'rotate') rotTarget = ev.y;
      },
      input(type, p) {
        // 두 손가락: 수평 회전(여래입상처럼, 모니터도 같이 돈다). 수직은 무시
        if (p.points && p.points.length >= 2) {
          dragging = false;
          // 손가락마다 move 이벤트가 오므로 두 손가락이면 0.9×2
          if (type === 'move' && Math.abs(p.dx) > 0) { rotTarget += p.dx * Math.PI * 0.9; const now = performance.now(); if (now - lastRotSend > 50) { lastRotSend = now; ctx.send({ type: 'rotate', y: rotTarget, _local: true }); } }
          return;
        }
        if (type === 'down') { dragging = true; }
        if (type === 'up') { dragging = false; return; }
        if (!dragging || (type !== 'move' && type !== 'down')) return;
        const h = hitAt(p); if (!h) return;
        const ev = { type: 'rub', u: h.uv.x, v: h.uv.y, r: BRUSH };
        this.apply({ ...ev, _local: true });
        const now = performance.now(); if (now - lastSend > 40) { lastSend = now; ctx.send({ ...ev, _local: true }); }
        if (strokes === 8) ctx.ui.hint('문지른 자리가 손때로 닦여 반질반질 광이 납니다');
      },
      dispose() { ctx.root.remove(holder); mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.normalMap?.dispose(); wear.tex.dispose(); mesh.material.dispose(); env?.dispose(); },
    };
  },
};
