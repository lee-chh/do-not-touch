// WebSocket 클라이언트 (자동 재접속). 서버는 같은 호스트의 /ws
export function connect({ role, onState, onEvent, onStatus }) {
  let ws = null, id = null, alive = false, timer = null;
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  const api = {
    get id() { return id; },
    get connected() { return alive; },
    send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); },
    event(room, ev) { api.send({ t: 'event', room, ev }); },
    view(view, index, room, extra = {}) { api.send({ t: 'view', view, index, room, ...extra }); },
  };
  function open() {
    clearTimeout(timer);
    try { ws = new WebSocket(url); } catch (e) { onStatus?.('error'); timer = setTimeout(open, 1500); return; }
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', role })); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') { id = m.id; alive = true; onStatus?.('connected'); onState?.(m.state); }
      else if (m.t === 'state') onState?.(m.state);
      else if (m.t === 'event') onEvent?.(m.room, m.ev, m.from === id, m.from);
    };
    ws.onclose = () => { alive = false; onStatus?.('disconnected'); timer = setTimeout(open, 1500); };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  open();
  return api;
}
