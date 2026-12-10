// 프로모션 영상용 결정적(deterministic) 렌더 페이지: window.renderAt(t) 로 한 프레임씩 그린다.
import * as THREE from 'three';
import { loadAll } from '../scenes/index.js';

const W = 1920, H = 1080, $ = (s) => document.querySelector(s);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('#gl').appendChild(renderer.domElement);

const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0e0a09); scene.fog = new THREE.Fog(0x0e0a09, 5.5, 11);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.05, 60);
scene.add(new THREE.HemisphereLight(0xffe2c4, 0x1a0d07, 0.6));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x3a1f12, roughness: 0.75 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 12), new THREE.MeshStandardMaterial({ color: 0x2a0d08, roughness: 0.95 }));
wall.position.set(0, 6, -3.2); scene.add(wall);

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  const g = x.createRadialGradient(256, 256, 0, 256, 256, 256);
  g.addColorStop(0, 'rgba(255,190,120,0.55)'); g.addColorStop(0.35, 'rgba(200,110,60,0.32)'); g.addColorStop(0.7, 'rgba(90,40,20,0.10)'); g.addColorStop(1, 'rgba(40,15,8,0)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const stand = new THREE.Group(); scene.add(stand);
const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.14, 64), new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.55, metalness: 0.15 }));
plinth.position.y = 0.07; plinth.castShadow = plinth.receiveShadow = true; stand.add(plinth);
const holder = new THREE.Group(); holder.position.y = 0.14; stand.add(holder);
const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
glow.position.set(0, 0.95, -0.7); glow.renderOrder = -1; stand.add(glow);
const spot = new THREE.SpotLight(0xfff0dc, 20, 7, Math.PI / 7, 0.6, 1.5); spot.position.set(0.25, 3.3, 1.5); spot.target = holder;
spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0004; stand.add(spot);

const ARTS = [
  ['bangasa', '만지지 마시오', '금동 반가사유상'], ['gima', '기울이지 마시오', '기마인물형 토기'], ['bell', '치지 마시오', '성덕대왕신종'],
  ['sundial', '플래시 비추지 마시오', '앙부일구'], ['incense', '불지 마시오', '청자 투각 칠보무늬 향로'],
  ['yeonga', '돌리지 마시오', '연가7년명 금동여래입상'], ['chart', '만지지 마시오', '천상열차분야지도 각석'], ['empty', '○○○ 마시오', '공개 예정 유물'],
];
const models = {};

// ---- 타임라인 ----
const SEG = [];
const add = (o) => SEG.push(o);
add({ type: 'title', d: 4.6 });
add({ type: 'text', d: 5.6, a: '박물관에는 오래된 감상의 레시피가 있습니다.\n조용히, 한 걸음 떨어져, 유리 너머로 볼 것.' });
add({ type: 'text', d: 5.0, a: '그리고 유물 앞에는 늘 같은 문장이 놓여 있습니다.', b: '만지지 마시오.' });
add({ type: 'text', d: 5.4, a: '종은 울리라고, 향로는 피우라고,\n해시계는 그림자를 읽으라고 만들어졌습니다.' });
ARTS.forEach(([k, rule, name], i) => add({ type: 'art', d: 3.6, k, rule, name, no: k === 'empty' ? 'COMING SOON' : String(i + 1).padStart(2, '0') + ' / 07' }));
add({ type: 'text', d: 5.4, a: '「만지지 마시오」는 잠들어 있던 쓰임을 꺼내\n다시 손끝 위에 올려 둡니다.' });
add({ type: 'end', d: 5.2 });
let acc = 0; for (const s of SEG) { s.t0 = acc; acc += s.d; }
window.DURATION = acc;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (x) => 1 - Math.pow(1 - clamp(x), 3);
function typeHTML(str, n) {
  let i = 0, out = '';
  for (const ch of Array.from(str)) {
    if (ch === '\n') { out += '<br>'; continue; }
    out += i < n ? ch : `<span class="h">${ch}</span>`; i++;
  }
  return out;
}
const count = (s) => Array.from(s).filter(c => c !== '\n').length;
const typed = (el, str, t, t0, cps) => { const n = Math.floor((t - t0) * cps); el.innerHTML = typeHTML(str, n); return t0 + count(str) / cps; };
function show(id) { for (const el of document.querySelectorAll('#ui>div')) { el.style.display = 'none'; el.classList.remove('center'); } const e = $(id); e.style.display = 'block'; if (id !== '#uArt') e.classList.add('center'); }

function frame(t) {
  const s = SEG.find(x => t >= x.t0 && t < x.t0 + x.d) || SEG[SEG.length - 1];
  const u = t - s.t0, out = s.d - u;
  $('#fade').style.opacity = String(Math.max(1 - clamp(u / 0.45), 1 - clamp(out / 0.45)));
  stand.visible = s.type === 'art';
  if (s.type === 'title') {
    show('#uTitle'); $('#ttA').style.opacity = String(ease((u - 0.2) / 1.2)); $('#ttA').style.transform = `translateY(${(1 - ease((u - 0.2) / 1.2)) * 24}px)`;
    typed($('#dnt'), 'DO NOT TOUCH', u, 1.5, 14);
  } else if (s.type === 'text') {
    show('#uText'); const e = typed($('#txt'), s.a, u, 0.45, 15);
    if (s.b) typed($('#txt2'), s.b, u, e + 0.5, 7); else $('#txt2').innerHTML = '';
  } else if (s.type === 'end') {
    show('#uEnd'); $('#ttB').style.opacity = String(ease((u - 0.2) / 1.2)); $('#ttB').style.transform = `scale(${0.96 + 0.04 * ease((u - 0.2) / 1.2)})`;
    const e = typed($('#team'), '봉가니 (Bongani)', u, 1.3, 12); typed($('#date'), '2026 ATC · 11.26 – 11.29', u, e + 0.2, 16);
  } else {
    show('#uArt');
    for (const k in models) models[k].visible = k === s.k;
    const inP = ease(u / 1.1);
    stand.position.x = -0.8 - (1 - inP) * 2.4;                // 왼쪽에서 미끄러져 들어온다
    holder.rotation.y = -0.55 + 0.55 * ease(u / 1.4) + 0.06 * u; // 들어오며 돌아서고, 이후 아주 천천히 돈다
    glow.material.opacity = 0.25 + 0.75 * ease((u - 0.3) / 1.0);
    spot.intensity = 8 + 22 * ease((u - 0.15) / 0.8);
    $('#no').innerHTML = typeHTML(s.no, Math.floor((u - 0.55) * 20));
    const e = typed($('#rule'), s.rule, u, 0.8, 11);
    typed($('#name'), s.name, u, e + 0.15, 14);
  }
  // 카메라: 아주 느린 밀어 들어가기
  const g = s.type === 'art' ? u / s.d : 0;
  camera.position.set(-0.1 + 0.1 * g, 0.98, 3.55 - 0.22 * g); camera.lookAt(0, 0.66, 0);
  renderer.render(scene, camera);
}

window.renderAt = (t) => new Promise((res) => { frame(t); requestAnimationFrame(() => requestAnimationFrame(() => res(true))); });

(async () => {
  try { await Promise.race([Promise.all([document.fonts.load('80px Cheongdo'), document.fonts.load('80px Kanibuk')]), new Promise(r => setTimeout(r, 6000))]); } catch {}
  const ctx = { THREE, role: 'preview', scene, camera, renderer, root: null, audio: null, size: { w: W, h: H }, native: null, send() {}, pick() { return []; }, ui: { hint() {}, caption() {} } };
  const scenes = await loadAll();
  await Promise.all(scenes.map(async (sc) => {
    try {
      const o = await sc.preview(ctx); const box = new THREE.Box3().setFromObject(o); const sz = box.getSize(new THREE.Vector3());
      const sc_ = Math.min(1.15 / (sz.y || 1), 0.95 / (sz.x || 1)); o.scale.multiplyScalar(sc_); o.position.y -= box.min.y * sc_;
      o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      o.visible = false; holder.add(o); models[sc.id] = o;
    } catch (e) { console.warn('preview failed', sc.id, e); }
  }));
  frame(0); window.__ready = true; document.title = 'ready';
})();
