{
  const $ = (id) => document.getElementById(id);
  const NAMES = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King', w: 'Wild' };
  const DECK = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 2, w: 2 };
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const FILES = 'abcdefgh';
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const okType = (t) => (t in NAMES ? t : 'p');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  const canHover = matchMedia('(hover: hover)').matches;
  // Our own doubt token: a pawn with a question mark cut out of its body.
  // Our own doubt token: a pawn with a question-mark badge on its top
  // right corner, ringed in the page colour so it reads apart from the pawn.
  const doubtIco = () => '<svg class="ic doubtic" viewBox="0 0 24 24" aria-hidden="true">'
    + '<circle cx="9" cy="5.2" r="3" fill="currentColor"/>'
    + '<rect x="5" y="8.5" width="8" height="1.9" rx=".95" fill="currentColor"/>'
    + '<path d="M5.6 10.3h6.8c0 3.6 1.6 6.2 3.6 8.4H2c2-2.2 3.6-4.8 3.6-8.4z" fill="currentColor"/>'
    + '<rect x="1" y="18.5" width="16" height="4.4" rx="1.4" fill="currentColor"/>'
    + '<circle cx="17.6" cy="6.6" r="5.8" fill="var(--badge, #e8c547)" stroke="var(--qcut, #302e2b)" stroke-width="1.6"/>'
    + '<path d="M15.6 5.3a2.05 2.05 0 1 1 3 1.8c-.6.3-.95.75-.95 1.4" fill="none" stroke="var(--qmark, #1b1a17)" stroke-width="1.7" stroke-linecap="round"/>'
    + '<circle cx="17.65" cy="10.3" r=".95" fill="var(--qmark, #1b1a17)"/>'
    + '</svg>';
  // What goes inside a card chip: the piece itself, or a star for the wild.
  const chipFace = (t) => (t === 'w' ? '★' : `<i class="pc-w${t}"></i>`);
  const ico = (name) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(window.ICONS || {})[name] || ''}</svg>`;

  // ---------- sound ----------
  let muted = store.get('oc-muted') === '1';
  let actx;
  // Recorded wood-on-wood sounds (Kenney, CC0) for moves and captures.
  // Several takes of each, rotated so repeats don't sound robotic.
  const SAMPLES = { move: ['move0', 'move1', 'move2'], capture: ['capture0', 'capture1'] };
  const sampleBufs = {};
  const sampleTurn = {};
  function loadSamples() {
    if (loadSamples.done) return;
    loadSamples.done = true;
    try {
      actx = actx || new AudioContext();
      for (const list of Object.values(SAMPLES)) {
        for (const n of list) {
          fetch('/sounds/' + n + '.mp3')
            .then((r) => r.arrayBuffer())
            .then((b) => actx.decodeAudioData(b))
            .then((buf) => { sampleBufs[n] = buf; })
            .catch(() => {});
        }
      }
    } catch {}
  }
  function sample(kind, vol = 0.8, fallback) {
    if (muted) return;
    loadSamples();
    const list = SAMPLES[kind];
    sampleTurn[kind] = ((sampleTurn[kind] || 0) + 1) % list.length;
    const buf = sampleBufs[list[sampleTurn[kind]]];
    if (!buf) { if (fallback) fallback(); return; }
    try {
      if (actx.state === 'suspended') actx.resume();
      const src = actx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.97 + Math.random() * 0.06;
      const g = actx.createGain();
      g.gain.value = vol;
      src.connect(g).connect(actx.destination);
      src.start();
    } catch {}
  }
  // Browsers only allow audio after a click or key press.
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, loadSamples, { once: true, capture: true });

  // A soft wooden "tock": a short burst of filtered noise (the slide and
  // contact) over a quiet low knock (the board), like a piece set down.
  let noiseBuf;
  function wood(vol = 0.5, pitch = 1, delay = 0) {
    if (muted) return;
    try {
      actx = actx || new AudioContext();
      const t = actx.currentTime + delay;
      if (!noiseBuf) {
        noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.2, actx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const n = actx.createBufferSource();
      n.buffer = noiseBuf;
      const bp = actx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1100 * pitch;
      bp.Q.value = 1.4;
      const ng = actx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(vol * 0.5, t + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      n.connect(bp).connect(ng).connect(actx.destination);
      n.start(t);
      n.stop(t + 0.08);
      const o = actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(260 * pitch, t);
      o.frequency.exponentialRampToValueAtTime(140 * pitch, t + 0.05);
      const og = actx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.003);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(og).connect(actx.destination);
      o.start(t);
      o.stop(t + 0.09);
    } catch {}
  }
  function tone(freq, dur = 0.08, type = 'triangle', vol = 0.12, slide = 1, delay = 0) {
    if (muted) return;
    try {
      actx = actx || new AudioContext();
      const t = actx.currentTime + delay;
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(actx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch {}
  }
  const sfx = {
    hover: () => tone(1400, 0.03, 'sine', 0.04),
    select: () => tone(520, 0.09, 'triangle', 0.12, 1.7),
    deal: (i) => tone(700 + i * 90, 0.05, 'triangle', 0.08, 1.2, i * 0.09),
    play: () => tone(420, 0.16, 'sawtooth', 0.05, 0.45),
    move: () => sample('move', 0.75, () => wood(0.45, 1)),
    lowTime: () => { tone(880, 0.12, 'square', 0.07); tone(660, 0.16, 'square', 0.07, 1, 0.14); },
    tick: (urgent) => tone(urgent ? 1200 : 950, 0.05, 'square', urgent ? 0.08 : 0.05),
    capture: () => sample('capture', 0.9, () => { wood(0.6, 0.85); wood(0.35, 1.25, 0.035); }),
    honest: () => { tone(660, 0.12, 'triangle', 0.12); tone(990, 0.2, 'triangle', 0.12, 1, 0.1); },
    bluff: () => { tone(120, 0.35, 'sawtooth', 0.12, 0.6); tone(95, 0.35, 'square', 0.06, 0.6, 0.05); },
    err: () => tone(160, 0.12, 'square', 0.07, 0.8),
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'triangle', 0.12, 1, i * 0.11)),
  };
  const muteBtn = $('mute');
  const paintMute = () => {
    muteBtn.textContent = muted ? 'Sound: off' : 'Sound: on';
    muteBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  };
  paintMute();
  muteBtn.addEventListener('click', () => {
    muted = !muted;
    store.set('oc-muted', muted ? '1' : '0');
    paintMute();
    sfx.select();
  });

  // ---------- small helpers ----------
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function restart(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }
  function faceHTML(type, color) {
    const t = okType(type);
    const c = color === 'b' ? 'b' : 'w';
    if (t === 'w') {
      const minis = ['n', 'b', 'r', 'q'].map((x) => `<i class="pc-${c}${x}"></i>`).join('');
      return `<div class="face t-w"><div class="tag">Wild</div><div class="art wildart">${minis}</div><div class="crn">★</div><div class="crn r">★</div></div>`;
    }
    return `<div class="face t-${t}"><div class="tag">${NAMES[t]}</div><div class="art pc-${c}${t}"></div><div class="crn">${t === 'w' ? '★' : `<i class="pc-${c}${t}"></i>`}</div><div class="crn r">${t === 'w' ? '★' : `<i class="pc-${c}${t}"></i>`}</div></div>`;
  }
  function makeCard(type, color) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'card';
    el.setAttribute('aria-label', NAMES[okType(type)] + ' card');
    el.innerHTML = `<div class="tilt"><div class="bob">${faceHTML(type, color)}</div></div>`;
    if (canHover) {
      const tilt = el.querySelector('.tilt');
      el.addEventListener('pointerenter', () => sfx.hover());
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const dx = (e.clientX - r.left) / r.width - 0.5;
        const dy = (e.clientY - r.top) / r.height - 0.5;
        const lift = el.classList.contains('sel') ? -30 : -14;
        tilt.style.transform = `perspective(500px) translateY(${lift}px) rotateY(${dx * 22}deg) rotateX(${-dy * 22}deg) scale(1.08)`;
      });
      el.addEventListener('pointerleave', () => (tilt.style.transform = ''));
    }
    return el;
  }
  const TIME_ROWS = [
    ['Bullet', ['1|0', '2|1']],
    ['Blitz', ['3|0', '3|2', '5|0']],
    ['Rapid', ['10|0', '15|10', '30|0']],
    ['Casual', ['none']],
  ];
  function tcLabel(base, inc) {
    const m = base / 60000;
    const kind = m < 3 ? 'Bullet' : m < 10 ? 'Blitz' : 'Rapid';
    return `${kind} ${Number.isInteger(m) ? m : m.toFixed(1)} | ${inc / 1000}`;
  }
  function fmtClock(ms) {
    if (ms < 10000) return '0:0' + (Math.floor(ms / 100) / 10).toFixed(1);
    const s = Math.ceil(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }
  function rulesInto(id) {
    const frag = $('rulesTpl').content.cloneNode(true);
    // Fill the icon placeholders with the same icons the game uses.
    for (const el of frag.querySelectorAll('[data-ico]')) {
      const n = el.dataset.ico;
      el.classList.add('ri');
      el.innerHTML = n === 'doubt' ? doubtIco() : n === 'cardback' ? '<span class="minicb"></span>' : ico(n);
    }
    for (const el of frag.querySelectorAll('[data-chip]')) {
      const t = el.dataset.chip;
      el.className = 'chip ri t-' + t;
      el.innerHTML = chipFace(t);
      el.title = NAMES[t] + ' card';
    }
    $(id).append(frag);
  }

  // ---------- routing ----------
  const route = location.pathname.match(/^\/g\/([A-Za-z0-9]+)/);
  if (route) startTable(route[1]);
  else startLobby();

  // ================= lobby =================
  function startLobby() {
    $('lobby').hidden = false;
    rulesInto('rulesLobby');
    $('name').value = store.get('oc-name') || '';
    const pick = $('tcpick');
    const saved = store.get('oc-time') || '10|0';
    for (const [kind, opts] of TIME_ROWS) {
      const row = document.createElement('div');
      row.className = 'tcrow';
      row.innerHTML =
        `<span>${kind}</span>` +
        opts
          .map((v) => {
            const [b, i] = v.split('|');
            const aria = v === 'none' ? 'No clock' : `${kind}: ${b} minutes plus ${i} seconds a move`;
            const text = v === 'none' ? 'No clock' : `${b} | ${i}`;
            return `<label><input type="radio" name="tc" value="${v}" aria-label="${aria}"><b>${text}</b></label>`;
          })
          .join('');
      if (kind === 'Casual') row.querySelector('label').style.gridColumn = 'span 3';
      pick.append(row);
    }
    const chosen = pick.querySelector(`input[value="${CSS.escape(saved)}"]`) || pick.querySelector('input[value="10|0"]');
    chosen.checked = true;
    pick.addEventListener('change', () => sfx.select());
    const show = $('showcase');
    const types = ['n', 'b', 'k', 'q', 'r'];
    types.forEach((t, i) => {
      const el = makeCard(t, i % 2 ? 'b' : 'w');
      const k = i - 2;
      el.style.setProperty('--x', k * 70 + 'px');
      el.style.setProperty('--y', -60 + Math.abs(k) ** 2 * 10 + 'px');
      el.style.setProperty('--r', k * 9 + 'deg');
      el.style.setProperty('--d', i * 0.4 + 's');
      el.style.bottom = '20%';
      el.addEventListener('click', () => {
        sfx.select();
        el.classList.toggle('sel');
      });
      show.append(el);
    });
    const fit = () => {
      const w = show.clientWidth;
      [...show.children].forEach((el, i) => el.style.setProperty('--x', (i - 2) * Math.min(90, w / 6) + 'px'));
    };
    fit();
    addEventListener('resize', fit);
    $('hard').checked = store.get('oc-hard') === '1';
    $('listed').checked = store.get('oc-listed') !== '0';
    // Save the guest name as it is typed, so joining from the list uses it.
    $('name').addEventListener('input', () => store.set('oc-name', $('name').value.trim()));
    $('gameList').addEventListener('click', (e) => {
      const row = e.target.closest('.gamerow.open');
      if (row && !$('name').value.trim()) {
        e.preventDefault();
        $('name').focus();
        $('name').scrollIntoView({ block: 'center', behavior: 'smooth' });
        toast('Pick a guest name first, then join.');
      }
    });
    loadGames();
    setInterval(() => { if (!document.hidden) loadGames(); }, 5000);
    if (store.get('oc-spec') === 'open') $('newForm').querySelector('input[name=spec][value=open]').checked = true;
    if (store.get('oc-mode') === 'lives') $('newForm').querySelector('input[name=mode][value=lives]').checked = true;
    $('newForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.submitter || $('newForm').querySelector('button');
      btn.disabled = true;
      store.set('oc-name', $('name').value.trim());
      try {
        const v = $('newForm').querySelector('input[name=tc]:checked').value;
        store.set('oc-time', v);
        store.set('oc-hard', $('hard').checked ? '1' : '');
        store.set('oc-listed', $('listed').checked ? '1' : '0');
        const spec = $('newForm').querySelector('input[name=spec]:checked').value;
        store.set('oc-spec', spec);
        const mode = $('newForm').querySelector('input[name=mode]:checked').value;
        store.set('oc-mode', mode);
        const [base, inc] = v.split('|').map(Number);
        const r = await fetch('/api/new', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ time: v === 'none' ? null : { base, inc }, hard: $('hard').checked, spectators: spec, listed: $('listed').checked, mode }),
        });
        const { id } = await r.json();
        location.href = '/g/' + encodeURIComponent(id);
      } catch {
        btn.disabled = false;
        toast('Could not start a game. Try again.');
      }
    });
  }

  // The games list on the home page: open seats to join, games to watch.
  async function loadGames() {
    const box = $('gameList');
    let games;
    try {
      games = (await (await fetch('/api/games', { cache: 'no-store' })).json()).games;
    } catch {
      if (!box.querySelector('.gamerow')) box.innerHTML = '<p class="empty">Could not load games.</p>';
      return;
    }
    if (!games.length) {
      box.innerHTML = '<p class="empty">No games right now. Create one above and it shows up here.</p>';
      return;
    }
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const who = (p, c) => p
      ? `<span class="gp"><i class="dot ${p.online ? 'on' : ''}"></i><i class="sw ${c}"></i>${esc(p.name || 'Guest')}</span>`
      : '<span class="gp seat">Open seat</span>';
    box.innerHTML = games.map((g) => {
      const tc = g.time ? tcLabel(g.time.base, g.time.inc) : 'No clock';
      const tags = [g.mode === 'lives' ? 'Lives' : '', tc, g.hard ? 'Hard' : '', g.openSpec ? 'All cards' : ''].filter(Boolean).map((t) => `<span class="gtag">${esc(t)}</span>`).join('');
      const state = g.status === 'open' ? 'Waiting for a player'
        : g.status === 'live' ? `Move ${Math.ceil(g.moves / 2) || 1}` + (g.watching ? ` · ${g.watching} watching` : '')
        : (g.result.winner ? (g.result.winner === 'w' ? 'White' : 'Black') + ' won' : 'Draw') + (g.result.reason ? ', ' + esc(g.result.reason) : '');
      const act = g.status === 'open' ? ['Join', ''] : g.status === 'live' ? ['Watch', 'grey'] : ['Review', 'grey'];
      return `<a class="gamerow ${g.status}" href="/g/${encodeURIComponent(g.id)}">
        <span class="gstate ${g.status}">${g.status === 'open' ? 'Open' : g.status === 'live' ? 'Live' : 'Ended'}</span>
        <span class="gplayers">${who(g.w, 'w')}<span class="vs">vs</span>${who(g.b, 'b')}</span>
        <span class="gmeta">${state}</span>
        <span class="gtags">${tags}</span>
        <span class="btn ${act[1]}">${act[0]}</span>
      </a>`;
    }).join('');
  }

  // ================= table =================
  function startTable(room) {
    $('table').hidden = false;
    rulesInto('rulesSide');
    const boardEl = $('board');
    const handEl = $('hand');
    const slotEl = $('slot');
    const fx = $('fx');
    const tokenKey = 'oc-token-' + room;

    let ws;
    let fatal = false;
    let me = null;
    let S = null;
    let players = {};
    let rematch = [];
    let pos = {};
    let lastSeq = 0;
    let selCard = null;
    let selSq = null;
    let drag = null;
    let skipAnim = null;
    let pieceEl = {};
    let orient = null;
    let resultHidden = false;
    // After the game: which frame of S.history the board shows, or null.
    let rv = null;
    // In a live game: which past position the arrow keys are showing (null = now).
    let peek = null;
    let lastMsg = null;
    const sqEl = {};
    const handEls = new Map();
    const piecesEl = document.createElement('div');
    piecesEl.className = 'pieces';

    $('inviteLink').value = location.href;

    // On narrow screens the side panel sits below the hand, so keep the
    // status line and the doubt/accept buttons next to the board.
    const narrow = matchMedia('(max-width: 999px)');
    const placeStatus = () => {
      const side = document.querySelector('.side');
      const play = document.querySelector('.play');
      const keep = ['status', 'decide', 'drawAsk'].map($);
      const hand = document.querySelector('.handrow');
      if (narrow.matches) {
        // Phones: everything stacks under the board.
        play.append(hand);
        keep.forEach((el) => play.insertBefore(el, hand));
      } else {
        // Wide screens: status and buttons in the side panel, the hand along
        // the bottom of the screen, peeking up under the board.
        keep.reverse().forEach((el) => side.prepend(el));
        play.append(hand);
      }
      layoutHand();
    };
    placeStatus();
    narrow.addEventListener('change', placeStatus);

    // ----- connection -----
    let tries = 0;
    function connect() {
      const sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      ws = sock;
      // While the server restarts for an update, a connect attempt can hang
      // for ~15s before failing. Give up on it after 3s and try again.
      const stuck = setTimeout(() => { if (sock.readyState === 0) sock.close(); }, Math.min(3000 + tries * 2000, 10000));
      ws.onopen = () => {
        clearTimeout(stuck);
        tries = 0;
        ws.send(JSON.stringify({ t: 'join', room, token: store.get(tokenKey), name: store.get('oc-name') }));
      };
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'joined' || m.t === 'seat') {
          me = m.color;
          if (m.token) store.set(tokenKey, m.token);
          selCard = null;
          selSq = null;
        } else if (m.t === 'state') {
          apply(m);
        } else if (m.t === 'error') {
          sfx.err();
          toast(m.message);
          if (m.fatal) {
            fatal = true;
            $('status').textContent = m.message;
          }
        }
      };
      ws.onclose = () => {
        clearTimeout(stuck);
        if (fatal || ws !== sock) return;
        $('status').innerHTML = tries ? 'Server updating, reconnecting…' : 'Reconnecting…';
        setTimeout(connect, tries++ ? 1000 : 300);
      };
    }
    const send = (msg) => ws && ws.readyState === 1 && ws.send(JSON.stringify(msg));
    connect();

    // ----- board geometry -----
    const flipped = () => me === 'b';
    function sqXY(sq) {
      const f = FILES.indexOf(sq[0]);
      const n = Number(sq[1]);
      return flipped() ? { c: 7 - f, r: n - 1 } : { c: f, r: 8 - n };
    }
    function sqAt(c, r) {
      return flipped() ? FILES[7 - c] + (r + 1) : FILES[c] + (8 - r);
    }
    function sqFromPoint(x, y) {
      const b = boardEl.getBoundingClientRect();
      const c = Math.floor(((x - b.left) / b.width) * 8);
      const r = Math.floor(((y - b.top) / b.height) * 8);
      if (c < 0 || c > 7 || r < 0 || r > 7) return null;
      return sqAt(c, r);
    }
    function buildBoard() {
      if ($('marks')) setTimeout(drawMarks);
      orient = flipped();
      boardEl.innerHTML = '';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const sq = sqAt(c, r);
          const d = document.createElement('div');
          const light = (FILES.indexOf(sq[0]) + Number(sq[1])) % 2 === 0;
          d.className = 'sq ' + (light ? 'l' : 'd');
          if (c === 0) d.insertAdjacentHTML('beforeend', `<span class="co rk">${sq[1]}</span>`);
          if (r === 7) d.insertAdjacentHTML('beforeend', `<span class="co fl">${sq[0]}</span>`);
          sqEl[sq] = d;
          boardEl.append(d);
        }
      }
      boardEl.append(piecesEl);
    }
    function setXY(el, sq) {
      const { c, r } = sqXY(sq);
      el.style.transform = `translate(${c * 100}%, ${r * 100}%)`;
    }
    function parseFen(fen) {
      const out = {};
      fen.split(' ')[0].split('/').forEach((row, i) => {
        let f = 0;
        for (const ch of row) {
          if (/\d/.test(ch)) f += Number(ch);
          else {
            out[FILES[f] + (8 - i)] = { color: ch === ch.toUpperCase() ? 'w' : 'b', type: ch.toLowerCase() };
            f++;
          }
        }
      });
      return out;
    }

    function placePieces(anims, fadeSq) {
      piecesEl.innerHTML = '';
      pieceEl = {};
      for (const [sq, p] of Object.entries(pos)) {
        const el = document.createElement('div');
        el.className = `pc pc-${p.color}${p.type}`;
        setXY(el, sq);
        if (sq === fadeSq) el.classList.add('fadein');
        piecesEl.append(el);
        pieceEl[sq] = el;
      }
      for (const [from, to] of anims) {
        const el = pieceEl[to];
        if (!el) continue;
        setXY(el, from);
        void el.offsetWidth;
        el.classList.add('anim');
        setXY(el, to);
      }
    }
    // A piece lost to an all in: its square flashes red three times, then
    // the piece blows apart. The real piece is already gone from the
    // position; a stand-in plays the scene in its own layer on the board.
    // quick: for stepping through a review. No red flashes or wait, just
    // the burst and the sound, so clicking through stays snappy.
    function explodePiece(sq, type, color, quick = false) {
      const sqBox = sqEl[sq];
      if (!sqBox) return;
      const layer = document.createElement('div');
      layer.className = 'boomlayer';
      const ghost = document.createElement('div');
      ghost.className = `pc pc-${color}${okType(type)} doomed`;
      setXY(ghost, sq);
      layer.append(ghost);
      boardEl.append(layer);
      if (!quick) {
        sqBox.classList.add('doom');
        [0, 300, 600].forEach((t, i) => setTimeout(() => tone(220 - i * 30, 0.09, 'square', 0.08), t));
      }
      setTimeout(() => {
        sqBox.classList.remove('doom');
        const { c, r } = sqXY(sq);
        const burst = document.createElement('div');
        burst.className = 'burst';
        burst.style.left = (c + 0.5) * 12.5 + '%';
        burst.style.top = (r + 0.5) * 12.5 + '%';
        const colors = ['#ff5a4a', '#ffb02e', '#ffe08a', '#fff', color === 'w' ? '#f4f4f0' : '#3a3836'];
        for (let i = 0; i < 18; i++) {
          const bit = document.createElement('i');
          const ang = (i / 18) * Math.PI * 2 + Math.random() * 0.4;
          const dist = 40 + Math.random() * 70;
          bit.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
          bit.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
          bit.style.background = colors[i % colors.length];
          bit.style.animationDelay = Math.random() * 60 + 'ms';
          burst.append(bit);
        }
        layer.append(burst);
        ghost.classList.add('blown');
        sfx.capture();
        tone(70, 0.4, 'sawtooth', 0.12, 0.4);
        if (!quick) restart($('boardwrap'), 'jolt');
        setTimeout(() => layer.remove(), quick ? 600 : 900);
      }, quick ? 0 : 900);
    }

    // A king moving two files is castling: slide the rook too.
    function withCastle(from, to) {
      const out = [[from, to]];
      const p = pos[to] || pos[from];
      if (p && p.type === 'k' && Math.abs(FILES.indexOf(from[0]) - FILES.indexOf(to[0])) === 2) {
        const rank = from[1];
        const kingside = to[0] === 'g' || from[0] === 'g';
        const rf = kingside ? 'h' + rank : 'a' + rank;
        const rt = kingside ? 'f' + rank : 'd' + rank;
        out.push(pos[rt] ? [rf, rt] : [rt, rf]);
      }
      return out;
    }

    const myTurn = () => S && !S.result && (me === 'w' || me === 'b') && S.turn === me;
    const targets = (from) => (S ? S.legal.filter((m) => m.from === from) : []);

    function paintSquares() {
      for (const [sq, el] of Object.entries(sqEl)) {
        el.classList.remove('hl', 'sel', 'chk', 'tgt', 'cap', 'hov');
        const lm = rv != null || peek != null ? rvMove : S.lastMove;
        if (lm && (lm.from === sq || lm.to === sq)) el.classList.add('hl');
      }
      if (S.check && sqEl[S.check] && rv == null && peek == null) sqEl[S.check].classList.add('chk');
      for (const el of Object.values(sqEl)) el.classList.remove('take');
      if (S.picking && S.picking.by === me && !S.result) for (const sq of S.picking.squares) sqEl[sq]?.classList.add('take');
      if (selSq) {
        sqEl[selSq].classList.add('sel');
        for (const m of targets(selSq)) {
          const el = sqEl[m.to];
          el.classList.add('tgt');
          if (pos[m.to] || (m.piece === 'p' && m.from[0] !== m.to[0])) el.classList.add('cap');
        }
      }
    }

    function select(sq) {
      selSq = sq;
      paintSquares();
      layoutHand();
      renderStatus();
    }

    // ----- pointer: click or drag pieces -----
    // ----- your own marks: right-click a square to highlight it, right-drag
    // to draw an arrow (Shift green, Ctrl red, Alt blue). Left click clears.
    // Only you see them.
    const marks = { sq: new Map(), arrows: new Map() };
    let markFrom = null;
    const MARK_COLORS = { orange: '#ffaa00', green: '#15781b', red: '#e0453a', blue: '#3a78c9' };
    const markColor = (e) => (e.shiftKey ? 'green' : e.ctrlKey || e.metaKey ? 'red' : e.altKey ? 'blue' : 'orange');
    // One arrow from square a to square b in the 8x8 board space. A knight's
    // jump (two one way, one the other) bends at 90 degrees: the long leg
    // first, like chess.com.
    function arrowSVG(a, b, col, { width = 0.18, opacity = 0.8, dashed = false, tail = 0.2 } = {}) {
      const p = sqXY(a), q = sqXY(b);
      const x1 = p.c + 0.5, y1 = p.r + 0.5, x2 = q.c + 0.5, y2 = q.r + 0.5;
      const dx = q.c - p.c, dy = q.r - p.r;
      const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
      // The last leg decides the head's direction.
      const [cx, cy] = knight ? (Math.abs(dy) === 2 ? [x1, y2] : [x2, y1]) : [x1, y1];
      const lx = x2 - cx, ly = y2 - cy;
      const len = Math.hypot(lx, ly);
      const ux = lx / len, uy = ly / len;
      const ex = x2 - ux * 0.38, ey = y2 - uy * 0.38, nx = -uy, ny = ux;
      // Start a little off the centre of the first square, along the first leg.
      const fx = (knight ? cx : x2) - x1, fy = (knight ? cy : y2) - y1;
      const fl = Math.hypot(fx, fy);
      const sx = x1 + (fx / fl) * tail, sy = y1 + (fy / fl) * tail;
      const pts = knight ? `${sx},${sy} ${cx},${cy} ${ex},${ey}` : `${sx},${sy} ${ex},${ey}`;
      return `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${width}" stroke-linejoin="miter" stroke-linecap="butt" opacity="${opacity}" ${dashed ? 'stroke-dasharray=".25 .2"' : ''}/>`
        + `<polygon points="${x2 - ux * 0.05},${y2 - uy * 0.05} ${ex + nx * 0.25},${ey + ny * 0.25} ${ex - nx * 0.25},${ey - ny * 0.25}" fill="${col}" opacity="${opacity}"/>`;
    }

    function drawMarks() {
      let svg = $('marks');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = 'marks';
        svg.setAttribute('viewBox', '0 0 8 8');
        $('boardwrap').append(svg);
      }
      let out = '';
      // Square highlights go on the squares themselves, under the pieces.
      for (const [sq, el] of Object.entries(sqEl)) {
        el.classList.remove('mk-orange', 'mk-green', 'mk-red', 'mk-blue');
        const col = marks.sq.get(sq);
        if (col) el.classList.add('mk-' + col);
      }
      for (const [key, col] of marks.arrows) {
        const [a, b] = key.split('-');
        out += arrowSVG(a, b, MARK_COLORS[col]);
      }
      svg.innerHTML = out;
    }
    function clearMarks() {
      if (!marks.sq.size && !marks.arrows.size) return;
      marks.sq.clear();
      marks.arrows.clear();
      drawMarks();
    }
    boardEl.addEventListener('contextmenu', (e) => e.preventDefault());
    $('boardwrap').addEventListener('contextmenu', (e) => e.preventDefault());
    boardEl.addEventListener('pointerdown', (e) => {
      if (e.button === 2) {
        markFrom = sqFromPoint(e.clientX, e.clientY);
        return;
      }
      if (e.button === 0) clearMarks();
    }, true);
    addEventListener('pointerup', (e) => {
      if (e.button !== 2 || !markFrom) return;
      const to = sqFromPoint(e.clientX, e.clientY);
      const from = markFrom;
      markFrom = null;
      if (!to) return;
      const col = markColor(e);
      const map = from === to ? marks.sq : marks.arrows;
      const key = from === to ? to : from + '-' + to;
      if (map.get(key) === col) map.delete(key);
      else map.set(key, col);
      drawMarks();
    });

    boardEl.addEventListener('pointerdown', (e) => {
      if (!S || e.button > 0) return;
      if (peek != null) {
        goLive();
        return;
      }
      const sq = sqFromPoint(e.clientX, e.clientY);
      if (!sq) return;
      if (S.picking && S.picking.by === me && !S.result) {
        if (S.picking.squares.includes(sq)) {
          sfx.capture();
          send({ t: 'take', square: sq });
        } else toast('Pick one of the glowing pieces.');
        return;
      }
      if (selSq && targets(selSq).some((m) => m.to === sq)) {
        tryMove(selSq, sq, false);
        return;
      }
      const p = pos[sq];
      if (p && p.color === me && myTurn()) {
        if (selSq !== sq) sfx.hover();
        select(sq);
        drag = { sq, el: pieceEl[sq], x: e.clientX, y: e.clientY, moved: false, over: null };
        boardEl.setPointerCapture(e.pointerId);
      } else if (selSq) {
        select(null);
      }
    });
    boardEl.addEventListener('pointermove', (e) => {
      if (!drag || !drag.el) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.moved = true;
      const b = boardEl.getBoundingClientRect();
      const s = b.width / 8;
      drag.el.classList.add('drag');
      drag.el.style.transform = `translate(${e.clientX - b.left - s / 2}px, ${e.clientY - b.top - s / 2}px)`;
      const over = sqFromPoint(e.clientX, e.clientY);
      if (over !== drag.over) {
        if (drag.over) sqEl[drag.over].classList.remove('hov');
        if (over) sqEl[over].classList.add('hov');
        drag.over = over;
      }
    });
    const endDrag = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (d.over) sqEl[d.over].classList.remove('hov');
      if (!d.moved || !d.el) return;
      d.el.classList.remove('drag');
      const to = sqFromPoint(e.clientX, e.clientY);
      if (to && to !== d.sq && targets(d.sq).some((m) => m.to === to)) {
        if (tryMove(d.sq, to, true)) {
          setXY(d.el, to);
          return;
        }
      }
      d.el.classList.add('anim');
      setXY(d.el, d.sq);
    };
    boardEl.addEventListener('pointerup', endDrag);
    boardEl.addEventListener('pointercancel', endDrag);

    function tryMove(from, to, dragged) {
      const opts = targets(from).filter((m) => m.to === to);
      if (!opts.length) return false;
      if (selCard == null) {
        sfx.err();
        restart(handEl, 'wiggle');
        toast('Pick a card first.');
        return false;
      }
      if (opts.some((m) => m.promotion)) {
        askPromotion(from, to, dragged);
        return dragged;
      }
      sendPlay(from, to, null, dragged);
      return true;
    }
    function sendPlay(from, to, promotion, dragged) {
      if (dragged) skipAnim = from + to;
      send({ t: 'play', cardId: selCard, from, to, promotion });
      selSq = null;
    }
    function askPromotion(from, to, dragged) {
      const box = $('promo');
      box.innerHTML = '<div>' + ['q', 'r', 'b', 'n'].map((t) => `<button type="button" data-t="${t}" class="pc-${me}${t}" aria-label="Promote to ${NAMES[t]}"></button>`).join('') + '</div>';
      box.hidden = false;
      box.onclick = (e) => {
        const t = e.target.closest('button')?.dataset.t;
        box.hidden = true;
        if (t) sendPlay(from, to, t, dragged);
        else placePieces([]);
      };
    }

    // ----- hand -----
    const isBluff = (cardType) => cardType !== 'w' && selSq && pos[selSq] && pos[selSq].type !== cardType;
    function layoutHand() {
      if (!S) return;
      const els = S.hand.map((c) => handEls.get(c.id)).filter(Boolean);
      const n = els.length;
      const W = handEl.clientWidth;
      const cw = els[0] ? els[0].offsetWidth : 80;
      const gap = n > 1 ? Math.min(cw * 0.95, (W - cw) / (n - 1)) : 0;
      els.forEach((el, i) => {
        const k = i - (n - 1) / 2;
        const id = Number(el.dataset.id);
        const sel = id === selCard;
        el.style.setProperty('--x', k * gap + 'px');
        el.style.setProperty('--y', (sel ? 0 : Math.abs(k) ** 2 * 3) + 'px');
        el.style.setProperty('--r', (sel ? 0 : k * 5) + 'deg');
        el.style.setProperty('--d', i * 0.37 + 's');
        el.style.zIndex = String(i + 1);
        el.classList.toggle('sel', sel);
        el.classList.toggle('bluff', sel && isBluff(el.dataset.type));
        el.setAttribute('aria-pressed', sel ? 'true' : 'false');
      });
    }
    addEventListener('resize', () => {
      layoutHand();
    });

    function renderHand(ev, firstLoad) {
      const ids = new Set(S.hand.map((c) => c.id));
      for (const [id, el] of handEls) {
        if (ids.has(id)) continue;
        handEls.delete(id);
        if (ev && ev.type === 'play' && ev.by === me && ev.cardId === id) {
          const from = el.querySelector('.face').getBoundingClientRect();
          el.remove();
          flyCard(from, slotEl.getBoundingClientRect(), faceHTML(el.dataset.type, me), () => renderSlot());
        } else if (ev && ((ev.lost && ev.lost.includes(id)) || (ev.type === 'giveup' && ev.cardId === id))) {
          burn(el);
        } else {
          el.remove();
        }
      }
      const deck = $('deck').getBoundingClientRect();
      const hb = handEl.getBoundingClientRect();
      let dealt = 0;
      S.hand.forEach((c) => {
        if (handEls.has(c.id)) return;
        const el = makeCard(c.type, me);
        el.dataset.id = c.id;
        el.dataset.type = okType(c.type);
        el.addEventListener('click', () => {
          if (handEl.classList.contains('giveup')) {
            handEl.classList.remove('giveup');
            selCard = null;
            sfx.select();
            send({ t: 'giveup', cardId: c.id });
            return;
          }
          selCard = selCard === c.id ? null : c.id;
          sfx.select();
          layoutHand();
          renderStatus();
        });
        handEls.set(c.id, el);
        handEl.append(el);
        if (!firstLoad) {
          el.classList.add('noanim');
          el.style.setProperty('--x', deck.left + deck.width / 2 - (hb.left + hb.width / 2) + 'px');
          el.style.setProperty('--y', '-20px');
          el.style.setProperty('--r', '35deg');
          el.style.transitionDelay = 0.12 + dealt * 0.09 + 's';
          sfx.deal(dealt);
          dealt++;
        }
      });
      // Keep DOM order equal to hand order so tab order matches.
      S.hand.forEach((c) => handEl.append(handEls.get(c.id)));
      requestAnimationFrame(() => {
        for (const el of handEls.values()) el.classList.remove('noanim');
        layoutHand();
        setTimeout(() => { for (const el of handEls.values()) el.style.transitionDelay = ''; }, 1200);
      });
    }

    function flyCard(from, to, html, done) {
      const el = document.createElement('div');
      el.className = 'card';
      el.style.width = from.width + 'px';
      el.style.height = from.height + 'px';
      el.style.transformOrigin = '0 0';
      el.innerHTML = html;
      fx.append(el);
      const s = to.width / from.width;
      const mx = (from.left + to.left) / 2;
      const my = Math.min(from.top, to.top) - 70;
      const a = el.animate(
        [
          { transform: `translate(${from.left}px, ${from.top}px) rotate(0deg) scale(1)` },
          { transform: `translate(${mx}px, ${my}px) rotate(-200deg) scale(${1.15})`, offset: 0.5 },
          { transform: `translate(${to.left}px, ${to.top}px) rotate(-360deg) scale(${s})` },
        ],
        { duration: 560, easing: 'cubic-bezier(.45,0,.25,1)' }
      );
      sfx.play();
      a.onfinish = () => {
        el.remove();
        if (done) done();
      };
    }
    function burn(el) {
      el.classList.add('noanim');
      el.style.pointerEvents = 'none';
      const a = el.animate(
        [
          { transform: getComputedStyle(el).transform, opacity: 1, filter: 'brightness(1)' },
          { transform: `translate(${el.style.getPropertyValue('--x')}, -60px) rotate(25deg) scale(1.15)`, opacity: 1, filter: 'brightness(2) sepia(1) hue-rotate(-40deg)', offset: 0.35 },
          { transform: `translate(${el.style.getPropertyValue('--x')}, -160px) rotate(60deg) scale(.4)`, opacity: 0, filter: 'brightness(.3)' },
        ],
        { duration: 750, easing: 'ease-out', delay: 500 }
      );
      a.onfinish = () => el.remove();
      // If the animation stalls (a background tab), still take the card away.
      setTimeout(() => el.remove(), 1500);
    }

    // ----- the table slot (card in play) -----
    let reveal = null; // { type, color, honest } shown after a doubt until the next card is played
    function renderSlot(ev) {
      const label = $('slotLabel');
      if (ev && ev.type === 'doubt') {
        slotEl.dataset.stage = '';
        reveal = { type: ev.card.type, color: other(ev.by), honest: ev.honest };
        slotEl.innerHTML = `<div class="flip"><div class="cardback"></div>${faceHTML(reveal.type, reveal.color)}</div><div class="verdict ${reveal.honest ? 'good' : 'bad'}">${reveal.honest ? 'Honest' : 'Bluff!'}${ev.doubled ? ' ×2' : ''}</div>`;
        label.textContent = 'Flipped';
        requestAnimationFrame(() => requestAnimationFrame(() => slotEl.querySelector('.flip')?.classList.add('open')));
        return;
      }
      const p = S.pending;
      slotEl.dataset.stage = p ? p.stage : '';
      if (p) {
        reveal = null;
        if (p.by === me) {
          slotEl.innerHTML = `<div class="mine">${faceHTML(p.card, me)}</div>`;
          label.textContent = 'Your card';
        } else if (p.card) {
          slotEl.innerHTML = `<div class="mine">${faceHTML(p.card, p.by)}</div>`;
          label.textContent = (p.card === 'w' || p.card === p.move.piece) ? 'Honest' : 'A lie!';
        } else {
          slotEl.innerHTML = '<div class="cardback"></div>';
          label.textContent = (me === 'w' || me === 'b') ? 'Their card' : 'Face-down';
        }
        return;
      }
      if (ev && ev.type === 'accept') reveal = null;
      if (reveal) return;
      slotEl.innerHTML = '';
      label.textContent = 'Table';
    }

    // ----- plates, moves, status -----
    function plate(el, color) {
      const p = players[color];
      const mine = color === me;
      const name = p ? (p.name || (mine ? 'You' : color === 'w' ? 'White' : 'Black')) : 'Waiting for player…';
      el.innerHTML = `<div class="avatar ${color} pc-${color}k"></div><div class="pinfo"><div class="pname"><span class="dot"></span><span class="nm"></span><span class="tokens"></span></div><div class="caps"></div></div><div class="minihand"></div>${S.clock ? `<div class="clk" data-c="${color}" role="timer" aria-label="${color === 'w' ? 'White' : 'Black'} clock"></div>` : ''}`;
      el.querySelector('.nm').textContent = name + (mine && p && p.name ? ' (you)' : '');
      el.querySelector('.dot').classList.toggle('on', !!(p && p.online));
      // Doubts in reserve (shields) and whether All in is ready (flame).
      if (S.lives) {
        const n = S.lives[color];
        const lost = (S.lost && S.lost[color]) || [];
        const who = mine ? 'You have' : (color === 'w' ? 'White has' : 'Black has');
        let h = `<span class="tk lives" title="${who} ${n} of ${S.maxLives} lives">`;
        for (let i = 0; i < S.maxLives; i++) h += `<span class="life${i < n ? ' on' : ''}"></span>`;
        h += '</span>';
        if (lost.length) h += `<span class="tk gone" title="Given up: ${lost.map((t) => NAMES[okType(t)]).join(', ')}">${lost.map((t) => `<span class="chip t-${okType(t)}">${chipFace(okType(t))}</span>`).join('')}</span>`;
        el.querySelector('.tokens').innerHTML = h;
      } else if (S.doubts) {
        const R = S.rules || { doubtsMax: 3, doubtRecharge: 5, allInRecharge: 10 };
        const left = S.doubts[color];
        const next = R.doubtRecharge - ((S.doubtCharge && S.doubtCharge[color]) || 0);
        const wait = S.allInWait ? S.allInWait[color] : 0;
        const who = mine ? 'You have' : (color === 'w' ? 'White has' : 'Black has');
        const tk = el.querySelector('.tokens');
        let h = `<span class="tk doubts" title="${who} ${left} of ${R.doubtsMax} doubts${left < R.doubtsMax ? `. Next one back in ${next} move${next > 1 ? 's' : ''}` : ''}">`;
        for (let i = 0; i < R.doubtsMax; i++) h += `<span class="sh${i < left ? ' on' : ''}">${doubtIco()}</span>`;
        if (left < R.doubtsMax) h += `<small>+1 in ${next}</small>`;
        h += '</span>';
        h += `<span class="tk allin${wait ? '' : ' on'}" title="${wait ? `All in recharging: ${wait} more move${wait > 1 ? 's' : ''}` : 'All in ready'}">${ico('flame')}${wait ? `<small>${wait}</small>` : ''}</span>`;
        tk.innerHTML = h;
      }
      el.classList.toggle('turn', !S.result && (S.actor || S.turn) === color && !!players.w && !!players.b);
      // pieces this colour has taken
      const cnt = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
      let mat = { w: 0, b: 0 };
      for (const q of Object.values(pos)) {
        if (q.type !== 'k') cnt[q.color][q.type]++;
        mat[q.color] += VAL[q.type];
      }
      const opp = other(color);
      const caps = el.querySelector('.caps');
      for (const t of ['p', 'n', 'b', 'r', 'q']) {
        for (let i = 0; i < Math.max(0, START[t] - cnt[opp][t]); i++) {
          const ic = document.createElement('i');
          ic.className = `pc-${opp}${t}`;
          caps.append(ic);
        }
      }
      const diff = mat[color] - mat[opp];
      if (diff > 0) {
        const em = document.createElement('em');
        em.textContent = '+' + diff;
        caps.append(em);
      }
      const mh = el.querySelector('.minihand');
      if (S.hands) {
        // Open spectators see the actual cards.
        mh.classList.add('open');
        for (const c of S.hands[color] || []) {
          const t = okType(c.type);
          mh.insertAdjacentHTML('beforeend', `<span class="chip t-${t}" title="${NAMES[t]}">${chipFace(t)}</span>`);
        }
      } else if (!mine) for (let i = 0; i < (S.handCounts[color] || 0); i++) mh.insertAdjacentHTML('beforeend', '<div class="cardback"></div>');
    }

    // Clocks count down locally between server updates; the server stays the
    // judge of when a flag falls.
    let clockAt = 0;
    function paintClocks() {
      if (!S || !S.clock) return;
      const gone = performance.now() - clockAt;
      for (const c of ['w', 'b']) {
        const box = document.querySelector(`.clk[data-c="${c}"]`);
        if (!box) continue;
        const run = S.clock.running === c;
        const ms = Math.max(0, S.clock[c] - (run ? gone : 0));
        box.textContent = fmtClock(ms);
        box.classList.toggle('on', run);
        box.classList.toggle('low', ms < 20000);
        // Low-time warning, only for your own running clock: one alarm at
        // 20s, then a tick every second under 10s.
        if (run && c === me && !S.result) {
          const sec = Math.ceil(ms / 1000);
          if (ms > 20500) lowWarned = false;
          else if (!lowWarned) {
            lowWarned = true;
            sfx.lowTime();
          }
          if (sec <= 10 && sec > 0 && sec !== lastTick) {
            lastTick = sec;
            sfx.tick(sec <= 5);
          }
        }
      }
    }
    let lowWarned = false;
    let lastTick = null;
    setInterval(paintClocks, 100);

    // The claim ledger: what anyone can count about each deck since its last
    // reshuffle. A type past its card count is a lie, or the wild.
    function renderLedger() {
      const box = $('ledger');
      if (!S.ledger) return;
      const playing = me === 'w' || me === 'b';
      const order = playing ? [other(me), me] : ['w', 'b'];
      box.innerHTML = '';
      for (const c of order) {
        const L = S.ledger[c];
        const who = playing ? (c === me ? 'Your claims' : 'Their claims') : c === 'w' ? 'White' : 'Black';
        const el = document.createElement('div');
        el.className = 'lg' + (L.sureLie ? ' sure' : L.overBy ? ' over' : '');
        el.innerHTML = `<div class="lgh"><b></b><span></span></div><div class="lgrow"></div>`;
        el.querySelector('b').textContent = who;
        el.querySelector('span').textContent = `Deck ${L.draw} · Discard ${L.discard}${L.cycle > 1 ? ' · Shuffle ' + L.cycle : ''}`;
        if (L.hidden) {
          el.classList.add('hid');
          el.querySelector('.lgrow').textContent = 'Hard mode: claims hidden. Keep count yourself.';
          box.append(el);
          continue;
        }
        const row = el.querySelector('.lgrow');
        for (const r of L.rows) {
          const chip = document.createElement('span');
          chip.className = 'lc t-' + r.type + (r.used > r.max ? ' x' : r.used === r.max ? ' full' : '');
          chip.title = `${NAMES[r.type]}: ${r.used} claimed of ${r.max} card${r.max > 1 ? 's' : ''}`;
          chip.innerHTML = `<i class="pc-${c}${r.type}"></i>`;
          chip.append(`${r.used}/${r.max}`);
          row.append(chip);
        }
        const w = document.createElement('span');
        w.className = 'lc t-w' + (L.wildSeen ? ' full' : '');
        w.title = 'Wild cards: flipped ' + L.wildSeen + ' of ' + (L.wildMax ?? DECK.w);
        w.textContent = `★ ${L.wildSeen}/${(L.wildMax ?? DECK.w)}`;
        row.append(w);
        if (L.overBy) {
          const n = document.createElement('div');
          n.className = 'lgnote';
          n.textContent = L.sureLie
            ? `${L.overBy} claim${L.overBy > 1 ? 's' : ''} over the deck. At least one unflipped card is a lie.`
            : `${L.overBy} claim${L.overBy > 1 ? 's' : ''} over the deck: a lie, or a wild.`;
          el.append(n);
        }
        box.append(el);
      }
    }

    function renderMoves() {
      const box = $('moves');
      box.innerHTML = '';
      let row = null;
      let n = 0;
      for (const e of S.log) {
        if (!row || e.color === 'w' || row.dataset.b) {
          n++;
          row = document.createElement('div');
          row.className = 'mrow';
          row.innerHTML = `<span class="n">${n}.</span><span class="cw"></span><span class="cb"></span>`;
          box.append(row);
        }
        if (e.color === 'b') row.dataset.b = '1';
        const cell = row.querySelector(e.color === 'w' ? '.cw' : '.cb');
        const mv = document.createElement('span');
        mv.className = 'mv ' + e.status;
        const H = S.history || S.trail;
        if (H) {
          const at = S.history ? rv : peek;
          const li = S.log.indexOf(e);
          const fi = H.findIndex((f) => f.kind === 'move' && f.entry === li);
          if (fi >= 0) {
            mv.dataset.frame = fi;
            mv.classList.add('jump');
            const cur = at != null && H[at] && H[at].entry === li;
            if (cur) mv.classList.add('cur');
          }
        }
        const chip = document.createElement('span');
        if (e.card) {
          chip.className = 'chip t-' + okType(e.card);
          chip.innerHTML = chipFace(okType(e.card));
          chip.title = NAMES[okType(e.card)] + ' card';
        } else {
          chip.className = 'chip unk';
          chip.textContent = '?';
          chip.title = 'Card not shown';
        }
        const san = document.createElement('span');
        san.className = 'san';
        san.textContent = e.san;
        mv.append(chip, san);
        // Icon tags (Lucide), each with a tooltip saying what happened.
        const tag = (icon, cls, title, extra = '') => {
          const x = document.createElement('span');
          x.className = 'tag ' + cls;
          x.title = title;
          x.innerHTML = ico(icon) + extra;
          mv.append(x);
        };
        const lie = e.card && e.card !== e.piece && e.card !== 'w';
        if (e.status === 'challenged') tag('circle-help', 'wait', 'Being doubted');
        if (e.status === 'honest') tag('shield-check', 'good', 'Doubted, and it was honest');
        if (e.status === 'caught') tag('x', 'bad', 'Caught bluffing: move undone');
        if ((e.status === 'accepted' || e.status === 'backed' || e.status === 'folded') && lie) {
          tag('venetian-mask', 'lie', e.audited ? 'A bluff, found when the deck was refreshed' : 'A bluff nobody caught');
        }
        if (e.doubled) tag(e.status === 'backed' ? 'undo-2' : 'chevrons-up', 'gold', e.status === 'backed' ? 'Doubled, and the doubter backed off' : 'Doubled: stakes ×2');
        if (e.allin) tag(e.status === 'folded' ? 'flag' : 'flame', 'allin', e.status === 'folded' ? 'All in: the doubter folded' : 'All in');
        if (e.took) {
          const t = okType(e.took.piece);
          tag('skull', 'took', (e.took.from === 'w' ? 'White' : 'Black') + ' lost a ' + NAMES[t].toLowerCase() + ' on ' + e.took.square, `<i class="pc-${e.took.from}${t}"></i>`);
        }
        if (e.lost) {
          const who = e.lost.color === 'w' ? 'White' : 'Black';
          const t = e.lost.card ? okType(e.lost.card) : null;
          const x = document.createElement('span');
          x.className = 'tag took lifelost';
          x.title = who + ' lost a life' + (t ? ' and gave up a ' + NAMES[t].toLowerCase() + ' card' : '');
          x.innerHTML = '<span class="lifemini"></span>' + (t ? `<span class="chip t-${t}">${chipFace(t)}</span>` : '');
          mv.append(x);
        }
        cell.append(mv);
      }
      const cur = box.querySelector('.mv.cur');
      if (cur) cur.scrollIntoView({ block: 'nearest' });
      else box.scrollTop = box.scrollHeight;
    }
    $('moves').addEventListener('click', (e) => {
      const f = e.target.closest('.mv.jump');
      if (f) (S.history ? goFrame : goPeek)(Number(f.dataset.frame));
    });

    // ----- after-game review -----
    let rvMove = null;
    const COLOR = (c) => (c === 'w' ? 'White' : 'Black');

    // How a move frame is marked: a lie that got away, a lie that was
    // caught, an honest card that survived a doubt, or a wild card.
    function judge(e) {
      if (!e) return null;
      const lie = e.card && e.card !== 'w' && e.card !== e.piece;
      if (e.status === 'caught') return { k: 'caught', sym: '??', label: 'Caught lying' };
      if (lie) return { k: 'lie', sym: '🤥', label: e.audited ? 'Lie, found at reshuffle' : 'Lie, got away with it' };
      if (e.card === 'w') return { k: 'wild', sym: '★', label: 'Wild card' };
      if (e.status === 'honest') return { k: 'honest', sym: '!', label: 'Honest, survived a doubt' };
      return null;
    }

    function frameText(i) {
      const f = S.history[i];
      if (!f) return '';
      if (f.kind === 'start') return 'Start of the game. Use ◀ ▶ or the arrow keys to step through.';
      const e = f.entry != null ? S.log[f.entry] : null;
      if (f.kind === 'take') {
        return `💥 ${COLOR(f.by)} won the all in and took ${COLOR(f.color)}'s ${NAMES[okType(f.piece)].toLowerCase()} on ${f.square}.`;
      }
      if (f.kind === 'undo') return `↩ The doubt caught it: ${e.san} is undone and ${COLOR(e.color)} loses the turn.`;
      const card = e.card ? NAMES[okType(e.card)] : '?';
      const piece = NAMES[okType(e.piece)].toLowerCase();
      const j = judge(e);
      let t = `${COLOR(e.color)} played ${e.san} with a ${card} card`;
      if (e.card === 'w') t += ' (wild, always honest).';
      else if (e.card && e.card !== e.piece) t += ` on a ${piece} move: a lie.`;
      else t += ': honest.';
      const how = {
        caught: ' It was doubted and caught.',
        backed: ' It was doubled and the doubter backed off.',
        folded: ' It went all in and the doubter folded.',
        honest: ' It was doubted and survived.',
        accepted: j && j.k === 'lie' ? (e.audited ? ' Nobody doubted it; it showed up at the reshuffle.' : ' Nobody doubted it.') : '',
      }[e.status] || '';
      const life = e.lost ? ` ${COLOR(e.lost.color)} lost a life${e.lost.card ? ' and gave up a ' + NAMES[okType(e.lost.card)].toLowerCase() + ' card' : ''}.` : '';
      return t + how + (e.allin && e.status !== 'folded' ? ' (all in)' : e.doubled ? ' (doubled)' : '') + life;
    }

    // Arrow and badge layer on the board.
    function drawAnnot(f) {
      let svg = $('annot');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = 'annot';
        svg.setAttribute('viewBox', '0 0 8 8');
        $('boardwrap').append(svg);
      }
      svg.innerHTML = '';
      document.querySelectorAll('.rvbadge').forEach((b) => b.remove());
      if (!f) return;
      const e = f.entry != null ? S.log[f.entry] : null;
      const j = f.kind === 'move' ? judge(e) : null;
      const col = f.kind === 'undo' || (j && j.k === 'caught') ? '#e0453a' : j && j.k === 'lie' ? '#a55cf0' : '#ffaa00';
      const arrow = (a, b, dashed) => {
        svg.innerHTML += arrowSVG(a, b, col, { width: 0.2, opacity: 0.85, dashed, tail: 0 });
      };
      const badge = (sq, sym, k, title) => {
        const { c, r } = sqXY(sq);
        const b = document.createElement('div');
        b.className = 'rvbadge ' + k;
        b.textContent = sym;
        b.title = title;
        b.style.left = (c + 1) * 12.5 + '%';
        b.style.top = r * 12.5 + '%';
        $('boardwrap').append(b);
      };
      if (f.kind === 'move') {
        arrow(f.from, f.to);
        if (j) badge(f.to, j.sym, j.k, j.label);
      } else if (f.kind === 'undo') {
        arrow(f.to, f.from, true);
        badge(f.from, '↩', 'caught', 'Move undone');
      } else if (f.kind === 'take') {
        badge(f.square, '💥', 'caught', 'Piece taken after an all in');
      }
    }

    function showFrame(i, animate) {
      // Clear any burst left from the step before, so fast clicking stays clean.
      boardEl.querySelectorAll('.boomlayer').forEach((l) => l.remove());
      const f = S.history[i];
      const prev = S.history[i - 1];
      pos = parseFen(f.fen);
      rvMove = f.kind === 'move' || f.kind === 'undo' ? { from: f.from, to: f.to } : f.kind === 'take' ? { from: f.square, to: f.square } : null;
      let anims = [];
      if (animate && f.kind === 'move') anims = withCastle(f.from, f.to);
      if (animate && f.kind === 'undo') anims = withCastle(f.to, f.from);
      placePieces(anims, null);
      paintSquares();
      drawAnnot(f);
      renderRvHands(f);
      if (animate && f.kind === 'take' && prev) explodePiece(f.square, f.piece, f.color, true);
    }

    // The hands both players held at this point of the game: the opponent's
    // above the board, yours below. On a move, the mover's hand is shown as
    // it was when they chose, with the card they played lifted.
    function renderRvHands(f) {
      const topC = me === 'b' ? 'w' : 'b';
      let bottom = $('rvBottom');
      if (!bottom) {
        bottom = document.createElement('div');
        bottom.className = 'rvhand';
        bottom.id = 'rvBottom';
      }
      document.querySelector('.handrow').after(bottom);
      const e = f && f.entry != null ? S.log[f.entry] : null;
      for (const [el, c] of [[$('rvTop'), topC], [bottom, other(topC)]]) {
        el.innerHTML = '';
        el.hidden = !(f && f.hands);
        if (el.hidden) continue;
        const mover = f.kind === 'move' && e && e.color === c;
        const live = f.kind === 'live';
        const lab = document.createElement('div');
        lab.className = 'rvlab';
        lab.textContent = (c === me ? 'Your hand' : COLOR(c) + "'s hand") + (mover ? ' (choosing this move)' : '');
        if (live && S.turn === c && !S.result) lab.textContent += ' · to move';
        const row = document.createElement('div');
        row.className = 'rvcards';
        (f.hands[c] || []).forEach((t, i) => {
          const card = document.createElement('div');
          card.className = 'rvc';
          card.innerHTML = faceHTML(t, c);
          if (mover && i === f.played) {
            const lie = t !== 'w' && t !== e.piece;
            card.classList.add('played', lie ? 'lie' : 'true');
            card.title = lie ? 'Played this card: a lie' : 'Played this card: honest';
          }
          row.append(card);
        });
        // Live spectating: the card on the table sits at the end of its
        // owner's row, lifted, marked honest or a lie.
        if (live && f.table && f.table.by === c) {
          const t = f.table;
          const card = document.createElement('div');
          const lie = t.card !== 'w' && t.card !== t.piece;
          card.className = 'rvc played ontable ' + (lie ? 'lie' : 'true');
          card.title = 'On the table: ' + (lie ? 'a lie' : 'honest');
          card.innerHTML = faceHTML(t.card, c);
          row.append(card);
        }
        el.append(lab, row);
      }
    }

    function showPeek(i, animate) {
      const f = S.trail[i];
      const prev = S.trail[i + 1];
      boardEl.querySelectorAll('.boomlayer').forEach((l) => l.remove());
      pos = parseFen(f.fen);
      rvMove = f.kind === 'move' || f.kind === 'undo' ? { from: f.from, to: f.to } : f.kind === 'take' ? { from: f.square, to: f.square } : null;
      let anims = [];
      if (animate === 'fwd' && f.kind === 'move') anims = withCastle(f.from, f.to);
      if (animate === 'back' && prev && prev.kind === 'move') anims = withCastle(prev.to, prev.from);
      placePieces(anims, null);
      paintSquares();
      drawAnnot(f.kind === 'start' ? null : f);
      let bar = $('peekbar');
      if (!bar) {
        bar = document.createElement('button');
        bar.id = 'peekbar';
        bar.type = 'button';
        bar.addEventListener('click', goLive);
        $('boardwrap').append(bar);
      }
      bar.hidden = false;
      const last = S.trail.length - 1;
      bar.innerHTML = `<b>${i === 0 ? 'Start position' : 'Move ' + i + ' of ' + last}</b> · ${ico('undo-2')} Back to now <kbd>→</kbd>`;
    }

    function goPeek(i) {
      if (!S || !S.trail || S.result) return;
      const last = S.trail.length - 1;
      i = Math.max(0, Math.min(last, i));
      const cur = peek == null ? last : peek;
      if (i === cur) return;
      if (i >= last) return goLive();
      select(null);
      peek = i;
      showPeek(i, i === cur + 1 ? 'fwd' : i === cur - 1 ? 'back' : false);
      if (i === cur + 1 && S.trail[i].kind === 'move') sfx.move();
      renderMoves();
    }

    function goLive() {
      if (peek == null) return;
      peek = null;
      const bar = $('peekbar');
      if (bar) bar.hidden = true;
      if (lastMsg) apply(lastMsg);
    }

    function goFrame(i) {
      if (!S || !S.history || i == null) return;
      i = Math.max(0, Math.min(S.history.length - 1, i));
      const step = rv != null && i === rv + 1;
      rv = i;
      document.body.classList.add('reviewing');
      showFrame(i, step);
      if (step && S.history[i].kind === 'move') sfx.move();
      renderMoves();
      renderReview();
    }

    function renderReview() {
      const box = $('review');
      const on = !!(S.result && S.history);
      box.hidden = !on;
      if (!on) return;
      const i = rv == null ? S.history.length - 1 : rv;
      $('rvText').textContent = frameText(i);
      $('rvPos').textContent = `${i} / ${S.history.length - 1}`;
      const e = S.log;
      const lies = e.filter((x) => x.card && x.card !== 'w' && x.card !== x.piece);
      const sum = ['w', 'b'].map((c) => {
        const mine = lies.filter((x) => x.color === c);
        const caught = mine.filter((x) => x.status === 'caught').length;
        return `${COLOR(c)}: ${mine.length} lie${mine.length === 1 ? '' : 's'}, ${caught} caught`;
      });
      $('rvSum').textContent = sum.join(' · ');
      const playing = me === 'w' || me === 'b';
      const rb = $('rvRematch');
      rb.hidden = !playing;
      rb.disabled = rematch.includes(me);
      rb.textContent = rematch.includes(me) ? 'Rematch asked' : rematch.some((c) => c !== me) ? 'Accept rematch' : 'Rematch';
      box.querySelector('[data-rv="first"]').disabled = box.querySelector('[data-rv="prev"]').disabled = i <= 0;
      box.querySelector('[data-rv="last"]').disabled = box.querySelector('[data-rv="next"]').disabled = i >= S.history.length - 1;
    }
    $('rvRematch').addEventListener('click', () => send({ t: 'rematch' }));
    $('review').addEventListener('click', (e) => {
      const b = e.target.closest('[data-rv]');
      if (!b || !S.history) return;
      const cur = rv == null ? S.history.length - 1 : rv;
      const to = { first: 0, prev: cur - 1, next: cur + 1, last: S.history.length - 1 }[b.dataset.rv];
      goFrame(to);
    });

    function renderStatus() {
      const st = $('status');
      const P = S.pending;
      const stage = P ? P.stage : null;
      const playing = me === 'w' || me === 'b';
      const both = players.w && players.b;
      let main = '';
      let sub = '';
      let warn = '';
      if (S.result) {
        main = S.result.winner ? (S.result.winner === 'w' ? 'White' : 'Black') + ' wins' : 'Draw';
        sub = S.result.reason;
      } else if (!playing) {
        main = 'Watching. ' + (S.turn === 'w' ? 'White' : 'Black') + ' to move.';
        if (S.openSpec) sub = 'All cards are shown to spectators: purple arrows and 🤥 mark lies.';
      } else if (!both) {
        main = 'Waiting for your friend to join.';
        sub = 'Send them the link.';
      } else if (S.losing) {
        const mine = S.losing.by === me;
        const lv = S.lives ? S.lives[S.losing.by] : 0;
        main = mine ? 'You lose a life.' : 'They lose a life.';
        if (mine) {
          sub = `Click a card in your hand to give it up. It goes face-up and your hand shrinks to ${lv - 1} for good.`;
          if (lv <= 1) warn = 'This is your last life: giving it up loses the game.';
        } else sub = 'They are picking a card to give up. It will be shown face-up.';
      } else if (stage === 'challenged') {
        if (P.by === me) {
          main = 'They doubt your card!';
          sub = 'Flip it now. Or Double: they call (loser pays double cards) or back off (−1 card). Or All in: they call (loser gives up a piece, winner picks) or fold (−2 cards). No clock while you decide.';
        } else {
          main = 'You doubted their card.';
          sub = 'Waiting: will they flip it, double or go all in?';
        }
      } else if (S.picking) {
        const mine = S.picking.by === me;
        main = mine ? 'You won the all in!' : 'You lost the all in.';
        sub = mine ? 'Click one of their glowing pieces to take it off the board. Not the king.' : 'They are picking one of your pieces to take.';
      } else if (stage === 'allin') {
        if (P.by === me) {
          main = 'You went all in!';
          sub = 'Waiting: will they call or fold?';
        } else {
          main = 'They went ALL IN!';
          sub = 'Call: the card flips and the loser gives up a piece of the winner’s choice (a lie is also undone). Fold: you lose 2 cards and the move stands.';
        }
      } else if (stage === 'doubled') {
        if (P.by === me) {
          main = 'You doubled.';
          sub = 'Waiting: will they call or back off?';
        } else {
          main = 'They doubled!';
          sub = 'Call: the card flips and the loser pays double (a liar loses 4 cards, you lose 2 if it was honest). Back off: you lose 1 card and the move stands.';
        }
      } else if (S.turn === me) {
        if (P && P.by !== me) {
          main = S.legal.length ? 'They played a card face-down.' : 'They played a card. You have no moves.';
          sub = S.legal.length ? 'Doubt it, or just play your move.' : 'Doubt it, or accept and the game ends.';
        } else {
          main = 'Your move.';
          sub = 'Pick a card, then move a piece.' + (S.clock && !S.clock.running && !S.log.length ? ' Clocks start after this move.' : '');
        }
        const card = S.hand.find((c) => c.id === selCard);
        if (card && selSq && pos[selSq]) {
          const what = NAMES[pos[selSq].type].toLowerCase();
          if (card.type === 'w') sub = `Wild card on a ${what}: always honest.`;
          else if (card.type !== pos[selSq].type) {
            warn = S.check
              ? `Bluff out of check: ${NAMES[okType(card.type)]} card on a ${what}. If caught, you lose the game.`
              : S.lives
                ? `Bluff: ${NAMES[okType(card.type)]} card on a ${what}. If caught, the move is undone and you lose a life.`
                : `Bluff: ${NAMES[okType(card.type)]} card on a ${what}. If caught, the move is undone and you lose 2 cards (4 if doubled).`;
          } else sub = `Honest: ${NAMES[okType(card.type)]} card.`;
        }
      } else {
        main = P && P.by === me ? 'Your card is on the table.' : "Opponent's move.";
        sub = P && P.by === me ? 'Waiting to see if they doubt it.' : '';
      }
      st.textContent = main;
      if (sub) {
        const s = document.createElement('small');
        s.textContent = sub;
        st.append(s);
      }
      if (warn) {
        const s = document.createElement('small');
        s.className = 'warn';
        s.textContent = warn;
        st.append(s);
      }
      // The two buttons depend on where the doubt stands and whose call it is.
      let btns = null;
      if (playing && both && !S.result && P) {
        // No Accept button: just play your move. It only appears when you have no move to play.
        const left = S.doubts ? S.doubts[me] : 3;
        const doubtBtn = S.lives ? ['doubt', 'Doubt it', 'red'] : left > 0 ? ['doubt', `Doubt it · ${left} left`, 'red'] : ['doubt', 'No doubts left', 'red', true];
        if (stage === 'open' && P.by !== me) btns = S.legal.length ? [doubtBtn] : [doubtBtn, ['accept', 'Accept', '']];
        const wait = S.allInWait ? S.allInWait[me] : 0;
        const allinBtn = wait > 0 ? ['allin', `All in · ${wait} move${wait > 1 ? 's' : ''}`, 'red', true] : ['allin', 'All in', 'red'];
        if (stage === 'challenged' && P.by === me) btns = [allinBtn, ['double', 'Double ×2', 'gold'], ['reveal', 'Flip it', 'grey']];
        if (stage === 'allin' && P.by !== me) btns = [['call', 'Call', 'red'], ['fold', 'Fold (−2)', 'grey']];
        if (stage === 'doubled' && P.by !== me) btns = [['call', 'Call', 'red'], ['backoff', 'Back off (−1)', 'grey']];
      }
      const giving = !!(playing && both && !S.result && S.losing && S.losing.by === me && !peek);
      handEl.classList.toggle('giveup', giving);
      let note = $('giveupNote');
      if (!note) {
        note = document.createElement('div');
        note.id = 'giveupNote';
        note.className = 'giveupnote';
        handEl.append(note);
      }
      note.hidden = !giving;
      if (giving) {
        const last = S.lives && S.lives[me] <= 1;
        note.innerHTML = 'Give up a card' + (last ? '<small>Last life: this ends the game</small>' : '<small>Click the one to lose</small>');
      }
      const decide = $('decide');
      const key = btns ? btns.map((b) => b.join('|')).join() : '';
      if (decide.dataset.key !== key) {
        decide.dataset.key = key;
        decide.innerHTML = btns ? btns.map(([t, label, cls, off]) => `<button class="btn ${cls}" data-t="${t}" type="button"${off ? ' disabled' : ''}>${label}</button>`).join('') : '';
      }
      decide.hidden = !btns;
      $('drawAsk').hidden = !(playing && !S.result && S.drawOffer && S.drawOffer !== me);
      $('drawBtn').disabled = !playing || !both || !!S.result || S.drawOffer === me;
      $('resignBtn').disabled = !playing || !both || !!S.result;
      $('invite').hidden = !(playing && !both);
    }

    function renderResult() {
      const box = $('result');
      if (!S.result || resultHidden) {
        box.hidden = true;
        return;
      }
      const w = S.result.winner;
      const playing = me === 'w' || me === 'b';
      const title = !w ? 'Draw' : playing ? (w === me ? 'You won!' : 'You lost') : (w === 'w' ? 'White' : 'Black') + ' wins';
      const asked = rematch.includes(me);
      const theyAsked = rematch.some((c) => c !== me);
      box.innerHTML = `<h2></h2><p></p><div class="btns">${playing ? `<button class="btn" id="rematchBtn" type="button" ${asked ? 'disabled' : ''}>${asked ? 'Rematch asked' : theyAsked ? 'Accept rematch' : 'Rematch'}</button>` : ''}<button class="btn grey" id="viewBtn" type="button">Review game</button><a class="btn grey" href="/" style="text-decoration:none;display:inline-grid;place-items:center">New game</a></div>`;
      box.querySelector('h2').textContent = title;
      box.querySelector('p').textContent = S.result.reason + (playing ? '. Colors swap on a rematch.' : '');
      box.hidden = false;
      $('rematchBtn')?.addEventListener('click', () => send({ t: 'rematch' }));
      $('viewBtn').addEventListener('click', () => {
        resultHidden = true;
        box.hidden = true;
        goFrame(S.history ? 1 : null);
      });
    }

    function stamp(text, good) {
      const s = $('stamp');
      s.hidden = false;
      s.textContent = text;
      s.className = 'stamp ' + (good === null ? 'gold' : good ? 'good' : 'bad');
      restart(s, 'stamp');
      clearTimeout(stamp.t);
      stamp.t = setTimeout(() => (s.hidden = true), 1700);
    }

    // ----- apply a new state from the server -----
    function apply(m) {
      lastMsg = m;
      const prevPos = pos;
      const prevResult = S && S.result;
      S = m.state;
      players = m.players || {};
      rematch = m.rematch || [];
      if (orient !== flipped()) buildBoard();
      pos = parseFen(S.fen);
      const firstLoad = lastSeq === 0 && !handEls.size;
      const ev = !firstLoad && S.event && S.event.seq > lastSeq ? S.event : null;
      lastSeq = S.seq;
      if (S.seq === 0 || (S.event == null && lastSeq === 0)) resultHidden = false;
      if (!S.result) resultHidden = false;

      if (selSq && (!myTurn() || !pos[selSq] || pos[selSq].color !== me)) selSq = null;
      if (selCard != null && !S.hand.some((c) => c.id === selCard)) selCard = null;

      let anims = [];
      let fadeSq = null;
      if (ev && ev.type === 'play' && ev.move) {
        if (skipAnim !== ev.move.from + ev.move.to) anims = withCastle(ev.move.from, ev.move.to);
        if (prevPos[ev.move.to]) sfx.capture();
        else sfx.move();
      }
      if (ev && ev.type === 'doubt' && !ev.honest && ev.move && pos[ev.move.from]) {
        anims = withCastle(ev.move.to, ev.move.from);
        if (pos[ev.move.to]) fadeSq = ev.move.to;
      }
      skipAnim = null;
      if (!S.result || !S.history) rv = null;
      else if (rv == null && !prevResult && ev) rv = S.history.length - 1;
      // All cards spectators get both hands as big rows, like the review.
      const bigHands = rv == null && S.openSpec && S.hands && me !== 'w' && me !== 'b';
      document.body.classList.toggle('reviewing', rv != null || bigHands);
      document.body.classList.toggle('watching', bigHands);
      if (ev || S.result || !S.trail || (peek != null && peek >= S.trail.length - 1)) peek = null;
      if (rv != null) showFrame(rv, false);
      else if (peek != null) showPeek(peek, false);
      else {
        const P = S.pending;
        renderRvHands(bigHands ? {
          kind: 'live',
          hands: { w: S.hands.w.map((c) => okType(c.type)), b: S.hands.b.map((c) => okType(c.type)) },
          table: P && P.card ? { by: P.by, card: okType(P.card), piece: P.move.piece } : null,
        } : null);
        placePieces(anims, fadeSq);
        paintSquares();
        const watching = S.openSpec && me !== 'w' && me !== 'b';
        const li = S.log.length - 1;
        const last = S.log[li];
        drawAnnot(watching && S.lastMove && last && !S.picking ? { kind: 'move', from: S.lastMove.from, to: S.lastMove.to, entry: li } : null);
      }
      renderHand(ev, firstLoad);

      const top = me === 'b' ? 'w' : 'b';
      if (ev && ev.type === 'play' && ev.by === me) slotEl.innerHTML = '';
      if (ev && ev.type === 'play' && ev.by !== me) {
        const r = $(ev.by === top ? 'oppPlate' : 'mePlate').getBoundingClientRect();
        const to = slotEl.getBoundingClientRect();
        slotEl.innerHTML = '';
        flyCard({ left: r.right - 30, top: r.top, width: to.width * 0.35, height: to.height * 0.35 }, to, '<div class="cardback"></div>', () => renderSlot());
      } else if (!(ev && ev.type === 'play' && ev.by === me)) {
        renderSlot(ev || undefined);
      }

      plate($('oppPlate'), top);
      plate($('mePlate'), other(top));
      clockAt = performance.now();
      paintClocks();
      $('tcinfo').textContent = (S.clock ? tcLabel(S.clock.base, S.clock.inc) : 'No clock') + (S.lives ? ' · Lives mode' : '') + (S.hard ? ' · Hard mode' : '') + (S.openSpec ? ' · Spectators see all cards' : '');
      $('invite').querySelector('p').textContent = (S.clock ? tcLabel(S.clock.base, S.clock.inc) : 'No clock') + '. The game starts when they open it.';
      renderMoves();
      renderReview();
      renderLedger();
      renderStatus();
      renderResult();

      if (ev && ev.type === 'doubt') {
        const x2 = ev.allin ? ' ALL IN' : ev.doubled ? ' ×2' : '';
        const liarLoses = ev.doubled ? 4 : 2;
        const doubterLoses = ev.doubled ? '2 cards' : 'a card';
        setTimeout(() => {
          if (ev.honest) {
            sfx.honest();
            stamp('HONEST' + x2, true);
          } else {
            sfx.bluff();
            stamp('BLUFF!' + x2, false);
            restart($('boardwrap'), 'shake');
          }
        }, 450);
        if (ev.lives) {
          const iLose = ev.loser === me;
          if (!S.result) toast(iLose ? (ev.honest ? 'Their card was honest. Give up a card.' : 'Caught! Your move is undone. Give up a card.') : (ev.honest ? 'You were honest. They give up a card.' : 'Caught them! Move undone, they give up a card.'));
        } else if (ev.allin) {
          const iWon = ev.honest ? ev.by !== me : ev.by === me;
          if (!S.result) toast(iWon ? 'You won the all in! Pick a piece to take.' : 'You lost the all in. They pick one of your pieces.');
        } else if (ev.by === me) toast(ev.honest ? `Their card was honest. You lose ${doubterLoses}.` : `Caught them! Move undone, they lose ${liarLoses} cards.`);
        else toast(ev.honest ? `You were honest. They lose ${doubterLoses}.` : `Caught! Your move is undone and you lose ${liarLoses} cards.`);
      }
      if (ev && ev.type === 'giveup') {
        sfx.capture();
        const who = ev.by === me ? 'You' : ev.by === 'w' ? 'White' : 'Black';
        if (ev.card) toast(`${who} gave up a ${NAMES[okType(ev.card)]} card. ${ev.lives} li${ev.lives === 1 ? 'fe' : 'ves'} left.`);
      }
      if (ev && ev.type === 'challenge') {
        sfx.select();
        stamp('DOUBT?', null);
        if (ev.by !== me) toast('They doubt your card. Flip, double, or all in?');
      }
      if (ev && ev.type === 'allin') {
        sfx.bluff();
        stamp('ALL IN', null);
        restart($('boardwrap'), 'shake');
        if (ev.by !== me) toast('They went all in! Call, or fold?');
      }
      if (ev && ev.type === 'fold') {
        toast(ev.by === me ? 'You folded and lose 2 cards. The move stands.' : 'They folded and lose 2 cards. Your secret is safe.');
      }
      if (ev && ev.type === 'take') {
        explodePiece(ev.square, ev.piece, ev.from);
        const nm = NAMES[okType(ev.piece)].toLowerCase();
        toast(ev.by === me ? `You took their ${nm}.` : `They took your ${nm}.`);
      }
      if (ev && ev.type === 'double') {
        sfx.deal(0);
        sfx.deal(2);
        stamp('DOUBLE ×2', null);
        restart(slotEl, 'wiggle');
        if (ev.by !== me) toast('They doubled! Call, or back off?');
      }
      if (ev && ev.type === 'backoff') {
        toast(ev.by === me ? 'You backed off and lose a card. The move stands.' : 'They backed off and lose a card. Your secret is safe.');
      }
      if (ev && ev.type === 'play' && ev.reshuffled) {
        const a = ev.reshuffled;
        const mine = a.color === me;
        const whose = mine ? 'Your' : a.color === 'w' ? "White's" : "Black's";
        // A quiet riffle of the deck pile, no stamp or shake.
        setTimeout(() => {
          if (mine) restart($('deck'), 'riffle');
          [0, 1, 2, 3].forEach((i) => sfx.deal(i));
        }, 500);
        toast(`Deck refreshed! ${whose} used cards are shuffled back in. The claim count starts over.`);
      }
      if (ev && ev.type === 'drawOffer' && ev.by !== me) toast('Your opponent offers a draw.');
      if (ev && ev.type === 'drawDeclined') toast('Draw declined.');
      if (S.result && !prevResult && ev) {
        if (S.result.winner === me) sfx.win();
        else sfx.err();
      }
    }

    // ----- buttons -----
    $('decide').addEventListener('click', (e) => {
      const t = e.target.closest('button')?.dataset.t;
      if (t === 'giveup') {
        if (selCard == null) return toast('Pick the card to give up first.');
        sfx.select();
        send({ t, cardId: selCard });
        selCard = null;
      } else if (t) {
        sfx.select();
        send({ t });
      }
    });
    $('drawBtn').addEventListener('click', () => {
      send({ t: 'draw' });
      toast('Draw offered.');
    });
    $('drawYes').addEventListener('click', () => send({ t: 'drawAnswer', yes: true }));
    $('drawNo').addEventListener('click', () => send({ t: 'drawAnswer', yes: false }));
    let resignArmed = false;
    $('resignBtn').addEventListener('click', () => {
      if (!resignArmed) {
        resignArmed = true;
        $('resignBtn').textContent = 'Sure?';
        setTimeout(() => {
          resignArmed = false;
          $('resignBtn').textContent = 'Resign';
        }, 3000);
        return;
      }
      send({ t: 'resign' });
    });
    async function copyLink() {
      try {
        await navigator.clipboard.writeText(location.href);
        toast('Link copied.');
      } catch {
        $('inviteLink').select();
        toast('Select the link and copy it.');
      }
    }
    $('copyLink').addEventListener('click', copyLink);
    $('shareBtn').addEventListener('click', copyLink);
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && selSq) select(null);
      if (S && !S.result && S.trail && /^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key) && !e.target.closest('input')) {
        e.preventDefault();
        const last = S.trail.length - 1;
        const cur = peek == null ? last : peek;
        goPeek({ ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: 0, End: last }[e.key]);
        return;
      }
      if (S && S.result && S.history && /^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key) && !e.target.closest('input')) {
        e.preventDefault();
        const cur = rv == null ? S.history.length - 1 : rv;
        goFrame({ ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: 0, End: S.history.length - 1 }[e.key]);
      }
    });
  }
}
