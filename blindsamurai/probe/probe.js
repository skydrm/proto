'use strict';
// 블라인드 사무라이 안경 기기 확인 페이지(12-09). 쪽 9개: KEYS 손짓 → 키 / L/R 좌우 소리 / TIME 박자 맞추기(지연) / FMT 소리 형식 /
// SCRN 화면 빈도·밝기 / DEV 진동·저장소 / NET 받는 속도 / ASK 들은 것·느낀 것 고르기 / SUM 모두 모아 보기. ↑↓ = 쪽 넘김(위 탭 버튼도 된다), ←·→·Enter = 쪽마다 하는 일.
// 손짓·결과는 모두 기록 서버(구글 Apps Script)로 보낸다(LOG_URL).
// 키가 안 들어오고 초점만 움직이는 경우(공간 탐색)도 잡으려고 탭·타일을 초점 받는 버튼으로 두고 focus·click 도 센다.
(() => {
  const $ = id => document.getElementById(id);
  const cv = $('cv'), cx = cv.getContext('2d');
  const pageEl = $('page'), stripEl = $('strip'), tabsEl = $('tabs');
  const T0 = performance.now();
  const sec = () => ((performance.now() - T0) / 1000).toFixed(1);
  const fmt = x => (x == null || Number.isNaN(x)) ? '-' : String(Math.round(x));
  const msOf = s => (s == null) ? '-' : Math.round(s * 1000) + ' ms';
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

  // ── 기록 보내기(12-09, 사용자 확정: 구글 Apps Script 웹 앱 → 구글 시트). 안경에는 개발 도구가 없어 손짓·결과를 모두 보내 AI 가 읽는다 ──
  // 페이지가 https 라 받는 곳도 https 여야 한다. no-cors 라 응답은 못 본다(보낸 수·실패만 화면 아래 첫 줄에 보인다). 비어 있으면 보내지 않고 화면에 알린다.
  const LOG_URL = 'https://script.google.com/macros/s/AKfycbzXZqxb1LyOMpFfAHBApkULIRrubZ1BOTc2sgLGl_RfjiLPDQJJUy0Plbqri761BDue/exec';
  const SID = 's' + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 5); // 세션 이름(시트에서 숫자로 바뀌지 않게 글자로 시작)
  const L = { q: [], seq: 0, sent: 0, batches: 0, fails: 0, lastErr: '', busy: false };
  function rec(kind, data) {
    if (!LOG_URL) return;
    L.q.push({ sid: SID, seq: ++L.seq, t: Math.round(performance.now() - T0), kind, data });
  }
  async function flush(final) {
    if (!LOG_URL || L.busy || !L.q.length) return;
    const batch = L.q.splice(0, 40);
    L.busy = true;
    try {
      await fetch(LOG_URL, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(batch), keepalive: !!final });
      L.sent += batch.length; L.batches++;
    } catch (e) {
      L.q.unshift(...batch); L.fails++; L.lastErr = e.name || String(e); // 다음 차례에 다시 보낸다. 실패 수와 까닭은 화면에 남는다
    }
    L.busy = false;
    drawStrip();
  }
  function logStatus() {
    if (!LOG_URL) return 'log OFF (no URL)';
    return `log ${SID} · sent ${L.sent} · queue ${L.q.length}` + (L.fails ? ` · fail ${L.fails} ${L.lastErr}` : '');
  }

  const R = {
    keys: {}, ptr: { down: 0, move: 0, up: 0, cancel: 0, type: '-', last: '-' }, focus: [], clicks: 0,
    audioErr: '', out: null, lr: { L: 0, R: 0, C: 0, step: 'not loaded' },
    timing: {}, formats: null, screen: { fps: 0, maxMs: 0, mode: 0, filter: 'filter' in cx ? 'yes' : 'no' }, dev: {}, speed: {},
  };
  const log = [];
  function note(s, warn) {
    log.push({ t: sec(), s: String(s), warn: !!warn });
    if (log.length > 300) log.shift();
    rec('note', warn ? { s: String(s), warn: true } : String(s));
    drawStrip();
    if (page === 0 || page === 8) render();
  }
  function drawStrip() {
    const st = `<div class="${!LOG_URL || L.fails ? 'warn' : 'tiny'}">${esc(logStatus())}</div>`;
    stripEl.innerHTML = st + log.slice(-3).map(l => `<div class="${l.warn ? 'warn' : ''}">${l.t} ${esc(l.s)}</div>`).join('');
  }
  window.addEventListener('error', e => note('ERR ' + e.message + (e.lineno ? ' @' + e.lineno : ''), true));
  window.addEventListener('unhandledrejection', e => note('ERR ' + (e.reason && e.reason.name ? e.reason.name + ' ' + e.reason.message : e.reason), true));
  document.addEventListener('visibilitychange', () => note('visibility ' + document.visibilityState));

  // ── 쪽 ──
  const PAGES = [
    { id: 'KEYS', help: 'Try every band gesture: tap, pinch, swipe ← → ↑ ↓, hold. (↑ ↓ also turn the page.)<br>밴드 손짓을 하나씩 해 보세요.', tiles: true, dyn: dynKeys, act: {} },
    { id: 'L/R', help: '← left only · → right only (panner). Enter: LEFT then RIGHT (channel split, side shown on screen).<br>들린 쪽은 ASK 쪽에서 답해 주세요.', dyn: dynLR,
      act: { ArrowLeft: () => playLR(-1, 'L'), ArrowRight: () => playLR(1, 'R'), Enter: playSplit } },
    { id: 'TIME', help: '← sound beats · → screen flashes. 3 count-in, then cut on each of 8 beats.<br>소리 박자는 ← → 손짓으로도 한 번 해 주세요.', dyn: dynTime,
      act: { ArrowLeft: () => startRun('audio'), ArrowRight: () => startRun('visual') } },
    { id: 'FMT', help: 'Enter: decode + play 7 formats in order (cut sound). ←: play again.', dyn: dynFmt, act: { Enter: runFormats, ArrowLeft: playFormats } },
    { id: 'SCRN', help: 'Enter: next picture (grey steps / paper / inverted / moving bar).', dyn: dynScreen,
      act: { Enter: () => { R.screen.mode = (R.screen.mode + 1) % 4; rec('act', { test: 'screen', mode: R.screen.mode, fps: Math.round(R.screen.fps * 10) / 10, maxMs: Math.round(R.screen.maxMs) }); } } },
    { id: 'DEV', help: 'Enter: vibrate 200-100-200 ms. Felt it?', dyn: dynDev, act: { Enter: tryVibrate } },
    { id: 'NET', help: 'Enter: 2 × 512 KB one after another. ←: 2 at once.', dyn: dynNet, act: { Enter: () => speed(false), ArrowLeft: () => speed(true) } },
    { id: 'ASK', help: 'After the tests: ← → choose · Enter = answer, next question.<br>시험한 뒤 들은 것·느낀 것을 고르세요.', dyn: dynAsk,
      act: { ArrowLeft: () => askMove(-1), ArrowRight: () => askMove(1), Enter: askPick } },
    { id: 'SUM', help: 'All results (also sent to the log).', dyn: dynSum, act: {} },
  ];
  const TILES = '<div class="tiles"><button class="tile" id="tileA">A</button><button class="tile" id="tileB">B</button><button class="tile" id="tileC">C</button></div>';
  tabsEl.innerHTML = PAGES.map((p, i) => `<button class="tab" id="tab${i}" data-i="${i}">${p.id}</button>`).join('');

  let page = 0;
  function go(i) {
    if (run) return; // 박자 재는 동안은 쪽을 넘기지 않는다
    page = (i + PAGES.length) % PAGES.length;
    for (const b of tabsEl.children) b.classList.toggle('on', Number(b.dataset.i) === page);
    const p = PAGES[page];
    pageEl.innerHTML = `<div class="title">${page + 1}/${PAGES.length} ${p.id}</div><div class="help">${p.help}</div><div id="dyn"></div>` + (p.tiles ? TILES : '');
    rec('page', p.id);
    if (p.id === 'SUM') snap('sum page');
    render();
  }
  function render() { const d = $('dyn'); if (d) d.innerHTML = PAGES[page].dyn(); }

  // ── 입력 ──
  const ACT_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'];
  const downAt = {};
  const kname = e => e.key + (e.code && e.code !== e.key ? ' [' + e.code + ']' : '');
  const kst = k => R.keys[k] || (R.keys[k] = { d: 0, u: 0, rep: 0, n: 0, sum: 0, max: 0, last: 0 });
  window.addEventListener('keydown', e => {
    const k = kname(e), st = kst(k);
    st.d++; st.last = performance.now();
    if (e.repeat) st.rep++; else downAt[k] = e.timeStamp;
    rec('key', { ev: 'down', key: e.key, code: e.code, repeat: e.repeat, ts: Math.round(e.timeStamp - T0), page: PAGES[page].id, run: run ? run.kind : null });
    note('↓ ' + k + (e.repeat ? ' repeat' : ''));
    unlock();
    if (run) { if (!e.repeat) tap(e.timeStamp, k); if (ACT_KEYS.includes(e.key)) e.preventDefault(); return; }
    if (!ACT_KEYS.includes(e.key)) return; // Escape·Backspace 등은 막지 않는다(뒤로는 안경 쪽 몫)
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === 'ArrowUp') { go(page - 1); return; }
    if (e.key === 'ArrowDown') { go(page + 1); return; }
    const f = PAGES[page].act[e.key];
    if (f) f();
    render();
  });
  window.addEventListener('keyup', e => {
    const k = kname(e), st = kst(k);
    st.u++;
    rec('key', { ev: 'up', key: e.key, code: e.code, ts: Math.round(e.timeStamp - T0), hold: downAt[k] != null ? Math.round(e.timeStamp - downAt[k]) : null });
    if (downAt[k] != null) {
      const h = e.timeStamp - downAt[k]; downAt[k] = null;
      st.n++; st.sum += h; st.max = Math.max(st.max, h);
      note('↑ ' + k + ' ' + Math.round(h) + ' ms');
    } else note('↑ ' + k + ' (no ↓)');
  });
  for (const ty of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    document.addEventListener(ty, e => {
      const P = R.ptr, s = ty.slice(7);
      P[s]++; P.type = e.pointerType || '-'; P.last = Math.round(e.clientX) + ',' + Math.round(e.clientY);
      if (s !== 'move') { rec('ptr', { ev: s, type: P.type, x: Math.round(e.clientX), y: Math.round(e.clientY), ts: Math.round(e.timeStamp - T0), moves: P.move }); note('ptr ' + s + ' ' + P.type + ' ' + P.last); }
      if (s === 'down') { unlock(); if (run) tap(e.timeStamp, 'ptr'); }
    });
  }
  document.addEventListener('focusin', e => { const n = e.target.id || e.target.tagName; R.focus.push(n); note('focus ' + n); });
  document.addEventListener('click', e => {
    const b = e.target.closest ? e.target.closest('button') : null;
    R.clicks++; note('click ' + (b ? b.id : e.target.tagName));
    unlock();
    if (b && b.dataset.i != null) go(Number(b.dataset.i));
  });

  // ── 소리 ──
  let ac = null, stepBuf = null, noise = null;
  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    if (typeof AudioContext === 'undefined') { R.audioErr = 'no AudioContext'; note('no AudioContext', true); return; }
    ac = new AudioContext();
    ac.onstatechange = () => { note('audio ' + ac.state); render(); };
    if (ac.state === 'suspended') ac.resume();
    // 소리 출력 채널 수(12-09 추가): 안경에서 좌우가 같게 들린다는 답이 있어, 출력이 1채널인지 사람 귀와 따로 잰다
    const dst = ac.destination;
    R.out = { max: dst.maxChannelCount, ch: dst.channelCount, mode: dst.channelCountMode, interp: dst.channelInterpretation };
    rec('result', Object.assign({ test: 'audioOut' }, R.out));
    note('out channels max ' + dst.maxChannelCount + ' / now ' + dst.channelCount);
    R.lr.step = 'loading';
    loadBuf('snd/step.wav').then(b => { stepBuf = b; R.lr.step = 'ok'; render(); },
      err => { R.lr.step = '✗ ' + (err.name || err); note('step.wav ' + R.lr.step, true); render(); });
  }
  function audioInfo() {
    if (R.audioErr) return 'audio: ' + R.audioErr;
    if (!ac) return 'audio: not started (any key starts it)';
    return `audio ${ac.state} · ${ac.sampleRate} Hz · base ${msOf(ac.baseLatency)} · out ${msOf(ac.outputLatency)}`;
  }
  async function loadBuf(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return ac.decodeAudioData(await r.arrayBuffer());
  }
  function noiseBuf() {
    if (!noise) {
      noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.05), ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    return noise;
  }
  function tick(at, pan, g, freq) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf();
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    const v = ac.createGain(); v.gain.value = g;
    const p = ac.createStereoPanner(); p.pan.value = pan;
    s.connect(f).connect(v).connect(p).connect(ac.destination);
    s.start(at);
  }
  function playBuf(buf, at, pan, g) {
    const s = ac.createBufferSource(); s.buffer = buf;
    const v = ac.createGain(); v.gain.value = g;
    const p = ac.createStereoPanner(); p.pan.value = pan;
    s.connect(v).connect(p).connect(ac.destination);
    s.start(at);
  }
  // 패너를 거치지 않고 채널을 직접 고른다(ch 0 = 왼쪽, 1 = 오른쪽). 패너가 좌우를 못 내는지, 출력이 좌우를 못 내는지 가른다
  function toChannel(node, ch) { const m = ac.createChannelMerger(2); node.connect(m, 0, ch); m.connect(ac.destination); }
  function tickCh(at, ch, g, freq) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf();
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    const v = ac.createGain(); v.gain.value = g;
    s.connect(f).connect(v); toChannel(v, ch);
    s.start(at);
  }
  function stepCh(at, ch, g) { const s = ac.createBufferSource(); s.buffer = stepBuf; const v = ac.createGain(); v.gain.value = g; s.connect(v); toChannel(v, ch); s.start(at); }
  let lrShow = []; // 채널 나눔 시험 동안 화면에 지금 어느 쪽인지 띄운다 {from, to, label}
  function playSplit() {
    if (!ac) return;
    R.lr.split = (R.lr.split || 0) + 1;
    rec('act', { test: 'lr', side: 'split L→R', step: R.lr.step });
    const t = ac.currentTime + 0.1, now = performance.now() + 100;
    lrShow = [];
    [[0, 0, '◀ LEFT'], [1, 1.6, 'RIGHT ▶']].forEach(([ch, dt, label]) => {
      for (let i = 0; i < 3; i++) tickCh(t + dt + i * 0.12, ch, 1.4, 2500);
      if (stepBuf) stepCh(t + dt + 0.6, ch, 1.6);
      lrShow.push({ from: now + dt * 1000, to: now + dt * 1000 + 1200, label });
    });
  }
  function playLR(pan, tag) {
    if (!ac) return; // AudioContext 가 없으면 unlock() 이 이미 화면에 알렸다
    R.lr[tag]++;
    rec('act', { test: 'lr', side: tag, step: R.lr.step });
    const t = ac.currentTime + 0.05;
    for (let i = 0; i < 3; i++) tick(t + i * 0.12, pan, 1.4, 2500);
    if (stepBuf) playBuf(stepBuf, t + 0.6, pan, 1.6); // 게임의 보병 발소리(불러오기 결과는 화면에 있다)
  }

  // ── 박자 맞추기: 소리(또는 화면) 박자에 맞춰 손짓 → 박자보다 늦은 만큼(+) = 출력 지연 + 입력 지연 + 사람 ──
  let run = null;
  function startRun(kind) {
    if (run) return;
    const N_IN = 3, N = 8, GAP = 0.7;
    const beats = [];
    if (kind === 'audio') {
      if (!ac) return;
      const c0 = ac.currentTime + 0.6;
      const ts = typeof ac.getOutputTimestamp === 'function' ? ac.getOutputTimestamp() : null;
      const useTs = !!(ts && ts.performanceTime);
      const perfOf = useTs ? c => ts.performanceTime + (c - ts.contextTime) * 1000 : c => performance.now() + (c - ac.currentTime) * 1000;
      for (let i = 0; i < N_IN + N; i++) {
        const c = c0 + i * GAP;
        tick(c, 0, i < N_IN ? 0.9 : 1.6, i < N_IN ? 1200 : 3000);
        beats.push(perfOf(c));
      }
      run = { kind, beats, N_IN, taps: [], stray: 0, dup: 0, method: useTs ? 'outputTimestamp' : 'currentTime' };
    } else {
      const p0 = performance.now() + 600;
      for (let i = 0; i < N_IN + N; i++) beats.push(p0 + i * GAP * 1000);
      run = { kind, beats, N_IN, taps: [], stray: 0, dup: 0, method: 'rAF' };
    }
    run.end = beats[beats.length - 1] + 600;
    rec('act', { test: 'timing', kind, method: run.method, beats: beats.map(b => Math.round(b - T0)) });
    note('run ' + kind);
    render();
  }
  function tap(ts, src) {
    const b = run.beats;
    let best = -1, bd = Infinity;
    for (let i = run.N_IN; i < b.length; i++) { const d = ts - b[i]; if (Math.abs(d) < Math.abs(bd)) { bd = d; best = i; } }
    if (best < 0 || Math.abs(bd) > 350) { run.stray++; return; }
    if (run.taps.some(t => t.i === best)) { run.dup++; return; } // 한 손짓이 키와 포인터를 함께 보내면 한 번만 센다
    run.taps.push({ i: best, d: bd, src });
  }
  function finish() {
    const d = run.taps.map(t => t.d), n = d.length;
    const mean = n ? d.reduce((a, b) => a + b, 0) / n : NaN;
    const sd = n > 1 ? Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN;
    R.timing[run.kind] = { n, of: run.beats.length - run.N_IN, mean, sd, min: n ? Math.min(...d) : NaN, max: n ? Math.max(...d) : NaN,
      stray: run.stray, dup: run.dup, method: run.method, src: [...new Set(run.taps.map(t => t.src))].join(',') };
    rec('result', Object.assign({ test: 'timing', kind: run.kind, taps: run.taps.map(t => [t.i - run.N_IN + 1, Math.round(t.d), t.src]) }, R.timing[run.kind]));
    note(`${run.kind}: ${n} taps, mean ${fmt(mean)} ms, sd ${fmt(sd)}`);
    run = null;
    render();
  }

  // ── 소리 형식 ──
  const FMTS = [
    ['WAV', 'snd/cut.wav', 'audio/wav'],
    ['MP3', 'snd/cut.mp3', 'audio/mpeg'],
    ['AAC m4a', 'snd/cut_aac.m4a', 'audio/mp4; codecs="mp4a.40.2"'],
    ['Opus ogg', 'snd/cut_opus.ogg', 'audio/ogg; codecs="opus"'],
    ['Opus webm', 'snd/cut_opus.webm', 'audio/webm; codecs="opus"'],
    ['Vorbis ogg', 'snd/cut_vorbis.ogg', 'audio/ogg; codecs="vorbis"'],
    ['FLAC', 'snd/cut.flac', 'audio/flac'],
  ];
  let fmtBusy = false, playing = -1;
  async function runFormats() {
    if (fmtBusy || !ac) return;
    fmtBusy = true;
    const a = document.createElement('audio');
    R.formats = FMTS.map(([name, url, mime]) => ({ name, url, can: a.canPlayType(mime) || 'no', ok: null, err: '', kb: 0, ms: 0, buf: null }));
    render();
    for (const f of R.formats) {
      const t = performance.now();
      try {
        const r = await fetch(f.url, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ab = await r.arrayBuffer();
        f.kb = ab.byteLength / 1024;
        f.buf = await ac.decodeAudioData(ab);
        f.ok = true;
      } catch (e) { f.ok = false; f.err = e.name || String(e); } // 실패가 곧 잰 결과다(화면 표에 그대로 나온다)
      f.ms = performance.now() - t;
      render();
    }
    fmtBusy = false;
    rec('result', { test: 'formats', list: fmtList() });
    playFormats();
  }
  const fmtList = () => R.formats && R.formats.map(f => ({ name: f.name, can: f.can, ok: f.ok, err: f.err, kb: Math.round(f.kb * 10) / 10, ms: Math.round(f.ms), sec: f.buf ? Math.round(f.buf.duration * 1000) / 1000 : null }));
  function playFormats() {
    if (!R.formats || !ac) return;
    const list = R.formats.filter(f => f.ok);
    list.forEach((f, i) => {
      playBuf(f.buf, ac.currentTime + 0.2 + i * 0.9, 0, 1);
      setTimeout(() => { playing = R.formats.indexOf(f); render(); }, 200 + i * 900);
    });
    setTimeout(() => { playing = -1; render(); }, 200 + list.length * 900);
  }

  // ── 기기 ──
  async function devTests() {
    const D = R.dev;
    D.vibrate = 'vibrate' in navigator ? 'yes' : 'no';
    D.sw = 'serviceWorker' in navigator ? 'yes' : 'no';
    D.orient = typeof DeviceOrientationEvent !== 'undefined' ? 'yes' + (typeof DeviceOrientationEvent.requestPermission === 'function' ? ' (ask)' : '') : 'no';
    D.motion = typeof DeviceMotionEvent !== 'undefined' ? 'yes' : 'no';
    D.panner = typeof StereoPannerNode !== 'undefined' ? 'yes' : 'no';
    D.outTs = typeof AudioContext !== 'undefined' && 'getOutputTimestamp' in AudioContext.prototype ? 'yes' : 'no';
    D.ua = navigator.userAgent;
    D.size = `${innerWidth}×${innerHeight} dpr ${devicePixelRatio} screen ${screen.width}×${screen.height}`;
    try { localStorage.setItem('bsProbe', '1'); D.ls = localStorage.getItem('bsProbe') === '1' ? 'ok' : 'mismatch'; } catch (e) { D.ls = '✗ ' + e.name; }
    if ('caches' in window) {
      try {
        const c = await caches.open('bs-probe-v1');
        await c.put('probe-test', new Response('x'));
        const m = await c.match('probe-test');
        D.caches = m && (await m.text()) === 'x' ? 'ok' : 'mismatch';
      } catch (e) { D.caches = '✗ ' + e.name; }
    } else D.caches = 'no';
    if ('indexedDB' in window) {
      D.idb = await new Promise(res => {
        const q = indexedDB.open('bs-probe', 1);
        q.onsuccess = () => { q.result.close(); res('ok'); };
        q.onerror = () => res('✗ ' + (q.error && q.error.name));
        q.onblocked = () => res('blocked');
      });
    } else D.idb = 'no';
    if (navigator.storage && navigator.storage.estimate) {
      try { const e = await navigator.storage.estimate(); D.quota = `${(e.usage / 1048576).toFixed(1)} / ${(e.quota / 1048576).toFixed(0)} MB`; } catch (e) { D.quota = '✗ ' + e.name; }
    } else D.quota = 'no';
    const c = navigator.connection;
    D.net = c ? `${c.effectiveType || '-'} ${c.downlink != null ? c.downlink : '-'} Mbps` : 'no';
    rec('result', Object.assign({ test: 'device' }, D));
    render();
  }
  function tryVibrate() {
    if (!('vibrate' in navigator)) { R.dev.vibRet = 'no API'; rec('result', { test: 'vibrate', ret: 'no API' }); return; }
    R.dev.vibRet = String(navigator.vibrate([200, 100, 200]));
    rec('result', { test: 'vibrate', ret: R.dev.vibRet });
    note('vibrate → ' + R.dev.vibRet);
  }

  // ── 받는 속도 ──
  let netBusy = false;
  async function speed(par) {
    if (netBusy) return;
    netBusy = true;
    const key = par ? 'par' : 'seq';
    R.speed[key] = 'running…'; render();
    const one = async () => {
      const t = performance.now();
      const r = await fetch('data/speed_512k.bin?r=' + Math.random(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = await r.arrayBuffer();
      return { kb: b.byteLength / 1024, ms: performance.now() - t };
    };
    try {
      const t = performance.now();
      const res = par ? await Promise.all([one(), one()]) : [await one(), await one()];
      const tot = performance.now() - t, kb = res.reduce((a, r) => a + r.kb, 0);
      R.speed[key] = `${Math.round(kb / (tot / 1000))} KB/s (${res.map(r => (r.ms / 1000).toFixed(1) + ' s').join(', ')})`;
    } catch (e) { R.speed[key] = '✗ ' + (e.name || e); } // 실패도 잰 결과로 화면에 둔다
    netBusy = false;
    rec('result', { test: 'speed', mode: key, value: R.speed[key] });
    note('net ' + key + ' ' + R.speed[key]);
    render();
  }

  // ── 화면 ──
  const img = new Image();
  img.onerror = () => note('img/field_600.jpg ✗', true);
  img.src = 'img/field_600.jpg';
  const frames = [];
  function loop(now) {
    frames.push(now);
    while (frames.length && now - frames[0] > 2000) frames.shift();
    let mx = 0;
    for (let i = 1; i < frames.length; i++) mx = Math.max(mx, frames[i] - frames[i - 1]);
    R.screen.maxMs = mx;
    R.screen.fps = frames.length > 1 ? (frames.length - 1) * 1000 / (frames[frames.length - 1] - frames[0]) : 0;
    draw(now);
    if (run && now > run.end) finish();
    requestAnimationFrame(loop);
  }
  function draw(now) {
    cx.clearRect(0, 0, 600, 600); // 비운 곳 = 검정 = 안경에서는 투명
    if (run && run.kind === 'visual') {
      for (let i = 0; i < run.beats.length; i++) {
        const d = now - run.beats[i];
        if (d >= 0 && d < 110) { cx.fillStyle = i < run.N_IN ? '#555' : '#fff'; cx.fillRect(0, 0, 600, 600); }
      }
      return;
    }
    if (page === 4) drawScreenTest(now);
    if (page === 1) for (const s of lrShow) if (now >= s.from && now < s.to) {
      cx.fillStyle = '#fff'; cx.font = 'bold 64px system-ui, sans-serif'; cx.textAlign = s.label[0] === '◀' ? 'left' : 'right';
      cx.fillText(s.label, s.label[0] === '◀' ? 20 : 580, 470);
    }
  }
  function drawScreenTest(now) {
    const m = R.screen.mode;
    if (m === 0) {
      for (let i = 0; i <= 10; i++) { const v = Math.round(255 * i / 10); cx.fillStyle = `rgb(${v},${v},${v})`; cx.fillRect(i * 600 / 11, 330, 600 / 11 + 1, 200); }
    } else if (m === 1 || m === 2) {
      if (!img.naturalWidth) return;
      const h = img.naturalHeight * 600 / img.naturalWidth;
      cx.save();
      if (m === 2) cx.filter = 'invert(1)';
      cx.drawImage(img, 0, 600 - h, 600, h);
      cx.restore();
    } else {
      cx.fillStyle = '#fff';
      cx.fillRect((now / 4) % 640 - 40, 330, 40, 200);
    }
  }

  // ── 사람이 판단하는 결과: 시험한 뒤 손짓으로 고른다(기록에 남는다) ──
  const QS = [
    { id: 'lr_left', q: 'L/R page, ← : the sound came from…', opts: ['left only', 'both, louder left', 'both equal', 'right', 'nothing'] },
    { id: 'lr_right', q: 'L/R page, → : the sound came from…', opts: ['right only', 'both, louder right', 'both equal', 'left', 'nothing'] },
    { id: 'lr_step', q: 'L/R page: the footstep after the ticks was…', opts: ['clear', 'faint', 'not heard'] },
    { id: 'lr_split', q: 'L/R page, Enter (LEFT then RIGHT): did the sound move sides?', opts: ['yes, clearly', 'a little', 'no, same both sides', 'did not try'] },
    { id: 'time_follow', q: 'TIME page: could you cut on the beats?', opts: ['easy', 'hard', 'did not try'] },
    { id: 'fmt_count', q: 'FMT page: how many cut sounds did you hear?', opts: ['0', '1', '2', '3', '4', '5', '6', '7'] },
    { id: 'grey', q: 'SCRN grey steps: the darkest step you can see', opts: ['10%', '20%', '30%', '40%', '50% or brighter', 'none'] },
    { id: 'paper', q: 'SCRN paper picture vs inverted: easier to see…', opts: ['paper', 'inverted', 'same', 'neither'] },
    { id: 'bar', q: 'SCRN moving bar', opts: ['smooth', 'a bit jerky', 'very jerky'] },
    { id: 'korean', q: 'SCRN Korean line (한글)', opts: ['readable', 'boxes / broken', 'not shown'] },
    { id: 'vibrate', q: 'DEV page: vibration felt?', opts: ['yes, glasses', 'yes, band', 'no'] },
  ];
  const A = { qi: 0, sel: 0, answers: {} };
  function askMove(d) { const n = QS[A.qi].opts.length; A.sel = (A.sel + d + n) % n; }
  function askPick() {
    const q = QS[A.qi], a = q.opts[A.sel];
    A.answers[q.id] = a;
    rec('answer', { id: q.id, q: q.q, a });
    note('answer ' + q.id + ' = ' + a);
    A.qi = (A.qi + 1) % QS.length; A.sel = 0;
    if (A.qi === 0) snap('all answered');
  }
  function snap(reason) {
    rec('snap', { reason, page: PAGES[page].id, keys: R.keys, ptr: R.ptr, focus: R.focus.length, clicks: R.clicks, audio: audioInfo(), out: R.out, lr: R.lr,
      timing: R.timing, formats: fmtList(), screen: { fps: Math.round(R.screen.fps * 10) / 10, maxMs: Math.round(R.screen.maxMs), filter: R.screen.filter },
      dev: R.dev, speed: R.speed, answers: A.answers });
  }

  // ── 쪽 내용 ──
  function dynAsk() {
    const q = QS[A.qi];
    const opts = q.opts.map((o, i) => `<span class="opt${i === A.sel ? ' on' : ''}">${esc(o)}</span>`).join('');
    const got = QS.filter(x => A.answers[x.id] != null);
    return `<div class="sm">question ${A.qi + 1}/${QS.length} · answered ${got.length}</div><div class="q">${esc(q.q)}</div><div class="opts">${opts}</div>
      <div class="tiny">${got.map(x => `${x.id}: ${esc(A.answers[x.id])}`).join(' · ')}</div>`;
  }
  function dynKeys() {
    const ks = Object.entries(R.keys).sort((a, b) => b[1].last - a[1].last).slice(0, 7);
    const rows = ks.map(([k, s]) => `<tr><td>${esc(k)}</td><td>${s.d}</td><td>${s.u}</td><td>${s.rep}</td><td>${s.n ? Math.round(s.sum / s.n) : '-'}</td><td>${s.n ? Math.round(s.max) : '-'}</td></tr>`).join('');
    const P = R.ptr;
    return `<table><tr><th>key</th><th>down</th><th>up</th><th>rep</th><th>hold</th><th>max</th></tr>${rows || '<tr><td colspan="6">no key yet</td></tr>'}</table>
      <div class="sm">pointer ${esc(P.type)}: down ${P.down} move ${P.move} up ${P.up} cancel ${P.cancel} · last ${esc(P.last)}</div>
      <div class="sm">focus moves ${R.focus.length} (last ${esc(R.focus[R.focus.length - 1] || '-')}) · clicks ${R.clicks}</div>`;
  }
  function dynLR() {
    return `<div class="sm">${esc(audioInfo())}</div>
      <div class="sm">StereoPanner ${R.dev.panner || '-'} · footstep ${esc(R.lr.step)}</div>
      <div class="sm">output channels: ${R.out ? `max ${R.out.max} · now ${R.out.ch} · ${R.out.mode} · ${R.out.interp}` : '-'}</div>
      <div class="big">L ${R.lr.L} · R ${R.lr.R} · split ${R.lr.split || 0}</div>`;
  }
  function tmLine(name, x) {
    if (!x) return `<div class="sm">${name}: -</div>`;
    return `<div class="sm">${name}: ${x.n}/${x.of} taps · mean <b>${x.mean >= 0 ? '+' : ''}${fmt(x.mean)} ms</b> · sd ${fmt(x.sd)} · ${fmt(x.min)}..${fmt(x.max)} · stray ${x.stray} dup ${x.dup} · ${x.method} · ${esc(x.src)}</div>`;
  }
  function dynTime() {
    if (run) return `<div class="big">${run.kind === 'audio' ? 'LISTEN' : 'WATCH'} … cut on each beat</div>`;
    return tmLine('sound', R.timing.audio) + tmLine('screen', R.timing.visual) +
      `<div class="sm">+ = after the beat. Game: cut up to 300 ms early, 150 ms late.</div><div class="sm">${esc(audioInfo())}</div>`;
  }
  function dynFmt() {
    if (!R.formats) return `<div class="sm">${esc(audioInfo())}</div><div class="sm">Press Enter to start.</div>`;
    const rows = R.formats.map((f, i) => `<tr class="${i === playing ? 'hl' : ''}"><td>${f.name}</td><td>${f.can}</td><td class="${f.ok ? 'ok' : f.ok === false ? 'warn' : ''}">${f.ok ? '✓ decode' : f.ok === false ? '✗ ' + esc(f.err) : '…'}</td><td>${f.kb ? f.kb.toFixed(1) + ' KB' : ''}</td><td>${f.ms ? Math.round(f.ms) + ' ms' : ''}</td></tr>`).join('');
    return `<table><tr><th>format</th><th>canPlay</th><th>decode</th><th>size</th><th>time</th></tr>${rows}</table>`;
  }
  function dynScreen() {
    const modes = ['grey steps 0-100%', 'paper picture', 'paper inverted', 'moving bar'];
    return `<div class="sm">${R.screen.fps.toFixed(1)} fps · longest frame ${fmt(R.screen.maxMs)} ms</div>
      <div class="sm">${esc(R.dev.size || '')} · canvas filter ${R.screen.filter}</div>
      <div class="sm">now: ${modes[R.screen.mode]}</div>
      <div class="sm">한글 글꼴: 가나다 블라인드 사무라이 · 「…눈이 안 보인다.」</div>`;
  }
  function dynDev() {
    const D = R.dev;
    return `<table>
      <tr><td>vibrate</td><td>${D.vibrate || '-'} · last call → ${esc(D.vibRet || '-')}</td></tr>
      <tr><td>Cache API</td><td>${esc(D.caches || '…')}</td></tr>
      <tr><td>IndexedDB</td><td>${esc(D.idb || '…')}</td></tr>
      <tr><td>localStorage</td><td>${esc(D.ls || '…')}</td></tr>
      <tr><td>ServiceWorker</td><td>${D.sw || '-'}</td></tr>
      <tr><td>storage</td><td>${esc(D.quota || '…')}</td></tr>
      <tr><td>orientation</td><td>${D.orient || '-'} · motion ${D.motion || '-'}</td></tr>
      <tr><td>audio</td><td>panner ${D.panner || '-'} · outputTimestamp ${D.outTs || '-'}</td></tr>
      <tr><td>network</td><td>${esc(D.net || '-')}</td></tr>
      </table><div class="tiny">${esc(D.ua || '')}</div>`;
  }
  function dynNet() {
    return `<div class="sm">one after another: ${esc(R.speed.seq || '-')}</div><div class="sm">at once: ${esc(R.speed.par || '-')}</div>`;
  }
  function dynSum() {
    const k = Object.entries(R.keys).map(([k, s]) => `${k} ${s.d}/${s.u}${s.n ? ' ' + Math.round(s.sum / s.n) + 'ms' : ''}${s.rep ? ' rep' + s.rep : ''}`).join(' · ') || 'none';
    const P = R.ptr, T = R.timing, D = R.dev;
    const tm = x => x ? `${x.n}/${x.of} ${x.mean >= 0 ? '+' : ''}${fmt(x.mean)}±${fmt(x.sd)}` : '-';
    const fm = R.formats ? R.formats.map(f => `${f.name} ${f.ok ? '✓' : f.ok === false ? '✗' : '…'}`).join(' · ') : '-';
    return `<div class="sm">KEYS ${esc(k)}</div>
      <div class="sm">PTR ${esc(P.type)} d${P.down} m${P.move} u${P.up} · focus ${R.focus.length} · click ${R.clicks}</div>
      <div class="sm">${esc(audioInfo())} · ch ${R.out ? R.out.max + '/' + R.out.ch : '-'} · L${R.lr.L} R${R.lr.R} split${R.lr.split || 0} · step ${esc(R.lr.step)}</div>
      <div class="sm">TIME sound ${tm(T.audio)} · screen ${tm(T.visual)} ms</div>
      <div class="sm">FMT ${fm}</div>
      <div class="sm">SCRN ${R.screen.fps.toFixed(0)} fps · max ${fmt(R.screen.maxMs)} ms · ${esc(D.size || '')}</div>
      <div class="sm">DEV vib ${D.vibrate || '-'}/${esc(D.vibRet || '-')} · cache ${esc(D.caches || '-')} · idb ${esc(D.idb || '-')} · ls ${esc(D.ls || '-')} · sw ${D.sw || '-'}</div>
      <div class="sm">NET ${esc(R.speed.seq || '-')} · at once ${esc(R.speed.par || '-')}</div>
      <div class="sm">ASK ${QS.filter(x => A.answers[x.id] != null).length}/${QS.length} answered</div>
      <div class="sm">${esc(logStatus())}</div>
      <div class="tiny">${esc(D.ua || '')}</div>`;
  }

  rec('start', { url: location.href, ua: navigator.userAgent, time: new Date().toISOString(), size: `${innerWidth}×${innerHeight} dpr ${devicePixelRatio}` });
  go(0);
  devTests();
  requestAnimationFrame(loop);
  setInterval(render, 500);
  setInterval(() => flush(false), 2000);
  setInterval(() => snap('timer'), 20000);
  window.addEventListener('pagehide', () => { snap('pagehide'); flush(true); });
})();
