'use strict';
/* =========================================================
   LUCKY SEVEN · 반칸 슬롯
   - 3릴, 창 2칸, 릴마다 정칸/반칸 정지
   - 판정 라인: 상(top) 중(mid) 하(bot) 대각↘(d1) 대각↗(d2)
   - 밸런스: HALF_P (반칸 정지 확률) = 0.63 → 콤보 포함 RTP ≈ 95%
   ========================================================= */

const SYMBOL_WEIGHTS = { coin: 4, spade: 5, r7: 1, b7: 3, heart: 7 }; // 릴당 20개 풀
const POOL = Object.entries(SYMBOL_WEIGHTS).flatMap(([s, w]) => Array(w).fill(s));
const HALF_P = 0.63;
const BETS = [10000, 50000, 100000];
const START_BALANCE = 1000000;
const COMBO_STEP = 7;

const LINES = {
  top: { name: '상',     pos: ['t', 't', 't'] },
  mid: { name: '중',     pos: ['m', 'm', 'm'] },
  bot: { name: '하',     pos: ['b', 'b', 'b'] },
  d1:  { name: '대각↘', pos: ['t', 'm', 'b'] },
  d2:  { name: '대각↗', pos: ['b', 'm', 't'] },
};
const SYM_NAME = { coin: '동전', spade: '스페이드', r7: '빨강7', b7: '검정7', heart: '하트' };

/* ---------- 판정 ---------- */
function evalLine(c) {
  // c: 심볼 3개 배열 (null 없음). 가장 높은 배수 하나 반환
  const n = s => c.filter(x => x === s).length;
  const cand = [];
  if (n('r7') === 3) cand.push([100, '빨강7 3개']);
  if (n('b7') === 3) cand.push([50, '검정7 3개']);
  if (c.every(x => x === 'r7' || x === 'b7')) cand.push([30, '7 3개']);
  if (n('coin') === 3) cand.push([20, '동전 3개']);
  if (n('spade') === 1) cand.push([10, '스페이드 1개']);
  if (n('heart') === 3) cand.push([7, '하트 3개']);
  else if (n('heart') === 2) cand.push([5, '하트 2개']);
  const sevens = n('r7') + n('b7');
  if (sevens === 1 || sevens === 2) cand.push([1, `7 ${sevens}개`]);
  if (!cand.length) return { mult: 0, label: '' };
  cand.sort((a, b) => b[0] - a[0]);
  return { mult: cand[0][0], label: cand[0][1] };
}

function rand(arr) { return arr[(Math.random() * arr.length) | 0]; }
function rollSym() { return rand(POOL); }

function rollResult() {
  // 릴별: half 여부, 판정 칸(t/m/b), 화면에 그릴 4칸 세그먼트
  return [0, 1, 2].map(() => {
    const half = Math.random() < HALF_P;
    if (half) {
      const seg = [rollSym(), rollSym(), rollSym(), rollSym()]; // [위패딩, 반쪽위, 중, 반쪽아래]
      return { half, seg, off: -0.5, pos: { t: null, m: seg[2], b: null }, idx: { m: 2 } };
    } else {
      const seg = [rollSym(), rollSym(), rollSym(), rollSym()]; // [위패딩, 상, 하, 아래패딩]
      return { half, seg, off: -1, pos: { t: seg[1], m: null, b: seg[2] }, idx: { t: 1, b: 2 } };
    }
  });
}

function evaluate(result) {
  const wins = [], live = [];
  for (const [id, L] of Object.entries(LINES)) {
    const syms = L.pos.map((p, r) => result[r].pos[p]);
    if (syms.some(s => s === null)) continue;
    live.push(id);
    const e = evalLine(syms);
    if (e.mult > 0) wins.push({ id, ...e, cells: L.pos.map((p, r) => [r, result[r].idx[p]]) });
  }
  return { wins, live, base: wins.reduce((a, w) => a + w.mult, 0) };
}

/* ---------- 상태 ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('slot7_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('slot7_' + k, JSON.stringify(v)); } catch {} },
};
const state = {
  balance: store.get('balance', START_BALANCE),
  bet: store.get('bet', 10000),
  gauge: 0,
  spinning: false,
  auto: false,
  muted: store.get('muted', false),
  stats: store.get('stats', { spins: 0, bet: 0, win: 0, max: 0, maxMult: 1 }),
};
const level = () => Math.floor(state.gauge / COMBO_STEP);
const totalMult = () => 1 + level();

/* ---------- DOM ---------- */
const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString('ko-KR') + '원';
const short = n => n >= 10000 ? (n / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '만' : n.toLocaleString('ko-KR');
const reels = [0, 1, 2].map(i => {
  const el = $('reel' + i);
  return { el, strip: el.querySelector('.strip'), seg: null, off: -1 };
});

function cellHTML(sym) { return `<div class="cell" data-s="${sym}"><svg viewBox="0 0 100 100"><use href="#sym-${sym}"/></svg></div>`; }
function setK(strip, k) { strip.style.transform = `translateY(calc(var(--cell) * ${k}))`; }

function initReels() {
  reels.forEach(r => {
    r.seg = [rollSym(), rollSym(), rollSym(), rollSym()];
    r.off = -1;
    r.strip.innerHTML = r.seg.map(cellHTML).join('');
    r.strip.style.transition = 'none';
    setK(r.strip, r.off);
  });
}

function buildMarquee() {
  const m = $('marquee'); const W = m.clientWidth, H = m.clientHeight;
  m.innerHTML = '';
  const per = 40, step = (2 * (W + H)) / per;
  for (let i = 0; i < per; i++) {
    let d = i * step, x, y;
    if (d < W) { x = d; y = 0; } else if ((d -= W) < H) { x = W; y = d; }
    else if ((d -= H) < W) { x = W - d; y = H; } else { d -= W; x = 0; y = H - d; }
    const b = document.createElement('i'); b.style.left = x + 'px'; b.style.top = y + 'px'; m.appendChild(b);
  }
}

function renderUI() {
  $('balance').textContent = fmt(state.balance);
  document.querySelectorAll('.bet-btn').forEach(b => b.classList.toggle('on', +b.dataset.bet === state.bet));
  $('lineBet').textContent = `라인당 ${fmt(state.bet / 5)}`;
  renderCombo();
  const s = state.stats;
  $('stSpins').textContent = s.spins.toLocaleString();
  $('stBet').textContent = short(s.bet);
  $('stWin').textContent = short(s.win);
  $('stRtp').textContent = s.bet ? (s.win / s.bet * 100).toFixed(1) + '%' : '-';
  $('stMax').textContent = short(s.max);
  $('stCombo').textContent = '×' + s.maxMult;
  $('btnSound').textContent = state.muted ? '🔇' : '🔊';
  $('btnAuto').classList.toggle('on', state.auto);
  const rb = $('btnRefill'); const ok = !state.spinning && state.balance < Math.min(...BETS);
  rb.disabled = !ok; rb.classList.toggle('ready', ok);
}
function renderCombo() {
  const lv = level();
  $('comboMult').textContent = '×' + totalMult();
  $('comboText').textContent = `${state.gauge % COMBO_STEP} / ${COMBO_STEP}`;
  $('cgFill').style.width = (state.gauge % COMBO_STEP) / COMBO_STEP * 100 + '%';
  $('comboBadge').classList.toggle('hot', lv >= 2);
}
function save() { store.set('balance', state.balance); store.set('bet', state.bet); store.set('stats', state.stats); }
function setMsg() {}

function clearMarks() {
  document.querySelectorAll('.tag, .paylines polyline').forEach(e => e.classList.remove('live', 'win'));
  reels.forEach(r => r.el.classList.remove('anticip'));
  $('window').classList.remove('dim');
}

/* ---------- 사운드 (WebAudio 합성, 부드러운 톤) ---------- */
const Snd = (() => {
  let ctx, master, verb;
  function ac() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.32;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 0.3;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3;
      master.connect(lp); lp.connect(comp); comp.connect(ctx.destination);
      // 짧은 잔향(피드백 딜레이)으로 둥글게
      verb = ctx.createDelay(); verb.delayTime.value = 0.09;
      const fb = ctx.createGain(); fb.gain.value = 0.25;
      const wet = ctx.createGain(); wet.gain.value = 0.18;
      verb.connect(fb); fb.connect(verb); verb.connect(wet); wet.connect(lp);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, slide = 0, attack = 0.015 } = {}) {
    if (state.muted) return; const c = ac(); const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); g.connect(verb); o.start(t); o.stop(t + dur + 0.05);
  }
  function bell(freq, dur, vol, at) { // 부드러운 벨: 기음 + 약한 배음
    tone(freq, dur, { type: 'sine', vol, at, attack: 0.008 });
    tone(freq * 2, dur * 0.6, { type: 'sine', vol: vol * 0.25, at, attack: 0.008 });
  }
  const notes = n => 440 * Math.pow(2, (n - 69) / 12);
  return {
    unlock: () => ac(),
    click: () => tone(660, 0.08, { vol: 0.08 }),
    lever: () => { tone(180, 0.35, { type: 'triangle', vol: 0.12, slide: 1.8, attack: 0.04 }); },
    tick: () => tone(1050 + Math.random() * 120, 0.03, { vol: 0.025, attack: 0.004 }),
    stop: (i) => { tone(110 - i * 8, 0.22, { vol: 0.32, slide: 0.6, attack: 0.006 }); tone(520 + i * 90, 0.1, { type: 'triangle', vol: 0.06 }); },
    anticip: () => { for (let i = 0; i < 10; i++) bell(notes(60 + i * 2), 0.2, 0.07, i * 0.11); },
    lose: () => tone(280, 0.25, { vol: 0.06, slide: 0.8, attack: 0.03 }),
    win: (big = 0) => {
      const seq = [72, 76, 79, 84, 88, 91];
      seq.slice(0, big ? 6 : 4).forEach((m, i) => bell(notes(m), 0.45, 0.13, i * 0.09));
      for (let i = 0; i < (big ? 10 : 4); i++) bell(1800 + Math.random() * 900, 0.15, 0.025, 0.35 + i * 0.08);
    },
    fanfare: (mega) => {
      const mel = mega ? [67, 72, 76, 79, 76, 79, 84, 84, 88] : [67, 72, 76, 79, 84, 79, 84];
      mel.forEach((m, i) => {
        bell(notes(m), 0.5, 0.12, i * 0.15);
        tone(notes(m - 12), 0.45, { type: 'triangle', vol: 0.06, at: i * 0.15, attack: 0.03 });
        tone(notes(m - 24), 0.5, { vol: 0.1, at: i * 0.15, attack: 0.03 });
      });
      for (let i = 0; i < 24; i++) bell(1600 + Math.random() * 1400, 0.12, 0.02, 0.25 + i * 0.09);
    },
    levelUp: () => {
      tone(320, 0.5, { type: 'triangle', vol: 0.07, slide: 3, attack: 0.05 });
      [84, 88, 91, 96].forEach((m, i) => bell(notes(m), 0.4, 0.1, 0.3 + i * 0.08));
    },
    comboBreak: () => { tone(440, 0.5, { type: 'triangle', vol: 0.08, slide: 0.4, attack: 0.02 }); },
    coin: () => bell(1500 + Math.random() * 600, 0.12, 0.02, 0),
  };
})();

/* ---------- 파티클 ---------- */
const fx = (() => {
  const cv = $('fx'), g = cv.getContext('2d'); let W, H, dpr; const parts = []; let running = false;
  function resize() { dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); }
  resize(); addEventListener('resize', resize);
  function loop() {
    g.clearRect(0, 0, W, H);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.life -= 1 / 60;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(i, 1); continue; }
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.vx *= p.drag; p.vy *= p.drag;
      const a = Math.min(1, p.life / 0.4);
      g.save(); g.globalAlpha = a; g.translate(p.x, p.y); g.rotate(p.rot);
      if (p.kind === 'coin') {
        const sx = Math.abs(Math.cos(p.rot * 2)) * p.r + 1;
        const gr = g.createRadialGradient(-sx * .3, -p.r * .3, 1, 0, 0, p.r);
        gr.addColorStop(0, '#fff7c2'); gr.addColorStop(.5, '#ffcf3f'); gr.addColorStop(1, '#a86b00');
        g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, sx, p.r, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#7a4600'; g.lineWidth = 1; g.stroke();
      } else if (p.kind === 'spark') {
        g.globalCompositeOperation = 'lighter'; g.fillStyle = p.c;
        g.beginPath(); for (let k = 0; k < 4; k++) { const an = k * Math.PI / 2; g.lineTo(Math.cos(an) * p.r, Math.sin(an) * p.r); g.lineTo(Math.cos(an + Math.PI / 4) * p.r * .3, Math.sin(an + Math.PI / 4) * p.r * .3); } g.fill();
      } else if (p.kind === 'ring') {
        g.globalCompositeOperation = 'lighter'; g.strokeStyle = p.c; g.lineWidth = 4 * a;
        p.r += p.vr2; g.beginPath(); g.arc(0, 0, p.r, 0, Math.PI * 2); g.stroke();
      } else if (p.kind === 'conf') {
        g.fillStyle = p.c; g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
      }
      g.restore();
    }
    if (parts.length) requestAnimationFrame(loop); else { running = false; g.clearRect(0, 0, W, H); }
  }
  function kick() { if (!running) { running = true; requestAnimationFrame(loop); } }
  const COLORS = ['#ffcf3f', '#ff3d8b', '#3be8ff', '#b06bff', '#7dffb0', '#fff'];
  return {
    coins(x, y, n, power = 1) {
      for (let i = 0; i < n; i++) parts.push({ kind: 'coin', x, y, vx: (Math.random() - .5) * 14 * power, vy: -Math.random() * 14 * power - 4, g: .45, drag: .995, rot: Math.random() * 6, vr: (Math.random() - .5) * .3, r: 7 + Math.random() * 6, life: 3 + Math.random() });
      kick();
    },
    sparks(x, y, n, spread = 8) {
      for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = Math.random() * spread; parts.push({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: .05, drag: .95, rot: 0, vr: .1, r: 4 + Math.random() * 7, c: rand(COLORS), life: .7 + Math.random() * .6 }); }
      kick();
    },
    ring(x, y, c = '#ffcf3f') { parts.push({ kind: 'ring', x, y, vx: 0, vy: 0, g: 0, drag: 1, rot: 0, vr: 0, r: 10, vr2: 9, c, life: .7 }); kick(); },
    confetti(n) {
      for (let i = 0; i < n; i++) parts.push({ kind: 'conf', x: Math.random() * W, y: -20 - Math.random() * H * .5, vx: (Math.random() - .5) * 3, vy: Math.random() * 3 + 2, g: .06, drag: .99, rot: Math.random() * 6, vr: (Math.random() - .5) * .3, r: 4 + Math.random() * 4, c: rand(COLORS), life: 5 });
      kick();
    },
  };
})();

function centerOf(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
function shake(big) { const m = $('machine'); m.classList.remove('shake', 'shake-big'); void m.offsetWidth; m.classList.add(big ? 'shake-big' : 'shake'); }
function flash() { const f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 스핀 ---------- */
function spinReel(i, res, dur) {
  const r = reels[i];
  const N = 22 + i * 8 + Math.round(dur / 120);
  const fillers = Array.from({ length: N }, rollSym);
  const cells = [...res.seg, ...fillers, ...r.seg];
  r.strip.innerHTML = cells.map(cellHTML).join('');
  r.strip.style.transition = 'none';
  setK(r.strip, -(res.seg.length + N) + r.off);
  void r.strip.offsetHeight;
  r.el.classList.add('spinning');
  r.strip.style.transition = `transform ${dur}ms cubic-bezier(.25,.1,.2,1)`;
  setK(r.strip, res.off);
  r.seg = res.seg; r.off = res.off;
  return new Promise(done => {
    setTimeout(() => r.el.classList.remove('spinning'), dur - 280);
    setTimeout(() => {
      // 잘라내기: 최종 세그먼트만 남겨 DOM 가볍게
      r.strip.style.transition = 'none';
      r.strip.innerHTML = res.seg.map(cellHTML).join('');
      setK(r.strip, res.off);
      r.el.classList.remove('bump'); void r.el.offsetWidth; r.el.classList.add('bump');
      // 판정 안 되는 칸은 흐리게
      const cs = r.strip.children;
      [...cs].forEach((c, k) => { const judged = Object.values(res.idx).includes(k); if (!judged) c.classList.add('dead'); });
      Snd.stop(i);
      done();
    }, dur);
  });
}

function sevenAt(res) { return Object.values(res.pos).some(s => s === 'r7' || s === 'b7'); }

async function spin() {
  if (state.spinning) return;
  Snd.unlock();
  if (state.balance < state.bet) {
    const rb = $('btnRefill'); rb.classList.remove('nudge'); void rb.offsetWidth; rb.classList.add('nudge');
    state.auto = false; renderUI(); Snd.lose(); return;
  }
  state.spinning = true;
  $('btnSpin').disabled = true; document.querySelectorAll('.bet-btn').forEach(b => b.disabled = true);
  clearMarks();
  state.balance -= state.bet; state.stats.spins++; state.stats.bet += state.bet;
  renderUI(); setMsg('돌아가는 중…');
  Snd.lever();

  const result = rollResult();
  // 긴장감: 1·2번 릴 모두 7이 판정칸에 있으면 3번 릴 지연
  const tension = sevenAt(result[0]) && sevenAt(result[1]);
  const durs = [1100, 1500, tension ? 3300 : 1900];
  const tickTimer = setInterval(() => Snd.tick(), 70);
  const ps = result.map((res, i) => spinReel(i, res, durs[i]));
  if (tension) {
    ps[1].then(() => { reels[2].el.classList.add('anticip'); setMsg('두근두근… <b>7</b>이 두 개!', 'good'); Snd.anticip(); });
  }
  await Promise.all(ps);
  clearInterval(tickTimer);
  reels[2].el.classList.remove('anticip');

  await settle(result);
  state.spinning = false;
  $('btnSpin').disabled = false; document.querySelectorAll('.bet-btn').forEach(b => b.disabled = false);
  save(); renderUI();
  if (state.auto) { await sleep(700); if (state.auto) spin(); }
}

async function settle(result) {
  const ev = evaluate(result);
  ev.live.forEach(id => document.querySelectorAll(`[data-line="${id}"]`).forEach(e => e.classList.add('live')));
  const lineBet = state.bet / 5;
  const prevLevel = level();
  const mult = totalMult();

  if (ev.base === 0) {
    const broke = state.gauge > 0;
    $('lastWin').textContent = '0원';
    if (!ev.live.length) setMsg('판정 라인이 하나도 안 맞았어요 (정칸/반칸 엇갈림)', 'bad');
    else setMsg(`라인 ${ev.live.map(id => LINES[id].name).join(', ')} 판정 — 꽝`, 'bad');
    if (broke) {
      const lost = totalMult();
      state.gauge = 0; renderCombo();
      $('comboGauge').classList.remove('break'); void $('comboGauge').offsetWidth; $('comboGauge').classList.add('break');
      Snd.comboBreak();
      if (lost > 1) setMsg(`COMBO BREAK! 총 배수 ×${lost} → ×1`, 'bad');
      const f = $('flash'); f.classList.add('red'); flash(); setTimeout(() => f.classList.remove('red'), 650);
    } else Snd.lose();
    $('window').classList.add('dim');
    return;
  }

  // 당첨
  const payout = lineBet * ev.base * mult;
  state.balance += payout; state.stats.win += payout;
  state.stats.max = Math.max(state.stats.max, payout);

  ev.wins.forEach(w => {
    document.querySelectorAll(`[data-line="${w.id}"]`).forEach(e => { e.classList.remove('live'); e.classList.add('win'); });
    w.cells.forEach(([r, k]) => reels[r].strip.children[k]?.classList.add('hit'));
  });

  const ratio = payout / state.bet; // 총 배팅 대비
  const winEl = $('window'); const [cx, cy] = centerOf(winEl);
  const detail = ev.wins.map(w => `${LINES[w.id].name} ${w.label} ×${w.mult}`).join(' + ');
  setMsg(`${detail}${mult > 1 ? ` → 콤보 ×${mult}` : ''} = <b>+${fmt(payout)}</b>`, 'good');

  const pop = $('winPop'); pop.innerHTML = `×${ev.base * mult}<small>+${short(payout)}</small>`; pop.classList.remove('show'); void pop.offsetWidth; pop.classList.add('show');
  ev.wins.forEach(w => w.cells.forEach(([r]) => { const [x, y] = centerOf(reels[r].el); fx.sparks(x, y, 10, 6); }));
  countUp($('lastWin'), payout, 700);

  if (ratio >= 10) {
    await bigWin(payout, ratio >= 30);
  } else {
    Snd.win(ratio >= 3);
    fx.coins(cx, cy, Math.min(60, 8 + Math.round(ratio * 6)), ratio >= 3 ? 1.2 : .9);
    if (ratio >= 3) { shake(false); flash(); }
    coinRain(Math.min(12, 3 + Math.round(ratio * 2)));
  }

  // 콤보 게이지
  state.gauge += ev.base;
  const newLevel = level();
  state.stats.maxMult = Math.max(state.stats.maxMult, totalMult());
  renderCombo();
  if (newLevel > prevLevel) {
    await sleep(350);
    const b = $('comboBadge'); b.classList.remove('up'); void b.offsetWidth; b.classList.add('up');
    const [bx, by] = centerOf(b); fx.ring(bx, by, '#ffcf3f'); fx.ring(bx, by, '#ff3d8b'); fx.sparks(bx, by, 30, 10);
    Snd.levelUp();
    setMsg(`COMBO UP! 총 배수 <b>×${totalMult()}</b> — 다음 당첨부터 적용`, 'good');
  }
  await sleep(ratio >= 3 ? 700 : 350);
}

function coinRain(n) { let i = 0; const t = setInterval(() => { Snd.coin(); if (++i >= n) clearInterval(t); }, 60); }

function countUp(el, to, ms) {
  const t0 = performance.now();
  (function step(t) { const p = Math.min(1, (t - t0) / ms); el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); })(t0);
  el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
}

async function bigWin(amount, mega) {
  const bw = $('bigwin'), title = $('bwTitle');
  title.textContent = mega ? 'MEGA WIN' : 'BIG WIN';
  title.classList.toggle('mega', mega);
  bw.hidden = false;
  $('machine').classList.add('party');
  shake(true); flash(); Snd.fanfare(mega);
  const [cx, cy] = centerOf($('window'));
  fx.confetti(mega ? 220 : 120);
  for (let k = 0; k < (mega ? 6 : 4); k++) setTimeout(() => { fx.coins(cx, cy, 40, 1.5); fx.ring(cx, cy); coinRain(8); }, k * 350);
  countUp($('bwAmount'), amount, 1600);
  await sleep(mega ? 3200 : 2500);
  bw.hidden = true;
  $('machine').classList.remove('party');
  if (state.auto) { state.auto = false; renderUI(); }
}

/* ---------- 이벤트 ---------- */
$('btnSpin').addEventListener('click', spin);
document.querySelectorAll('.bet-btn').forEach(b => b.addEventListener('click', () => {
  if (state.spinning) return; state.bet = +b.dataset.bet; Snd.unlock(); Snd.click(); save(); renderUI();
}));
$('btnAuto').addEventListener('click', () => { Snd.unlock(); Snd.click(); state.auto = !state.auto; renderUI(); if (state.auto && !state.spinning) spin(); });
const MIN_BET = Math.min(...BETS);
const canRestore = () => !state.spinning && state.balance < MIN_BET; // 0원(최소 배팅 불가) 상태에서만
$('btnRefill').addEventListener('click', () => {
  if (!canRestore()) return;
  Snd.unlock(); Snd.click();
  state.balance = START_BALANCE; state.gauge = 0; save(); renderUI();
  const bal = $('balance'); bal.classList.remove('tick'); void bal.offsetWidth; bal.classList.add('tick');
  const [x, y] = centerOf(bal); fx.coins(x, y, 25, .8); fx.ring(x, y, '#3be8ff'); coinRain(6);
});
$('btnSound').addEventListener('click', () => { state.muted = !state.muted; store.set('muted', state.muted); Snd.unlock(); Snd.click(); renderUI(); });
document.addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); spin(); }
});
addEventListener('resize', buildMarquee);

initReels(); renderUI(); buildMarquee();
if (document.fonts) document.fonts.ready.then(buildMarquee);
