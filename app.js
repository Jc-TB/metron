/* ==========================================================
   METRON · Suite de instrumentos de medición
   Regla · Cinta · Calibre · Transportador · Nivel · Inclinómetro
   Brújula · Sonómetro · Foto‑medida · Calculadora · Conversor
   ========================================================== */
'use strict';

/* ---------------- Utilidades ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DEG = 180 / Math.PI;
const isTouch = matchMedia('(pointer:coarse)').matches;

function loadJSON(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* almacenamiento no disponible */ } }

const DEFAULTS = {
  pxPerMm: isTouch ? 160 / 25.4 : 96 / 25.4, // estimación inicial (CSS px por mm)
  calibrated: false, unit: 'metric', theme: 'titanio', haptics: true, sound: true, splOffset: 94, calRef: 'card'
};
let S = Object.assign({}, DEFAULTS, loadJSON('metron.settings', {}));
const saveSettings = () => saveJSON('metron.settings', S);

/* Colores del tema leídos desde CSS */
const C = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  ['bg', 'bg2', 'panel', 'text', 'muted', 'accent', 'accent2', 'tick', 'ok', 'danger', 'warn', 'tape', 'tapeInk', 'metal', 'line']
    .forEach(k => C[k] = cs.getPropertyValue('--' + k).trim());
}
function alpha(hex, a) {
  if (!hex || hex[0] !== '#') return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
const MONO = 'ui-monospace, "Cascadia Mono", "SF Mono", Consolas, monospace';

/* Formatos */
function fracInch(mm) {
  const inch = Math.abs(mm) / 25.4; let w = Math.floor(inch); let n = Math.round((inch - w) * 16);
  if (n === 16) { w++; n = 0; }
  if (!n) return `${w}"`;
  let d = 16; while (n % 2 === 0) { n /= 2; d /= 2; }
  return `${w ? w + ' ' : ''}${n}/${d}"`;
}
function fmtLen(mm, unit = S.unit) {
  if (unit === 'imperial') {
    const inch = mm / 25.4;
    if (Math.abs(inch) >= 36) { const ft = Math.floor(inch / 12); return `${ft}' ${(inch - ft * 12).toFixed(1)}"`; }
    return `${inch.toFixed(2)} in`;
  }
  if (Math.abs(mm) >= 1000) return `${(mm / 1000).toFixed(3)} m`;
  if (Math.abs(mm) >= 100) return `${(mm / 10).toFixed(1)} cm`;
  return `${mm.toFixed(1)} mm`;
}
function fmtArea(mm2) {
  if (S.unit === 'imperial') { const in2 = mm2 / 645.16; return in2 >= 144 ? `${(in2 / 144).toFixed(2)} ft²` : `${in2.toFixed(2)} in²`; }
  return mm2 >= 1e6 ? `${(mm2 / 1e6).toFixed(3)} m²` : `${(mm2 / 100).toFixed(1)} cm²`;
}
const fmtNum = (v, d = 3) => Number.isFinite(v) ? (+v.toFixed(d)).toLocaleString('es-MX', { maximumFractionDigits: d }) : '—';

/* Canvas con alta densidad */
function fitCanvas(cv) {
  const dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}
function renderer(fn) { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(); }); }; }
function watchSize(el, cb) { new ResizeObserver(() => cb()).observe(el); }

/* Eje a lo largo del lado más largo de la pantalla */
function axisFor(w, h) {
  const vert = h >= w;
  return { vert, L: vert ? h : w, X: vert ? w : h, P: (a, c) => vert ? [c, a] : [a, c], along: p => vert ? p.y : p.x, across: p => vert ? p.x : p.y };
}
function line(ctx, p1, p2) { ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke(); }

/* Arrastre con puntero */
function onDrag(el, { down, move, up }) {
  el.addEventListener('pointerdown', e => {
    const r = el.getBoundingClientRect(); const pos = ev => ({ x: ev.clientX - r.left, y: ev.clientY - r.top });
    if (down && down(pos(e), e) === false) return;
    e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { }
    const mv = ev => move && move(pos(ev), ev);
    const u = ev => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', u); el.removeEventListener('pointercancel', u); up && up(pos(ev), ev); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u);
  });
}

/* Retroalimentación */
function vibrate(ms = 8) { if (S.haptics && navigator.vibrate) navigator.vibrate(ms); }
let _actx;
function beep(freq = 880, dur = .07) {
  if (!S.sound) return;
  try {
    _actx = _actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = _actx.createOscillator(), g = _actx.createGain();
    o.frequency.value = freq; o.type = 'sine'; g.gain.value = .06; g.gain.exponentialRampToValueAtTime(.0001, _actx.currentTime + dur);
    o.connect(g).connect(_actx.destination); o.start(); o.stop(_actx.currentTime + dur);
  } catch { }
}
let _toastT;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(_toastT); _toastT = setTimeout(() => t.classList.remove('show'), ms); }

/* ---------------- Historial ---------------- */
let HIST = loadJSON('metron.history', []);
const TOOL_META = {
  ruler: ['Regla', 'i-ruler'], tape: ['Cinta métrica', 'i-tape'], caliper: ['Calibre', 'i-caliper'], protractor: ['Transportador', 'i-protractor'],
  level: ['Nivel', 'i-level'], incline: ['Inclinómetro', 'i-incline'], compass: ['Brújula', 'i-compass'], sound: ['Sonómetro', 'i-sound'],
  photo: ['Foto‑medida', 'i-photo'], calc: ['Calculadora', 'i-calc']
};
function addHistory(tool, value, detail = '') {
  HIST.unshift({ id: Date.now(), tool, value, detail, date: new Date().toISOString() });
  HIST = HIST.slice(0, 300); saveJSON('metron.history', HIST);
  vibrate(15); beep(1046); toast(`Guardado: ${value}`);
}

/* ---------------- Navegación ---------------- */
const tools = {};
let current = 'home';
function go(name, push = true) {
  if (!$('#view-' + name)) name = 'home';
  if (tools[current] && tools[current].leave) tools[current].leave();
  $$('.view').forEach(v => v.hidden = v.id !== 'view-' + name);
  current = name;
  $('#viewTitle').textContent = $('#view-' + name).dataset.title;
  $('#btnBack').hidden = name === 'home';
  if (push) { const h = name === 'home' ? location.pathname : '#' + name; if ((location.hash.slice(1) || 'home') !== name) history.pushState(null, '', h); }
  if (tools[name] && tools[name].enter) tools[name].enter();
}
window.addEventListener('popstate', () => go(location.hash.slice(1) || 'home', false));
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
  const s = e.target.closest('[data-save]'); if (s && tools[s.dataset.save] && tools[s.dataset.save].save) tools[s.dataset.save].save();
});
$('#btnBack').onclick = () => go('home');
$('#brand').onclick = () => go('home');
$('#btnSettings').onclick = () => go('settings');
$('#btnHistory').onclick = () => go('history');

/* =========================================================
   REGLA
   ========================================================= */
tools.ruler = (() => {
  const cv = $('#cvRuler'), ro = $('#rulerReadout');
  const st = { a: 0, b: 50, lock: false, flip: false, snap: false };
  let ax, active = null;
  const toMm = along => (st.flip ? ax.L - along : along) / S.pxPerMm;
  const toPx = mm => st.flip ? ax.L - mm * S.pxPerMm : mm * S.pxPerMm;

  function draw() {
    if (current !== 'ruler') return;
    const { ctx, w, h } = fitCanvas(cv); ax = axisFor(w, h); const P = ax.P, pm = S.pxPerMm;
    ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h);
    // franja medida
    const pa = toPx(st.a), pb = toPx(st.b);
    ctx.fillStyle = alpha(C.accent, .12);
    const r1 = P(Math.min(pa, pb), 0), r2 = P(Math.max(pa, pb), ax.X);
    ctx.fillRect(r1[0], r1[1], r2[0] - r1[0], r2[1] - r1[1]);
    // escala métrica
    ctx.strokeStyle = C.tick; ctx.fillStyle = C.text; ctx.lineWidth = 1;
    ctx.font = `600 13px ${MONO}`;
    ctx.textAlign = ax.vert ? 'left' : 'center'; ctx.textBaseline = ax.vert ? 'middle' : 'top';
    const maxMm = ax.L / pm;
    for (let i = 0; i <= maxMm; i++) {
      const a = toPx(i), len = i % 10 === 0 ? 30 : i % 5 === 0 ? 20 : 11;
      ctx.lineWidth = i % 10 === 0 ? 1.6 : 1;
      line(ctx, P(a, 0), P(a, len));
      if (i % 10 === 0 && i > 0) { const t = P(a, len + 6); ctx.fillText(String(i / 10), t[0], t[1]); }
    }
    ctx.fillStyle = C.muted; ctx.font = `11px ${MONO}`; { const t = P(st.flip ? ax.L - 14 : 14, 44); ctx.fillText('cm', t[0], t[1]); }
    // escala imperial
    ctx.fillStyle = C.text; ctx.font = `600 13px ${MONO}`;
    ctx.textAlign = ax.vert ? 'right' : 'center'; ctx.textBaseline = ax.vert ? 'middle' : 'bottom';
    const max16 = ax.L / pm / 25.4 * 16;
    for (let j = 0; j <= max16; j++) {
      const a = toPx(j * 25.4 / 16), len = j % 16 === 0 ? 30 : j % 8 === 0 ? 22 : j % 4 === 0 ? 16 : j % 2 === 0 ? 11 : 7;
      ctx.lineWidth = j % 16 === 0 ? 1.6 : 1;
      line(ctx, P(a, ax.X), P(a, ax.X - len));
      if (j % 16 === 0 && j > 0) { const t = P(a, ax.X - len - 6); ctx.fillText(String(j / 16), t[0], t[1]); }
    }
    ctx.fillStyle = C.muted; ctx.font = `11px ${MONO}`; { const t = P(st.flip ? ax.L - 14 : 14, ax.X - 44); ctx.fillText('in', t[0], t[1]); }
    // marcadores
    [[st.a, 'A'], [st.b, 'B']].forEach(([mm, lbl]) => {
      const a = toPx(mm);
      ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.setLineDash(lbl === 'A' && st.lock ? [6, 4] : []);
      line(ctx, P(a, 0), P(a, ax.X)); ctx.setLineDash([]);
      const c = P(a, ax.X * .5 + (lbl === 'A' ? -ax.X * .22 : ax.X * .22));
      ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(c[0], c[1], 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.bg; ctx.font = `700 13px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(lbl, c[0], c[1]);
    });
    const d = Math.abs(st.b - st.a);
    const metric = `${(d / 10).toFixed(2)} cm`, imp = `${(d / 25.4).toFixed(3)} in`;
    ro.querySelector('.big').textContent = S.unit === 'metric' ? metric : imp;
    ro.querySelector('.small').textContent = `${d.toFixed(1)} mm · ${S.unit === 'metric' ? imp : metric}\n≈ ${fracInch(d)}`;
  }
  const render = renderer(draw);
  onDrag(cv, {
    down: p => { const mm = toMm(ax.along(p)); active = st.lock ? 'b' : (Math.abs(mm - st.a) < Math.abs(mm - st.b) ? 'a' : 'b'); setPos(mm); },
    move: p => setPos(toMm(ax.along(p))),
    up: () => { active = null; }
  });
  let lastMm = null;
  function setPos(mm) {
    mm = clamp(mm, 0, ax.L / S.pxPerMm);
    if (st.snap) mm = Math.round(mm);
    st[active] = mm;
    const whole = Math.floor(mm); if (whole !== lastMm) { lastMm = whole; if (whole % 10 === 0) vibrate(4); }
    render();
  }
  $('#rulerLock').onclick = e => { st.lock = !st.lock; if (st.lock) st.a = 0; e.currentTarget.classList.toggle('on', st.lock); render(); };
  $('#rulerFlip').onclick = e => { st.flip = !st.flip; e.currentTarget.classList.toggle('on', st.flip); render(); };
  $('#rulerSnap').onclick = e => { st.snap = !st.snap; e.currentTarget.classList.toggle('on', st.snap); render(); };
  watchSize(cv, render);
  return {
    enter: render,
    save: () => { const d = Math.abs(st.b - st.a); addHistory('ruler', fmtLen(d), `${d.toFixed(1)} mm · ${fracInch(d)}`); }
  };
})();

/* =========================================================
   CINTA MÉTRICA (medición acumulativa por tramos)
   ========================================================= */
tools.tape = (() => {
  const cv = $('#cvTape'), ro = $('#tapeReadout');
  const st = { segs: [], m: 40 };
  let ax;
  const acc = () => st.segs.reduce((s, v) => s + v, 0);
  function draw() {
    if (current !== 'tape') return;
    const { ctx, w, h } = fitCanvas(cv); ax = axisFor(w, h); const P = ax.P, pm = S.pxPerMm, A = acc();
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    const c0 = ax.X * .16, c1 = ax.X * .84;
    // cinta
    const g = ctx.createLinearGradient(...P(0, c0), ...P(0, c1));
    g.addColorStop(0, C.tape); g.addColorStop(.5, alpha(C.tape, .92)); g.addColorStop(1, C.tape);
    ctx.fillStyle = g; const t1 = P(0, c0), t2 = P(ax.L, c1); ctx.fillRect(t1[0], t1[1], t2[0] - t1[0], t2[1] - t1[1]);
    // gancho metálico
    ctx.fillStyle = C.metal; const k1 = P(0, c0 - 8), k2 = P(5, c1 + 8); ctx.fillRect(k1[0], k1[1], k2[0] - k1[0], k2[1] - k1[1]);
    // escala métrica (borde c0) con números acumulados
    ctx.strokeStyle = C.tapeInk; ctx.fillStyle = C.tapeInk;
    const maxLocal = ax.L / pm;
    for (let k = Math.ceil(A); k <= A + maxLocal; k++) {
      const a = (k - A) * pm, len = k % 10 === 0 ? 28 : k % 5 === 0 ? 18 : 10;
      ctx.lineWidth = k % 10 === 0 ? 1.8 : 1;
      line(ctx, P(a, c0), P(a, c0 + len));
      if (k % 10 === 0) {
        const cm = k / 10, red = cm % 10 === 0;
        ctx.fillStyle = red ? '#d11b2f' : C.tapeInk; ctx.font = `700 ${red ? 17 : 14}px ${MONO}`;
        ctx.textAlign = ax.vert ? 'left' : 'center'; ctx.textBaseline = ax.vert ? 'middle' : 'top';
        const t = P(a + (ax.vert ? 0 : 0), c0 + len + 4); ctx.fillText(String(cm), t[0], t[1]);
        ctx.fillStyle = C.tapeInk;
      }
    }
    // escala imperial (borde c1)
    const Ain = A / 25.4 * 16;
    for (let j = Math.ceil(Ain); j <= Ain + maxLocal / 25.4 * 16; j++) {
      const a = (j * 25.4 / 16 - A) * pm, len = j % 16 === 0 ? 26 : j % 8 === 0 ? 18 : j % 4 === 0 ? 13 : 8;
      ctx.lineWidth = j % 16 === 0 ? 1.6 : 1; line(ctx, P(a, c1), P(a, c1 - len));
      if (j % 16 === 0) {
        ctx.font = `600 13px ${MONO}`; ctx.textAlign = ax.vert ? 'right' : 'center'; ctx.textBaseline = ax.vert ? 'middle' : 'bottom';
        const t = P(a, c1 - len - 4); ctx.fillText(String(j / 16), t[0], t[1]);
      }
    }
    // marcador
    const am = st.m * pm;
    ctx.strokeStyle = C.danger; ctx.lineWidth = 2.5; line(ctx, P(am, 0), P(am, ax.X));
    const hc = P(am, ax.X - 26); ctx.fillStyle = C.danger; ctx.beginPath(); ctx.arc(hc[0], hc[1], 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 12px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('↔', hc[0], hc[1]);
    // tramos previos
    ctx.fillStyle = C.muted; ctx.font = `12px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    if (st.segs.length) { const t = P(ax.vert ? 8 : 12, ax.vert ? 8 : 8); ctx.fillText(`Tramos: ${st.segs.length}  (${fmtLen(A)})`, t[0], t[1]); }
    const total = A + st.m;
    ro.querySelector('.big').textContent = fmtLen(total);
    ro.querySelector('.small').textContent = `${(total / 10).toFixed(1)} cm · ${(total / 25.4).toFixed(2)} in` + (st.segs.length ? `\n${st.segs.length} tramo(s) + ${fmtLen(st.m)}` : '\nArrastra la línea roja');
  }
  const render = renderer(draw);
  let lastCm = null;
  onDrag(cv, {
    down: p => { st.m = clamp(ax.along(p) / S.pxPerMm, 0, ax.L / S.pxPerMm); render(); },
    move: p => { st.m = clamp(ax.along(p) / S.pxPerMm, 0, ax.L / S.pxPerMm); const cm = Math.floor((acc() + st.m) / 10); if (cm !== lastCm) { lastCm = cm; vibrate(3); } render(); }
  });
  $('#tapeAdd').onclick = () => {
    if (st.m < 1) return toast('Mueve primero el marcador');
    st.segs.push(st.m); st.m = 0; vibrate(20); beep(660);
    toast('Desliza el teléfono: alinea el borde con la marca anterior y vuelve a medir', 3800); render();
  };
  $('#tapeUndo').onclick = () => { if (st.segs.length) { st.m = st.segs.pop(); render(); } };
  $('#tapeReset').onclick = () => { st.segs = []; st.m = 40; render(); };
  watchSize(cv, render);
  return { enter: render, save: () => { const t = acc() + st.m; addHistory('tape', fmtLen(t), `${st.segs.length + 1} tramo(s) · ${(t / 25.4).toFixed(2)} in`); } };
})();

/* =========================================================
   CALIBRE DIGITAL (vernier)
   ========================================================= */
tools.caliper = (() => {
  const cv = $('#cvCaliper');
  const st = { d: 20, zero: 0, hold: false, held: 0, inch: false };
  let ax, o = 70, dragStart = null;
  const bodyMm = 44;
  function value() { return st.hold ? st.held : Math.round((st.d - st.zero) * 20) / 20; }
  function draw() {
    if (current !== 'caliper') return;
    const { ctx, w, h } = fitCanvas(cv); ax = axisFor(w, h); const P = ax.P, pm = S.pxPerMm, X = ax.X;
    ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h);
    const rect = (a0, a1, c0, c1, fill, stroke) => {
      const p1 = P(Math.min(a0, a1), Math.min(c0, c1)), p2 = P(Math.max(a0, a1), Math.max(c0, c1));
      ctx.fillStyle = fill; ctx.fillRect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1]);
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(p1[0] + .5, p1[1] + .5, p2[0] - p1[0] - 1, p2[1] - p1[1] - 1); }
    };
    const metal = C.metal, edge = alpha(C.text, .25);
    const bA = X * .50, bB = X * .64; // viga
    const jA = X * .06; // punta de mordazas
    const sA = o + st.d * pm; // cara de la mordaza móvil
    const jt = 16;
    // zona de medición
    rect(o, sA, jA, bA, alpha(C.accent, .08));
    ctx.setLineDash([4, 5]); ctx.strokeStyle = alpha(C.accent, .5); ctx.lineWidth = 1;
    line(ctx, P(o, jA), P(o, bA)); line(ctx, P(sA, jA), P(sA, bA)); ctx.setLineDash([]);
    // viga con escala principal
    rect(o - jt, ax.L, bA, bB, alpha(metal, .9), edge);
    ctx.strokeStyle = C.bg; ctx.fillStyle = C.bg; ctx.font = `700 11px ${MONO}`;
    ctx.textAlign = ax.vert ? 'right' : 'center'; ctx.textBaseline = ax.vert ? 'middle' : 'bottom';
    for (let i = 0; o + i * pm < ax.L; i++) {
      const a = o + i * pm, len = i % 10 === 0 ? X * .1 : i % 5 === 0 ? X * .065 : X * .04;
      ctx.lineWidth = i % 10 === 0 ? 1.5 : 1; line(ctx, P(a, bB), P(a, bB - len));
      if (i % 10 === 0 && i) { const t = P(a, bB - len - 2); ctx.fillText(String(i / 10), t[0], t[1]); }
    }
    // mordaza fija + cabeza
    rect(o - jt, o, jA, bB, metal, edge);
    rect(0, o - jt, bA - 10, X * .9, alpha(metal, .75), edge);
    // cursor móvil
    rect(sA, sA + jt, jA, bA, metal, edge);
    rect(sA, sA + bodyMm * pm, bB, X * .88, alpha(metal, .95), edge);
    rect(sA, sA + jt, bA, bB, alpha(metal, .55));
    // escala vernier: 10 divisiones en 9 mm (0.1 mm)
    ctx.strokeStyle = C.bg; ctx.fillStyle = C.bg; ctx.font = `700 10px ${MONO}`;
    ctx.textAlign = ax.vert ? 'left' : 'center'; ctx.textBaseline = ax.vert ? 'middle' : 'top';
    for (let k = 0; k <= 10; k++) {
      const a = sA + k * .9 * pm, len = k % 5 === 0 ? X * .07 : X * .045;
      ctx.lineWidth = 1; line(ctx, P(a, bB), P(a, bB + len));
      if (k % 5 === 0) { const t = P(a, bB + len + 2); ctx.fillText(String(k), t[0], t[1]); }
    }
    // tornillo / rueda
    const wc = P(sA + bodyMm * pm * .7, X * .8); ctx.fillStyle = alpha(C.bg, .5); ctx.beginPath(); ctx.arc(wc[0], wc[1], 9, 0, Math.PI * 2); ctx.fill();
    // etiqueta de ayuda
    ctx.fillStyle = C.muted; ctx.font = `12px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hint = P(o + Math.max(30, st.d * pm / 2), jA + (bA - jA) * .5);
    if (st.d * pm > 70) ctx.fillText('Coloca aquí el objeto', hint[0], hint[1]);
    // LCD: abajo‑izquierda en vertical (zona libre), arriba‑derecha en horizontal
    const lcd = $('#caliperLcd');
    Object.assign(lcd.style, ax.vert ? { left: '12px', right: 'auto', top: 'auto', bottom: '12px' } : { left: 'auto', right: '12px', top: 'auto', bottom: '12px' });
    const v = value(), shown = st.inch ? (v / 25.4).toFixed(4) : v.toFixed(2);
    $('#lcdNum').textContent = shown; $('#lcdUnit').textContent = st.inch ? 'in' : 'mm';
    $('#lcdHold').classList.toggle('on', st.hold); $('#lcdInc').classList.toggle('on', st.zero !== 0); $('#lcdUnit').classList.add('on');
  }
  const render = renderer(draw);
  let lastMm = null;
  const setD = d => { st.d = clamp(d, 0, (ax.L - o - bodyMm * S.pxPerMm) / S.pxPerMm); const m = Math.floor(st.d); if (m !== lastMm) { lastMm = m; vibrate(3); } render(); };
  onDrag(cv, {
    down: p => { dragStart = { a: ax.along(p), d: st.d }; },
    move: p => setD(dragStart.d + (ax.along(p) - dragStart.a) / S.pxPerMm),
  });
  $('#calMinus').onclick = () => setD(st.d - .05);
  $('#calPlus').onclick = () => setD(st.d + .05);
  $('#calZero').onclick = () => { st.zero = st.zero ? 0 : st.d; toast(st.zero ? 'Medición incremental (INC) desde aquí' : 'Cero absoluto'); render(); };
  $('#calHold').onclick = e => { st.hold = !st.hold; st.held = Math.round((st.d - st.zero) * 20) / 20; e.currentTarget.classList.toggle('on', st.hold); render(); };
  $('#calUnit').onclick = () => { st.inch = !st.inch; render(); };
  watchSize(cv, render);
  return {
    enter: () => { st.inch = S.unit === 'imperial'; render(); },
    save: () => { const v = value(); addHistory('caliper', st.inch ? `${(v / 25.4).toFixed(4)} in` : `${v.toFixed(2)} mm`, st.zero ? 'Modo incremental' : 'Medición absoluta'); }
  };
})();

/* =========================================================
   TRANSPORTADOR (con cámara AR opcional)
   ========================================================= */
tools.protractor = (() => {
  const cv = $('#cvProt'), ro = $('#protReadout'), video = $('#camVideo');
  const st = { full: false, t1: 0, t2: 60, cam: false, snap: false };
  let geo, stream = null, active = 't2';
  function layout(w, h) {
    if (st.full) { const R = Math.min(w, h) / 2 - 18; return { cx: w / 2, cy: h / 2, R, dir: t => [Math.cos(t / DEG), -Math.sin(t / DEG)], inv: (x, y) => (Math.atan2(-y, x) * DEG + 360) % 360 }; }
    if (h > w) { const R = Math.min(h / 2 - 18, w - 30); return { cx: 10, cy: h / 2, R, dir: t => [Math.sin(t / DEG), Math.cos(t / DEG)], inv: (x, y) => clamp(Math.atan2(x, y) * DEG, 0, 180) }; }
    const R = Math.min(w / 2 - 18, h - 30); return { cx: w / 2, cy: h - 10, R, dir: t => [Math.cos(t / DEG), -Math.sin(t / DEG)], inv: (x, y) => { let a = Math.atan2(-y, x) * DEG; if (a < -90) a += 360; return clamp(a, 0, 180); } };
  }
  const angle = () => st.full ? (st.t2 - st.t1 + 360) % 360 : Math.abs(st.t2 - st.t1);
  function draw() {
    if (current !== 'protractor') return;
    const { ctx, w, h } = fitCanvas(cv); geo = layout(w, h); const { cx, cy, R, dir } = geo;
    ctx.clearRect(0, 0, w, h);
    if (!st.cam) { ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h); }
    const span = st.full ? 360 : 180;
    const pt = (t, r) => { const d = dir(t); return [cx + d[0] * r, cy + d[1] * r]; };
    // cuerpo
    ctx.fillStyle = st.cam ? alpha(C.bg, .25) : alpha(C.accent, .04);
    ctx.beginPath(); ctx.moveTo(cx, cy); for (let t = 0; t <= span; t += 2) ctx.lineTo(...pt(t, R)); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = alpha(C.tick, .6); ctx.lineWidth = 1.2; ctx.beginPath(); for (let t = 0; t <= span; t += 1) { const p = pt(t, R); t ? ctx.lineTo(...p) : ctx.moveTo(...p); } ctx.stroke();
    // marcas
    ctx.font = `600 12px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let t = 0; t < span + (st.full ? 0 : 1); t++) {
      const len = t % 10 === 0 ? 22 : t % 5 === 0 ? 14 : 7;
      ctx.strokeStyle = st.cam ? '#fff' : C.tick; ctx.lineWidth = t % 10 === 0 ? 1.5 : 1;
      line(ctx, pt(t, R), pt(t, R - len));
      if (t % 10 === 0) {
        ctx.fillStyle = st.cam ? '#fff' : C.text; ctx.fillText(String(t), ...pt(t, R - 34));
        if (!st.full && t % 30 === 0) { ctx.fillStyle = C.muted; ctx.fillText(String(180 - t), ...pt(t, R - 52)); }
      }
    }
    // arco entre brazos
    const a = Math.min(st.t1, st.t2), b = st.full ? st.t1 + angle() : Math.max(st.t1, st.t2);
    const from = st.full ? st.t1 : a, to = st.full ? b : b;
    ctx.fillStyle = alpha(C.accent, .22); ctx.beginPath(); ctx.moveTo(cx, cy);
    for (let t = from; t <= to + .01; t += .5) ctx.lineTo(...pt(t, R * .55)); ctx.closePath(); ctx.fill();
    // brazos (se extienden hasta el borde para alinear con objetos)
    [['t1', C.accent2], ['t2', C.accent]].forEach(([k, col]) => {
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; line(ctx, [cx, cy], pt(st[k], 3000));
      const hp = pt(st[k], R * .72); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(hp[0], hp[1], 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.bg; ctx.font = `700 11px ${MONO}`; ctx.fillText(k === 't1' ? '1' : '2', hp[0], hp[1]);
    });
    ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
    const ang = angle();
    ro.style.left = (st.full ? w / 2 : (h > w ? w * .62 : w / 2)) + 'px'; ro.style.top = (st.full ? h * .5 + R * .3 : (h > w ? h * .5 : h * .45)) + 'px';
    ro.querySelector('.big').textContent = `${ang.toFixed(st.snap ? 0 : 1)}°`;
    ro.querySelector('.small').textContent = st.full ? `Reflejo ${(360 - ang).toFixed(1)}° · ${(ang / DEG).toFixed(3)} rad` : `Suplemento ${(180 - ang).toFixed(1)}° · ${(ang / DEG).toFixed(3)} rad`;
  }
  const render = renderer(draw);
  const thetaAt = p => { let t = geo.inv(p.x - geo.cx, p.y - geo.cy); if (st.snap) t = Math.round(t); return t; };
  const angDist = (x, y) => { const d = Math.abs(x - y) % 360; return d > 180 ? 360 - d : d; };
  onDrag(cv, {
    down: p => { const t = thetaAt(p); active = angDist(t, st.t1) < angDist(t, st.t2) ? 't1' : 't2'; st[active] = t; render(); },
    move: p => { const t = thetaAt(p); if (Math.round(t) !== Math.round(st[active]) && Math.round(t) % 5 === 0) vibrate(3); st[active] = t; render(); }
  });
  $('#protMode').onclick = e => { st.full = !st.full; e.currentTarget.textContent = st.full ? '180°' : '360°'; st.t1 = 0; st.t2 = st.full ? 90 : 60; render(); };
  $('#protSnap').onclick = e => { st.snap = !st.snap; e.currentTarget.classList.toggle('on', st.snap); render(); };
  async function camOn() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = stream; video.hidden = false; st.cam = true; $('#protCam').classList.add('on'); render();
    } catch (err) { toast('No se pudo abrir la cámara: ' + (err.message || err)); }
  }
  function camOff() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; video.hidden = true; st.cam = false; $('#protCam').classList.remove('on'); render(); }
  $('#protCam').onclick = () => st.cam ? camOff() : camOn();
  watchSize(cv, render);
  return { enter: render, leave: camOff, save: () => addHistory('protractor', `${angle().toFixed(1)}°`, st.full ? 'Modo 360°' : 'Modo 180°') };
})();

/* =========================================================
   SENSORES DE ORIENTACIÓN (compartidos)
   ========================================================= */
const Sensors = (() => {
  const s = { beta: 0, gamma: 0, alpha: null, heading: null, gx: 0, gy: 9.8, gz: 0, live: false, compassLive: false, listeners: new Set(), started: false };
  const emit = () => s.listeners.forEach(f => f());
  const lp = (o, n, k = .18) => o + (n - o) * k;
  function onOri(e) {
    if (e.beta == null) return;
    s.live = true; s.beta = lp(s.beta, e.beta); s.gamma = lp(s.gamma, e.gamma);
    if (e.webkitCompassHeading != null) { s.heading = e.webkitCompassHeading; s.compassLive = true; }
    else if (e.absolute && e.alpha != null) { s.heading = (360 - e.alpha) % 360; s.compassLive = true; }
    emit();
  }
  function onAbs(e) { if (e.alpha != null) { s.heading = (360 - e.alpha) % 360; s.compassLive = true; emit(); } }
  function onMotion(e) {
    const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
    s.live = true; s.gx = lp(s.gx, g.x); s.gy = lp(s.gy, g.y); s.gz = lp(s.gz, g.z); emit();
  }
  async function start() {
    if (s.started) return true;
    if (s.denied) return false;
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') { s.denied = true; return false; }
        if (DeviceMotionEvent.requestPermission) await DeviceMotionEvent.requestPermission();
      }
    } catch { s.denied = true; return false; }
    window.addEventListener('deviceorientation', onOri);
    window.addEventListener('deviceorientationabsolute', onAbs);
    window.addEventListener('devicemotion', onMotion);
    s.started = true; return true;
  }
  const needsPermission = () => typeof DeviceOrientationEvent !== 'undefined' && !!DeviceOrientationEvent.requestPermission && !s.started && !s.denied;
  return { s, start, needsPermission, on: f => s.listeners.add(f), off: f => s.listeners.delete(f) };
})();

/* Banner de sensor: pide permiso (iOS) o activa modo demostración en escritorio */
function sensorSetup(bannerEl, cv, render, onDemo, liveKey = 'live') {
  let demo = false, timer;
  const showBanner = html => { bannerEl.innerHTML = html; bannerEl.hidden = false; };
  async function enable() {
    const ok = await Sensors.start();
    if (!ok) { demo = true; showBanner('Permiso de sensores denegado (actívalo en el navegador) · <b>Modo demostración</b>: arrastra sobre la pantalla.'); render(); return; }
    bannerEl.hidden = true;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!Sensors.s[liveKey]) { demo = true; showBanner('Sensor no disponible en este dispositivo · <b>Modo demostración</b>: arrastra sobre la pantalla para simular la inclinación.'); render(); } }, 1500);
  }
  onDrag(cv, { down: p => { if (!demo) return false; onDemo(p); }, move: p => onDemo(p) });
  return {
    enter() {
      Sensors.on(render);
      if (Sensors.needsPermission()) {
        showBanner('Metron necesita acceso a los sensores de movimiento.<br><button class="btn primary">Permitir sensores</button>');
        bannerEl.querySelector('button').onclick = enable;
      } else enable();
      render();
    },
    leave() { Sensors.off(render); clearTimeout(timer); },
    get demo() { return demo; }
  };
}

/* =========================================================
   NIVEL DE BURBUJA
   ========================================================= */
tools.level = (() => {
  const cv = $('#cvLevel');
  const cal = loadJSON('metron.levelCal', { b: 0, g: 0 });
  const st = { lock: null, demoB: 0, demoG: 0, wasLevel: false };
  const MAX = 12; // grados a fondo de escala
  function readings() {
    if (st.lock) return st.lock;
    const b = sens.demo ? st.demoB : Sensors.s.beta, g = sens.demo ? st.demoG : Sensors.s.gamma;
    return { x: g - cal.g, y: b - cal.b };
  }
  function draw() {
    if (current !== 'level') return;
    const { ctx, w, h } = fitCanvas(cv); ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h);
    const { x, y } = readings(); const tot = Math.hypot(x, y); const isLevel = tot < .5;
    if (isLevel && !st.wasLevel) { vibrate(30); beep(1318, .12); } st.wasLevel = isLevel;
    const col = isLevel ? C.ok : C.accent;
    const cx = w / 2, cy = h * .56, r = Math.min(w, h * .8) * .33;
    // viales lineales
    const vial = (x0, y0, len, thick, horiz, val) => {
      ctx.fillStyle = alpha(col, .1); ctx.strokeStyle = alpha(col, .6); ctx.lineWidth = 1.5;
      const rx = horiz ? len : thick, ry = horiz ? thick : len;
      ctx.beginPath(); ctx.roundRect(x0 - rx / 2, y0 - ry / 2, rx, ry, thick / 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = alpha(C.tick, .7); ctx.lineWidth = 1;
      const m = thick * .75; if (horiz) { line(ctx, [x0 - m, y0 - thick / 2], [x0 - m, y0 + thick / 2]); line(ctx, [x0 + m, y0 - thick / 2], [x0 + m, y0 + thick / 2]); }
      else { line(ctx, [x0 - thick / 2, y0 - m], [x0 + thick / 2, y0 - m]); line(ctx, [x0 - thick / 2, y0 + m], [x0 + thick / 2, y0 + m]); }
      const off = clamp(-val / MAX, -1, 1) * (len / 2 - thick * .6);
      const bx = horiz ? x0 + off : x0, by = horiz ? y0 : y0 + off;
      const g = ctx.createRadialGradient(bx - 4, by - 4, 2, bx, by, thick * .45);
      g.addColorStop(0, '#fff'); g.addColorStop(1, col); ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(bx, by, thick * .42, 0, Math.PI * 2); ctx.fill();
    };
    vial(cx, h * .1 + 10, Math.min(w * .8, 420), 40, true, x);
    vial(w - 34, cy, Math.min(h * .55, 420), 40, false, y);
    // vial circular (ojo de buey)
    ctx.fillStyle = alpha(col, .08); ctx.strokeStyle = alpha(col, .7); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = alpha(C.tick, .35); ctx.lineWidth = 1;
    [r * .33, r * .66].forEach(rr => { ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke(); });
    line(ctx, [cx - r, cy], [cx + r, cy]); line(ctx, [cx, cy - r], [cx, cy + r]);
    let bx = -x / MAX * r, by = -y / MAX * r; const bl = Math.hypot(bx, by), lim = r - 22;
    if (bl > lim) { bx *= lim / bl; by *= lim / bl; }
    const g = ctx.createRadialGradient(cx + bx - 6, cy + by - 6, 3, cx + bx, cy + by, 24);
    g.addColorStop(0, '#fff'); g.addColorStop(1, col); ctx.fillStyle = g;
    ctx.shadowColor = col; ctx.shadowBlur = isLevel ? 24 : 8;
    ctx.beginPath(); ctx.arc(cx + bx, cy + by, 22, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    // lecturas
    ctx.fillStyle = col; ctx.font = `600 ${Math.round(Math.min(w, h) * .075)}px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(`${tot.toFixed(1)}°`, cx, cy + r + 44);
    ctx.fillStyle = C.muted; ctx.font = `14px ${MONO}`;
    ctx.fillText(`X ${x.toFixed(1)}°   Y ${y.toFixed(1)}°${st.lock ? '   🔒' : ''}`, cx, cy + r + 80);
    if (isLevel) { ctx.fillStyle = C.ok; ctx.font = `700 14px system-ui`; ctx.fillText('NIVELADO', cx, cy - r - 22); }
  }
  const render = renderer(draw);
  const sens = sensorSetup($('#levelBanner'), cv, render, p => {
    const { w, h } = { w: cv.clientWidth, h: cv.clientHeight };
    st.demoG = (p.x / w - .5) * -30; st.demoB = (p.y / h - .5) * -30; render();
  });
  $('#levelCal').onclick = () => { const r = { x: (sens.demo ? st.demoG : Sensors.s.gamma), y: (sens.demo ? st.demoB : Sensors.s.beta) }; cal.g = r.x; cal.b = r.y; saveJSON('metron.levelCal', cal); toast('Cero calibrado en la posición actual'); render(); };
  $('#levelReset').onclick = () => { cal.g = 0; cal.b = 0; saveJSON('metron.levelCal', cal); st.lock = null; $('#levelLock').classList.remove('on'); render(); };
  $('#levelLock').onclick = e => { st.lock = st.lock ? null : readings(); e.currentTarget.classList.toggle('on', !!st.lock); render(); };
  watchSize(cv, render);
  return {
    enter: () => sens.enter(), leave: () => sens.leave(),
    save: () => { const { x, y } = readings(); addHistory('level', `${Math.hypot(x, y).toFixed(1)}°`, `X ${x.toFixed(1)}° · Y ${y.toFixed(1)}°`); }
  };
})();

/* =========================================================
   INCLINÓMETRO (teléfono apoyado sobre su canto)
   ========================================================= */
tools.incline = (() => {
  const cv = $('#cvIncline');
  const st = { zero: loadJSON('metron.incZero', 0), lock: null, demo: 0 };
  function raw() {
    if (sens.demo) return st.demo;
    const { gx, gy } = Sensors.s; // ángulo del teléfono respecto a la gravedad en su propio plano
    return Math.atan2(gx, gy) * DEG;
  }
  function value() {
    if (st.lock != null) return st.lock;
    let a = raw() - st.zero; a = ((a + 540) % 360) - 180; return a;
  }
  function draw() {
    if (current !== 'incline') return;
    const { ctx, w, h } = fitCanvas(cv); ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h);
    const a = value();
    // ángulo relativo a la horizontal más cercana (0/90/180)
    const rel = ((a % 90) + 90) % 90, dev = rel > 45 ? rel - 90 : rel;
    const isLevel = Math.abs(dev) < .3;
    const col = isLevel ? C.ok : C.accent;
    const cx = w / 2, cy = h * .45, R = Math.min(w, h) * .36;
    ctx.save(); ctx.translate(cx, cy);
    // dial fijo
    ctx.strokeStyle = alpha(C.tick, .5); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `600 11px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let t = 0; t < 360; t += 5) {
      const rr = t % 30 === 0 ? 18 : t % 10 === 0 ? 11 : 6, rad = (t - 90) / DEG;
      ctx.strokeStyle = C.tick; line(ctx, [Math.cos(rad) * R, Math.sin(rad) * R], [Math.cos(rad) * (R - rr), Math.sin(rad) * (R - rr)]);
      if (t % 30 === 0) { const lbl = t <= 180 ? t : 360 - t; ctx.fillStyle = C.muted; ctx.fillText(String(lbl > 90 ? 180 - lbl : lbl), Math.cos(rad) * (R - 32), Math.sin(rad) * (R - 32)); }
    }
    // horizonte que gira
    ctx.rotate(-a / DEG);
    ctx.fillStyle = alpha(col, .16); ctx.beginPath(); ctx.arc(0, 0, R - 40, 0, Math.PI); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 3; line(ctx, [-R - 10, 0], [R + 10, 0]);
    ctx.restore();
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(cx, cy - R - 4); ctx.lineTo(cx - 9, cy - R - 20); ctx.lineTo(cx + 9, cy - R - 20); ctx.fill();
    // lecturas
    const big = Math.round(Math.min(w, h) * .11);
    ctx.fillStyle = col; ctx.font = `600 ${big}px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(`${Math.abs(a).toFixed(1)}°`, cx, cy + R + 22);
    const slope = Math.tan(Math.abs(dev) / DEG) * 100;
    ctx.fillStyle = C.muted; ctx.font = `15px ${MONO}`;
    ctx.fillText(`Pendiente ${slope.toFixed(1)} %  ·  ${Math.abs(dev).toFixed(1)}° de ${Math.abs(rel - dev) === 90 ? 'vertical' : 'horizontal'}`, cx, cy + R + 30 + big);
    ctx.fillText(`Relación 1:${slope > 0.01 ? (100 / slope).toFixed(1) : '∞'}${st.lock != null ? '   🔒' : ''}`, cx, cy + R + 54 + big);
    ctx.font = `12px system-ui`; ctx.fillText('Apoya el canto del teléfono sobre la superficie a medir', cx, 26);
  }
  const render = renderer(draw);
  const sens = sensorSetup($('#inclineBanner'), cv, render, p => { const r = cv.getBoundingClientRect(); st.demo = Math.atan2(p.x - r.width / 2, -(p.y - r.height * .45)) * DEG; render(); });
  $('#incCal').onclick = () => { st.zero = raw(); saveJSON('metron.incZero', st.zero); toast('Cero establecido'); render(); };
  $('#incReset').onclick = () => { st.zero = 0; saveJSON('metron.incZero', 0); st.lock = null; $('#incLock').classList.remove('on'); render(); };
  $('#incLock').onclick = e => { st.lock = st.lock != null ? null : value(); e.currentTarget.classList.toggle('on', st.lock != null); render(); };
  watchSize(cv, render);
  return {
    enter: () => sens.enter(), leave: () => sens.leave(),
    save: () => { const a = value(); const rel = ((a % 90) + 90) % 90, dev = rel > 45 ? rel - 90 : rel; addHistory('incline', `${Math.abs(a).toFixed(1)}°`, `Pendiente ${(Math.tan(Math.abs(dev) / DEG) * 100).toFixed(1)} %`); }
  };
})();

/* =========================================================
   BRÚJULA
   ========================================================= */
tools.compass = (() => {
  const cv = $('#cvCompass');
  const st = { target: null, demo: 0 };
  const CARD = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  const heading = () => sens.demo ? st.demo : (Sensors.s.heading ?? 0);
  function draw() {
    if (current !== 'compass') return;
    const { ctx, w, h } = fitCanvas(cv); ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h);
    const hd = (heading() + 360) % 360, cx = w / 2, cy = h * .46, R = Math.min(w, h * .8) * .4;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-hd / DEG);
    const g = ctx.createRadialGradient(0, 0, R * .2, 0, 0, R); g.addColorStop(0, alpha(C.accent, .05)); g.addColorStop(1, alpha(C.accent, .14));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let t = 0; t < 360; t += 2) {
      const rad = (t - 90) / DEG, len = t % 30 === 0 ? 20 : t % 10 === 0 ? 12 : 6;
      ctx.strokeStyle = t === 0 ? C.danger : C.tick; ctx.lineWidth = t % 30 === 0 ? 2 : 1;
      line(ctx, [Math.cos(rad) * R, Math.sin(rad) * R], [Math.cos(rad) * (R - len), Math.sin(rad) * (R - len)]);
      if (t % 30 === 0) {
        ctx.save(); ctx.translate(Math.cos(rad) * (R - 40), Math.sin(rad) * (R - 40)); ctx.rotate(t / DEG);
        const main = { 0: 'N', 90: 'E', 180: 'S', 270: 'O' }[t];
        ctx.fillStyle = t === 0 ? C.danger : main ? C.text : C.muted; ctx.font = main ? `700 22px system-ui` : `600 12px ${MONO}`;
        ctx.fillText(main || String(t), 0, 0); ctx.restore();
      }
    }
    if (st.target != null) { const rad = (st.target - 90) / DEG; ctx.fillStyle = C.accent2; ctx.beginPath(); ctx.arc(Math.cos(rad) * (R + 12), Math.sin(rad) * (R + 12), 7, 0, Math.PI * 2); ctx.fill(); }
    // aguja
    ctx.fillStyle = C.danger; ctx.beginPath(); ctx.moveTo(0, -R * .62); ctx.lineTo(10, 0); ctx.lineTo(-10, 0); ctx.fill();
    ctx.fillStyle = C.metal; ctx.beginPath(); ctx.moveTo(0, R * .62); ctx.lineTo(10, 0); ctx.lineTo(-10, 0); ctx.fill();
    ctx.restore();
    ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
    // índice fijo
    ctx.fillStyle = C.accent; ctx.beginPath(); ctx.moveTo(cx, cy - R - 2); ctx.lineTo(cx - 10, cy - R - 22); ctx.lineTo(cx + 10, cy - R - 22); ctx.fill();
    ctx.fillStyle = C.accent; ctx.font = `600 ${Math.round(Math.min(w, h) * .1)}px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(`${Math.round(hd)}° ${CARD[Math.round(hd / 22.5) % 16]}`, cx, cy + R + 24);
    if (st.target != null) {
      let d = ((st.target - hd + 540) % 360) - 180;
      ctx.fillStyle = Math.abs(d) < 3 ? C.ok : C.muted; ctx.font = `15px ${MONO}`;
      ctx.fillText(`Rumbo fijado ${Math.round(st.target)}° · gira ${Math.abs(d).toFixed(0)}° ${d > 0 ? '→' : '←'}`, cx, cy + R + 30 + Math.min(w, h) * .1);
    }
    if (!sens.demo && !Sensors.s.compassLive) { ctx.fillStyle = C.muted; ctx.font = '12px system-ui'; ctx.fillText('Buscando magnetómetro… aléjate de metales e imanes', cx, 18); }
  }
  const render = renderer(draw);
  const sens = sensorSetup($('#compassBanner'), cv, render, p => { const r = cv.getBoundingClientRect(); st.demo = (Math.atan2(p.x - r.width / 2, -(p.y - r.height * .46)) * DEG + 360) % 360; render(); }, 'compassLive');
  $('#compLock').onclick = () => { st.target = (heading() + 360) % 360; render(); };
  $('#compClear').onclick = () => { st.target = null; render(); };
  watchSize(cv, render);
  return { enter: () => sens.enter(), leave: () => sens.leave(), save: () => { const hd = (heading() + 360) % 360; addHistory('compass', `${Math.round(hd)}° ${CARD[Math.round(hd / 22.5) % 16]}`, 'Rumbo magnético'); } };
})();

/* =========================================================
   SONÓMETRO
   ========================================================= */
tools.sound = (() => {
  const cv = $('#cvSound');
  const st = { on: false, db: 0, min: Infinity, max: -Infinity, sum: 0, n: 0, hist: [] };
  let ctxA, an, src, stream, buf, raf;
  const REF = [[30, 'Susurro'], [40, 'Biblioteca'], [60, 'Conversación'], [70, 'Aspiradora'], [85, 'Tráfico intenso · riesgo prolongado'], [100, 'Moto / taladro'], [110, 'Concierto'], [120, 'Umbral de dolor']];
  function classify(db) { let r = REF[0][1]; REF.forEach(([v, n]) => { if (db >= v - 5) r = n; }); return r; }
  function loop() {
    an.getFloatTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    const rms = Math.sqrt(s / buf.length), db = clamp(20 * Math.log10(rms || 1e-8) + S.splOffset, 0, 140);
    st.db = st.db ? st.db + (db - st.db) * .25 : db;
    st.min = Math.min(st.min, st.db); st.max = Math.max(st.max, st.db); st.sum += st.db; st.n++;
    st.hist.push(st.db); if (st.hist.length > 300) st.hist.shift();
    draw(); raf = requestAnimationFrame(loop);
  }
  async function start() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      ctxA = new (window.AudioContext || window.webkitAudioContext)();
      src = ctxA.createMediaStreamSource(stream); an = ctxA.createAnalyser(); an.fftSize = 2048; buf = new Float32Array(an.fftSize);
      src.connect(an); st.on = true; $('#soundToggle').textContent = 'Detener'; $('#soundToggle').classList.add('on'); loop();
    } catch (err) { toast('No se pudo usar el micrófono: ' + (err.message || err)); }
  }
  function stop() {
    cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); if (ctxA) ctxA.close();
    stream = ctxA = null; st.on = false; $('#soundToggle').textContent = 'Iniciar'; $('#soundToggle').classList.remove('on'); draw();
  }
  function draw() {
    if (current !== 'sound') return;
    const { ctx, w, h } = fitCanvas(cv); ctx.fillStyle = C.panel; ctx.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h * .4, R = Math.min(w * .42, h * .32);
    const a0 = Math.PI * .8, a1 = Math.PI * 2.2, dbToA = d => a0 + (clamp(d, 20, 130) - 20) / 110 * (a1 - a0);
    // arco de fondo con zonas
    const zones = [[20, 70, C.ok], [70, 85, C.warn], [85, 130, C.danger]];
    ctx.lineWidth = 16; ctx.lineCap = 'butt';
    zones.forEach(([a, b, c]) => { ctx.strokeStyle = alpha(c, .25); ctx.beginPath(); ctx.arc(cx, cy, R, dbToA(a), dbToA(b)); ctx.stroke(); });
    const col = st.db >= 85 ? C.danger : st.db >= 70 ? C.warn : C.ok;
    if (st.n) { ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, R, a0, dbToA(st.db)); ctx.stroke(); }
    ctx.lineCap = 'butt';
    ctx.fillStyle = C.muted; ctx.font = `11px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let d = 20; d <= 130; d += 10) { const a = dbToA(d); ctx.fillText(String(d), cx + Math.cos(a) * (R + 22), cy + Math.sin(a) * (R + 22)); }
    ctx.fillStyle = st.n ? col : C.muted; ctx.font = `600 ${Math.round(R * .42)}px ${MONO}`;
    ctx.fillText(st.n ? st.db.toFixed(0) : '--', cx, cy - 6);
    ctx.fillStyle = C.muted; ctx.font = `14px system-ui`; ctx.fillText('dB(A) aprox.', cx, cy + R * .3);
    ctx.fillStyle = C.text; ctx.font = `600 15px system-ui`; ctx.fillText(st.n ? classify(st.db) : 'Pulsa Iniciar', cx, cy + R * .52);
    // estadísticas
    const sy = cy + R + 44;
    [['MÍN', st.n ? st.min : null], ['PROM', st.n ? st.sum / st.n : null], ['MÁX', st.n ? st.max : null]].forEach(([l, v], i) => {
      const x = w * (i + 1) / 4;
      ctx.fillStyle = C.muted; ctx.font = `11px system-ui`; ctx.fillText(l, x, sy);
      ctx.fillStyle = C.text; ctx.font = `600 20px ${MONO}`; ctx.fillText(v == null ? '--' : v.toFixed(0), x, sy + 22);
    });
    // gráfica temporal
    const gy0 = sy + 46, gh = h - gy0 - 12;
    if (gh > 40) {
      ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.strokeRect(12.5, gy0 + .5, w - 25, gh);
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath();
      st.hist.forEach((d, i) => { const x = 12 + (w - 24) * i / 299, y = gy0 + gh - (clamp(d, 20, 130) - 20) / 110 * gh; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
      const y85 = gy0 + gh - (85 - 20) / 110 * gh; ctx.setLineDash([4, 4]); ctx.strokeStyle = alpha(C.danger, .6); line(ctx, [12, y85], [w - 12, y85]); ctx.setLineDash([]);
      ctx.fillStyle = C.danger; ctx.font = '10px system-ui'; ctx.textAlign = 'left'; ctx.fillText('85 dB límite recomendado', 16, y85 - 8);
    }
  }
  $('#soundToggle').onclick = () => st.on ? stop() : start();
  $('#soundReset').onclick = () => { Object.assign(st, { min: Infinity, max: -Infinity, sum: 0, n: 0, hist: [] }); draw(); };
  watchSize(cv, () => requestAnimationFrame(draw));
  return { enter: draw, leave: () => { if (st.on) stop(); }, save: () => { if (!st.n) return toast('Inicia una medición primero'); addHistory('sound', `${st.db.toFixed(0)} dB`, `Mín ${st.min.toFixed(0)} · Prom ${(st.sum / st.n).toFixed(0)} · Máx ${st.max.toFixed(0)} · ${classify(st.db)}`); } };
})();

/* =========================================================
   FOTO‑MEDIDA (referencia + líneas + áreas, con lupa)
   ========================================================= */
tools.photo = (() => {
  const cv = $('#cvPhoto'), empty = $('#photoEmpty'), dlg = $('#refDialog');
  const st = { img: null, mode: 'ref', ref: null, refMm: null, lines: [], poly: { pts: [], closed: false }, drag: null, pointer: null, undo: [] };
  let view = { s: 1, ox: 0, oy: 0 };
  const toImg = p => ({ x: (p.x - view.ox) / view.s, y: (p.y - view.oy) / view.s });
  const toScr = p => ({ x: p.x * view.s + view.ox, y: p.y * view.s + view.oy });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mmPerPx = () => st.ref && st.refMm ? st.refMm / dist(st.ref.a, st.ref.b) : null;
  const snapshot = () => { st.undo.push(JSON.stringify({ ref: st.ref, refMm: st.refMm, lines: st.lines, poly: st.poly })); if (st.undo.length > 40) st.undo.shift(); };
  function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; }

  function draw() {
    if (current !== 'photo') return;
    const { ctx, w, h } = fitCanvas(cv); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    empty.hidden = !!st.img; if (!st.img) return;
    const iw = st.img.naturalWidth || st.img.width, ih = st.img.naturalHeight || st.img.height;
    view.s = Math.min(w / iw, h / ih); view.ox = (w - iw * view.s) / 2; view.oy = (h - ih * view.s) / 2;
    ctx.drawImage(st.img, view.ox, view.oy, iw * view.s, ih * view.s);
    const k = mmPerPx();
    const seg = (sg, col, label) => {
      const a = toScr(sg.a), b = toScr(sg.b);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 5; line(ctx, [a.x, a.y], [b.x, b.y]);
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; line(ctx, [a.x, a.y], [b.x, b.y]);
      [a, b].forEach(p => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.stroke(); });
      pill(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2 - 16, label, col);
    };
    if (st.ref) seg(st.ref, C.warn, st.refMm ? `REF ${fmtLen(st.refMm)}` : 'REF');
    st.lines.forEach(l => seg(l, C.accent, k ? fmtLen(dist(l.a, l.b) * k) : `${dist(l.a, l.b).toFixed(0)} px`));
    // polígono
    const P = st.poly.pts;
    if (P.length) {
      ctx.beginPath(); P.forEach((p, i) => { const s = toScr(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); if (st.poly.closed) ctx.closePath();
      ctx.fillStyle = alpha(C.accent2, .25); if (st.poly.closed) ctx.fill();
      ctx.strokeStyle = C.accent2; ctx.lineWidth = 2.5; ctx.stroke();
      P.forEach((p, i) => { const s = toScr(p); ctx.fillStyle = i === 0 && !st.poly.closed ? '#fff' : C.accent2; ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, Math.PI * 2); ctx.fill(); });
      if (st.poly.closed && P.length > 2) {
        const c = P.reduce((m, p) => ({ x: m.x + p.x / P.length, y: m.y + p.y / P.length }), { x: 0, y: 0 }), sc = toScr(c);
        let per = 0; P.forEach((p, i) => per += dist(p, P[(i + 1) % P.length]));
        pill(ctx, sc.x, sc.y, k ? `${fmtArea(polyArea(P) * k * k)} · P ${fmtLen(per * k)}` : `${polyArea(P).toFixed(0)} px²`, C.accent2);
      }
    }
    // lupa de precisión
    if (st.drag && st.pointer) {
      const p = st.pointer, ip = toImg(p), Z = 3, r = 60;
      const lx = p.x < w / 2 ? w - r - 14 : r + 14, ly = r + 14;
      ctx.save(); ctx.beginPath(); ctx.arc(lx, ly, r, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = C.bg; ctx.fillRect(lx - r, ly - r, r * 2, r * 2);
      const srcR = r / (view.s * Z);
      ctx.drawImage(st.img, ip.x - srcR, ip.y - srcR, srcR * 2, srcR * 2, lx - r, ly - r, r * 2, r * 2);
      ctx.restore();
      ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(lx, ly, r, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1; line(ctx, [lx - 10, ly], [lx + 10, ly]); line(ctx, [lx, ly - 10], [lx, ly + 10]);
    }
    if (!st.refMm) { pill(ctx, w / 2, 22, st.mode === 'ref' ? 'Traza una línea sobre el objeto de referencia' : 'Primero define la referencia', C.warn); }
  }
  function pill(ctx, x, y, text, col) {
    ctx.font = `600 13px ${MONO}`; const tw = ctx.measureText(text).width + 16;
    x = clamp(x, tw / 2 + 4, cv.clientWidth - tw / 2 - 4); y = clamp(y, 16, cv.clientHeight - 16);
    ctx.fillStyle = 'rgba(0,0,0,.72)'; ctx.beginPath(); ctx.roundRect(x - tw / 2, y - 12, tw, 24, 12); ctx.fill();
    ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y);
  }
  const render = renderer(draw);
  function hitEndpoint(p) {
    const cand = [];
    if (st.ref) cand.push([st.ref, 'a'], [st.ref, 'b']);
    st.lines.forEach(l => cand.push([l, 'a'], [l, 'b']));
    st.poly.pts.forEach((pt, i) => cand.push([st.poly.pts, i]));
    for (const [o, key] of cand) { const s = toScr(o[key]); if (Math.hypot(s.x - p.x, s.y - p.y) < 20) return { o, key }; }
    return null;
  }
  onDrag(cv, {
    down: p => {
      if (!st.img) return false;
      st.pointer = p; const ip = toImg(p); const hit = hitEndpoint(p);
      snapshot();
      const P0 = st.poly.pts;
      if (st.mode === 'area' && !st.poly.closed && P0.length >= 3 && dist(toScr(P0[0]), p) < 22) { st.poly.closed = true; vibrate(20); beep(988); st.drag = null; }
      else if (hit) { st.drag = { ...hit, existing: true }; }
      else if (st.mode === 'area') {
        if (st.poly.closed) st.poly = { pts: [], closed: false };
        const P = st.poly.pts;
        if (P.length >= 3 && dist(toScr(P[0]), p) < 22) { st.poly.closed = true; vibrate(20); st.drag = null; }
        else { P.push(ip); st.drag = { o: P, key: P.length - 1 }; }
      } else {
        const sg = { a: ip, b: { ...ip } };
        if (st.mode === 'ref') { st.ref = sg; st.refMm = null; } else st.lines.push(sg);
        st.drag = { o: sg, key: 'b', isNew: st.mode };
      }
      render();
    },
    move: p => { st.pointer = p; if (st.drag) { st.drag.o[st.drag.key] = toImg(p); render(); } },
    up: () => {
      const d = st.drag; st.drag = null; st.pointer = null;
      if (d && d.isNew) {
        const sg = d.o;
        if (dist(toScr(sg.a), toScr(sg.b)) < 10) { if (d.isNew === 'ref') st.ref = null; else st.lines.pop(); st.undo.pop(); }
        else if (d.isNew === 'ref') askRef();
      } else if (d && d.existing && d.o === st.ref) askRef();
      render();
    }
  });
  const PRESETS = [['Tarjeta (ancho)', 85.6], ['Tarjeta (alto)', 53.98], ['Hoja carta (largo)', 279.4], ['Hoja carta (ancho)', 215.9], ['Hoja A4 (largo)', 297], ['Moneda $10 MXN', 28], ['Billete (largo)', 135], ['Puerta estándar', 2100]];
  $('#refPresets').innerHTML = PRESETS.map(([n, v]) => `<button type="button" class="chip" data-mm="${v}">${n}</button>`).join('');
  $('#refPresets').onclick = e => { const b = e.target.closest('[data-mm]'); if (!b) return; $('#refUnit').value = 'mm'; $('#refValue').value = b.dataset.mm; };
  const UF = { mm: 1, cm: 10, m: 1000, in: 25.4 };
  function askRef() {
    $('#refValue').value = st.refMm ? +(st.refMm / UF[$('#refUnit').value]).toFixed(3) : '';
    dlg.returnValue = ''; dlg.showModal();
  }
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'ok') {
      const v = parseFloat($('#refValue').value); if (v > 0) { st.refMm = v * UF[$('#refUnit').value]; toast('Referencia aplicada · ahora mide con Línea o Área'); setMode('line'); }
    }
    render();
  });
  function setMode(m) { st.mode = m; $$('#photoModes .tb').forEach(b => b.classList.toggle('on', b.dataset.mode === m)); render(); }
  $('#photoModes').onclick = e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); };
  $('#photoUndo').onclick = () => { const u = st.undo.pop(); if (!u) return; Object.assign(st, JSON.parse(u)); render(); };
  function loadFile(f) {
    if (!f) return; const url = URL.createObjectURL(f); const img = new Image();
    img.onload = () => { st.img = img; st.ref = null; st.refMm = null; st.lines = []; st.poly = { pts: [], closed: false }; st.undo = []; setMode('ref'); };
    img.src = url;
  }
  $('#photoInput').onchange = e => loadFile(e.target.files[0]);
  $('#photoInput2').onchange = e => loadFile(e.target.files[0]);
  // Foto de ejemplo generada: pared con ventana y una hoja carta pegada como referencia
  $('#photoDemo').onclick = () => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d');
    const sc = 1.6; // px por cm en la escena
    x.fillStyle = '#d9cbb3'; x.fillRect(0, 0, 1200, 900);
    for (let i = 0; i < 900; i += 6) { x.fillStyle = `rgba(0,0,0,${Math.random() * .03})`; x.fillRect(0, i, 1200, 3); }
    x.fillStyle = '#8b6a46'; x.fillRect(0, 780, 1200, 120);
    // ventana 120 x 150 cm
    const wx = 380, wy = 140, ww = 120 * sc * 2.2, wh = 150 * sc * 2.2;
    x.fillStyle = '#f3f3f0'; x.fillRect(wx - 14, wy - 14, ww + 28, wh + 28);
    const sky = x.createLinearGradient(0, wy, 0, wy + wh); sky.addColorStop(0, '#7fb6e8'); sky.addColorStop(1, '#cfe6f7');
    x.fillStyle = sky; x.fillRect(wx, wy, ww, wh); x.fillStyle = '#f3f3f0'; x.fillRect(wx + ww / 2 - 6, wy, 12, wh); x.fillRect(wx, wy + wh / 2 - 6, ww, 12);
    // hoja carta 21.59 x 27.94 cm
    const hx = 120, hy = 360, hw = 21.59 * sc * 2.2, hh = 27.94 * sc * 2.2;
    x.save(); x.shadowColor = 'rgba(0,0,0,.25)'; x.shadowBlur = 10; x.fillStyle = '#fff'; x.fillRect(hx, hy, hw, hh); x.restore();
    x.fillStyle = '#555'; x.font = '18px sans-serif'; x.fillText('Hoja carta', hx + 14, hy + 32);
    x.fillStyle = '#aaa'; for (let yy = hy + 46; yy < hy + hh - 10; yy += 10) x.fillRect(hx + 10, yy, hw - 20, 2);
    x.fillStyle = '#c33'; x.fillRect(hx + hw / 2 - 10, hy - 10, 20, 14);
    const img = new Image(); img.onload = () => { st.img = img; st.ref = null; st.refMm = null; st.lines = []; st.poly = { pts: [], closed: false }; st.undo = []; setMode('ref'); toast('Traza la referencia sobre el lado largo de la hoja (27.94 cm)', 4000); };
    img.src = c.toDataURL('image/jpeg', .9);
  };
  watchSize(cv, render);
  return {
    enter: render,
    save: () => {
      const k = mmPerPx(); if (!k) return toast('Define primero la referencia');
      const parts = st.lines.map((l, i) => `L${i + 1} ${fmtLen(dist(l.a, l.b) * k)}`);
      if (st.poly.closed) parts.push(`Área ${fmtArea(polyArea(st.poly.pts) * k * k)}`);
      if (!parts.length) return toast('Traza alguna línea o área');
      addHistory('photo', parts[parts.length - 1], parts.join(' · '));
    }
  };
})();

/* =========================================================
   CALCULADORA GEOMÉTRICA
   ========================================================= */
tools.calc = (() => {
  const U = { mm: .001, cm: .01, m: 1, in: .0254, ft: .3048 };
  const PI = Math.PI;
  const SH = [
    { id: 'rect', n: 'Rectángulo', f: [['a', 'Largo'], ['b', 'Ancho']], ex: { a: 400, b: 350 },
      art: '<rect x="30" y="20" width="120" height="80"/><text x="90" y="114" text-anchor="middle">a</text><text x="158" y="64">b</text>',
      calc: v => [['Área', v.a * v.b, 2], ['Perímetro', 2 * (v.a + v.b), 1], ['Diagonal', Math.hypot(v.a, v.b), 1]] },
    { id: 'circle', n: 'Círculo', f: [['r', 'Radio']], ex: { r: 50 },
      art: '<circle cx="90" cy="60" r="48"/><path d="M90 60h48"/><text x="110" y="54">r</text>',
      calc: v => [['Área', PI * v.r ** 2, 2], ['Circunferencia', 2 * PI * v.r, 1], ['Diámetro', 2 * v.r, 1]] },
    { id: 'tri', n: 'Triángulo', f: [['a', 'Lado a'], ['b', 'Lado b'], ['c', 'Lado c']], ex: { a: 30, b: 40, c: 50 },
      art: '<path d="M30 100 L150 100 L60 20Z"/><text x="90" y="114" text-anchor="middle">a</text><text x="110" y="56">b</text><text x="34" y="56">c</text>',
      calc: v => { const s = (v.a + v.b + v.c) / 2; const A = Math.sqrt(Math.max(0, s * (s - v.a) * (s - v.b) * (s - v.c))); return [['Área', A, 2], ['Perímetro', 2 * s, 1]]; } },
    { id: 'box', n: 'Caja', f: [['l', 'Largo'], ['a', 'Ancho'], ['h', 'Alto']], ex: { l: 60, a: 40, h: 40 },
      art: '<path d="M30 40h90v60H30z M30 40l30-22h90l-30 22 M150 18v60l-30 22"/><text x="75" y="114" text-anchor="middle">l</text><text x="146" y="104">a</text><text x="14" y="74">h</text>',
      calc: v => [['Volumen', v.l * v.a * v.h, 3], ['Área superficial', 2 * (v.l * v.a + v.l * v.h + v.a * v.h), 2], ['Litros', v.l * v.a * v.h * 1000, 'L']] },
    { id: 'cyl', n: 'Cilindro', f: [['r', 'Radio'], ['h', 'Altura']], ex: { r: 15, h: 40 },
      art: '<ellipse cx="90" cy="22" rx="40" ry="10"/><path d="M50 22v76M130 22v76"/><path d="M50 98a40 10 0 0 0 80 0"/><text x="140" y="64">h</text>',
      calc: v => [['Volumen', PI * v.r ** 2 * v.h, 3], ['Área superficial', 2 * PI * v.r * (v.r + v.h), 2], ['Litros', PI * v.r ** 2 * v.h * 1000, 'L']] },
    { id: 'sphere', n: 'Esfera', f: [['r', 'Radio']], ex: { r: 11 },
      art: '<circle cx="90" cy="60" r="48"/><ellipse cx="90" cy="60" rx="48" ry="14"/><text x="110" y="54">r</text>',
      calc: v => [['Volumen', 4 / 3 * PI * v.r ** 3, 3], ['Área superficial', 4 * PI * v.r ** 2, 2], ['Litros', 4 / 3 * PI * v.r ** 3 * 1000, 'L']] },
    { id: 'cone', n: 'Cono', f: [['r', 'Radio'], ['h', 'Altura']], ex: { r: 10, h: 25 },
      art: '<path d="M90 12 L50 100 M90 12 L130 100"/><ellipse cx="90" cy="100" rx="40" ry="9"/><text x="96" y="64">h</text>',
      calc: v => { const g = Math.hypot(v.r, v.h); return [['Volumen', PI * v.r ** 2 * v.h / 3, 3], ['Área superficial', PI * v.r * (v.r + g), 2], ['Generatriz', g, 1], ['Litros', PI * v.r ** 2 * v.h / 3 * 1000, 'L']]; } },
    { id: 'room', n: 'Habitación / pintura', f: [['l', 'Largo'], ['a', 'Ancho'], ['h', 'Alto'], ['v', 'Puertas+ventanas (m²)', 'raw'], ['m', 'Manos de pintura', 'raw'], ['y', 'Rendimiento (m²/L)', 'raw']], ex: { l: 400, a: 350, h: 260, v: 3.5, m: 2, y: 10 },
      art: '<path d="M20 100 L60 70 L160 70 L160 10 L60 10 L20 40Z M60 10v60"/><rect x="90" y="30" width="30" height="40"/>',
      calc: v => { const wall = 2 * (v.l + v.a) * v.h - (v.v || 0); const L = wall * (v.m || 1) / (v.y || 10); return [['Superficie de muros', wall, 2, 'm²'], ['Piso', v.l * v.a, 2, 'm²'], ['Volumen de aire', v.l * v.a * v.h, 3, 'm³'], ['Pintura necesaria', L * 1.1, 'L', '+10 % margen'], ['Cubetas de 19 L', Math.ceil(L * 1.1 / 19), 'n']]; } },
  ];
  let shape = SH[0], last = [];
  const unit = () => $('#calcUnit').value;
  function renderShape() {
    $('#calcShapes').innerHTML = SH.map(s => `<button class="chip ${s === shape ? 'on' : ''}" data-id="${s.id}">${s.n}</button>`).join('');
    $('#calcArt').innerHTML = `<svg viewBox="0 0 180 120">${shape.art}</svg>`;
    $('#calcForm').innerHTML = shape.f.map(([k, l, raw]) => `<label>${l}${raw ? '' : ` (${unit()})`}<input type="number" step="any" inputmode="decimal" name="${k}" placeholder="0"></label>`).join('');
    compute();
  }
  function compute() {
    const fd = new FormData($('#calcForm')), u = unit(), v = {}; let ok = true;
    shape.f.forEach(([k, , raw]) => { const x = parseFloat(fd.get(k)); if (!(x >= 0)) { if (!raw) ok = false; v[k] = 0; } else v[k] = raw ? x : x * U[u]; });
    if (!ok) { $('#calcResults').innerHTML = '<p class="muted">Introduce las medidas para ver los resultados.</p>'; last = []; return; }
    const f = U[u];
    last = shape.calc(v).map(([label, val, pow, extra]) => {
      let txt;
      if (pow === 'L') txt = `${fmtNum(val, 2)} L`;
      else if (pow === 'n') txt = `${val}`;
      else if (extra === 'm²' || extra === 'm³') txt = `${fmtNum(val, 3)} ${extra}`;
      else { const conv = val / f ** (pow === 3 ? 3 : pow === 2 ? 2 : 1); txt = `${fmtNum(conv, 3)} ${u}${pow === 2 ? '²' : pow === 3 ? '³' : ''}`; if (pow === 2 && u !== 'm') txt += `  ·  ${fmtNum(val, 4)} m²`; if (pow === 3 && u !== 'm') txt += `  ·  ${fmtNum(val, 5)} m³`; }
      if (typeof extra === 'string' && extra.startsWith('+')) txt += ` (${extra})`;
      return [label, txt];
    });
    $('#calcResults').innerHTML = last.map(([l, t]) => `<div class="res"><span>${l}</span><b>${t}</b></div>`).join('');
  }
  $('#calcShapes').onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; shape = SH.find(s => s.id === b.dataset.id); renderShape(); };
  $('#calcForm').oninput = compute;
  $('#calcUnit').onchange = renderShape;
  $('#calcExample').onclick = () => {
    $('#calcUnit').value = 'cm'; renderShape();
    Object.entries(shape.ex).forEach(([k, v]) => { const i = $(`#calcForm [name=${k}]`); if (i) i.value = v; }); compute();
    toast(`Ejemplo: ${shape.n}`);
  };
  renderShape();
  return { save: () => { if (!last.length) return toast('Introduce medidas primero'); addHistory('calc', last[0][1], `${shape.n}: ` + last.map(r => `${r[0]} ${r[1]}`).join(' · ')); } };
})();

/* =========================================================
   CONVERSOR DE UNIDADES
   ========================================================= */
tools.convert = (() => {
  const CATS = {
    'Longitud': { mm: .001, cm: .01, m: 1, km: 1000, 'in (pulgada)': .0254, 'ft (pie)': .3048, 'yd (yarda)': .9144, 'mi (milla)': 1609.344, 'nmi (náutica)': 1852, 'µm (micra)': 1e-6, 'mil (milésima in)': 2.54e-5 },
    'Área': { 'mm²': 1e-6, 'cm²': 1e-4, 'm²': 1, 'ha (hectárea)': 1e4, 'km²': 1e6, 'in²': 6.4516e-4, 'ft²': .09290304, 'yd²': .83612736, 'acre': 4046.8564224 },
    'Volumen': { 'mL': 1e-6, 'L': 1e-3, 'm³': 1, 'cm³': 1e-6, 'in³': 1.6387064e-5, 'ft³': .028316846592, 'gal (EUA)': .003785411784, 'taza (EUA)': 2.365882365e-4, 'cuch. (EUA)': 1.478676478e-5 },
    'Ángulo': { 'grado (°)': 1, 'radián': DEG, 'gradián': .9, 'minuto (′)': 1 / 60, 'segundo (″)': 1 / 3600, 'vuelta': 360, '% pendiente': 'slope' },
    'Masa': { mg: 1e-6, g: 1e-3, kg: 1, t: 1000, oz: .028349523125, lb: .45359237 },
    'Temperatura': { '°C': 'C', '°F': 'F', 'K': 'K' },
  };
  let cat = 'Longitud';
  function toBase(v, u) {
    const f = CATS[cat][u];
    if (cat === 'Temperatura') return u === '°C' ? v : u === '°F' ? (v - 32) * 5 / 9 : v - 273.15;
    if (f === 'slope') return Math.atan(v / 100) * DEG;
    return v * f;
  }
  function fromBase(b, u) {
    const f = CATS[cat][u];
    if (cat === 'Temperatura') return u === '°C' ? b : u === '°F' ? b * 9 / 5 + 32 : b + 273.15;
    if (f === 'slope') return Math.tan(b / DEG) * 100;
    return b / f;
  }
  const fmt = v => Math.abs(v) >= 1e9 || (Math.abs(v) < 1e-6 && v !== 0) ? v.toExponential(5) : fmtNum(v, 6);
  function fill() {
    $('#convCats').innerHTML = Object.keys(CATS).map(c => `<button class="chip ${c === cat ? 'on' : ''}" data-c="${c}">${c}</button>`).join('');
    const opts = Object.keys(CATS[cat]).map(u => `<option>${u}</option>`).join('');
    $('#convFrom').innerHTML = opts; $('#convTo').innerHTML = opts;
    const keys = Object.keys(CATS[cat]); $('#convFrom').value = keys[cat === 'Longitud' ? 1 : 0]; $('#convTo').value = keys[cat === 'Longitud' ? 4 : 1];
    run();
  }
  function run() {
    const v = parseFloat($('#convIn').value); if (!Number.isFinite(v)) { $('#convOut').textContent = '—'; return; }
    const b = toBase(v, $('#convFrom').value);
    $('#convOut').textContent = `${fmt(fromBase(b, $('#convTo').value))} ${$('#convTo').value.split(' ')[0]}`;
    $('#convTable').innerHTML = Object.keys(CATS[cat]).map(u => `<div><span>${u}</span><span>${fmt(fromBase(b, u))}</span></div>`).join('');
  }
  $('#convCats').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { cat = b.dataset.c; fill(); } };
  ['convIn', 'convFrom', 'convTo'].forEach(id => $('#' + id).addEventListener('input', run));
  $('#convSwap').onclick = () => { const a = $('#convFrom').value; $('#convFrom').value = $('#convTo').value; $('#convTo').value = a; run(); };
  fill();
  return {};
})();

/* =========================================================
   EJEMPLOS: objetos a tamaño real + guías
   ========================================================= */
const REAL_OBJECTS = [
  { id: 'card', n: 'Tarjeta bancaria', w: 85.6, h: 53.98, r: 3.18 },
  { id: 'mx10', n: 'Moneda $10 MXN', d: 28 },
  { id: 'mx5', n: 'Moneda $5 MXN', d: 25.5 },
  { id: 'mx1', n: 'Moneda $1 MXN', d: 21 },
  { id: 'eur1', n: 'Moneda 1 €', d: 23.25 },
  { id: 'usq', n: 'Quarter (EUA)', d: 24.26 },
  { id: 'aa', n: 'Pila AA', w: 50.5, h: 14.5, r: 4 },
  { id: 'sd', n: 'Tarjeta microSD', w: 15, h: 11, r: 1 },
  { id: 'sim', n: 'Nano SIM', w: 12.3, h: 8.8, r: .8 },
  { id: 'postit', n: 'Nota adhesiva', w: 76, h: 76, r: 0 },
  { id: 'usbc', n: 'Conector USB‑C', w: 8.4, h: 2.6, r: 1.3 },
];
function drawRealObject(ctx, o, x, y, pm, col, annotate = true) {
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.fillStyle = alpha(col, .12);
  if (o.d) { const r = o.d / 2 * pm; ctx.beginPath(); ctx.arc(x + r, y + r, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  else { ctx.beginPath(); ctx.roundRect(x, y, o.w * pm, o.h * pm, o.r * pm); ctx.fill(); ctx.stroke(); }
  if (!annotate) return;
  ctx.fillStyle = C.text; ctx.font = `600 12px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const W = (o.d || o.w) * pm, H = (o.d || o.h) * pm;
  ctx.fillText(o.d ? `Ø ${o.d} mm` : `${o.w} mm`, x + W / 2, y + H + 6);
  if (!o.d) { ctx.save(); ctx.translate(x + W + 8, y + H / 2); ctx.rotate(Math.PI / 2); ctx.fillText(`${o.h} mm`, 0, -8); ctx.restore(); }
}
tools.examples = (() => {
  const cv = $('#cvExample'); let obj = REAL_OBJECTS[0];
  $('#exObjects').innerHTML = REAL_OBJECTS.map(o => `<button class="chip" data-id="${o.id}">${o.n}</button>`).join('');
  $('#exObjects').onclick = e => { const b = e.target.closest('[data-id]'); if (b) { obj = REAL_OBJECTS.find(o => o.id === b.dataset.id); draw(); } };
  function draw() {
    $$('#exObjects .chip').forEach(c => c.classList.toggle('on', c.dataset.id === obj.id));
    const { ctx, w, h } = fitCanvas(cv); ctx.clearRect(0, 0, w, h);
    let pm = S.pxPerMm, o = obj;
    // si no cabe a lo ancho pero sí girado, se dibuja en vertical
    if (!o.d && o.w * pm > w - 12 && o.h * pm <= w - 12) o = { ...o, w: obj.h, h: obj.w };
    const W = (o.d || o.w) * pm, H = (o.d || o.h) * pm; let note = 'Tamaño real';
    if (W > w - 12 || H > h - 40) { pm *= Math.min((w - 12) / W, (h - 40) / H); note = 'Escalado: no cabe a tamaño real'; }
    const ww = (o.d || o.w) * pm, hh = (o.d || o.h) * pm;
    drawRealObject(ctx, o, (w - ww) / 2, (h - hh) / 2 - 10, pm, C.accent);
    ctx.fillStyle = C.muted; ctx.font = '12px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(note, 10, 10);
  }
  const G = [
    { t: 'Medir un tornillo con el calibre', i: 'i-caliper', go: 'caliper', s: ['Abre el Calibre y coloca el tornillo acostado sobre la pantalla, tocando la mordaza fija.', 'Arrastra la mordaza móvil hasta que toque el otro extremo.', 'Usa − / + para ajuste fino de 0.05 mm y pulsa HOLD para congelar la lectura.'], r: 'Ejemplo: tornillo M6 → Ø 5.95 mm, largo 30.00 mm' },
    { t: 'Medir una mesa más larga que la pantalla', i: 'i-tape', go: 'tape', s: ['Apoya el borde del teléfono en el inicio de la mesa.', 'Arrastra la línea roja al final de la pantalla y pulsa «+ Tramo».', 'Desliza el teléfono hasta que su borde quede donde estaba la línea y repite.'], r: 'Ejemplo: 9 tramos de 13.5 cm + 2.4 cm → 1.239 m' },
    { t: 'Medir una ventana desde una foto', i: 'i-photo', go: 'photo', s: ['Pega una hoja carta en la pared y toma una foto de frente (sin ángulo).', 'Modo Referencia: traza el lado largo de la hoja y elige «Hoja carta (largo)».', 'Modo Línea: traza el ancho y el alto de la ventana. Modo Área: marca sus 4 esquinas.'], r: 'Ejemplo: ventana 120 × 150 cm → área 1.800 m²' },
    { t: 'Cuadrar un cuadro en la pared', i: 'i-level', go: 'level', s: ['Abre el Nivel y apoya el teléfono sobre el borde superior del marco.', 'Gira el cuadro hasta que la burbuja quede centrada y aparezca «NIVELADO».', 'Si tu funda es irregular, usa «Calibrar 0» sobre una superficie plana conocida.'], r: 'Tolerancia de nivelado: ±0.5°' },
    { t: 'Pendiente de una rampa', i: 'i-incline', go: 'incline', s: ['Abre el Inclinómetro y apoya el canto largo del teléfono sobre la rampa.', 'Lee el ángulo y el porcentaje de pendiente.', 'Pulsa «Bloquear» para retener el valor y guardarlo.'], r: 'Ejemplo: 4.8° → 8.4 % (1:12, rampa accesible)' },
    { t: 'Ángulo de un corte de madera', i: 'i-protractor', go: 'protractor', s: ['Abre el Transportador y activa «Cámara AR».', 'Alinea el brazo 1 con un borde de la pieza y el brazo 2 con el corte.', 'Activa «Ajuste 1°» para lecturas redondeadas.'], r: 'Ejemplo: corte de inglete → 45.0° (suplemento 135.0°)' },
    { t: 'Ruido en tu calle', i: 'i-sound', go: 'sound', s: ['Abre el Sonómetro y pulsa Iniciar (permite el micrófono).', 'Mide 1 minuto con el teléfono apuntando a la fuente de ruido.', 'Revisa mínimo, promedio y máximo; más de 85 dB de forma prolongada daña el oído.'], r: 'Ejemplo: avenida en hora pico → prom. 74 dB, máx. 88 dB' },
    { t: 'Pintura para una habitación', i: 'i-calc', go: 'calc', s: ['Mide largo, ancho y alto con la Cinta.', 'En la Calculadora elige «Habitación / pintura» y pulsa «Cargar ejemplo» o escribe tus datos.', 'Resta puertas y ventanas y ajusta el rendimiento de tu pintura.'], r: 'Ejemplo: 4 × 3.5 × 2.6 m, 3.5 m² de huecos, 2 manos → ≈ 7.8 L' },
  ];
  $('#exGuides').innerHTML = G.map(g => `<article class="guide"><h4><svg><use href="#${g.i}"/></svg>${g.t}</h4><ol>${g.s.map(x => `<li>${x}</li>`).join('')}</ol><p class="result">${g.r}</p><button class="btn primary" data-go="${g.go}">Probar ahora</button></article>`).join('');
  watchSize(cv, () => current === 'examples' && draw());
  return { enter: draw };
})();

/* =========================================================
   HISTORIAL
   ========================================================= */
tools.history = (() => {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function render() {
    const ul = $('#histList');
    if (!HIST.length) { ul.innerHTML = '<li class="empty">Aún no hay mediciones guardadas.</li>'; return; }
    ul.innerHTML = HIST.map(h => {
      const [name, icon] = TOOL_META[h.tool] || [h.tool, 'i-target'];
      const d = new Date(h.date).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
      return `<li><svg><use href="#${icon}"/></svg><div class="h-main"><div class="h-val">${esc(h.value)}</div><div class="h-meta">${esc(name)} · ${d}${h.detail ? ' · ' + esc(h.detail) : ''}</div></div><button class="h-del" data-del="${h.id}" aria-label="Eliminar">✕</button></li>`;
    }).join('');
  }
  $('#histList').onclick = e => { const b = e.target.closest('[data-del]'); if (!b) return; HIST = HIST.filter(h => h.id !== +b.dataset.del); saveJSON('metron.history', HIST); render(); };
  const csv = () => 'Fecha,Instrumento,Valor,Detalle\n' + HIST.map(h => [h.date, (TOOL_META[h.tool] || [h.tool])[0], h.value, h.detail].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  $('#histExport').onclick = () => {
    if (!HIST.length) return toast('No hay datos');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv()], { type: 'text/csv' })); a.download = 'metron-mediciones.csv'; a.click();
  };
  $('#histShare').onclick = async () => {
    if (!HIST.length) return toast('No hay datos');
    const text = HIST.slice(0, 30).map(h => `${(TOOL_META[h.tool] || [h.tool])[0]}: ${h.value}${h.detail ? ' (' + h.detail + ')' : ''}`).join('\n');
    if (navigator.share) { try { await navigator.share({ title: 'Mediciones Metron', text }); } catch { } }
    else { try { await navigator.clipboard.writeText(text); toast('Copiado al portapapeles'); } catch { toast('No se pudo compartir'); } }
  };
  $('#histClear').onclick = () => { if (HIST.length && confirm('¿Borrar todas las mediciones? Esta acción no se puede deshacer.')) { HIST = []; saveJSON('metron.history', HIST); render(); } };
  return { enter: render };
})();

/* =========================================================
   AJUSTES Y CALIBRACIÓN
   ========================================================= */
const THEMES = [['titanio', 'Titanio'], ['neon', 'Neón'], ['laton', 'Latón clásico'], ['claro', 'Claro']];
function applyTheme() {
  document.documentElement.dataset.theme = S.theme; readColors();
  $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
function updateCalibChip() {
  const c = $('#calibChip');
  c.textContent = S.calibrated ? `✓ Pantalla calibrada · ${(S.pxPerMm * 25.4).toFixed(1)} px/in` : '⚠ Pantalla sin calibrar — toca para calibrar';
  c.className = 'calib-chip ' + (S.calibrated ? 'ok' : 'warn');
}
tools.settings = (() => {
  const cv = $('#cvCalib');
  const refs = [REAL_OBJECTS[0], REAL_OBJECTS[1], REAL_OBJECTS[4], REAL_OBJECTS[5]];
  function draw() {
    if (current !== 'settings') return;
    $$('#calRefs .chip').forEach(c => c.classList.toggle('on', c.dataset.id === S.calRef));
    const { ctx, w, h } = fitCanvas(cv); ctx.clearRect(0, 0, w, h);
    let o = refs.find(r => r.id === S.calRef) || refs[0];
    if (!o.d && o.w * S.pxPerMm > w - 24) o = { ...o, w: o.h, h: o.w }; // tarjeta en vertical en teléfonos
    ctx.strokeStyle = alpha(C.tick, .3); ctx.lineWidth = 1;
    for (let i = 0; i * S.pxPerMm < Math.max(w, h); i += 5) { const p = 12 + i * S.pxPerMm; line(ctx, [p, 0], [p, i % 10 ? 4 : 8]); line(ctx, [0, p], [i % 10 ? 4 : 8, p]); }
    drawRealObject(ctx, o, 12, 12, S.pxPerMm, C.accent);
    ctx.strokeStyle = C.warn; ctx.lineWidth = 3; line(ctx, [12, 60], [12, 12]); line(ctx, [12, 12], [60, 12]);
    $('#calRange').value = S.pxPerMm;
    $('#calInfo').textContent = `Escala: ${S.pxPerMm.toFixed(3)} px CSS/mm · ${(S.pxPerMm * 25.4).toFixed(1)} px CSS/in · densidad ${devicePixelRatio}× · PPI físico estimado ${(S.pxPerMm * 25.4 * devicePixelRatio).toFixed(0)}`;
  }
  $('#calRefs').innerHTML = refs.map(o => `<button class="chip" data-id="${o.id}">${o.n}</button>`).join('');
  $('#calRefs').onclick = e => { const b = e.target.closest('[data-id]'); if (b) { S.calRef = b.dataset.id; saveSettings(); draw(); } };
  const setPm = v => { S.pxPerMm = clamp(v, 2, 14); S.calibrated = true; saveSettings(); updateCalibChip(); draw(); };
  $('#calRange').oninput = e => setPm(parseFloat(e.target.value));
  $$('[data-cal]').forEach(b => b.onclick = () => setPm(S.pxPerMm + parseFloat(b.dataset.cal)));
  $('#calPpiApply').onclick = () => { const p = parseFloat($('#calPpi').value); if (p > 50) { setPm(p / devicePixelRatio / 25.4); toast('PPI aplicado'); } else toast('Introduce un PPI válido'); };
  $('#calDone').onclick = () => { S.calibrated = true; saveSettings(); updateCalibChip(); toast('Calibración guardada'); go('home'); };
  // preferencias
  $('#setTheme').innerHTML = THEMES.map(([id, n]) => `<button class="chip" data-t="${id}">${n}</button>`).join('');
  $('#setTheme').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; S.theme = b.dataset.t; saveSettings(); applyTheme(); sync(); draw(); };
  $('#setUnit').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; S.unit = b.dataset.v; saveSettings(); sync(); };
  $('#setHaptics').onchange = e => { S.haptics = e.target.checked; saveSettings(); };
  $('#setSound').onchange = e => { S.sound = e.target.checked; saveSettings(); };
  $('#setSpl').onchange = e => { S.splOffset = parseFloat(e.target.value) || 94; saveSettings(); };
  $('#setReset').onclick = () => { if (confirm('¿Restablecer ajustes y calibración? El historial no se borra.')) { S = Object.assign({}, DEFAULTS); saveSettings(); applyTheme(); updateCalibChip(); sync(); draw(); } };
  function sync() {
    $$('#setTheme .chip').forEach(c => c.classList.toggle('on', c.dataset.t === S.theme));
    $$('#setUnit .tb').forEach(c => c.classList.toggle('on', c.dataset.v === S.unit));
    $('#setHaptics').checked = S.haptics; $('#setSound').checked = S.sound; $('#setSpl').value = S.splOffset;
  }
  watchSize(cv, () => requestAnimationFrame(draw));
  return { enter: () => { sync(); draw(); } };
})();

/* ---------------- Instalación PWA ---------------- */
let deferredPrompt;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#btnInstall').hidden = false; });
$('#btnInstall').onclick = async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#btnInstall').hidden = true; };
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });

/* ---------------- Arranque ---------------- */
applyTheme();
updateCalibChip();
go(location.hash.slice(1) || 'home', false);
// Mantener la pantalla encendida mientras se mide (si el navegador lo permite)
let wakeLock = null;
async function keepAwake() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch { } }
document.addEventListener('visibilitychange', keepAwake); keepAwake();
