// 모니터(stage): 타원 갤러리 → 방 입장 → iPad 렌즈 이벤트 반영
import * as THREE from 'three';
import { connect } from '../shared/net.js';
import { buildRoom } from '../shared/room.js';
import { textTexture } from '../shared/loaders.js';
import { createAmbient } from '../shared/ambient_light.js';
import { hoursStatus, hoursList, kst } from '../shared/schedule.js';
import { order, loadAll } from '../scenes/index.js';

const $ = (s) => document.querySelector(s);
window.__dbg = { events: 0, applied: 0, last: null };
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
let orient = 'landscape'; // 회전 모드는 끔(사용자 11-08: 세로는 창 비율에 맞춰 배치만 바꾼다). ?rotate=cw|ccw 로만 강제 회전
{ const r = new URLSearchParams(location.search).get('rotate'); if (r === 'cw') orient = 'portrait'; if (r === 'ccw') orient = 'portrait-ccw'; }
const rotated = () => (orient === 'portrait' || orient === 'portrait-ccw') && innerWidth > innerHeight; // 가로 창에서 세로 콘텐츠를 90° 돌려 표시
const ORIENTS = ['landscape', 'portrait', 'portrait-ccw'];
const ORIENT_LABEL = { landscape: '가로 화면', portrait: '세로 화면 ↻', 'portrait-ccw': '세로 화면 ↺' };
const viewSize = () => rotated() ? { w: innerHeight, h: innerWidth } : { w: innerWidth, h: innerHeight };
function applyOrient() {
  document.body.classList.toggle('rot', rotated() && orient === 'portrait');
  document.body.classList.toggle('rotccw', rotated() && orient === 'portrait-ccw');
  if (rotated()) { document.body.style.width = innerHeight + 'px'; document.body.style.height = innerWidth + 'px'; } else { document.body.style.width = ''; document.body.style.height = ''; }
  const { w, h } = viewSize(); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (cards.length) layoutForAspect();
  $('#orient').textContent = ORIENT_LABEL[orient] || '가로 화면';
  if (mode === 'room' && roomRoot && scenes[index]?.frame !== 'own') frameCamera(roomRoot, camera, { lift: 0.08 });
  announce();
}
const PERF = { dpr: Number(new URLSearchParams(location.search).get('dpr')) || Math.min(devicePixelRatio, 2), shadow: new URLSearchParams(location.search).get('shadow') !== '0', fps: new URLSearchParams(location.search).get('debug') === '1' };
renderer.setPixelRatio(PERF.dpr); renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = PERF.shadow; renderer.shadowMap.type = THREE.PCFSoftShadowMap; // ?shadow=0 으로 끌 수 있음(구형 GPU)
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 80);
window.__cam = camera; window.__roomRoot = () => roomRoot;
addEventListener('resize', () => applyOrient());

const audio = new (window.AudioContext || window.webkitAudioContext)();
let audioAllowed = true; // 주 화면(사람이 조작한 창)만 소리를 낸다. 시험 창(?silent=1)은 무음
const resumeAudio = () => { if (audioAllowed && audio.state !== 'running') audio.resume(); };
addEventListener('pointerdown', resumeAudio); addEventListener('keydown', resumeAudio);

// ---------- 상태 ----------
let mode = 'gallery'; // 'gallery' | 'room'
let index = 0, targetAngle = 0, angle = 0;
let scenes = [], cards = [];
let roomHandle = null, room = null, roomId = null, roomRoot = null;
let lensCount = 0;
let lastInput = performance.now(), attract = true; // 처음엔 저절로 돈다. 조작하면 멈추고, 1분 동안 조작이 없으면 다시 돈다
const IDLE_ATTRACT = 60000;
const N = order.length;
const EXIT = -1, NC = N;             // (퇴장 카드는 없앰: 모든 작품을 보면 「종료하시겠어요?」 창이 뜬다)
const IDLE_INTRO = 120000;           // 2분 동안 아무 조작이 없으면 처음 안내 화면으로(사용자 11-26)
let RX = 4.6, RZ = 2.6; // 타원 반지름(비율에 따라 바뀜)
const GAL = { camY: 1.5, camZ: 6.9, lookY: 1.25, fov: 42, cardScale: 1 };
/** 화면 비율에 맞춘 갤러리 배치: 세로 비율이면 궤도를 좁히고 카메라를 뒤·위로 물려 좌우 이웃 카드가 보이게 */
function layoutForAspect() {
  const a = camera.aspect;
  if (a >= 1.3) { RX = 3.4; RZ = 2.1; Object.assign(GAL, { camY: 1.45, camZ: 5.6, lookY: 1.0, fov: 42, cardScale: 1 }); }
  else if (a >= 0.9) { RX = 2.5; RZ = 1.9; Object.assign(GAL, { camY: 1.5, camZ: 5.2, lookY: 1.0, fov: 50, cardScale: 1 }); }
  else { RX = 2.55; RZ = 2.0; Object.assign(GAL, { camY: 1.4, camZ: 6.4, lookY: 0.15, fov: 44, cardScale: 1 }); } // 세로(11-26 사용자): 원을 넓혀 앞 작품이 화면 가운데(31~66%), 양옆은 가장자리에 살짝만
  camera.fov = GAL.fov; camera.updateProjectionMatrix();
  for (const c of cards) c.scale.setScalar(GAL.cardScale);
  if (mode !== 'room') { camera.position.set(0, GAL.camY, GAL.camZ); camera.lookAt(0, GAL.lookY, 0); }
}

const net = connect({
  role: 'stage',
  onStatus: (s) => { $('#dotNet').classList.toggle('on', s === 'connected'); $('#stNet').textContent = s === 'connected' ? '서버 연결' : '서버 끊김'; if (s === 'connected') announce(); },
  onState: (st) => { audioAllowed = !SILENT && (!st.primary || st.primary === net.id); if (!audioAllowed && audio.state === 'running') audio.suspend(); else if (audioAllowed && audio.state === 'suspended' && (performance.now() - lastInput) < 600000) audio.resume().catch(() => {}); if ((st.lens || 0) !== lensCount) logEv('lens', { n: st.lens || 0 }); lensCount = st.lens || 0; if (introOn && tStep === 3) renderIntro(); $('#dotLens').classList.toggle('on', st.lens > 0); $('#stLens').textContent = st.lens > 0 ? '렌즈 연결됨' : ('렌즈 대기 · iPad 주소 ' + (lensAddr || '확인 중')); },
  onEvent: (rid, ev, mine) => { window.__dbg.events++; window.__dbg.last = ev; if (ev?.type === '__tutTap') { if (introOn && tStep === 3) tutAdvance(3); return; } if (ev?.type === '__tut' || ev?.type === '__hours') return; if (ev?.type === '__exit') { if (mode === 'room' && rid === roomId) { roomAct('__exit'); lastInput = performance.now(); attract = false; exitRoom(); } return; } if (typeof ev?.type === 'string' && ev.type.startsWith('__')) { if (mode === 'room' && rid === roomId && !mine) roomAct(ev.type); return; } if (mode === 'room' && rid === roomId && roomHandle && !(mine && ev._local)) { window.__dbg.applied++; lastInput = performance.now(); if (!mine) roomAct(ev.type); roomHandle.apply(ev); } }, // iPad 조작도 '반응'으로 친다(방에서 4분 무조작 시 갤러리로)
});
/** 콘텐츠(body) 좌표 → 실제 화면 좌표 */
function bodyToScreen(x, y) {
  if (!rotated()) return [x, y];
  return orient === 'portrait' ? [innerWidth - y, x] : [y, innerHeight - x];
}
/** 네 모서리 QR 마커와 콘텐츠 네 귀퉁이의 실제 화면 정규화 좌표(0..1) */
function markerLayout() {
  const n = ([x, y]) => [+(x / innerWidth).toFixed(4), +(y / innerHeight).toFixed(4)];
  const { w: bw, h: bh } = viewSize();
  const markers = [];
  for (let i = 1; i <= 4; i++) {
    const el = $('#fid' + i); if (!el) continue;
    const s = el.offsetWidth, l = el.offsetLeft, t = el.offsetTop; // body 좌표(회전 전)
    const own = [[l, t], [l + s, t], [l + s, t + s], [l, t + s]]; // QR 자체 기준 TL,TR,BR,BL
    markers.push({ id: 'DNT' + i, pts: own.flatMap(c => n(bodyToScreen(c[0], c[1]))) });
  }
  const corners = [[0, 0], [bw, 0], [bw, bh], [0, bh]].flatMap(c => n(bodyToScreen(c[0], c[1])));
  return { markers, corners };
}
const SHOW_MARKERS = new URLSearchParams(location.search).get('markers') === '1';
const SILENT = new URLSearchParams(location.search).get('silent') === '1'; // 시험용: 서버 상태를 바꾸지 않음
if (SHOW_MARKERS) document.body.classList.add('markers');
if (SILENT) { const b = document.createElement('div'); b.textContent = '시험용 창 · iPad와 연동 안 됨 (주소의 ?silent=1을 지우세요)'; b.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:60;background:#7a1f12;color:#ffe1c8;font-size:13px;padding:6px 14px;border-radius:999px;letter-spacing:.05em'; document.body.appendChild(b); }
function announce(user = false) { if (SILENT) return; const { w, h } = viewSize(); const lay = SHOW_MARKERS ? markerLayout() : { markers: [], corners: [0, 0, 1, 0, 1, 1, 0, 1] }; net.view(mode, index, mode === 'room' ? roomId : null, { user, aspect: w / h, orient: w >= h ? 'landscape' : 'portrait', markers: lay.markers, corners: lay.corners }); }
let lensAddr = '';
fetch('/api/info').then(r => r.json()).then(info => { lensAddr = info.lens?.[0] || ''; if ($('#stLens').textContent.startsWith('렌즈 대기')) $('#stLens').textContent = '렌즈 대기 · iPad 주소 ' + lensAddr; }).catch(() => {});

// ---------- 갤러리 ----------
const galleryScene = new THREE.Scene();
galleryScene.fog = new THREE.FogExp2(0x070302, 0.07);
const galleryRoom = buildRoom({ scene: galleryScene, width: 16, depth: 18, height: 5, plinth: { w: 0.01, d: 0.01, h: 0.01 }, stars: 2600, plinthZ: 0 });
galleryRoom.plinth.visible = false; galleryRoom.spot.intensity = 0;
const ring = new THREE.Group(); galleryScene.add(ring);
const cardMat = new THREE.MeshStandardMaterial({ color: 0x1b1714, roughness: 0.7, metalness: 0.1 });
const cardBackMat = new THREE.MeshStandardMaterial({ color: 0x0e0b09, roughness: 0.9 });

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  const g = x.createRadialGradient(256, 256, 0, 256, 256, 256);
  g.addColorStop(0, 'rgba(255,190,120,0.55)'); g.addColorStop(0.35, 'rgba(200,110,60,0.32)'); g.addColorStop(0.7, 'rgba(90,40,20,0.10)'); g.addColorStop(1, 'rgba(40,15,8,0)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const glowTex = glowTexture();
function makeCard(sc, i) {
  // 사각 패널 대신: 둥근 좌대 + 유물 + 뒤의 원형 흐림 빛 배경 (유물들이 가깝게 모일 수 있다)
  const g = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.14, 48), new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.55, metalness: 0.15 }));
  plinth.position.y = 0.07; plinth.castShadow = plinth.receiveShadow = true; g.add(plinth);
  const holder = new THREE.Group(); holder.position.set(0, 0.14, 0); g.add(holder); g.userData.holder = holder;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.set(0, 0.95, -0.55); glow.renderOrder = -1; g.add(glow); g.userData.glow = glow;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.18), new THREE.MeshBasicMaterial({ map: textTexture(sc.title, { font: '500 104px "Kanibuk", "Apple SD Gothic Neo", sans-serif', width: 2048, height: 256 }), transparent: true, depthWrite: false }));
  label.position.set(0, -0.08, 0.5); label.rotation.x = -0.35; g.add(label);
  const rule = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.15), new THREE.MeshBasicMaterial({ map: textTexture(sc.rule || '', { font: '400 84px "Kanibuk", "Apple SD Gothic Neo", sans-serif', color: '#ffb270', width: 2048, height: 256 }), transparent: true, depthWrite: false }));
  rule.position.set(0, 1.75, -0.1); g.add(rule); g.userData.rule = rule;
  const spot = new THREE.SpotLight(0xfff0dc, 16, 6, Math.PI / 7, 0.65, 1.5); spot.position.set(0.2, 3.2, 1.4); spot.target = holder; spot.castShadow = true; spot.shadow.mapSize.set(512, 512); g.add(spot);
  g.userData.angle = (i / NC) * Math.PI * 2;
  return g;
}
function layoutRing() {
  for (let i = 0; i < cards.length; i++) {
    const a = cards[i].userData.angle - angle; // 0 = 정면
    const x = Math.sin(a) * RX, z = Math.cos(a) * RZ; // 정면 카드가 +z(카메라 쪽)
    cards[i].position.set(x, 0, z);
    cards[i].rotation.y = Math.atan2(x, z); // 카메라(원점 밖 +z)를 바라보게: 바깥쪽 법선
    const front = 0.5 + 0.5 * Math.cos(a); const gl = cards[i].userData.glow; if (gl) gl.material.opacity = 0.35 + 0.65 * front * front;
  }
}
camera.position.set(0, 1.5, 6.9);

async function setupGallery() {
  try { await Promise.race([document.fonts.load('84px "Kanibuk"'), new Promise(r => setTimeout(r, 4000))]); } catch {}
  scenes = await loadAll();
  $('#loadingText').textContent = '미리보기 준비 중';
  cards = scenes.map((sc, i) => makeCard(sc, i));
  cards.forEach(c => ring.add(c));
  layoutForAspect();
  layoutRing();
  const ctx = baseCtx('preview');
  await Promise.all(scenes.map(async (sc, i) => {
    try { const o = await sc.preview(ctx); const box = new THREE.Box3().setFromObject(o); const h = box.getSize(new THREE.Vector3()).y || 1; const s = Math.min(1.15 / h, 1.1 / (box.getSize(new THREE.Vector3()).x || 1)); o.scale.multiplyScalar(s); o.position.y -= box.min.y * s; cards[i].userData.holder.add(o); const top = cards[i].userData.holder.position.y + new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).y; cards[i].userData.rule.position.y = top + 0.2; }
    catch (e) { console.warn('preview failed', sc.id, e); }
  }));
  updateGalleryTitle();
  $('#loading').classList.add('off');
}
function baseCtx(role, root = null) {
  const raycaster = new THREE.Raycaster();
  return {
    THREE, role, scene: mode === 'room' ? roomScene : galleryScene, camera, renderer, root, audio, size: { w: innerWidth, h: innerHeight }, native: null,
    send: (ev) => net.event(roomId, ev),
    pick: (x, y, objects) => { raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, -(y * 2 - 1)), camera); return raycaster.intersectObjects(objects, true); },
    ui: { hint: (t) => { $('#cHint').textContent = t; }, caption: () => {} },
  };
}
function updateGalleryTitle() {
  if (index === EXIT) { $('#galleryTitle').textContent = '관람 마치기'; $('#galleryNo').textContent = '누르면 다음 관람객을 위해 처음 안내 화면으로 돌아갑니다'; }
  else { const sc = scenes[index]; $('#galleryTitle').textContent = sc?.title || ''; $('#galleryNo').textContent = `${index + 1} / ${N} · ${sc?.rule || ''}`; }
  if (mode === 'gallery' && !introOn) setHelp('gallery');
}
/** 아래쪽 조작 안내(또렷한 띠) */
function setHelp(kind) {
  const sep = '<span class="sep"></span>';
  $('#help').innerHTML = kind === 'room' ? `<b>두 손가락 아래로</b> 갤러리${sep}<b>iPad</b>로 비추어 봅니다`
    : index === EXIT ? `<b>눌러서</b> 관람 마치고 처음 화면으로${sep}<b>두 손가락으로 옆으로 쓸어서</b> 작품 넘기기`
    : `<b>옆으로 쓸어서</b> 작품 넘기기${sep}<b>눌러서</b> 들어가기` + (visited.size >= END_HINT_AT ? `${sep}오른쪽 아래 <b>관람 마치기</b>` : '');
}
// ---------- 관람 기록(오프라인): 전시용 맥의 ~/Library/Application Support/만지지마시오/기록/events.jsonl 에 쌓는다 ----------
// 서버(/api/log)로 못 보내면 이 화면의 저장소에 모아 두었다가 15초마다 다시 보낸다. 사람을 알아볼 정보는 담지 않는다.
// 이벤트: app_start · intro · visit_start(튜토리얼 완료=방문 1) · room_enter/room_exit(dur 초) · visit_end(reason·rooms·dur) ·
//         guestbook · lens(iPad 연결 수 변화) · hours(관람 시간 열림/닫힘) · alive(10분마다 상태)
const LOGQ = 'dnt_log_queue';
let logQ = []; try { logQ = JSON.parse(localStorage.getItem(LOGQ) || '[]'); } catch {}
let logBusy = false, logTimer = 0, visitId = null, visitAt = 0, roomAt = 0, visitRooms = [];
function logEv(type, data = {}) {
  if (SILENT) return;
  logQ.push({ type, at: kst().stamp, ms: Date.now(), ...data });
  if (logQ.length > 5000) logQ.splice(0, logQ.length - 5000);
  try { localStorage.setItem(LOGQ, JSON.stringify(logQ)); } catch {}
  flushLog();
}
async function flushLog() {
  if (logBusy || !logQ.length) return; logBusy = true;
  const batch = logQ.slice(0, 200);
  try {
    const r = await fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events: batch }) });
    if (r.ok) { logQ.splice(0, batch.length); try { localStorage.setItem(LOGQ, JSON.stringify(logQ)); } catch {} }
  } catch {}
  logBusy = false;
  clearTimeout(logTimer); if (logQ.length) logTimer = setTimeout(flushLog, 15000);
}
const newVisitId = () => kst().stamp.replace(/[- :]/g, '').slice(2) + '-' + Math.random().toString(36).slice(2, 6);
function visitStart(how) { if (visitId) visitEnd('restart'); visitId = newVisitId(); visitAt = Date.now(); visitRooms = []; visitNav = 0; logEv('visit_start', { visit: visitId, how, tut: Math.round((Date.now() - introAt) / 1000) }); }
function visitEnd(reason) { if (!visitId) return; logEv('visit_end', { visit: visitId, reason, rooms: visitRooms.length, uniq: new Set(visitRooms).size, nav: visitNav, dur: Math.round((Date.now() - visitAt) / 1000) }); visitId = null; }
setInterval(() => logEv('alive', { mode, room: roomId, lens: lensCount, bgm: bgm.on, open: !closedOn, intro: introOn, promo: promoOn }), 300000);
// 작품 방 안 iPad 조작을 종류별로 센다(방에서 나올 때 room_exit에 acts·first(첫 조작까지 초)로 남김). 갤러리 넘김 수는 방문 끝에 nav로.
let roomActs = {}, roomFirstAct = null, visitNav = 0;
function roomAct(type) { if (!type) return; roomActs[type] = (roomActs[type] || 0) + 1; if (roomFirstAct == null) roomFirstAct = Math.round((Date.now() - roomAt) / 100) / 10; }
// ---------- 시계 보정: 맥 앱이 인터넷 시각과 비교한 차이(/api/time)를 받아 관람 시간 판단·기록 시각에 반영(맥 시계·시간대 설정이 틀려도 정확하게) ----------
let clockOffset = 0;
async function syncClock() {
  try {
    const r = await fetch('/api/time', { cache: 'no-store' }); if (!r.ok) return;
    const j = await r.json();
    if (j && Number.isFinite(j.offset)) {
      const off = Math.round(j.offset);
      if (Math.abs(off - clockOffset) > 1500) { logEv('clock', { offset: off, src: j.src || null }); }
      clockOffset = Math.abs(off) > 1500 ? off : 0;
      globalThis.__dntNow = clockOffset ? () => Date.now() + clockOffset : undefined;
      checkHours();
    }
  } catch {}
}
setInterval(syncClock, 600000); setTimeout(syncClock, 1500);
function hoursText() {
  const s = hoursStatus();
  return s.open ? `운영 중 · ${s.closeAt}까지` : s.ended ? '전시 종료' : s.next ? `마감 · 다음 ${s.next.label} ${s.next.open}` : '마감';
}
// ---------- 관람 시간(shared/schedule.js, 한국 시간): 시간 밖이면 「지금은 관람 시간이 아닙니다」 화면. 운영자는 Shift+Ctrl+O로 잠깐 열 수 있다 ----------
let closedOn = false, staffOpen = false, hoursTimer = 0;
function hoursBroadcast() {
  if (SILENT) return;
  try { net.event('__intro', { type: '__hours', open: !closedOn }); } catch {}
  clearTimeout(hoursTimer); hoursTimer = setTimeout(hoursBroadcast, 10000);
}
function renderClosed(s) {
  $('#clTitle').textContent = s.ended ? '전시가 끝났습니다' : '지금은 관람 시간이 아닙니다';
  $('#clNext').textContent = s.ended ? '찾아 주셔서 감사합니다' : s.next ? `다음 관람 · ${s.next.label} ${s.next.open}부터` : '';
  $('#clHours').innerHTML = hoursList().map((t) => `<li>${t}</li>`).join('');
}
function checkHours() {
  const s = hoursStatus(), shut = !s.open && !staffOpen;
  if (shut !== closedOn) {
    closedOn = shut; document.body.classList.toggle('closedOn', closedOn);
    logEv('hours', { open: !closedOn, staff: staffOpen });
    if (closedOn) { closePops(); if (mode === 'room') exitRoom(true); visitEnd('closed'); if (!introOn) showIntro(); attract = false; }
    else { lastInput = performance.now(); if (!introOn) showIntro(); }
    hoursBroadcast();
  }
  if (closedOn) renderClosed(s);
}
setInterval(checkHours, 15000);
setInterval(() => { const el = $('#stHours'); if (el) el.textContent = hoursText(); }, 5000);
// ---------- 처음 안내(튜토리얼): 네 동작을 순서대로 다 해야 관람이 시작된다 ----------
// 0 옆으로 쓸기 → 1 누르기 → 2 아래로 쓸기 → 3 iPad 화면의 동그라미 누르기(iPad가 없으면 트랙패드 누르기) → 4 시작
let introOn = false, tStep = 0, introAccX = 0, introAccY = 0, introLock = 0, introIdle = 0, tutTimer = 0;
const TRY = [
  '1  두 손가락으로 트랙패드를 옆으로 쓸어 넘깁니다',
  '2  트랙패드를 눌러 봅니다',
  '3  두 손가락으로 아래로 쓸어 봅니다',
  '4  옆 iPad 화면의 원을 눌러 봅니다',
  '관람을 시작합니다',
];
function renderIntro() {
  for (let k = 0; k < 4; k++) { const el = $('#is' + (k + 1)); el.classList.toggle('now', tStep === k); el.classList.toggle('done', tStep > k); }
  $('#inTry').textContent = tStep === 3 && lensCount === 0 ? '4  iPad가 연결되지 않았습니다. 트랙패드를 누르면 넘어갑니다' : TRY[tStep];
}
/** iPad에 지금 단계를 알린다(4단계면 iPad 화면에 누를 동그라미가 뜬다). 늦게 붙은 iPad를 위해 2.5초마다 다시 */
function tutBroadcast() {
  if (SILENT) return;
  try { net.event('__intro', { type: '__tut', step: introOn && introPhase === 'tut' ? tStep : -1 }); } catch {}
  clearTimeout(tutTimer); if (introOn) tutTimer = setTimeout(tutBroadcast, 2500);
}
function tutAdvance(from) {
  if (!introOn || tStep !== from) return;
  tStep = from + 1; renderIntro(); tutBroadcast();
  logEv('tut', { step: tStep, sec: Math.round((Date.now() - introAt) / 100) / 10 });
  if (tStep >= 4) setTimeout(() => { if (introOn && tStep >= 4) closeIntro('tutorial'); }, 1500);
}
function tutNudge() { const el = $('#is' + (tStep + 1)); if (!el) return; el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge'); }
function showIntro() {
  if (visitId) visitEnd('reset');
  logEv('intro');
  introOn = true; tStep = 0; introAccX = introAccY = 0; attract = true; visited.clear(); askedEnd = false;
  closePops(); document.body.classList.add('introOn'); renderIntro(); setPhase('saver');
}
// 처음 안내의 단계: saver(화면 보호기: 작품만 천천히 돈다) → door(트랙패드에 손이 닿으면 「입장하기」 첫 화면)
//   → promo(입장하면 홍보 영상) → tut(네 동작 튜토리얼). door에서 1분, tut에서 1분 30초 아무 조작이 없으면 다시 saver.
let introPhase = 'saver', wakeMove = 0;
function setPhase(ph) {
  introPhase = ph; for (const k of ['saver', 'door', 'tut']) document.body.classList.toggle('ph-' + k, ph === k);
  if (ph === 'saver') attract = true;
  tutBroadcast();
}
$('#enterBtn').addEventListener('click', (e) => { e.stopPropagation(); enterDoor(); });
function wake() { if (!introOn || introPhase !== 'saver' || closedOn) return; lastInput = performance.now(); setPhase('door'); logEv('wake'); }
function enterDoor() { if (!introOn || introPhase !== 'door' || closedOn) return; lastInput = performance.now(); logEv('enter'); setPhase('promo'); playPromo(); }
addEventListener('pointermove', (e) => {
  if (!introOn || introPhase !== 'saver' || closedOn) return;
  wakeMove += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
  if (wakeMove > 40) { wakeMove = 0; wake(); }
});
// ---------- 홍보 영상: 튜토리얼 앞에 한 번(모니터가 가로면 가로판, 세로면 세로판). 오른쪽 아래 「영상 넘어가기」나 화면을 누르면 바로 튜토리얼 ----------
let promoOn = false, promoAt = 0, introAt = Date.now();
function playPromo() {
  introAt = Date.now();
  if (closedOn || new URLSearchParams(location.search).get('promo') === '0') { promoOn = false; document.body.classList.remove('promoOn'); setPhase('tut'); return; }
  const v = $('#promoV'), src = '../assets/promo_video/' + (innerWidth >= innerHeight ? 'landscape' : 'portrait') + '.mp4';
  if (!v.src.endsWith(src.slice(2))) v.src = src;
  promoOn = true; promoAt = Date.now(); document.body.classList.add('promoOn');
  try { v.currentTime = 0; } catch {}
  v.play().catch(() => endPromo('blocked'));
}
function endPromo(how) {
  if (!promoOn) return;
  promoOn = false; document.body.classList.remove('promoOn'); try { $('#promoV').pause(); } catch {}
  introAt = Date.now(); lastInput = performance.now(); tStep = 0; introAccX = introAccY = 0; renderIntro(); setPhase('tut');
  logEv('promo', { how, sec: Math.round((Date.now() - promoAt) / 100) / 10 });
}
$('#promoV').addEventListener('ended', () => endPromo('ended'));
$('#promoSkip').addEventListener('click', (e) => { e.stopPropagation(); endPromo('skip'); });
function closeIntro(how = 'tutorial') {
  if (!introOn || closedOn) return;
  visitStart(how);
  introOn = false; document.body.classList.remove('introOn'); tutBroadcast();
  // 튜토리얼이 끝나면 첫 작품(앙부일구)이 정면에 오게
  lastInput = performance.now(); attract = false; index = 0;
  { const a0 = cards[0]?.userData.angle || 0; targetAngle = a0 + Math.round((angle - a0) / (2 * Math.PI)) * 2 * Math.PI; }
  updateGalleryTitle(); announce(true);
  setHelp('gallery');
}
// ---------- 관람 마치기: 모든 작품을 보면 묻고 → 방명록 ----------
const visited = new Set(); let askedEnd = false, popKind = null, endSel = 0, gbTimer = 0;
function closePops() { popKind = null; for (const id of ['#endAsk', '#guest', '#volAsk']) $(id).classList.remove('on'); document.body.classList.remove('popOn'); clearTimeout(gbTimer); clearInterval(volPoll); }
function showEndAsk() {
  const all = visited.size >= N;
  $('#endTitle').textContent = all ? '모든 작품을 보셨습니다' : '관람 마치기';
  $('#endMsg').textContent = all ? '관람을 마칠 수 있습니다.' : `${visited.size}개 작품을 보셨습니다. 방명록을 남기고 마칠 수 있습니다.`;
  logEv('end_ask', { visit: visitId, all, seen: visited.size });
  popKind = 'end'; endSel = all ? 0 : 1; renderEndSel(); $('#endAsk').classList.add('on'); document.body.classList.add('popOn'); attract = false;
}
/** 3작품 이상 보면 오른쪽 아래에 「관람 마치기 · 방명록 남기기」가 살짝 떠오른다(갤러리에서만) */
const END_HINT_AT = 3;
function updateEndHint() { $('#endHint').classList.toggle('on', !introOn && !popKind && mode === 'gallery' && visited.size >= END_HINT_AT); }
$('#endHint').addEventListener('click', (e) => { e.stopPropagation(); lastInput = performance.now(); if (mode === 'gallery' && !introOn && !popKind) showEndAsk(); });
function introToast(t) { const el = $('#introToast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 3200); }
function renderEndSel() { document.querySelectorAll('#endAsk button').forEach((b, i) => b.classList.toggle('sel', i === endSel)); }
function endChoose(k) {
  logEv('end_choice', { visit: visitId, choice: k });
  if (k === 'more') { askedEnd = true; closePops(); setHelp('gallery'); return; }
  closePops(); popKind = 'guest'; $('#guest').classList.add('on'); document.body.classList.add('popOn');
  pickQR('atc'); $('#gbName').value = ''; $('#gbMsg').value = ''; $('#gbDone').textContent = ''; $('#gbBtns').style.display = ''; $('#gbName').disabled = $('#gbMsg').disabled = false;
  setTimeout(() => { try { $('#gbName').focus(); } catch {} }, 80);
}
async function gbSubmit(skip) {
  const name = $('#gbName').value.trim(), message = $('#gbMsg').value.trim();
  if (!skip && !name && !message) { $('#gbDone').textContent = '한마디를 적거나 건너뛰기를 누릅니다'; $('#gbMsg').focus(); return; }
  $('#gbBtns').style.display = 'none'; $('#gbName').disabled = $('#gbMsg').disabled = true;
  if (!skip) {
    const rec = { name, message, visited: [...visited].map((id) => scenes.find((x) => x.id === id)?.title || id) };
    let ok = false;
    try { const r = await fetch('/api/guestbook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec) }); ok = r.ok; } catch {}
    if (!ok) { try { const k = 'dnt_guestbook_backup', a = JSON.parse(localStorage.getItem(k) || '[]'); a.push({ ...rec, ts: new Date().toISOString() }); localStorage.setItem(k, JSON.stringify(a)); } catch {} }
    logEv('guestbook', { visit: visitId, saved: ok, name: !!name, len: message.length });
  }
  // 남기거나 건너뛰면 바로 처음 안내(튜토리얼)로
  closePops(); await goIntro(skip ? 'end_skip' : 'guestbook'); introToast(skip ? '관람해 주셔서 감사합니다' : '방명록이 저장되었습니다');
}
// ---------- 소리 안내: 소리 나는 작품(sound:true)에 들어갔는데 맥 소리가 꺼져 있거나 2칸(16칸 중) 이하이면 ----------
const VOL_LOW = 0.13; let volPoll = 0, volSetT = 0, roomSound = false;
async function getVol() { try { const r = await fetch('/api/volume', { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; } }
async function setVol(v) { try { const r = await fetch('/api/volume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ volume: v, muted: false }) }); return r.ok ? await r.json() : null; } catch { return null; } }
const volLow = (s) => !!(s && s.available && (s.muted || s.volume <= VOL_LOW));
function renderVol(s) {
  if (!s) return;
  const pct = Math.round((s.volume || 0) * 100);
  if (document.activeElement !== $('#volSlider')) $('#volSlider').value = s.muted ? 0 : pct;
  $('#volNow').textContent = s.muted ? '지금: 소리 꺼짐(음소거)' : `지금 ${pct}%`;
  // 맥은 소리 키우기 키(F12)를 누르면 음소거도 함께 풀린다 → 늘 F12 하나만 안내
  $('#kCap').textContent = s.muted ? '키보드 맨 윗줄 오른쪽 끝 F12 키를 여러 번 누릅니다' : '키보드 맨 윗줄 오른쪽 끝 F12 키를 여러 번 누릅니다';
  if (!volLow(s) && popKind === 'vol') {
    $('#volAsk').classList.add('okd'); $('#volTitle').textContent = '소리가 켜졌습니다'; $('#volMsg').textContent =  '';
    clearInterval(volPoll); setTimeout(() => { if (popKind === 'vol') closePops(); }, 1100);
  }
}
async function checkVolumeFor(sc) {
  if (!sc?.sound || SILENT || !audioAllowed) return;
  const s = await getVol();
  if (!volLow(s) || mode !== 'room' || roomId !== sc.id || popKind) return;
  popKind = 'vol'; $('#volAsk').classList.remove('okd'); $('#volTitle').textContent = '이 작품은 소리가 납니다';
  $('#volMsg').textContent = '맥의 소리가 꺼져 있거나 작습니다.';
  logEv('vol_prompt', { id: sc.id, vol: Math.round((s.volume || 0) * 100), muted: !!s.muted });
  renderVol(s); $('#volAsk').classList.add('on'); document.body.classList.add('popOn');
  clearInterval(volPoll); volPoll = setInterval(async () => { if (popKind !== 'vol') { clearInterval(volPoll); return; } renderVol(await getVol()); }, 700);
}
$('#volUp').addEventListener('click', async (e) => { e.stopPropagation(); lastInput = performance.now(); logEv('vol_action', { how: 'button' }); renderVol(await setVol(0.5)); });
$('#volSlider').addEventListener('input', (e) => { lastInput = performance.now(); const v = Number(e.target.value) / 100; $('#volNow').textContent = `지금 ${Math.round(v * 100)}%`; clearTimeout(volSetT); volSetT = setTimeout(async () => renderVol(await setVol(v)), 90); });
$('#volSkip').addEventListener('click', (e) => { e.stopPropagation(); lastInput = performance.now(); logEv('vol_action', { how: 'skip' }); closePops(); });
$('#volAsk').addEventListener('click', (e) => e.stopPropagation());
// ---------- 배경음악: 기본은 앱이 직접 만드는 잔잔한 소리(shared/ambient_light.js: 옅은 지속음·풍경·바람, 반복 없음).
// assets/bgm/bgm.json 에 곡 목록이 있으면 그 파일들을 대신 튼다. 소리 나는 작품 방에서는 멈추고, 다른 방에서는 절반으로.
// 오른쪽 위 동그란 단추로 끄고 켠다(이 맥에 기억).
const bgm = { el: new Audio(), tracks: [], i: 0, base: 0.18, vol: 0, ready: false, gen: null, genStarted: false, genLevel: -1, on: true };
try { bgm.on = localStorage.getItem('dnt_bgm_off') !== '1'; } catch {}
bgm.el.preload = 'auto';
bgm.el.addEventListener('ended', () => { if (!bgm.tracks.length) return; bgm.i = (bgm.i + 1) % bgm.tracks.length; bgm.el.src = '../assets/bgm/' + bgm.tracks[bgm.i].file; bgm.el.play().catch(() => {}); });
fetch('../assets/bgm/bgm.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null).then((j) => {
  if (j && Array.isArray(j.tracks) && j.tracks.length) {
    bgm.tracks = j.tracks; bgm.base = Number.isFinite(j.volume) ? j.volume : bgm.base; bgm.i = 0;
    bgm.el.src = '../assets/bgm/' + bgm.tracks[0].file; bgm.ready = true;
    const credits = [...new Set(bgm.tracks.map((t) => t.credit).filter(Boolean))];
    if (credits.length) $('#bgmCredit').textContent = '배경음악 · ' + credits.join(' · ');
  } else if (!SILENT) {
    try { bgm.gen = createAmbient(audio, audio.destination); bgm.base = 1; } catch (e) { console.warn('ambient', e); }
  }
});
addEventListener('pointerdown', () => { if (bgm.ready && bgm.el.paused && bgmTarget() > 0) bgm.el.play().catch(() => {}); });
function bgmTarget() {
  if (!bgm.on || closedOn || SILENT || !audioAllowed || (!bgm.ready && !bgm.gen)) return 0;
  if (mode === 'room' || mode === 'entering') return roomSound ? 0 : bgm.base * 0.5;
  return bgm.base;
}
function bgmUpdate(dt) {
  const tg = bgmTarget();
  if (bgm.gen) {                         // 직접 만드는 소리: 목표가 바뀔 때만 천천히 옮긴다
    if (!bgm.genStarted && tg > 0) { bgm.gen.start(); bgm.genStarted = true; bgm.genLevel = -1; }
    if (bgm.genStarted && Math.abs(tg - bgm.genLevel) > 1e-3) { bgm.gen.level(tg, tg > bgm.genLevel ? 3 : 1.5); bgm.genLevel = tg; }
    return;
  }
  bgm.vol += (tg - bgm.vol) * Math.min(1, dt * 1.4);
  if (bgm.vol < 0.003 && tg === 0) { bgm.vol = 0; if (!bgm.el.paused) bgm.el.pause(); }
  else if (tg > 0 && bgm.el.paused && bgm.ready && !bgm.trying) { bgm.trying = true; bgm.el.play().catch(() => {}).finally(() => { bgm.trying = false; }); }
  bgm.el.volume = Math.max(0, Math.min(1, bgm.vol));
}
function renderBgmBtn() {
  const b = $('#bgmBtn'); if (!b) return;
  b.classList.toggle('off', !bgm.on);
  b.querySelector('img').src = bgm.on ? './icons/speaker.wave.2.fill.png' : './icons/speaker.slash.fill.png';
  b.title = b.ariaLabel = bgm.on ? '배경음악 끄기' : '배경음악 켜기';
}
$('#bgmBtn').addEventListener('click', (e) => {
  e.stopPropagation(); lastInput = performance.now();
  bgm.on = !bgm.on; try { localStorage.setItem('dnt_bgm_off', bgm.on ? '0' : '1'); } catch {}
  logEv('bgm', { on: bgm.on });
  if (bgm.on && audio.state === 'suspended') audio.resume().catch(() => {});
  renderBgmBtn();
});
renderBgmBtn();
window.__stage = { get intro() { return introOn ? tStep : -1; }, get pop() { return popKind; }, get visited() { return [...visited]; }, markAllVisited() { order.forEach((id) => visited.add(id)); } }; // 시험용
document.querySelectorAll('#endAsk button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); lastInput = performance.now(); endChoose(b.dataset.k); }));
$('#gbSend').addEventListener('click', (e) => { e.stopPropagation(); lastInput = performance.now(); gbSubmit(false); });
$('#gbSkip').addEventListener('click', (e) => { e.stopPropagation(); lastInput = performance.now(); gbSubmit(true); });
$('#guest').addEventListener('click', (e) => e.stopPropagation());
// 만든 사람: 질문 탭에 커서를 올리면(또는 누르면) 오른쪽 QR이 그 링크로 바뀐다
const QR = {
  atc: { img: './qr/atc.png', label: '2026 ATC 홈페이지', url: '2026atc.com/works/3' },
  repo: { img: './qr/repo.png', label: 'GitHub 작품 저장소', url: 'github.com/lee-chh/do-not-touch' },
  mail: { img: './qr/mail.png', label: '작가 메일', url: 'tjdnftks12@naver.com' },
  in: { img: './qr/linkedin.png', label: 'LinkedIn 프로필', url: 'linkedin.com/in/leechh' },
};
function pickQR(k) {
  const q = QR[k]; if (!q) return;
  document.querySelectorAll('#qTabs li').forEach((li) => li.classList.toggle('on', li.dataset.q === k));
  $('#qImg').src = q.img; $('#qLabel').textContent = q.label; $('#qUrl').textContent = q.url;
}
document.querySelectorAll('#qTabs li').forEach((li) => {
  li.addEventListener('pointerenter', () => { lastInput = performance.now(); pickQR(li.dataset.q); });
  li.addEventListener('click', (e) => { e.stopPropagation(); lastInput = performance.now(); pickQR(li.dataset.q); });
});
$('#gbName').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#gbMsg').focus(); } });
$('#gbMsg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && $('#gbMsg').value.trim()) { e.preventDefault(); gbSubmit(false); } });
async function goIntro(reason = 'reset') {
  visitEnd(reason);
  closePops();
  if (mode === 'room') await exitRoom(true);
  if (mode !== 'gallery') return;
  lastInput = performance.now(); showIntro(); announce(true);
}

// ---------- 방 ----------
const roomScene = new THREE.Scene(); roomScene.fog = new THREE.FogExp2(0x070302, 0.06);
async function enterRoom(i) {
  if (mode !== 'gallery') return;
  if (i === EXIT) { goIntro(); return; }
  mode = 'entering'; $('#fade').classList.add('on'); await wait(480);
  const sc = scenes[i]; roomId = sc.id; visited.add(sc.id); roomSound = !!sc.sound;
  roomAt = Date.now(); roomActs = {}; roomFirstAct = null; visitRooms.push(sc.id); logEv('room_enter', { visit: visitId, id: sc.id, nth: visitRooms.length });
  room = buildRoom({ scene: roomScene, width: 9, depth: 12, height: 4.2, plinthZ: -1.6 });
  roomRoot = new THREE.Group(); roomRoot.position.copy(room.plinthTop); roomScene.add(roomRoot);
  const h = sc.height || 0.9;
  camera.position.set(0, room.plinthTop.y + h * 0.55 + 0.25, room.plinthTop.z + Math.max(2.2, h * 2.6));
  camera.lookAt(room.plinthTop.x, room.plinthTop.y + h * 0.45, room.plinthTop.z);
  $('#cRule').textContent = sc.rule || ''; $('#cTitle').textContent = sc.title; $('#cSub').textContent = sc.subtitle || ''; $('#cHint').textContent = sc.hint?.stage || 'iPad로 비추어 보세요'; $('#cCredit').textContent = sc.credit || '';
  try { roomHandle = await sc.mount({ ...baseCtx('stage', roomRoot), scene: roomScene, root: roomRoot }); } catch (e) { console.error('mount failed', sc.id, e); roomHandle = { update() {}, apply() {}, input() {}, dispose() {} }; }
  camera.fov = 42; camera.updateProjectionMatrix();
  if (sc.frame !== 'own') frameCamera(roomRoot, camera, { lift: 0.08, margin: 1.3 });
  mode = 'room'; announce(true); setTimeout(() => checkVolumeFor(sc), 900);
  $('#title').style.opacity = 0; $('#caption').classList.add('on'); setHelp('room');
  $('#fade').classList.remove('on');
}
async function exitRoom(quiet = false) {
  if (mode !== 'room') return;
  mode = 'leaving'; logEv('room_exit', { visit: visitId, id: roomId, dur: Math.round((Date.now() - roomAt) / 1000), acts: roomActs, first: roomFirstAct }); $('#fade').classList.add('on'); await wait(450);
  try { roomHandle?.dispose(); } catch {}
  roomHandle = null; room?.dispose(); room = null; roomScene.remove(roomRoot); roomRoot = null; roomId = null; roomSound = false;
  if (popKind === 'vol') closePops();
  camera.fov = GAL.fov; camera.updateProjectionMatrix(); camera.position.set(0, GAL.camY, GAL.camZ); camera.lookAt(0, GAL.lookY, 0);
  mode = 'gallery'; announce(true);
  $('#title').style.opacity = ''; $('#caption').classList.remove('on'); setHelp('gallery');
  $('#fade').classList.remove('on');
  if (!quiet && !introOn && !askedEnd && visited.size >= N) showEndAsk();
}
const wait = (ms) => new Promise(r => setTimeout(r, ms));
/** 프레이밍용 경계상자: 메시만(파티클·선 제외), 20m 넘는 배경판 제외, userData.noFrame 제외 */
function meshBox(root) {
  const box = new THREE.Box3(), tmp = new THREE.Box3(), size = new THREE.Vector3();
  root.traverse(o => {
    if (!o.isMesh || o.userData.noFrame || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); tmp.getSize(size);
    if (size.length() > 20 || !Number.isFinite(size.length())) return;
    box.union(tmp);
  });
  return box;
}
/** 장면 루트의 경계상자에 맞춰 카메라를 정면(+z)에서 프레이밍 */
function frameCamera(root, cam, { margin = 1.22, lift = 0.1, minDist = 1.4 } = {}) {
  root.updateMatrixWorld(true);
  const box = meshBox(root); if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const vfov = THREE.MathUtils.degToRad(cam.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
  const distV = (size.y / 2) * margin / Math.tan(vfov / 2), distH = (size.x / 2) * margin / Math.tan(hfov / 2);
  const dist = Math.max(minDist, distV, distH) + size.z / 2;
  cam.position.set(center.x, center.y + size.y * lift, center.z + dist);
  cam.lookAt(center.x, center.y, center.z);
}

// ---------- 입력 ----------
/** 저절로 돌던 중이면 멈추고, 지금 정면에 가장 가까운 작품에 맞춰 선다 */
function stopAttract() {
  lastInput = performance.now();
  if (!attract) return;
  attract = false;
  if (cards.length) { index = nearestIndex(); const a = cards[index].userData.angle; targetAngle = a + Math.round((angle - a) / (2 * Math.PI)) * 2 * Math.PI; updateGalleryTitle(); }
}
function nearestIndex() { let best = 0, bd = 9; cards.forEach((c, i) => { const d = Math.abs(Math.atan2(Math.sin(angle - c.userData.angle), Math.cos(angle - c.userData.angle))); if (d < bd) { bd = d; best = i; } }); return best; }
function step(d) { visitNav++; index = (index + d + NC) % NC; const a = cards[index].userData.angle; targetAngle = a + Math.round((targetAngle - a) / (2 * Math.PI)) * 2 * Math.PI; updateGalleryTitle(); announce(true); }
// 트랙패드 한 번 쓸기 = 한 작품. 쓸기가 끝난 뒤 이어지는 관성 스크롤은 무시하고(이벤트가 0.18초 끊길 때까지 잠금),
// 잠긴 동안이라도 0.45초가 지나 다시 세게 쓸면 새 쓸기로 본다.
let wheelAcc = 0, wheelAccY = 0, wheelLock = false, wheelLockAt = 0, wheelLast = 0, wheelIdle = 0;
addEventListener('wheel', (e) => {
  if (closedOn || promoOn) return;
  if (introOn && introPhase === 'saver') { wake(); return; }
  if (introOn && introPhase === 'door') { lastInput = performance.now(); return; }
  if (introOn) {               // 안내 화면: 단계에 맞는 쓸기만 받는다(관성 스크롤이 다음 단계로 새지 않게 잠금)
    const now = performance.now(); lastInput = now;
    clearTimeout(introIdle); introIdle = setTimeout(() => { introAccX = introAccY = 0; introLock = 0; }, 220);
    if (now < introLock) { introLock = now + 220; return; }
    introAccX += e.deltaX; introAccY += e.deltaY;
    const ax = Math.abs(introAccX), ay = Math.abs(introAccY);
    if (tStep === 0 && ax > 60 && ax > ay * 1.5) { tutAdvance(0); introLock = now + 500; introAccX = introAccY = 0; }
    else if (tStep === 2 && ay > 60 && ay > ax * 1.5) { tutAdvance(2); introLock = now + 500; introAccX = introAccY = 0; }
    else if ((ax > 160 || ay > 160) && tStep !== 0 && tStep !== 2) { tutNudge(); introAccX = introAccY = 0; introLock = now + 400; }
    return;
  }
  if (popKind) {               // 종료 묻기 창: 옆으로 쓸어 단추 고르기
    lastInput = performance.now();
    if (popKind === 'vol') { introAccY += Math.abs(e.deltaY); clearTimeout(introIdle); introIdle = setTimeout(() => { introAccY = 0; }, 250); if (introAccY > 220) { introAccY = 0; closePops(); exitRoom(); } return; }
    if (popKind === 'end') { const now = performance.now(); if (now < introLock) { introLock = now + 220; return; } introAccX += e.deltaX; if (Math.abs(introAccX) > 60) { endSel = introAccX > 0 ? 1 : 0; renderEndSel(); introAccX = 0; introLock = now + 400; } }
    return;
  }
  stopAttract();
  if (mode === 'gallery') {
    const dx = e.deltaX + (e.shiftKey ? e.deltaY : 0), ax = Math.abs(dx), now = performance.now();
    clearTimeout(wheelIdle); wheelIdle = setTimeout(() => { wheelLock = false; wheelAcc = 0; wheelLast = 0; }, 180);
    if (wheelLock && now - wheelLockAt > 450 && ax > 25 && ax > wheelLast * 1.8) { wheelLock = false; wheelAcc = 0; }
    wheelLast = ax;
    if (wheelLock) return;
    wheelAcc += dx;
    if (Math.abs(wheelAcc) > 40) { step(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; wheelLock = true; wheelLockAt = now; }
  } else if (mode === 'room') {
    // 두 손가락 위아래 쓸기(스크롤 방향 설정과 상관없이) → 갤러리로
    clearTimeout(wheelIdle); wheelIdle = setTimeout(() => { wheelAccY = 0; }, 250);
    wheelAccY += Math.abs(e.deltaY) - Math.abs(e.deltaX) * 0.5; if (wheelAccY < 0) wheelAccY = 0;
    if (wheelAccY > 220) { wheelAccY = 0; exitRoom(); }
  }
}, { passive: true });
addEventListener('load', () => { try { window.focus(); document.body.tabIndex = -1; document.body.focus(); } catch {} });
addEventListener('pointerdown', () => { try { window.focus(); } catch {} });
addEventListener('keydown', (e) => {
  if (e.key && e.key.toLowerCase() === 'o' && e.shiftKey && e.ctrlKey) { staffOpen = !staffOpen; checkHours(); return; }   // 운영자: 관람 시간 밖에도 잠깐 열기/닫기
  if (closedOn) return;
  if (promoOn) { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') endPromo('skip'); return; }
  if (introOn && introPhase === 'saver' && !(e.key === 'Enter' && e.shiftKey)) { wake(); return; }
  if (introOn && introPhase === 'door' && !(e.key === 'Enter' && e.shiftKey)) { if (e.key === 'Enter' || e.key === ' ') enterDoor(); else lastInput = performance.now(); return; }
  if (popKind) {               // 창이 떠 있으면 단축키를 쓰지 않는다(방명록 입력)
    lastInput = performance.now();
    if (popKind === 'end') { if (e.key === 'ArrowLeft') { endSel = 0; renderEndSel(); } else if (e.key === 'ArrowRight') { endSel = 1; renderEndSel(); } else if (e.key === 'Enter' || e.key === ' ') endChoose(endSel ? 'end' : 'more'); }
    else if (popKind === 'vol' && (e.key === 'Escape' || e.key === 'Enter')) closePops();
    else if (popKind === 'vol' && (e.key === 'Backspace' || e.key === 'Delete')) { closePops(); exitRoom(); }
    return;
  }
  if (introOn) {
    lastInput = performance.now();
    if (e.key === 'Enter' && e.shiftKey) { closeIntro('staff'); return; }   // 운영자용 건너뛰기(Shift+Enter)
    if (tStep === 0 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) tutAdvance(0);
    else if (tStep === 1 && (e.key === 'Enter' || e.key === ' ')) tutAdvance(1);
    else if (tStep === 2 && (e.key === 'ArrowDown' || e.key === 'Backspace')) tutAdvance(2);
    else if (tStep === 3 && lensCount === 0 && (e.key === 'Enter' || e.key === ' ')) tutAdvance(3);
    return;
  }
  stopAttract();
  if (e.code === 'NumpadEnter') { if (mode === 'gallery') enterRoom(index); return; }
  if (e.key === 'ArrowRight') { if (mode === 'gallery') step(1); }
  else if (e.key === 'ArrowLeft') { if (mode === 'gallery') step(-1); }
  else if (e.key === 'Enter' || e.key === ' ') { if (mode === 'gallery') enterRoom(index); }
  else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'q') { if (mode === 'room') exitRoom(); }

  else if (e.key >= '1' && e.key <= '9' && Number(e.key) <= N) { if (mode === 'gallery') { index = Number(e.key) - 1; targetAngle = cards[index].userData.angle; updateGalleryTitle(); announce(true); } }
  else if (e.key === 'c') document.body.classList.toggle('showcursor');
});
addEventListener('click', (e) => {
  if (closedOn) return;
  if (promoOn) { endPromo('skip'); return; }
  if (introOn && introPhase === 'saver') { wake(); return; }
  if (introOn && introPhase === 'door') { enterDoor(); return; }
  if (popKind) { lastInput = performance.now(); if (popKind === 'end' && !e.target.closest?.('button')) endChoose(endSel ? 'end' : 'more'); return; }
  if (introOn) { lastInput = performance.now(); if (tStep === 1 || (tStep === 3 && lensCount === 0)) tutAdvance(tStep); else tutNudge(); return; }
  stopAttract();
  if (mode === 'gallery') {
    // 클릭한 곳이 옆 카드면 그쪽으로 넘기고, 정면이면 입장
    const b = toBody(e), x = b.x / b.w;
    if (x < 0.3) step(-1); else if (x > 0.7) step(1); else enterRoom(index);
  }
});
// 트랙패드 좌우 스와이프를 못 받는 브라우저 대비: 드래그
let dragX = null; addEventListener('pointerdown', e => { dragX = e.clientX; }); addEventListener('pointerup', e => { if (dragX != null && mode === 'gallery' && !introOn && !popKind) { const d = e.clientX - dragX; if (Math.abs(d) > 80) step(d < 0 ? 1 : -1); } dragX = null; });

// ---------- 커서(터치 가이드형) · 방향 토글 ----------
const cursorEl = $('#cursor'); let cursorHide = 0;
function placeCursor(e) {
  const b = toBody(e);
  cursorEl.style.left = b.x + 'px'; cursorEl.style.top = b.y + 'px'; cursorEl.classList.add('on');
  clearTimeout(cursorHide); cursorHide = setTimeout(() => cursorEl.classList.remove('on'), 4000);
}
addEventListener('pointermove', placeCursor); addEventListener('pointerdown', (e) => { placeCursor(e); cursorEl.classList.add('down'); }); addEventListener('pointerup', () => cursorEl.classList.remove('down'));
function toggleOrient() { orient = ORIENTS[(ORIENTS.indexOf(orient) + 1) % ORIENTS.length]; localStorage.setItem('stage.orient', orient); applyOrient(); }
/** 화면(client) 좌표 → 콘텐츠(body) 좌표 */
function toBody(e) { if (!rotated()) return { x: e.clientX, y: e.clientY, w: innerWidth, h: innerHeight }; return orient === 'portrait' ? { x: e.clientY, y: innerWidth - e.clientX, w: innerHeight, h: innerWidth } : { x: innerHeight - e.clientY, y: e.clientX, w: innerHeight, h: innerWidth }; }
$('#orient').style.display = 'none';
$('#orient').addEventListener('pointerdown', (e) => e.stopPropagation());
$('#orient').addEventListener('pointerup', (e) => e.stopPropagation());
applyOrient();

// ---------- 루프 ----------
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, fpsEl = null;
// 자동 품질: 켠 뒤 프레임을 재서 느리면 해상도 1배 → 그림자 끔 순서로 낮춘다(구형 iMac 대비). ?quality=fixed 로 끔
const AUTOQ = new URLSearchParams(location.search).get('quality') !== 'fixed' && !new URLSearchParams(location.search).get('dpr');
let aqT = 0, aqN = 0, aqStage = 0, aqWarm = 0;
function autoQuality(dt) {
  if (!AUTOQ || aqStage >= 2) return;
  if (aqWarm < 6) { aqWarm += dt; return; } // 로딩 직후 6초는 무시
  aqT += dt; aqN++;
  if (aqT < 4) return;
  const fps = aqN / aqT; aqT = 0; aqN = 0;
  if (fps >= 30) return;
  if (aqStage === 0) { aqStage = 1; PERF.dpr = 1; renderer.setPixelRatio(1); console.warn(`[품질] ${fps.toFixed(0)}fps → 렌더 해상도 1배`); }
  else { aqStage = 2; PERF.shadow = false; renderer.shadowMap.enabled = false; [galleryScene, roomScene].forEach(sc => sc.traverse(o => { if (o.isLight) o.castShadow = false; if (o.isMesh && o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } })); console.warn(`[품질] ${fps.toFixed(0)}fps → 그림자 끔`); }
}
if (PERF.fps) { fpsEl = document.createElement('div'); fpsEl.style.cssText = 'position:fixed;left:12px;top:12px;z-index:9;font:12px ui-monospace,monospace;color:#9b876e'; document.body.appendChild(fpsEl); }
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  bgmUpdate(dt); updateEndHint();
  autoQuality(dt);
  if (fpsEl) { fpsAcc += dt; fpsN++; if (fpsAcc >= 0.5) { fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · dpr ${PERF.dpr} · shadow ${PERF.shadow ? 'on' : 'off'} · ${innerWidth}×${innerHeight}`; fpsAcc = 0; fpsN = 0; } }
  if (mode === 'gallery' || mode === 'entering') {
    if (!attract && performance.now() - lastInput > IDLE_ATTRACT) attract = true;
    if (!introOn && !closedOn && mode === 'gallery' && performance.now() - lastInput > IDLE_INTRO) goIntro('idle');
    if (introOn && !closedOn && ((introPhase === 'door' && performance.now() - lastInput > 60000) || (introPhase === 'tut' && performance.now() - lastInput > 90000))) { logEv('saver', { from: introPhase, step: tStep }); setPhase('saver'); }   // 첫 화면·튜토리얼에서 손을 떼고 가면 화면 보호기로
    if (attract) { targetAngle += dt * 0.08; const ni = nearestIndex(); if (ni !== index) { index = ni; updateGalleryTitle(); } }
    // 최단 각도 보간
    let d = targetAngle - angle; d = Math.atan2(Math.sin(d), Math.cos(d)); angle += d * Math.min(1, dt * 4.5);
    layoutRing();
    camera.position.x = Math.sin(t * 0.15) * 0.15; camera.lookAt(0, GAL.lookY, 0);
    renderer.render(galleryScene, camera);
  } else {
    roomHandle?.update(dt, t);
    if (performance.now() - lastInput > IDLE_INTRO && mode === 'room') { lastInput = performance.now(); goIntro('idle'); }
    renderer.render(roomScene, camera);
  }
}
setupGallery().then(() => { loop(); setHelp('gallery'); logEv('app_start', { w: innerWidth, h: innerHeight }); setTimeout(checkHours, 50); { const q0 = new URLSearchParams(location.search); if (!q0.get('focus') && !q0.get('room') && q0.get('intro') !== '0') showIntro(); } { const f = new URLSearchParams(location.search).get('focus'); const i = order.indexOf(f); if (i >= 0) { attract = false; index = i; targetAngle = cards[i].userData.angle; angle = targetAngle; updateGalleryTitle();
  const qp = new URLSearchParams(location.search);
  if (qp.get('solo') === '1') cards.forEach((c, j) => { if (j !== i) c.visible = false; });
  const er = qp.get('emptyRule'); if (er !== null) { const c = cards[i]; c.userData.holder.visible = false; const r = c.userData.rule; r.material.map = textTexture(er, { font: '400 84px "Kanibuk", "Apple SD Gothic Neo", sans-serif', color: '#ffb270', width: 2048, height: 256 }); r.material.needsUpdate = true; r.position.y = c.userData.holder.position.y + 0.55; }
} } if (new URLSearchParams(location.search).get('room')) { const i = order.indexOf(new URLSearchParams(location.search).get('room')); if (i >= 0) { index = i; targetAngle = cards[i].userData.angle; angle = targetAngle; enterRoom(i); } } });
