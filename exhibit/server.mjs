// 「만지지 마시오」 전시 서버: 정적 파일 + WebSocket 중계 (모니터 stage ↔ iPad lens)
// 실행: node server.mjs [--port 8800]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');
const args = process.argv.slice(2);
const PORT = Number(args[args.indexOf('--port') + 1]) || 8800;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ply': 'application/octet-stream', '.obj': 'text/plain; charset=utf-8', '.mtl': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

// ---- 방명록: 관람을 마친 관람객의 글을 이 맥에 파일로 남긴다(콘텐츠 폴더를 바꿔 끼워도 지워지지 않는 곳) ----
const GB_DIR = process.env.DNT_GUESTBOOK_DIR || (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', '만지지마시오', '방명록') : path.join(__dirname, 'guestbook'));
const clip = (v, n) => String(v ?? '').replace(/\u0000/g, '').slice(0, n);
const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
const csvq = (v) => '"' + String(v).replace(/"/g, '""') + '"';
function guestbook(req, res) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET') {
    let lines = []; try { lines = fs.readFileSync(path.join(GB_DIR, 'guestbook.jsonl'), 'utf8').split('\n').filter(Boolean); } catch {}
    const entries = lines.slice(-300).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    return send(200, { ok: true, count: lines.length, entries });
  }
  if (req.method !== 'POST') return send(405, { ok: false });
  let body = ''; req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on('end', () => {
    let o; try { o = JSON.parse(body); } catch { return send(400, { ok: false, error: 'bad json' }); }
    const rec = { ts: stamp(), name: clip(o.name, 40).trim(), message: clip(o.message, 600).trim(), visited: Array.isArray(o.visited) ? o.visited.slice(0, 20).map(v => clip(v, 24)) : [] };
    if (!rec.name && !rec.message) return send(400, { ok: false, error: 'empty' });
    try {
      fs.mkdirSync(GB_DIR, { recursive: true });
      fs.appendFileSync(path.join(GB_DIR, 'guestbook.jsonl'), JSON.stringify(rec) + '\n');
      const csv = path.join(GB_DIR, '방명록.csv');
      if (!fs.existsSync(csv)) fs.writeFileSync(csv, '\ufeff' + ['시각', '이름', '남긴 글', '본 작품'].map(csvq).join(',') + '\r\n');
      fs.appendFileSync(csv, [rec.ts, rec.name, rec.message, rec.visited.join(' ')].map(csvq).join(',') + '\r\n');
    } catch (e) { return send(500, { ok: false, error: String(e.message || e) }); }
    send(200, { ok: true });
  });
}

// ---- 시스템 음량(맥): 소리 나는 작품에서 "소리를 올려 주세요" 안내용. 바꾸기는 이 맥 안에서 온 요청만 ----
import('node:child_process').then((m) => { globalThis.__execFile = m.execFile; });
function osa(script) { return new Promise((r) => { if (process.platform !== 'darwin' || !globalThis.__execFile) return r(null); globalThis.__execFile('/usr/bin/osascript', ['-e', script], { timeout: 3000 }, (e, out) => r(e ? null : String(out))); }); }
async function volumeNow() {
  const out = await osa('get volume settings'); if (!out) return { ok: true, available: false };
  const v = /output volume:(\d+|missing value)/.exec(out), m = /output muted:(true|false|missing value)/.exec(out);
  if (!v || v[1] === 'missing value') return { ok: true, available: false };
  return { ok: true, available: true, volume: Number(v[1]) / 100, muted: m?.[1] === 'true' };
}
function volume(req, res) {
  const send = async (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj ?? await volumeNow())); };
  if (req.method !== 'POST') return send(200);
  const ra = req.socket.remoteAddress || ''; if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ra)) return send(403, { ok: false });
  let body = ''; req.on('data', (c) => { body += c; if (body.length > 1e4) req.destroy(); });
  req.on('end', async () => {
    let o = {}; try { o = JSON.parse(body); } catch {}
    if (Number.isFinite(o.volume)) await osa(`set volume output volume ${Math.round(Math.max(0, Math.min(1, o.volume)) * 100)}`);
    const mu = typeof o.muted === 'boolean' ? o.muted : (Number.isFinite(o.volume) && o.volume > 0 ? false : null);
    if (mu !== null) await osa(mu ? 'set volume with output muted' : 'set volume without output muted');
    send(200);
  });
}

// ---- 관람 기록: 모니터 화면이 보내는 이벤트를 이 맥에 한 줄씩 쌓는다(맥 앱 Shared/EventLog.swift와 같은 동작) ----
const LOG_DIR = process.env.DNT_LOG_DIR || (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', '만지지마시오', '기록') : path.join(__dirname, 'eventlog'));
const koreaStamp = () => { const d = new Date(Date.now() + 9 * 3600e3), z = (n) => String(n).padStart(2, '0'); return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())}`; };
function eventLog(req, res, url) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(obj)); };
  const file = path.join(LOG_DIR, 'events.jsonl');
  if (req.method === 'GET' || req.method === 'HEAD') {
    const n = Math.max(0, Math.min(2000, Number.parseInt(url.searchParams.get('tail') ?? '200', 10) || 0));
    let lines = []; try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch {}
    const events = (n ? lines.slice(-n) : []).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    return send(200, { ok: true, count: lines.length, events });
  }
  if (req.method !== 'POST') return send(405, { ok: false });
  let body = ''; req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
  req.on('end', () => {
    let o; try { o = JSON.parse(body); } catch { return send(400, { ok: false, error: 'bad json' }); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return send(400, { ok: false, error: 'bad json' });
    const list = Array.isArray(o.events) ? o.events.slice(0, 200).filter(e => e && typeof e === 'object' && !Array.isArray(e)) : [o];
    const rt = koreaStamp(); let out = '', n = 0;
    for (const e of list) { const line = JSON.stringify({ ...e, rt }); if (Buffer.byteLength(line) > 4096) continue; out += line + '\n'; n++; }
    if (!n) return send(200, { ok: true, n: 0 });
    try { fs.mkdirSync(LOG_DIR, { recursive: true }); fs.appendFileSync(file, out); } catch (e) { return send(500, { ok: false, error: String(e.message || e) }); }
    send(200, { ok: true, n });
  });
}

// ---- 시계 보정(/api/time): 맥 시계가 틀려 있어도 관람 시간 전환이 정확하도록, 인터넷 시각(HTTPS HEAD의 Date 헤더)과의 차이를 잰다 ----
// 켜질 때와 10분마다(실패하면 1분 뒤). 후보는 차례로, 3초 시간 초과. 시험용 DNT_TIME_URLS(쉼표 구분). ExhibitMac/Shared/TimeSync.swift와 같은 동작.
const TIME_URLS = (process.env.DNT_TIME_URLS || 'https://www.apple.com,https://www.google.com,https://www.cloudflare.com').split(',').map((x) => x.trim()).filter(Boolean);
const timeState = { offset: null, src: null, checkedAt: null, rtt: null };
async function timeCheck() {
  for (const u of TIME_URLS) {
    const sent = Date.now();
    try {
      const r = await fetch(u, { method: 'HEAD', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(3000) });
      const recv = Date.now(), ds = r.headers.get('date'), d = ds ? Date.parse(ds) : NaN;
      if (Number.isFinite(d)) {
        const rtt = recv - sent;
        Object.assign(timeState, { offset: Math.round(d + 500 - (sent + rtt / 2)), src: u, checkedAt: recv, rtt });
        return setTimeout(timeCheck, 600000);
      }
    } catch {}
  }
  Object.assign(timeState, { offset: null, src: null, checkedAt: null, rtt: null });
  setTimeout(timeCheck, 60000);
}
timeCheck();
function timeApi(req, res) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ ok: true, now: Date.now(), ...timeState }));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/time') return timeApi(req, res);
  if (url.pathname === '/api/log') return eventLog(req, res, url);
  if (url.pathname === '/api/guestbook') return guestbook(req, res);
  if (url.pathname === '/api/volume') return volume(req, res);
  if (url.pathname === '/api/info') {
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map(i => i.address);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ips, host: os.hostname(), port: PORT, lens: ips.map(ip => `http://${ip}:${PORT}/lens/`), lensLocal: `http://${os.hostname().replace(/\.local$/, '')}.local:${PORT}/lens/` }));
  }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/stage/';
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found: ' + p); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(file).pipe(res);
  });
});

// ---- 공유 상태 ----
const state = { view: 'gallery', index: 0, room: null, stage: 0, lens: 0, seq: 0, aspect: 16 / 9, orient: 'landscape' };
const wss = new WebSocketServer({ server, path: '/ws' });
let nextId = 1;
let primaryStage = null; // 사람이 마지막으로 조작한 모니터 창만 상태를 바꿀 수 있다
const clients = new Map(); // ws -> {id, role}
function broadcast(obj, except = null) {
  const s = JSON.stringify(obj);
  for (const ws of clients.keys()) if (ws !== except && ws.readyState === 1) ws.send(s);
}
function counts() { state.stage = 0; state.lens = 0; for (const c of clients.values()) { if (c.role === 'stage') state.stage++; if (c.role === 'lens') state.lens++; } }
function pushState() { state.seq++; state.primary = primaryStage; broadcast({ t: 'state', state }); }

wss.on('connection', (ws, req) => {
  const id = 'c' + (nextId++);
  clients.set(ws, { id, role: 'unknown' });
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(data); } catch { return; }
    const c = clients.get(ws);
    switch (m.t) {
      case 'hello':
        c.role = m.role || 'unknown'; counts();
        state.primary = primaryStage; ws.send(JSON.stringify({ t: 'welcome', id, state }));
        pushState();
        console.log(`[+] ${id} ${c.role} ${req.socket.remoteAddress}`);
        break;
      case 'view': // 모니터가 갤러리/방 전환을 알림 (사람이 조작한 창이 주 화면)
        if (m.user) primaryStage = id;
        if (primaryStage && primaryStage !== id) break; // 다른 창의 자동 알림은 무시
        if (!primaryStage) primaryStage = id;
        if (m.view) state.view = m.view;
        if (Number.isInteger(m.index)) state.index = m.index;
        state.room = m.room ?? null;
        if (Number.isFinite(m.aspect) && m.aspect > 0) state.aspect = m.aspect;
        if (m.orient) state.orient = m.orient;
        if (Array.isArray(m.markers)) state.markers = m.markers;
        if (Array.isArray(m.corners)) state.corners = m.corners;
        pushState();
        break;
      case 'event': // 체험 이벤트 중계 (보낸 쪽 포함 전원에게)
        broadcast({ t: 'event', room: m.room, ev: m.ev, from: id, ts: Date.now() });
        break;
      case 'ping': ws.send(JSON.stringify({ t: 'pong', ts: m.ts, now: Date.now() })); break;
    }
  });
  ws.on('close', () => { const c = clients.get(ws); clients.delete(ws); if (primaryStage === c?.id) primaryStage = null; counts(); pushState(); console.log(`[-] ${c?.id} ${c?.role}`); });
  ws.on('error', () => {});
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`만지지 마시오 · 전시 서버`);
  console.log(`  모니터: http://localhost:${PORT}/stage/`);
  for (const ip of ips) console.log(`  iPad 렌즈: http://${ip}:${PORT}/lens/`);
  advertise();
});

// 같은 Wi-Fi의 iPad 렌즈 앱(빌드 4~)이 이 맥을 스스로 찾도록 Bonjour로 알린다(macOS의 dns-sd 사용, 없으면 조용히 넘어감)
let dnssd = null;
function advertise() {
  if (process.platform !== 'darwin' || process.argv.includes('--no-bonjour')) return;
  try {
    const { spawn } = require('node:child_process');
    dnssd = spawn('/usr/bin/dns-sd', ['-R', '만지지 마시오', '_dnt-exhibit._tcp', 'local', String(PORT), `port=${PORT}`, 'path=/lens/'], { stdio: 'ignore' });
    dnssd.on('error', () => { dnssd = null; });
    const stop = () => { try { dnssd?.kill(); } catch {} };
    process.on('exit', stop); process.on('SIGINT', () => { stop(); process.exit(0); }); process.on('SIGTERM', () => { stop(); process.exit(0); });
  } catch (e) { console.warn('Bonjour 알림 실패', e.message); }
}
