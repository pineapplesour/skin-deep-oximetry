import { loadRuns } from './src/data.js';
import { DEFAULT_TISSUE, ratioR, polyfit, polyval } from './src/oximetry.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const SAS = []; for (let s = 70; s <= 100; s += 2) SAS.push(s / 100);
const REPO = 'https://github.com/pineapplesour/skin-deep-oximetry';

const state = { screen: 0, fmel: 0.305, sa: 0.86, ring: 1, depthY: 66, biasSa: 0.75, fixMode: 'superficial' };
let runs = null, manifest = null, results = null, finger = null;

// ---------- navigation ----------
const screens = $$('[data-screen]');
function go(i) {
  state.screen = Math.max(0, Math.min(screens.length - 1, i));
  screens.forEach((s, k) => (s.hidden = k !== state.screen));
  $$('#steps button').forEach((b, k) => b.classList.toggle('on', k === state.screen));
  $('#prev').disabled = state.screen === 0;
  $('#next').textContent = state.screen === screens.length - 1 ? 'Start over' : 'Next';
  history.replaceState(null, '', '#' + ['problem', 'photons', 'try', 'depth', 'fix', 'method'][state.screen]);
  window.scrollTo({ top: 0 });
  render();
}
$$('#steps button').forEach(b => b.onclick = () => go(+b.dataset.go));
$$('[data-next]').forEach(b => b.onclick = () => go(state.screen + 1));
$('#prev').onclick = () => go(state.screen - 1);
$('#next').onclick = () => go(state.screen === screens.length - 1 ? 0 : state.screen + 1);
document.addEventListener('keydown', e => {
  if (e.target.matches('input,[role=slider]')) return;
  if (e.key === 'ArrowRight') go(state.screen + 1); if (e.key === 'ArrowLeft') go(state.screen - 1);
});

// ---------- tissue model helpers ----------
// The drawing maps depth zones to bands: epidermis 0-36 px, superficial dermis 36-96, deep dermis 96-200, subcutis 200-300.
const BAND_CENTERS = [66, 148, 250];
function pulseFromY(y) {
  const c = BAND_CENTERS, p = [0, 0, 0, 0];
  if (y <= c[0]) p[1] = 1;
  else if (y >= c[2]) p[3] = 1;
  else if (y <= c[1]) { const t = (y - c[0]) / (c[1] - c[0]); p[1] = 1 - t; p[2] = t; }
  else { const t = (y - c[1]) / (c[2] - c[1]); p[2] = 1 - t; p[3] = t; }
  return p;
}
const tissue = (fmel, pulse) => ({ ...DEFAULT_TISSUE, fmel, pulse });
const calCache = new Map();
/** device curve: SaO2 = f(R), fitted on a light-skinned person (fmel 2 %) with the same sensor and pulse depth */
function calibration(pulse, ring) {
  const key = pulse.map(v => v.toFixed(3)).join() + ring;
  if (!calCache.has(key)) {
    const xs = SAS.map(s => ratioR(runs['1.0'], ring, tissue(0.02, pulse), s).R);
    calCache.set(key, polyfit(xs, SAS, 2));
    if (calCache.size > 400) calCache.delete(calCache.keys().next().value);
  }
  return calCache.get(key);
}
function deviceReading(fmel, sa, pulse, ring) {
  const r = ratioR(runs['1.0'], ring, tissue(fmel, pulse), sa);
  return { spo2: Math.min(1.05, polyval(calibration(pulse, ring), r.R)), R: r.R, red: r.red, ir: r.ir };
}
const pct = (x, d = 1) => (x * 100).toFixed(d);
const sign = x => { const v = Math.abs(x) < 0.05 ? 0 : x; return (v > 0 ? '+' : '') + v.toFixed(1); };
function skinColor(f) { // light -> dark epidermis, for display only
  const t = Math.min(1, Math.max(0, (f - 0.013) / (0.43 - 0.013)));
  const a = [241, 211, 190], b = [74, 46, 33];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * Math.sqrt(t))).join(',')})`;
}

// ---------- screen 1: photon tracer ----------
const cv = $('#tracer'), cx = cv.getContext('2d');
const VIEW = { x0: -0.25, x1: 0.75, z1: 460 / 720 }; // cm; 1 cm wide, same scale on both axes
function drawTracer(tracks, color = 'rgba(49,130,246,.28)') {
  const W = cv.width, H = cv.height, sx = W / (VIEW.x1 - VIEW.x0), sz = H / VIEW.z1;
  cx.clearRect(0, 0, W, H);
  const bands = [[0, 0.006, skinColor(state.fmel)], [0.006, 0.03, '#f6e3df'], [0.03, 0.2, '#f2dcd6'], [0.2, 1, '#f7efd9']];
  for (const [a, b, c] of bands) { cx.fillStyle = c; cx.fillRect(0, a * sz, W, Math.max(2, (b - a) * sz)); }
  cx.lineWidth = 1; cx.strokeStyle = color;
  for (const t of tracks) {
    cx.beginPath();
    for (let i = 0; i < t.length; i += 2) { const X = (t[i] - VIEW.x0) * sx, Z = t[i + 1] * sz; i ? cx.lineTo(X, Z) : cx.moveTo(X, Z); }
    cx.stroke();
  }
  // source and detectors
  cx.fillStyle = '#191f28'; cx.fillRect((0 - VIEW.x0) * sx - 8, 0, 16, 6);
  manifest.rings.forEach((r, i) => { cx.fillStyle = i === state.ring ? '#f04452' : '#8b95a1'; cx.fillRect((r[0] - VIEW.x0) * sx, 0, (r[1] - r[0]) * sx, 6); });
  cx.fillStyle = '#4e5968'; cx.font = '600 14px Pretendard, sans-serif';
  cx.fillText('LED', (0 - VIEW.x0) * sx - 12, 24);
  manifest.rings.forEach((r, i) => cx.fillText([2, 4, 6][i] + ' mm', ((r[0] + r[1]) / 2 - VIEW.x0) * sx - 18, 24));
  cx.fillText('1 mm', W - 64, H - 14); cx.fillRect(W - 64, H - 30, sx * 0.1, 3);
}
function photonStats() {
  const run = manifest.runs.find(r => r.nm === 660 && r.scale === 1);
  const ir = manifest.runs.find(r => r.nm === 940 && r.scale === 1);
  $('#mfp').textContent = (10000 / run.mus).toFixed(0) + ' µm';
  $('#photonStats').innerHTML = [
    ['Photons per run', (run.photons / 1e6).toFixed(0) + ' million'],
    ['Come back out (660 nm)', pct(run.Rd, 0) + '%'],
    ['Reach the 4 mm detector*', pct(run.rings[1].seen / run.photons, 1) + '% (660) · ' + pct(ir.rings[1].seen / ir.photons, 1) + '% (940)'],
    ['Reduced scattering', run.musp.toFixed(1) + ' / ' + ir.musp.toFixed(1) + ' cm⁻¹'],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  $('#tracerLegend').innerHTML = `<span><i style="background:${skinColor(state.fmel)}"></i>epidermis</span><span><i style="background:#f2dcd6"></i>dermis</span><span><i style="background:#f7efd9"></i>subcutis</span><span><i style="background:#f04452"></i>selected detector</span>`;
}
let worker = null;
$('#fire').onclick = () => {
  const btn = $('#fire'); btn.disabled = true; btn.textContent = 'Simulating...';
  worker ??= new Worker('./worker.js', { type: 'module' });
  const run = manifest.runs.find(r => r.nm === 660 && r.scale === 1);
  const t0 = performance.now();
  worker.onmessage = e => {
    const { tracks, seen, Rd } = e.data;
    drawTracer(tracks, 'rgba(240,68,82,.30)');
    $('#status').textContent = `Ran 300 photons in ${(performance.now() - t0).toFixed(0)} ms in your browser: ${pct(Rd, 0)}% came back out, ${seen} reached a detector ring.`;
    btn.disabled = false; btn.textContent = 'Fire 300 more';
  };
  worker.postMessage({ mua: run.mua, mus: run.mus, g: manifest.g, nIn: manifest.nTissue, photons: 300, seed: Math.floor(Math.random() * 1e9), zones: manifest.zones, rings: manifest.rings, track: 300, zCut: 3 });
};

// ---------- screen 2: try it ----------
const art = $('#artery'), tis = $('#tissue');
function placeArtery() { art.style.top = ((state.depthY - 13) * (tis.getBoundingClientRect().height / 300 || 1)) + 'px'; art.setAttribute('aria-valuenow', Math.round((state.depthY - 36) / 2.64)); }
let dragging = false;
function moveArtery(clientY) {
  const r = tis.getBoundingClientRect(), scale = 300 / r.height;
  state.depthY = Math.max(40, Math.min(286, (clientY - r.top) * scale));
  placeArtery(); renderTry();
}
art.addEventListener('pointerdown', e => { dragging = true; art.classList.add('drag'); art.setPointerCapture(e.pointerId); });
art.addEventListener('pointermove', e => dragging && moveArtery(e.clientY));
art.addEventListener('pointerup', () => { dragging = false; art.classList.remove('drag'); });
tis.addEventListener('pointerdown', e => { if (e.target !== art) { const r = tis.getBoundingClientRect(); state.depthY = Math.max(40, Math.min(286, (e.clientY - r.top) * 300 / r.height)); placeArtery(); renderTry(); } });
art.addEventListener('keydown', e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); state.depthY = Math.max(40, Math.min(286, state.depthY + (e.key === 'ArrowUp' ? -8 : 8))); placeArtery(); renderTry(); } });
$('#fmel').oninput = e => { state.fmel = +e.target.value; renderTry(); };
$('#sa').oninput = e => { state.sa = +e.target.value; renderTry(); };
$$('#sds button').forEach(b => b.onclick = () => { state.ring = +b.dataset.v; $$('#sds button').forEach(x => x.classList.toggle('on', x === b)); renderTry(); });

function renderTry() {
  if (!runs) return;
  const tisScale = tis.getBoundingClientRect().height / 300 || 1;
  art.style.top = ((state.depthY - 13) * tisScale) + 'px';
  for (const [sel, a, b] of [['.epi', 0, 36], ['.d1', 36, 96], ['.d2', 96, 200], ['.d3', 200, 300]]) { const el = tis.querySelector(sel); el.style.top = a * tisScale + 'px'; el.style.height = (b - a) * tisScale + 'px'; }
  const pulse = pulseFromY(state.depthY);
  const d = deviceReading(state.fmel, state.sa, pulse, state.ring);
  const light = deviceReading(0.02, state.sa, pulse, state.ring);
  const e = (d.spo2 - state.sa) * 100;
  $('#epiLayer').style.background = skinColor(state.fmel);
  $('#spo2').textContent = pct(d.spo2);
  $('#saTrue').textContent = pct(state.sa, 0);
  $('#fmelV').textContent = pct(state.fmel, 1) + '%';
  $('#saV').textContent = pct(state.sa, 0) + '%';
  const el = $('#err');
  el.textContent = Math.abs(e) < 0.25 ? 'reads correctly' : `${sign(e)} points ${e > 0 ? 'too high' : 'too low'}`;
  el.className = 'err ' + (e > 0.25 ? 'up' : e < -0.25 ? 'down' : '');
  $('#tryTitle').textContent = state.fmel < 0.07 ? 'Light skin: the device was calibrated on this.' : e > 0.25 ? 'Darker skin, same blood, higher reading.' : e < -0.25 ? 'Darker skin, same blood, lower reading.' : 'Darker skin, almost the same reading.';
  const occult = state.sa < 0.88 && d.spo2 >= 0.92;
  const depthName = pulse[1] > 0.99 ? 'superficial dermis only (extreme)' : pulse[3] > 0.99 ? 'subcutis only (extreme)' : pulse[1] > 0.6 ? 'mostly shallow' : pulse[3] > 0.6 ? 'mostly deep' : 'spread through the dermis';
  $('#tryKv').innerHTML = [
    ['Pulsating blood', depthName + ' (' + pulse.slice(1).map(v => Math.round(v * 100)).join(' / ') + ' %)'],
    ['Ratio R (red / infrared)', d.R.toFixed(3) + ' vs ' + light.R.toFixed(3) + ' light skin'],
    ['Same blood, light skin reads', pct(light.spo2) + '%'],
    ['Occult hypoxemia rule', occult ? '<b class="up">missed: true &lt;88, shows ≥92</b>' : 'not triggered'],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
}

// ---------- screen 3: bias chart ----------
const DEPTHS = [
  { key: 'shallow', pulse: [0, 1, 0, 0], color: '#f04452' },
  { key: 'whole dermis', pulse: [0, 1, 1, 0], color: '#fe9800' },
  { key: 'all layers', pulse: [0, 1, 1, 1], color: '#8b95a1' },
  { key: 'deep', pulse: [0, 0, 0, 1], color: '#3182f6' },
];
$$('#biasSa button').forEach(b => b.onclick = () => { state.biasSa = +b.dataset.v; $$('#biasSa button').forEach(x => x.classList.toggle('on', x === b)); renderBias(); });
function renderFinger() {
  const f = finger.results, e = (p, m) => f.find(x => x.pulse === p && x.melanin === m).err[1];
  const rng = p => { const v = ['pad, 30.5 %', 'pad, 10 % (palmar)', 'both faces, 30.5 %'].map(m => e(p, m)); return `${sign(Math.min(...v))} to ${sign(Math.max(...v))}`; };
  $('#fingerKv').innerHTML = [['Pulse only in superficial dermis', `<b class="up">${rng('superficial')}</b>`], ['Pulse in all layers', rng('all layers')], ['Pulse in deep dermis', rng('deep dermis')], ['Pulse in finger pulp', rng('pulp')], ['Calibration slope', `${Math.min(...f.map(x => x.line[1])).toFixed(0)}-${Math.max(...f.map(x => x.line[1])).toFixed(0)} (devices about 25)`]]
    .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
}
function renderBias() {
  if (!runs) return;
  renderFinger();
  const svg = $('#biasChart'), W = 640, H = 400, L = 56, R = 150, T = 24, B = 52;
  const fm = []; for (let f = 0.013; f <= 0.4301; f += 0.0278) fm.push(f);
  const series = DEPTHS.map(d => ({ ...d, pts: fm.map(f => [f, (deviceReading(f, state.biasSa, d.pulse, state.ring).spo2 - state.biasSa) * 100]) }));
  const ymax = Math.max(2, ...series.flatMap(s => s.pts.map(p => Math.abs(p[1])))) * 1.1;
  const X = f => L + (f - 0) / 0.45 * (W - L - R), Y = v => T + (ymax - v) / (2 * ymax) * (H - T - B);
  let s = '';
  // melanin range bands (Jacques 1998)
  for (const [lo, hi, lab] of [[0.013, 0.063, 'light'], [0.11, 0.16, 'moderate'], [0.18, 0.43, 'dark']])
    s += `<rect x="${X(lo)}" y="${T}" width="${X(hi) - X(lo)}" height="${H - T - B}" fill="#fff" opacity=".7"/><text x="${(X(lo) + X(hi)) / 2}" y="${H - B + 40}" text-anchor="middle">${lab}</text>`;
  for (let v = -Math.floor(ymax); v <= ymax; v += ymax > 6 ? 2 : 1) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 0 ? '#4e5968' : '#e5e8eb'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>`;
  for (const f of [0, 0.1, 0.2, 0.3, 0.4]) s += `<text x="${X(f)}" y="${H - B + 20}" text-anchor="middle">${f * 100}%</text>`;
  s += `<text x="${L}" y="14">reading error (points)</text><text x="${W - R}" y="${H - B + 20}" text-anchor="start" dx="8">melanin</text>`;
  series.forEach((se, i) => {
    s += `<polyline fill="none" stroke="${se.color}" stroke-width="3" stroke-linejoin="round" points="${se.pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ')}"/>`;
    const mark = [0.305, (deviceReading(0.305, state.biasSa, se.pulse, state.ring).spo2 - state.biasSa) * 100]; // Jacques mid "dark" value
    s += `<circle cx="${X(mark[0])}" cy="${Y(mark[1])}" r="5" fill="${se.color}"/><text x="${W - R + 12}" y="${T + 18 + i * 44}" style="fill:${se.color};font-weight:700">${sign(mark[1])}</text><text x="${W - R + 12}" y="${T + 36 + i * 44}">${se.key}</text>`;
  });
  s += `<text x="${W - R + 12}" y="${H - B + 40}">values at 30.5%</text><text x="${L + 6}" y="${Y(ymax) + 16}">reads too high</text><text x="${L + 6}" y="${Y(-ymax) - 8}">reads too low</text>`;
  svg.innerHTML = s;
  // mean path per zone, 4 mm detector, light vs dark
  const pl = (f, nm) => { const r = ratioR(runs['1.0'], state.ring, tissue(f, [0, 1, 1, 1]), state.biasSa); return (nm === 660 ? r.red : r.ir).meanL.map(v => v * 10); };
  const l660 = pl(0.02, 660), d660 = pl(0.305, 660), l940 = pl(0.02, 940), d940 = pl(0.305, 940);
  $('#pathShift').textContent = `${Math.round((1 - d660[1] / l660[1]) * 100)}% less`;
  $('#pathKv').innerHTML = [
    ['Red path, superficial dermis', `${l660[1].toFixed(2)} → <b class="down">${d660[1].toFixed(2)} mm</b>`],
    ['Red path, subcutis', `${l660[3].toFixed(2)} → <b class="up">${d660[3].toFixed(2)} mm</b>`],
    ['Infrared, superficial dermis', `${l940[1].toFixed(2)} → ${d940[1].toFixed(2)} mm`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  $('#pathNote').textContent = `Light 2% → dark 30.5% melanin, ${[2, 4, 6][state.ring]} mm detector, all three dermal layers pulsating.`;
  const si = results.biasMap[0].sa.indexOf(state.biasSa);
  const ends = results.biasMap.filter(b => b.fmel === 0.305 && b.ring === state.ring && (b.depth === 'superficial' || b.depth === 'deep'));
  $('#biasCi').textContent = si < 0 ? '' : 'Dark-skin end points with 95% bootstrap intervals (100 resamples of the photon tables) and an independent simulation run: ' +
    ends.map(b => `${b.depth === 'deep' ? 'deep' : 'shallow'} ${sign(b.err[si])} [${b.ci[si].map(v => v.toFixed(1)).join(', ')}], replicate ${sign(b.replicate[si])}`).join('; ') + '.' +
    (state.ring === 1 && (state.biasSa === 0.75 || state.biasSa === 0.88) ? ' Varying blood volume, venous share, scattering, epidermal melanin dose and the light-skin reference one at a time moves these to ' +
      ['superficial', 'deep'].map(d => { const v = results.sens.filter(x => x.depth === d).map(x => x.err[state.biasSa === 0.75 ? 0 : 1]); return `${d === 'deep' ? 'deep' : 'shallow'} ${sign(Math.min(...v))} to ${sign(Math.max(...v))}`; }).join(', ') + ': the sign never changes.' : '');
}

// ---------- screen 4: calibration experiment ----------
const METHODS = [
  { key: 'legacy', label: 'Light-skin calibration', color: '#b0b8c1' },
  { key: 'diverse', label: 'Diverse panel, R only', color: '#64a8ff' },
  { key: 'pigment', label: 'Diverse + pigment index', color: '#3182f6' },
];
$$('#fixMode button').forEach(b => b.onclick = () => { state.fixMode = b.dataset.v; $$('#fixMode button').forEach(x => x.classList.toggle('on', x === b)); renderFix(); });
function renderFix() {
  if (!results) return;
  const ex = results.experiment[state.fixMode], res = ex.results;
  const groups = ['light', 'moderate', 'dark'];
  const svg = $('#fixChart'), W = 640, H = 400, L = 56, T = 30, B = 70;
  const vals = METHODS.flatMap(m => groups.flatMap(g => [res[m.key].groups[g].biasLow, ...res[m.key].groups[g].biasLowCI]));
  const ymax = Math.ceil(Math.max(1, ...vals.map(Math.abs)) * 1.15 + 0.4);
  const Y = v => T + 10 + (ymax - v) / (2 * ymax) * (H - T - B - 10);
  const gw = (W - L - 20) / 3, bw = gw / 4.2;
  let s = `<text x="${L}" y="16">mean error at SaO2 70-87% (points), held-out subjects, 95% interval</text>`;
  for (let v = -Math.floor(ymax); v <= ymax; v += 1) s += `<line x1="${L}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 0 ? '#4e5968' : '#e5e8eb'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>`;
  groups.forEach((g, gi) => {
    METHODS.forEach((m, mi) => {
      const v = res[m.key].groups[g].biasLow, x = L + gi * gw + 14 + mi * (bw + 6);
      const ci = res[m.key].groups[g].biasLowCI;
      s += `<rect x="${x}" y="${Math.min(Y(v), Y(0))}" width="${bw}" height="${Math.max(1, Math.abs(Y(v) - Y(0)))}" rx="6" fill="${m.color}"/>`;
      s += `<line x1="${x + bw / 2}" x2="${x + bw / 2}" y1="${Y(ci[0])}" y2="${Y(ci[1])}" stroke="#333d4b" stroke-width="1.5"/><line x1="${x + bw / 2 - 5}" x2="${x + bw / 2 + 5}" y1="${Y(ci[0])}" y2="${Y(ci[0])}" stroke="#333d4b" stroke-width="1.5"/><line x1="${x + bw / 2 - 5}" x2="${x + bw / 2 + 5}" y1="${Y(ci[1])}" y2="${Y(ci[1])}" stroke="#333d4b" stroke-width="1.5"/>`;
      s += `<text x="${x + bw / 2}" y="${v >= 0 ? Math.min(Y(v), Y(ci[1])) - 6 : Math.max(Y(v), Y(ci[0])) + 16}" text-anchor="middle" style="fill:#333d4b;font-weight:700">${sign(v)}</text>`;
    });
    s += `<text x="${L + gi * gw + gw / 2}" y="${H - B + 24}" text-anchor="middle" style="font-weight:700;fill:#333d4b">${g} skin</text>`;
  });
  METHODS.forEach((m, mi) => s += `<rect x="${L + mi * 190}" y="${H - 24}" width="12" height="12" rx="3" fill="${m.color}"/><text x="${L + mi * 190 + 18}" y="${H - 14}">${m.label}</text>`);
  svg.innerHTML = s;
  const dk = k => res[k].groups.dark;
  const n = ex.n;
  const txt = {
    superficial: ['A pigment-aware calibration removes most of the melanin error.', `When every subject's pulse sits in the superficial dermis, a curve built on light skin reads dark skin ${sign(dk('legacy').biasLow)} points high at low saturation. Adding one number the device already measures, the infrared/red brightness ratio, brings it to ${sign(dk('pigment').biasLow)}. A diverse panel without it only gets to ${sign(dk('diverse').biasLow)}.`],
    deep: ['Same fix, opposite direction.', `With deep pulsation the light-skin curve reads dark skin ${sign(dk('legacy').biasLow)} points low. The pigment index pulls it to ${sign(dk('pigment').biasLow)}.`],
    mixed: ['When the pulse depth varies person to person, melanin is not the main error.', `Random depth per subject gives every group an RMS error of about ${dk('legacy').rmse.toFixed(1)} points, and the pigment index makes dark skin worse (${sign(dk('pigment').biasLow)}), because depth also changes the brightness ratio. Here a formula cannot replace testing on diverse people, consistent with the FDA's 2025 draft guidance asking for 150+ subjects across skin tones.`],
  }[state.fixMode];
  $('#fixTitle').textContent = txt[0]; $('#fixText').textContent = txt[1];
  $('#fixKv').innerHTML = [
    ['Virtual subjects', `${n}: half fit, half tested on an independent simulation run`],
    ['Dark skin RMS error', `${dk('legacy').rmse.toFixed(2)} → ${dk('pigment').rmse.toFixed(2)} points`],
    ['LED or contact drift 5 / 15 / 30%', state.fixMode === 'mixed' ? 'not tested' : results.drift.filter(d => d.mode === state.fixMode).map(d => sign(d.pigment)).join(' / ')],
    ['Adding a 530 nm LED', res['pigment+green'] ? `${sign(dk('pigment+green').biasLow + 0)} vs ${sign(dk('pigment').biasLow)} without it` : 'n/a'],
    ['Occult hypoxemia (true <88, shows ≥92)', `${dk('legacy').occult} of ${dk('legacy').lowN} dark-skin readings`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
}

// ---------- boot ----------
function render() {
  if (!runs) return;
  if (state.screen === 1) { drawTracer(manifest.runs.find(r => r.tracks).tracks); photonStats(); }
  if (state.screen === 2) renderTry();
  if (state.screen === 3) renderBias();
  if (state.screen === 4) renderFix();
  if (state.screen === 5) renderCompare();
}
window.addEventListener('resize', () => state.screen === 2 && renderTry());
function renderCompare() {
  if (!results) return;
  const L = results.lines, b = results.bickler, at = (d, ring) => results.biasMap.find(x => x.depth === d && x.ring === ring && x.fmel === 0.305).err[0];
  $('#compare').innerHTML = [
    ['Light-skin calibration line, this model (4 mm)', L.filter(l => l.sds === 4).map(l => `${{ superficial: 'shallow', dermal: 'dermis', all: 'all layers', deep: 'deep only' }[l.depth]} ${l.a.toFixed(1)} - ${l.b.toFixed(1)}R`).join(' · ')],
    ['Published calibration lines', 'commercial approx. 110 - 25R; reflectance MC, Al-Halawani 2025: 110.8 - 30.0R'],
    ['Dark minus light skin, measured', `+${b.devices.Nonin} to +${b.devices.Nellcor} points, 3 finger (transmission) oximeters, SaO2 60-70% (Bickler 2005)`],
    ...(finger ? [['Dark minus light skin, finger-clip model (same geometry)', (() => { const fr = p => finger.results.filter(x => x.pulse === p).map(x => x.err[0]); const rg = v => `${sign(Math.min(...v))} to ${sign(Math.max(...v))}`; return `SaO2 70%: ${rg(fr('superficial'))} if the pulse is confined to the superficial dermis; ${rg(fr('all layers'))} if all layers pulse`; })()]] : []),
    ['Reflectance model (different geometry, not directly comparable)', `SaO2 70%: shallow pulse ${sign(at('superficial', 0))} to ${sign(at('superficial', 1))}, deep pulse ${sign(at('deep', 0))} to ${sign(at('deep', 1))} (2-4 mm)`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
}
$('#links').innerHTML = [['Source code', REPO], ['README and methods', REPO + '#readme'], ['Sjoding et al. 2020', 'https://doi.org/10.1056/NEJMc2029240'], ['FDA draft guidance 2025', 'https://www.fda.gov/media/184896/download'], ['Jacques 1998 skin optics', 'https://omlc.org/news/jan98/skinoptics.html'], ['Prahl hemoglobin data', 'https://omlc.org/spectra/hemoglobin/summary.html']].map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join('');

(async () => {
  const t0 = performance.now();
  manifest = await (await fetch('data/manifest.json')).json();
  manifest.runs = manifest.runs.filter(r => r.scale === 1 || r.tracks);
  runs = await loadRuns({ runs: manifest.runs.filter(r => r.scale === 1) }, async f => (await fetch('data/' + f)).arrayBuffer());
  results = await (await fetch('data/results.json')).json();
  finger = await (await fetch('data/finger.json')).json();
  $('#status').textContent = `Loaded ${manifest.runs.length} photon tables (${(manifest.photonsPerRun / 1e6).toFixed(0)} M photons each) in ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  placeArtery();
  const start = { '#photons': 1, '#try': 2, '#depth': 3, '#fix': 4, '#method': 5 }[location.hash] ?? 0;
  go(start);
})();
