// iPad 렌즈: 네이티브 카메라 위 투명 WebGL. 서버가 알려주는 현재 방의 장면을 lens 역할로 띄운다.
import * as THREE from 'three';
import { hoursStatus, hoursList } from '../shared/schedule.js';
import { connect } from '../shared/net.js';
import { loadScene } from '../scenes/index.js';

const $ = (s) => document.querySelector(s);
window.__dbg = { events: 0, applied: 0, sent: 0 };
const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight); renderer.setClearColor(0x000000, 0); // iPad 부하 완화: 최대 1.5x
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.02, 50);
addEventListener('resize', () => { if (quadMode) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
// 투명 배경 위 조명(카메라 영상 위라 조금 밝게)
scene.add(new THREE.HemisphereLight(0xffe0c0, 0x201008, 0.9));
const key = new THREE.SpotLight(0xfff0dc, 40, 10, Math.PI / 6, 0.5, 1.4); key.position.set(0.8, 2.6, 2.2); scene.add(key, key.target);
const rim = new THREE.SpotLight(0xffc080, 16, 10, Math.PI / 6, 0.6, 1.4); rim.position.set(-1.4, 2.2, -1.6); scene.add(rim, rim.target);

const audio = new (window.AudioContext || window.webkitAudioContext)();
const resumeAudio = () => { if (audio.state !== 'running') audio.resume(); };
addEventListener('pointerdown', resumeAudio, { passive: true });

// ---------- 네이티브 브리지 ----------
const native = { motion: null, mic: 0, tracking: 'unknown', quad: null, ready: false, face: null, faceAt: 0, faceUnsupported: false };
window.__native = {
  ready(info) { native.ready = true; document.body.classList.remove('nonative'); postNative({ action: 'targetAspect', value: stageAspect }); postNative({ action: 'camera', on: CAM_ON }); },
  motion(m) { native.motion = m; },
  mic(l) { native.mic = l; },
  tracking(s) { native.tracking = s; const q = document.getElementById('quadLabel'); if (q && s !== 'normal') q.textContent = s === 'notAvailable' ? '카메라 사용 불가 · 설정에서 렌즈 앱 카메라 허용' : '카메라 추적 제한'; },
  quad(q, conf) { if (stageMarkers.length) return; native.quad = q ? { pts: q, conf } : null; },
  markers(list) { onMarkers(list); },
  // 얼굴 추적(전면 카메라): {P 투영, C 카메라→월드, F 얼굴→월드 | null, c 화면상 얼굴 원점[x,y](pt), w,h, li 밝기, ld 주광 방향}
  face(d) { native.face = d; native.faceAt = performance.now(); },
  faceUnsupported() { native.faceUnsupported = true; },
};
if (params.get('device') !== 'ipad') setTimeout(() => { if (!native.ready) document.body.classList.add('nonative'); }, 1500); // 맥 브라우저 미리보기에서만 어두운 배경
if (params.get('debug')) $('#debug').style.display = 'block';

// ---------- 상태·장면 ----------
let current = null, handle = null, root = null, currentId = null, loading = false;
const net = connect({
  role: 'lens',
  onStatus: (s) => { $('#dot').classList.toggle('on', s === 'connected'); $('#idleNote').textContent = s === 'connected' ? '선택한 유물이 여기 나타납니다' : '서버를 찾는 중…'; lostWatch(s === 'connected'); },
  onState: (st) => { if (st.aspect) setStageAspect(st.aspect); if (Array.isArray(st.markers)) setStageMarkers(st.markers, st.corners); if (params.get('room')) return; const want = st.view === 'room' ? st.room : null; if (want !== currentId) switchTo(want); },
  onEvent: (rid, ev, mine) => { window.__dbg.events++; if (ev?.type === '__hours') { hoursMsg = { open: !!ev.open, at: Date.now() }; checkHoursL(); return; } if (ev?.type === '__tut') { tutUI(ev.step); return; } if (ev?.type === '__tutTap' || ev?.type === '__exit') return; if (handle && rid === currentId && !(mine && ev._local)) { window.__dbg.applied++; handle.apply(ev); } },
});
// ---------- 관람 시간: 모니터가 10초마다 알려 주는 열림/닫힘을 따른다. 40초 넘게 소식이 없으면 iPad가 스스로 시간표(한국 시간)로 판단 ----------
let hoursMsg = null;
function checkHoursL() {
  const s = hoursStatus();
  const open = hoursMsg && Date.now() - hoursMsg.at < 40000 ? hoursMsg.open : s.open;
  $('#closedL').classList.toggle('on', !open);
  if (!open) {
    $('#clT').textContent = s.ended ? '전시가 끝났습니다' : '지금은 관람 시간이 아닙니다';
    $('#clN').textContent = s.ended ? '찾아 주셔서 고맙습니다' : s.next ? `다음 관람 · ${s.next.label} ${s.next.open}부터` : '';
    $('#clH').innerHTML = hoursList().map((t) => `<li>${t}</li>`).join('');
  }
}
setInterval(checkHoursL, 15000); setTimeout(checkHoursL, 500);
['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove'].forEach((t) => $('#closedL').addEventListener(t, (e) => e.stopPropagation(), { passive: true }));
// 모니터 처음 안내(튜토리얼)와 맞춰 움직인다: ①~③ 단계엔 안내 글, ④ 단계엔 누를 동그라미
let tutStep = -1, tutOkT = 0;
function tutUI(step) {
  step = Number.isFinite(step) ? step : -1;
  if (step === tutStep) return; tutStep = step;
  const box = $('#tutTap');
  if (step === 3) { box.classList.remove('ok'); $('#tutBtn').innerHTML = '여기를<br>누르세요'; $('#tutNote').textContent = '모니터 안내 4단계'; box.hidden = false; }
  else if (step >= 4) { box.classList.add('ok'); $('#tutBtn').innerHTML = '됐습니다'; $('#tutNote').textContent = '모니터에서 작품을 골라 들어가세요'; box.hidden = false; clearTimeout(tutOkT); tutOkT = setTimeout(() => { if (tutStep >= 4 || tutStep < 0) box.hidden = true; }, 2200); }
  else if (!box.classList.contains('ok')) box.hidden = true;   // '잘했어요'는 잠깐 더 보여 준다
  $('#idleH').textContent = step >= 0 && step < 3 ? '모니터의 안내를 따르세요' : '모니터에서 유물을 선택하세요';
}
$('#tutBtn').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (tutStep === 3) { $('#tutTap').classList.add('ok'); $('#tutBtn').innerHTML = '됐습니다'; net.event('__intro', { type: '__tutTap' }); } });
// ---------- 자세히: 유물 공식 정보(assets/info/info.json, 공식 자료 기반 요약 + 원본 사진) ----------
let INFO = {};
fetch('../assets/info/info.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : {}).then((j) => { INFO = j || {}; if (currentId) $('#infoBtn').hidden = !INFO[currentId]; }).catch(() => {});
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function openInfo() {
  const d = INFO[currentId]; if (!d) return;
  const row = (k, v) => v ? `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>` : '';
  $('#infoSheet').innerHTML =
    (d.image ? `<figure><img src="../assets/${esc(d.image)}" alt="${esc(d.name)}"><figcaption>${esc(d.imageCredit || '')}</figcaption></figure>` : '') +
    `<h2>${esc(d.name)}</h2>${d.alias ? `<div class="alias">${esc(d.alias)}</div>` : ''}` +
    `<div class="chips">${[d.designation, d.period].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')}</div>` +
    `<dl>${row('만든 때', d.date)}${row('나라·시대', d.period)}${row('만든 이', d.maker)}${row('나온 곳', d.origin)}${row('지금 있는 곳', d.museum)}${row('크기', d.size)}</dl>` +
    `<div class="sum">${(d.summary || []).map((t) => `<p>${esc(t)}</p>`).join('')}</div>` +
    ((d.points || []).length ? `<h3>눈여겨볼 점</h3><ul>${d.points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '') +
    ((d.sources || []).length ? `<div class="src">출처 · ${d.sources.map((x) => esc(x.title)).join(' · ')}</div>` : '');
  $('#infoSheet').scrollTop = 0; $('#info').classList.add('on'); $('#info').setAttribute('aria-hidden', 'false');
  try { net.event(currentId, { type: '__info' }); } catch {}   // 모니터가 체험 기록에 '자세히 열어 봄'으로 센다
}
function closeInfo() { $('#info').classList.remove('on'); $('#info').setAttribute('aria-hidden', 'true'); }
$('#infoBtn').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openInfo(); });
$('#infoClose').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); closeInfo(); });
['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'wheel'].forEach((t) => $('#info').addEventListener(t, (e) => e.stopPropagation(), { passive: true }));
// 오른쪽 위 「갤러리로」: 어느 작품에서든 iPad에서 모니터를 갤러리로 돌려보낸다(모니터가 '__exit' 이벤트를 받아 방을 나간다)
// 손가락이 조금 미끄러지면 click이 안 생기는 경우가 있어 pointerup으로도 받는다(0.6초 안 중복은 무시)
let exitAt = 0;
function goGallery(e) { e?.preventDefault?.(); e?.stopPropagation?.(); const n = performance.now(); if (n - exitAt < 600) return; exitAt = n; hideDoneAsk(); if (currentId) net.event(currentId, { type: '__exit' }); }
['pointerup', 'click'].forEach((t) => $('#exitBtn').addEventListener(t, goGallery));
$('#exitBtn').addEventListener('pointerdown', (e) => e.stopPropagation());

// ---------- 체험을 마친 뒤 「갤러리로」 유도 ----------
// 장면이 ctx.ui.done()을 부르면(또는 방에서 손을 써 본 뒤 30초가 지나면) 3초 뒤 갤러리로 단추가 숨쉬고,
// 그 뒤 12초 동안 손대지 않으면 「체험이 끝났습니다. 갤러리로 돌아가시겠습니까?」 창을 띄운다. 「아니오」면 이 방에선 다시 묻지 않는다.
let doneState = null;   // { id, enteredAt, touched, doneAt, asked, declined }
let lastTouch = performance.now();
function resetDone(id) { doneState = id ? { id, enteredAt: performance.now(), touched: 0, doneAt: 0, asked: false, declined: false } : null; $('#exitBtn').classList.remove('nudge'); hideDoneAsk(); }
function markDone() { if (doneState && !doneState.doneAt) doneState.doneAt = performance.now(); }
function hideDoneAsk() { $('#doneAsk').classList.remove('on'); $('#doneAsk').setAttribute('aria-hidden', 'true'); }
function tickDone(now) {
  const d = doneState; if (!d || d.id !== currentId) return;
  if (!d.doneAt && d.touched >= 3 && now - d.enteredAt > 30e3) d.doneAt = now;
  if (!d.doneAt) return;
  if (now - d.doneAt > 3e3) $('#exitBtn').classList.add('nudge');
  if (!d.asked && !d.declined && now - d.doneAt > 6e3 && now - lastTouch > 12e3 && !$('#info').classList.contains('on')) {
    d.asked = true;
    $('#doneMsg').innerHTML = `${esc(current?.title || '이 유물')} 체험이 끝났습니다.<br>갤러리로 돌아가시겠습니까?`;
    $('#doneAsk').classList.add('on'); $('#doneAsk').setAttribute('aria-hidden', 'false');
  }
}
['pointerup', 'click'].forEach((t) => $('#doneYes').addEventListener(t, goGallery));
['pointerup', 'click'].forEach((t) => $('#doneNo').addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); if (doneState) doneState.declined = true; lastTouch = performance.now(); hideDoneAsk(); }));
['pointerdown', 'pointermove', 'touchstart', 'touchmove'].forEach((t) => $('#doneAsk').addEventListener(t, (e) => e.stopPropagation(), { passive: true }));
addEventListener('pointerdown', () => { lastTouch = performance.now(); if (doneState) doneState.touched++; }, { passive: true, capture: true });
async function switchTo(id) {
  currentId = id; resetDone(id);
  try { handle?.dispose(); } catch {}
  handle = null; if (root) { scene.remove(root); root = null; }
  $('#panel').classList.remove('on'); $('#panel').innerHTML = '';
  $('#exitBtn').hidden = !id; closeInfo(); $('#infoBtn').hidden = !(id && INFO[id]);
  if (!id) { $('#idle').classList.remove('off'); $('#hTitle').textContent = ''; $('#hint').textContent = ''; $('#hRule').textContent = '만지지 마시오'; return; }
  loading = true; $('#idle').classList.add('off'); $('#hint').textContent = '불러오는 중…';
  const sc = await loadScene(id); if (currentId !== id) return;
  current = sc; $('#hTitle').textContent = sc.title; $('#hRule').textContent = sc.rule || '만지지 마시오';
  root = new THREE.Group(); scene.add(root);
  const h = sc.height || 0.9;
  camera.position.set(0, h * 0.55, Math.max(1.6, h * 2.3)); camera.lookAt(0, h * 0.45, 0);
  key.target.position.set(0, h * 0.5, 0); rim.target.position.set(0, h * 0.5, 0);
  const raycaster = new THREE.Raycaster();
  const ctx = {
    THREE, role: 'lens', scene, camera, renderer, root, audio, size: { w: innerWidth, h: innerHeight }, native, post: postNative,
    send: (ev) => { window.__dbg.sent++; net.event(id, ev); },
    pick: (x, y, objects) => { raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, -(y * 2 - 1)), camera); return raycaster.intersectObjects(objects, true); },
    ui: { done: () => { if (currentId === id) markDone(); }, hint: (t) => { $('#hint').textContent = t; }, caption: (html) => { const p = $('#panel'); p.innerHTML = html || ''; p.classList.toggle('on', !!html); } },
  };
  try { handle = await sc.mount(ctx); } catch (e) { console.error('lens mount failed', id, e); $('#hint').textContent = '이 유물은 준비 중입니다'; return; }
  if (currentId !== id) { handle.dispose(); handle = null; return; }
  if (sc.frame !== 'own') frameCamera(root, camera, { lift: 0.06, margin: 1.18 });
  $('#hint').textContent = sc.hint?.lens || '';
  loading = false;
}

if (params.get('room')) switchTo(params.get('room')); // 시험용: 서버 상태와 무관하게 방 고정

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
function frameCamera(rootObj, cam, { margin = 1.2, lift = 0.08, minDist = 1.2 } = {}) {
  rootObj.updateMatrixWorld(true);
  const box = meshBox(rootObj); if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const vfov = THREE.MathUtils.degToRad(cam.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
  const dist = Math.max(minDist, (size.y / 2) * margin / Math.tan(vfov / 2), (size.x / 2) * margin / Math.tan(hfov / 2)) + size.z / 2;
  cam.position.set(center.x, center.y + size.y * lift, center.z + dist); cam.lookAt(center);
  key.target.position.copy(center); rim.target.position.copy(center);
}


// ---------- QR 마커 정합: 모니터 네 모서리 QR의 꼭짓점(실제 화면 정규화 좌표) ↔ 카메라 뷰 px ----------
let stageMarkers = [], stageCorners = [0, 0, 1, 0, 1, 1, 0, 1];
function setStageMarkers(markers, corners) {
  stageMarkers = markers; if (Array.isArray(corners) && corners.length === 8) stageCorners = corners;
  if (QUAD_ON) postNative({ action: 'markers', ids: markers.map(m => m.id) });
}
/** 최소제곱 호모그래피: src(정규화 0..1) → dst(정규화 0..1), 점 ≥4 */
function homographyLS(src, dst) {
  const A = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0);
  const rows = [];
  for (let i = 0; i < src.length; i++) { const [x, y] = src[i], [u, v] = dst[i]; rows.push([[x, y, 1, 0, 0, 0, -u * x, -u * y], u]); rows.push([[0, 0, 0, x, y, 1, -v * x, -v * y], v]); }
  for (const [r, t] of rows) { for (let i = 0; i < 8; i++) { b[i] += r[i] * t; for (let j = 0; j < 8; j++) A[i][j] += r[i] * r[j]; } }
  const h = solve8(A, b); return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}
function onMarkers(list) {
  if (!list || !stageMarkers.length) { native.quad = null; return; }
  const src = [], dst = [];
  for (const d of list) { const m = stageMarkers.find(x => x.id === d.id); if (!m || !d.pts || d.pts.length !== 8) continue;
    for (let k = 0; k < 4; k++) { src.push([m.pts[2 * k], m.pts[2 * k + 1]]); dst.push([d.pts[2 * k] / innerWidth, d.pts[2 * k + 1] / innerHeight]); } }
  if (src.length < 8) { return; } // 마커 2개 이상일 때만 신뢰
  const H = homographyLS(src, dst);
  const q = [];
  for (let k = 0; k < 4; k++) { const [u, v] = applyH(H, stageCorners[2 * k], stageCorners[2 * k + 1]); q.push(u * innerWidth, v * innerHeight); }
  native.quad = { pts: q, conf: 1, markers: list.length };
}

// ---------- 화면 검출 정합 (네이티브 quad → 렌즈 캔버스를 모니터 사각형 위에 투시 변환) ----------
const QUAD_ON = params.get('quad') === '1'; // 기본 꺼짐(사용자 결정 11-07)
const CAM_ON = params.get('cam') === '1';    // 카메라 배경 기본 꺼짐(사용자 결정 11-08): 어두운 배경 위 유물만
if (!CAM_ON) document.body.classList.add('nocam');
let VW = 1280, VH = 720;                   // 모니터와 같은 비율의 가상 캔버스(stage가 알려준 aspect로 갱신)
let stageAspect = 16 / 9;
function postNative(msg) { try { window.webkit?.messageHandlers?.lens?.postMessage(msg); } catch {} }
// Wi-Fi가 바뀌는 등으로 서버와 끊긴 채 8초가 지나면, iPad 앱에 다시 불러오기를 부탁한다.
// 앱은 Bonjour로 새로 찾은 맥 주소(없으면 후보 주소)로 페이지를 다시 연다. 실패하면 20초마다 다시.
var lostTimer = 0;
function lostWatch(ok) {
  clearTimeout(lostTimer);
  if (ok || !window.webkit?.messageHandlers?.lens) return;
  lostTimer = setTimeout(function again() { postNative({ action: 'reload' }); lostTimer = setTimeout(again, 20000); }, 8000);
}
function setStageAspect(a) { if (!Number.isFinite(a) || a <= 0 || Math.abs(a - stageAspect) < 1e-3) return; stageAspect = a; postNative({ action: 'targetAspect', value: a }); if (a >= 1) { VW = 1280; VH = Math.round(1280 / a); } else { VH = 1280; VW = Math.round(1280 * a); } if (quadMode) { quadMode = false; setQuadMode(true); } }
let quadMode = false, quadSm = null, lastQuadAt = -1e9, Hcur = null, Hinv = null;
function solve8(A, b) {
  const n = 8, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-9; for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c]; if (!f) continue; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map(r => r[n]);
}
function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
  const h = solve8(A, b); return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g; const det = a * A + b * B + c * C || 1e-9;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
function applyH(m, x, y) { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; }
const matrix3d = ([a, b, c, d, e, f, g, h, i]) => `matrix3d(${a},${d},0,${g},${b},${e},0,${h},0,0,1,0,${c},${f},0,${i})`;
function saneQuad(q) {
  if (!q || q.length !== 8 || q.some(v => !Number.isFinite(v))) return false;
  if (stageMarkers.length) { const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]]; return (Math.max(...xs) - Math.min(...xs)) > innerWidth * 0.1 && (Math.max(...ys) - Math.min(...ys)) > innerHeight * 0.06; }
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const w = Math.min(x1 - x0, x2 - x3), hgt = Math.min(y3 - y0, y2 - y1);
  return w > innerWidth * 0.12 && hgt > innerHeight * 0.08 && x0 < x1 && x3 < x2 && y0 < y3 && y1 < y2;
}
function setQuadMode(on) {
  if (quadMode === on) return; quadMode = on; const c = renderer.domElement;
  if (on) { renderer.setPixelRatio(1.5); renderer.setSize(VW, VH, true); camera.aspect = VW / VH; c.style.transformOrigin = '0 0'; document.body.classList.add('quad'); }
  else { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, true); camera.aspect = innerWidth / innerHeight; c.style.transform = 'none'; document.body.classList.remove('quad'); Hcur = Hinv = null; }
  camera.updateProjectionMatrix();
  if (root && current && current.frame !== 'own') frameCamera(root, camera, on ? { lift: 0.08, margin: 1.22, minDist: 1.4 } : { lift: 0.06, margin: 1.18 });
}
function updateQuad(now) {
  if (!QUAD_ON) return;
  let q = native.quad && native.quad.conf >= 0.5 ? native.quad.pts : null;
  if (params.get('fakequad')) { const m = 0.18; q = [innerWidth * m, innerHeight * m, innerWidth * (1 - m), innerHeight * (m + 0.04), innerWidth * (1 - m - 0.02), innerHeight * (1 - m), innerWidth * (m + 0.03), innerHeight * (1 - m - 0.03)]; }
  if (q && saneQuad(q)) {
    // 급격히 튀는 검출은 2프레임 연속일 때만 받아들임(흔들림 억제)
    if (quadSm) { const jump = Math.max(...q.map((v, i) => Math.abs(v - quadSm[i]))); if (jump > innerWidth * 0.18) { quadJumpCount++; if (quadJumpCount < 3) { q = null; } else { quadSm = q.slice(); quadJumpCount = 0; } } else quadJumpCount = 0; }
    if (!q) { if (quadMode && now - lastQuadAt > 1500) { quadSm = null; quadLock = null; quadStableSince = -1; setQuadMode(false); } quadOutline(null); return; }
    quadSm = quadSm ? quadSm.map((v, i) => v + (q[i] - v) * 0.18) : q.slice(); lastQuadAt = now;
    setQuadMode(true); quadOutline(quadSm);
    // 잠금: 평활화된 사각형이 0.5초 이상 거의 움직이지 않을 때만 변환을 갱신하고, 작은 떨림은 무시한다
    if (!quadLock) { if (quadStableSince < 0) quadStableSince = now; if (now - quadStableSince > 500) quadLock = quadSm.slice(); else return; }
    else {
      const moved = Math.max(...quadSm.map((v, i) => Math.abs(v - quadLock[i])));
      if (moved < innerWidth * 0.02) { quadMovedSince = -1; return; }
      if (quadMovedSince < 0) quadMovedSince = now; if (now - quadMovedSince < 600) return;
      quadLock = quadSm.slice(); quadMovedSince = -1;
    }
    const L = quadLock;
    const dst = [[L[0], L[1]], [L[2], L[3]], [L[4], L[5]], [L[6], L[7]]];
    Hcur = homography([[0, 0], [VW, 0], [VW, VH], [0, VH]], dst); Hinv = invert3(Hcur);
    renderer.domElement.style.transform = matrix3d(Hcur);
  } else { if (quadMode && now - lastQuadAt > 1500) { quadSm = null; quadLock = null; quadStableSince = -1; setQuadMode(false); } quadOutline(quadMode ? quadSm : null); }
}
let quadJumpCount = 0, quadLock = null, quadStableSince = -1, quadMovedSince = -1;
const outlineEl = document.getElementById('quadOutline'), outlinePoly = outlineEl?.querySelector('polygon'), quadLabel = document.getElementById('quadLabel');
function quadOutline(q) {
  if (!outlineEl) return;
  if (!q) { outlineEl.style.opacity = 0; if (quadLabel && QUAD_ON) quadLabel.textContent = '모니터를 찾는 중'; return; }
  outlineEl.setAttribute('viewBox', `0 0 ${innerWidth} ${innerHeight}`); outlinePoly.setAttribute('points', `${q[0]},${q[1]} ${q[2]},${q[3]} ${q[4]},${q[5]} ${q[6]},${q[7]}`);
  outlineEl.style.opacity = 1; if (quadLabel) quadLabel.textContent = '모니터 인식됨';
}

// ---------- 포인터 → 장면 ----------
const pointers = new Map();
let pinchStart = null;
function norm(e) { if (quadMode && Hinv) { const [lx, ly] = applyH(Hinv, e.clientX, e.clientY); return { x: lx / VW, y: ly / VH }; } return { x: e.clientX / innerWidth, y: e.clientY / innerHeight }; }
renderer.domElement.addEventListener('pointerdown', (e) => {
  renderer.domElement.setPointerCapture(e.pointerId);
  const p = norm(e); pointers.set(e.pointerId, { ...p, sx: p.x, sy: p.y });
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchStart = Math.hypot(a.x - b.x, a.y - b.y); }
  handle?.input('down', { ...p, dx: 0, dy: 0, id: e.pointerId, points: [...pointers.values()] });
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId), p = norm(e);
  pointers.set(e.pointerId, { ...prev, x: p.x, y: p.y });
  if (pointers.size === 2 && pinchStart) { const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); handle?.input('pinch', { scale: d / pinchStart, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, points: [...pointers.values()] }); }
  handle?.input('move', { ...p, dx: p.x - prev.x, dy: p.y - prev.y, id: e.pointerId, points: [...pointers.values()] });
});
const up = (e) => { if (!pointers.has(e.pointerId)) return; const p = norm(e); pointers.delete(e.pointerId); if (pointers.size < 2) pinchStart = null; handle?.input('up', { ...p, dx: 0, dy: 0, id: e.pointerId, points: [...pointers.values()] }); };
renderer.domElement.addEventListener('pointerup', up); renderer.domElement.addEventListener('pointercancel', up);

// 맥 브라우저에서 시험할 때: 마우스 휠로 기울기 흉내, m 키로 마이크 입김 흉내
if (!native.ready) {
  let fakePitch = 0, fakeRoll = 0;
  addEventListener('wheel', (e) => { fakeRoll += e.deltaX * 0.002; fakePitch += e.deltaY * 0.002; native.motion = { pitch: fakePitch, roll: fakeRoll, yaw: 0, gx: Math.sin(fakeRoll), gy: -Math.cos(fakeRoll) * Math.cos(fakePitch), gz: Math.sin(fakePitch), t: Date.now(), fake: true }; }, { passive: true });
  addEventListener('keydown', (e) => { if (e.key === 'm') native.mic = 1; });
  addEventListener('keyup', (e) => { if (e.key === 'm') native.mic = 0; });
}

// ---------- 루프 ----------
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  updateQuad(performance.now());
  tickDone(performance.now());
  handle?.update(dt, t);
  if (params.get('debug')) $('#debug').textContent = JSON.stringify({ id: currentId, tracking: native.tracking, face: native.face ? (native.face.F ? 'face' : 'cam') + ' ' + Math.round(performance.now() - native.faceAt) + 'ms' : (native.faceUnsupported ? 'unsupported' : '-'), mic: native.mic.toFixed?.(2), motion: native.motion && { gx: native.motion.gx, gy: native.motion.gy, gz: native.motion.gz }, quad: native.quad?.conf, markers: native.quad?.markers, quadMode }, null, 0);
  renderer.render(scene, camera);
}
loop();
