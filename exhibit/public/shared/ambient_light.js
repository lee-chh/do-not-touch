// 「만지지 마시오」 배경음 · 가벼운 판(ambient.js는 처음 판 그대로 둠): 파일 없이 그 자리에서 만드는 잔잔한 소리(피아노 없음, 반복 없음)
// · (11-26 사용자: "웅장해서 갑갑하다, 지속음은 있으면 좋겠다" → 지속음을 한 옥타브 위(D3·A3·D4)에서 옅게, 바닥 저음 자름, 울림 짧게,
//    떠오르는 음은 한 옥타브 위로 작고 짧게)
// · 가끔 떠오르는 부드러운 음(D 평조 느낌의 다섯 음: D E G A B, 가운데 음역), 짧게 울리고 사라짐
// · 절 처마 끝 풍경(風磬) 소리: 높은 금속성 울림이 띄엄띄엄, 가끔 바람에 두 번
// · 아주 옅은 바람 소리
// 사용: const amb = createAmbient(audioContext, destinationNode); amb.start(); amb.level(0.0~1.0); amb.stop();
// 미리듣기 파일을 만들 때는 OfflineAudioContext와 { duration }을 넘기면 그 길이만큼 미리 다 짜 둔다.

const NOTE = (m) => 440 * Math.pow(2, (m - 69) / 12);
const PAD = [62, 64, 67, 69, 71, 74, 76].map(NOTE);          // D4 E4 G4 A4 B4 D5 E5 (가볍게 한 옥타브 위)
const BELL = [86, 88, 91, 93, 95].map(NOTE);                 // D6 E6 G6 A6 B6
const PARTIALS = [[1, 1, 6.0], [2.76, 0.42, 2.6], [5.40, 0.2, 1.3], [8.93, 0.09, 0.7]]; // 비율, 세기, 울림(초)

function impulse(ac, sec = 3.2) {
  const n = Math.floor(ac.sampleRate * sec), buf = ac.createBuffer(2, n, ac.sampleRate);
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c); let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / n; lp += 0.35 * ((rnd() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - t, 3.4) * (i < 400 ? i / 400 : 1); }
  }
  return buf;
}
function noiseBuf(ac, sec = 4) {
  const n = Math.floor(ac.sampleRate * sec), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; d[i] = (b0 + b1 + b2) * 0.9; }
  return buf;
}

export function createAmbient(ac, dest, { duration = 0, drone = 1 } = {}) {
  const master = ac.createGain(); master.gain.value = 0;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -22; comp.ratio.value = 3; comp.attack.value = 0.05; comp.release.value = 0.6;
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 95; hp.Q.value = 0.6;   // 바닥을 울리는 저음은 잘라 낸다
  master.connect(hp); hp.connect(comp); comp.connect(dest);
  const verb = ac.createConvolver(); verb.buffer = impulse(ac); const verbGain = ac.createGain(); verbGain.gain.value = 0.42;
  verb.connect(verbGain); verbGain.connect(master);
  const dry = ac.createGain(); dry.gain.value = 0.75; dry.connect(master);
  const send = (node, wet = 0.6, d = 1 - wet * 0.6) => { const w = ac.createGain(); w.gain.value = wet; node.connect(w); w.connect(verb); const g = ac.createGain(); g.gain.value = d; node.connect(g); g.connect(dry); };
  const nodes = [];
  let level = 1, running = false, timer = 0;

  // 지속음: D3·A3·D4, 한 옥타브 위에서 옅고 맑게(바닥을 울리지 않게). 필터가 천천히 열렸다 닫힌다
  if (drone > 0) {
  const droneOut = ac.createGain(); droneOut.gain.value = 0.075 * drone;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.4;
  lp.connect(droneOut); send(droneOut, 0.45);
  for (const [m, type, g, det] of [[50, 'sine', 0.8, 0], [57, 'triangle', 0.25, 3], [62, 'sine', 0.2, -2]]) {
    const o = ac.createOscillator(); o.type = type; o.frequency.value = NOTE(m); o.detune.value = det;
    const og = ac.createGain(); og.gain.value = g; o.connect(og); og.connect(lp); nodes.push(o);
  }
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.031; const lfoG = ac.createGain(); lfoG.gain.value = 170; lfo.connect(lfoG); lfoG.connect(lp.frequency); nodes.push(lfo);
  const breathe = ac.createOscillator(); breathe.frequency.value = 0.047; const brG = ac.createGain(); brG.gain.value = 0.02 * drone; breathe.connect(brG); brG.connect(droneOut.gain); nodes.push(breathe);
  }

  // 바람: 옅은 분홍 잡음이 넓은 띠로, 세기가 천천히 오르내림
  const wind = ac.createBufferSource(); wind.buffer = noiseBuf(ac); wind.loop = true;
  const wbp = ac.createBiquadFilter(); wbp.type = 'bandpass'; wbp.frequency.value = 700; wbp.Q.value = 0.5;
  const wg = ac.createGain(); wg.gain.value = 0.012; wind.connect(wbp); wbp.connect(wg); send(wg, 0.3);
  const wl = ac.createOscillator(); wl.frequency.value = 0.019; const wlg = ac.createGain(); wlg.gain.value = 0.009; wl.connect(wlg); wlg.connect(wg.gain); nodes.push(wind, wl);

  // 부드러운 음 하나: 천천히 떠올라 길게 머물고 사라진다
  function pad(t0, f, vel = 1) {
    const g = ac.createGain(); g.gain.setValueAtTime(0, t0);
    const att = 2.5 + Math.random() * 1.5, hold = 1.5 + Math.random() * 2.5, rel = 4 + Math.random() * 2.5, peak = 0.016 * vel;
    g.gain.linearRampToValueAtTime(peak, t0 + att); g.gain.setValueAtTime(peak, t0 + att + hold); g.gain.linearRampToValueAtTime(0, t0 + att + hold + rel);
    const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 2400; f2.connect(g);
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null; if (pan) pan.pan.value = (Math.random() - 0.5) * 0.8;
    if (pan) g.connect(pan); send(pan || g, 0.5);
    const end = t0 + att + hold + rel + 0.2;
    for (const [mul, a, type] of [[1, 1, 'sine'], [2, 0.16, 'sine']]) {
      const o = ac.createOscillator(); o.type = type; o.frequency.value = f * mul; o.detune.value = (Math.random() - 0.5) * 6;
      const vib = ac.createOscillator(); vib.frequency.value = 0.2 + Math.random() * 0.2; const vg = ac.createGain(); vg.gain.value = 2.2; vib.connect(vg); vg.connect(o.detune);
      const og = ac.createGain(); og.gain.value = a; o.connect(og); og.connect(f2);
      o.start(t0); vib.start(t0); o.stop(end); vib.stop(end);
    }
  }
  // 풍경 한 번: 비조화 배음이 짧게 쳐지고 길게 운다
  function bell(t0, f, vel = 1) {
    const out = ac.createGain(); out.gain.value = 0.02 * vel;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null; if (pan) { pan.pan.value = (Math.random() - 0.5) * 1.2; out.connect(pan); send(pan, 0.55, 0.55); } else send(out, 0.55, 0.55);
    for (const [r, a, dec] of PARTIALS) {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f * r * (1 + (Math.random() - 0.5) * 0.002);
      const g = ac.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(a, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dec);
      o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dec + 0.1);
    }
  }
  // 앞으로 올 소리 예약(실시간은 몇 초씩 앞서, 미리듣기는 끝까지 한꺼번에)
  let nextPad = 0, nextBell = 0, lastPad = -1;
  function schedule(until) {
    while (nextPad < until) {
      let k; do { k = Math.floor(Math.random() * PAD.length); } while (k === lastPad); lastPad = k;
      pad(nextPad, PAD[k], 0.8 + Math.random() * 0.4);
      if (Math.random() < 0.15) pad(nextPad + 2 + Math.random() * 3, PAD[(k + 2) % PAD.length], 0.6);
      nextPad += 11 + Math.random() * 9;
    }
    while (nextBell < until) {
      const f = BELL[Math.floor(Math.random() * BELL.length)], v = 0.6 + Math.random() * 0.5;
      bell(nextBell, f, v);
      if (Math.random() < 0.3) bell(nextBell + 0.18 + Math.random() * 0.2, f, v * 0.55);   // 바람에 한 번 더
      nextBell += 7 + Math.random() * 16;
    }
  }

  return {
    node: master,
    start() {
      if (running) return; running = true;
      const t = ac.currentTime + 0.05;
      for (const n of nodes) { try { n.start(t); } catch {} }
      nextPad = t + 1.5; nextBell = t + 4 + Math.random() * 4;
      master.gain.setValueAtTime(0, t); master.gain.linearRampToValueAtTime(level, t + 4);
      if (duration > 0) schedule(t + duration);
      else { const tick = () => { if (!running) return; schedule(ac.currentTime + 12); timer = setTimeout(tick, 3000); }; tick(); }
    },
    /** 0~1: 화면 상황에 따라 천천히 바꾼다(소리 나는 작품 방에서는 0) */
    level(v, sec = 1.5) {
      level = Math.max(0, Math.min(1, v));
      const t = ac.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(level, t + sec);
    },
    stop() {
      running = false; clearTimeout(timer);
      const t = ac.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0, t + 1.2);
      setTimeout(() => { for (const n of nodes) { try { n.stop(); } catch {} } try { master.disconnect(); comp.disconnect(); } catch {} }, 1500);
    },
  };
}
