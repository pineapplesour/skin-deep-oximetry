// Finger transmission probe (the hospital clip): LED on the nail side, detector on the finger pad.
// A 10 mm slab with skin layers on both faces; melanin can sit on the pad (detector) side, the nail
// side, or both. Same perturbation method as the reflectance model, 7 depth zones.
// usage: node scripts/finger.mjs [photons=4000000] [threads=8] [seedOffset=0]
// writes site/data/finger.json (results) and site/data/finger_<nm>.bin (photon tables)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { simulate } from '../src/mc.js';
import { muspDermis, muaSkinBaseline, muaBlood, muaEpidermis } from '../src/optics.js';
import { polyfit, polyval } from '../src/oximetry.js';

const D = 1.0; // cm
export const FZONES = [0.006, 0.03, 0.2, D - 0.2, D - 0.03, D - 0.006];
// zone: 0 nail-side epidermis | 1 nail-side superficial dermis | 2 nail-side deep dermis | 3 pulp
//       4 pad-side deep dermis | 5 pad-side superficial dermis | 6 pad-side epidermis
const BLOOD = [0, 0.01, 0.005, 0.02, 0.005, 0.01, 0];
const DETECTOR = [[0, 0.3]]; // 3 mm radius window opposite the LED
const G = 0.9, N_TISSUE = 1.4;

if (!isMainThread) {
  const r = simulate(workerData);
  parentPort.postMessage({ Tt: r.Tt, ring: { seen: r.bottomRings[0].seen, data: Array.from(r.bottomRings[0].data) } });
} else {
  const total = Number(process.argv[2] ?? 4e6), threads = Number(process.argv[3] ?? 8), seedOff = Number(process.argv[4] ?? 0);
  const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'data');
  const tables = {};
  const t0 = Date.now();
  for (const nm of [660, 940]) {
    const file = join(OUT, `finger_${nm}${seedOff ? '_s' + seedOff : ''}.bin`);
    const per = Math.ceil(total / threads);
    const parts = await Promise.all(Array.from({ length: threads }, (_, k) => new Promise((res, rej) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: {
        mua: muaSkinBaseline(nm), mus: muspDermis(nm) / (1 - G), g: G, nIn: N_TISSUE, nOut: 1, thickness: D,
        photons: per, seed: 50000 + nm * 31 + k + 7919 * seedOff, zones: FZONES, bottomRings: DETECTOR, rings: [], maxStore: Math.ceil(40000 / threads) } });
      w.on('message', res); w.on('error', rej);
    })));
    const chunks = parts.map(p => { const d = Float32Array.from(p.ring.data); const f = p.ring.seen / (d.length / 8 || 1); for (let j = 0; j < d.length; j += 8) d[j] *= f; return d; });
    const data = new Float32Array(chunks.reduce((s, c) => s + c.length, 0)); let o = 0; for (const c of chunks) { data.set(c, o); o += c.length; }
    writeFileSync(file, Buffer.from(data.buffer));
    tables[nm] = { photons: per * threads, seen: parts.reduce((s, p) => s + p.ring.seen, 0), data, Tt: parts.reduce((s, p) => s + p.Tt, 0) / threads };
    console.log(nm, 'Tt', tables[nm].Tt.toFixed(4), 'detected', tables[nm].seen, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }

  // ---- readings ----
  function measure(nm, sa, melPad, melNail, pulse) {
    const base = muaSkinBaseline(nm), sv = Math.max(0, sa - 0.25), mb = muaBlood(nm, 0.25 * sa + 0.75 * sv);
    const mua = BLOOD.map(b => b * mb + (1 - b) * base);
    mua[0] = muaEpidermis(nm, melNail); mua[6] = muaEpidermis(nm, melPad);
    const art = muaBlood(nm, sa) - base, a = tables[nm].data;
    let sw = 0; const sl = new Float64Array(7);
    for (let i = 0; i < a.length; i += 8) {
      let e = 0; for (let k = 0; k < 7; k++) e += (mua[k] - base) * a[i + 1 + k];
      const w = a[i] * Math.exp(-e); sw += w; for (let k = 0; k < 7; k++) sl[k] += w * a[i + 1 + k];
    }
    let acdc = 0; for (let k = 0; k < 7; k++) acdc += pulse[k] * art * sl[k] / sw;
    return { acdc, meanL: Array.from(sl, v => v / sw * 10) };
  }
  const R = (sa, mp, mn, pulse) => measure(660, sa, mp, mn, pulse).acdc / measure(940, sa, mp, mn, pulse).acdc;
  const SAS = []; for (let s = 70; s <= 100; s += 2) SAS.push(s / 100);
  const PULSES = {
    superficial: [0, 1, 0, 0, 0, 1, 0],
    'deep dermis': [0, 0, 1, 0, 1, 0, 0],
    pulp: [0, 0, 0, 1, 0, 0, 0],
    'all layers': [0, 1, 1, 1, 1, 1, 0],
  };
  // where the melanin is: pad (detector side) at the full dark value, pad at a third of it (palmar skin is
  // less pigmented than dorsal skin), or both faces (nail-bed pigment is uncommon; an upper bound)
  const PLACES = { 'pad, 30.5 %': [0.305, 0.02], 'pad, 10 % (palmar)': [0.10, 0.02], 'both faces, 30.5 %': [0.305, 0.305] };
  const res = [];
  for (const [pname, pulse] of Object.entries(PULSES)) {
    const xs = SAS.map(s => R(s, 0.02, 0.02, pulse));
    const c = polyfit(xs, SAS, 2), lin = polyfit(xs, SAS.map(s => s * 100), 1);
    for (const [place, [mp, mn]] of Object.entries(PLACES))
      res.push({ pulse: pname, melanin: place, err: [0.70, 0.75, 0.88, 0.97].map(s => +((polyval(c, R(s, mp, mn, pulse)) - s) * 100).toFixed(2)), line: [+lin[0].toFixed(1), +(-lin[1]).toFixed(1)] });
  }
  console.table(res.map(r => ({ pulse: r.pulse, melanin: r.melanin, e70: r.err[0], e75: r.err[1], e88: r.err[2], e97: r.err[3], line: `${r.line[0]} - ${r.line[1]}R` })));
  const paths = { light: measure(660, 0.75, 0.02, 0.02, PULSES.superficial).meanL.map(v => +v.toFixed(2)), dark: measure(660, 0.75, 0.305, 0.02, PULSES.superficial).meanL.map(v => +v.toFixed(2)) };
  console.log('660 nm mean path (mm) per zone, light vs dark pad', paths);
  const fileOut = join(OUT, seedOff ? `finger_s${seedOff}.json` : 'finger.json');
  writeFileSync(fileOut, JSON.stringify({ generated: new Date().toISOString(), thickness: D, zones: FZONES, blood: BLOOD, detector: DETECTOR, photons: tables[660].photons,
    detected: { 660: tables[660].seen, 940: tables[940].seen }, Tt: { 660: tables[660].Tt, 940: tables[940].Tt }, results: res, paths }, null, 1));
}
