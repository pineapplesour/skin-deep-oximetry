// Run every analysis shown in the app and README; writes site/data/results.json
// usage: node scripts/experiment.mjs
//   needs site/data (seed 0 tables) and data-b (independent replicate:  node scripts/simulate.mjs 2000000 8 1 data-b)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadRuns } from '../src/data.js';
import { DEFAULT_TISSUE, ratioR, polyfit, polyval } from '../src/oximetry.js';
import { experiment } from '../src/population.js';
import { rng } from '../src/mc.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = async dir => {
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  return { manifest: m, runs: await loadRuns(m, f => readFileSync(join(dir, f)).buffer.slice(0)) };
};
const A = await load(join(ROOT, 'site', 'data'));
if (!existsSync(join(ROOT, 'data-b', 'manifest.json'))) { console.error('missing data-b: run  node scripts/simulate.mjs 2000000 8 1 data-b'); process.exit(1); }
const Bt = await load(join(ROOT, 'data-b'));
const SAS = []; for (let s = 70; s <= 100; s += 2) SAS.push(s / 100);
const PULSE = { superficial: [0, 1, 0, 0], dermal: [0, 1, 1, 0], all: [0, 1, 1, 1], deep: [0, 0, 0, 1] };
const FMEL = [0.02, 0.06, 0.135, 0.25, 0.305, 0.43];
const SA_SHOW = [0.70, 0.75, 0.88, 0.97];
const r2 = x => +x.toFixed(2);

function biasTable(set, fmels = FMEL) {
  const out = [];
  for (const [depth, pulse] of Object.entries(PULSE)) for (let ring = 0; ring < 3; ring++) {
    const T = f => ({ ...DEFAULT_TISSUE, fmel: f, pulse });
    const c = polyfit(SAS.map(s => ratioR(set, ring, T(0.02), s).R), SAS, 2);
    for (const f of fmels) out.push({ depth, ring, sds: [2, 4, 6][ring], fmel: f, err: SA_SHOW.map(s => (polyval(c, ratioR(set, ring, T(f), s).R) - s) * 100) });
  }
  return out;
}
/** bootstrap: resample stored photons (with replacement) in every table */
function resample(set, r) {
  const out = {};
  for (const [nm, run] of Object.entries(set)) out[nm] = { ...run, rings: run.rings.map(ring => {
    const n = ring.data.length / 5, d = new Float32Array(ring.data.length);
    for (let i = 0; i < n; i++) { const j = Math.floor(r() * n); d.set(ring.data.subarray(j * 5, j * 5 + 5), i * 5); }
    return { ...ring, data: d };
  }) };
  return out;
}

// 1) bias map with 95 % bootstrap intervals and an independent-seed replicate
const t0 = Date.now();
const base = biasTable(A.runs['1.0']);
const rep = biasTable(Bt.runs['1.0']);
const NB = 100, r = rng(2024), boots = [];
for (let b = 0; b < NB; b++) boots.push(biasTable(resample(A.runs['1.0'], r), [0.02, 0.305]));
const biasMap = base.map((row, i) => {
  const o = { depth: row.depth, ring: row.ring, sds: row.sds, fmel: row.fmel, sa: SA_SHOW, err: row.err.map(r2), replicate: rep[i].err.map(r2) };
  if (row.fmel === 0.305) {
    const k = boots[0].findIndex(x => x.depth === row.depth && x.ring === row.ring && x.fmel === 0.305);
    o.ci = SA_SHOW.map((_, s) => { const v = boots.map(bt => bt[k].err[s]).sort((a, b) => a - b); return [r2(v[Math.floor(0.025 * NB)]), r2(v[Math.floor(0.975 * NB) - 1])]; });
  }
  return o;
});
console.log('bias map + bootstrap', ((Date.now() - t0) / 1000).toFixed(0), 's');

// 2) mean path per zone (mm), light vs dark, all three dermal layers pulsating, SaO2 75 %, every detector distance
const paths = [];
for (let ring = 0; ring < 3; ring++) for (const f of [0.02, 0.305]) {
  const rr = ratioR(A.runs['1.0'], ring, { ...DEFAULT_TISSUE, fmel: f }, 0.75);
  paths.push({ sds: [2, 4, 6][ring], fmel: f, red: rr.red.meanL.map(x => r2(x * 10)), ir: rr.ir.meanL.map(x => r2(x * 10)) });
}

// 3) light-skin calibration line vs published curves (linear fit SaO2[%] = a - b R over 70-100 %)
const lines = [];
for (const [depth, pulse] of Object.entries(PULSE)) for (const ring of [0, 1, 2]) {
  const xs = SAS.map(s => ratioR(A.runs['1.0'], ring, { ...DEFAULT_TISSUE, fmel: 0.02, pulse }, s).R);
  const c = polyfit(xs, SAS.map(s => s * 100), 1);
  lines.push({ depth, sds: [2, 4, 6][ring], a: r2(c[0]), b: r2(-c[1]), Rrange: [r2(Math.min(...xs)), r2(Math.max(...xs))] });
}

// 4) virtual-subject calibration experiment; test subjects read from the independent replicate tables
const exp = {};
for (const mode of ['superficial', 'deep', 'mixed']) {
  exp[mode] = experiment(A.runs, { ring: 1, n: 300, seed: 7, pulseMode: mode === 'mixed' ? 'mixed' : PULSE[mode], testRuns: Bt.runs });
  for (const [m, x] of Object.entries(exp[mode].results)) console.log(mode, m.padEnd(14), Object.entries(x.groups).map(([g, v]) => `${g} ${v.biasLow.toFixed(2)} [${v.biasLowCI.map(c => c.toFixed(2)).join(',')}] rmse ${v.rmse.toFixed(2)} occ ${v.occult}/${v.lowN} max ${v.maxErr.toFixed(1)}`).join(' | '));
}
// 5) how much LED / contact drift can the pigment index tolerate?
const drift = [];
for (const ledSd of [0.05, 0.15, 0.30]) for (const mode of ['superficial', 'deep']) {
  const e = experiment(A.runs, { ring: 1, n: 300, seed: 7, pulseMode: PULSE[mode], testRuns: Bt.runs, ledSd, boot: 200 });
  const g = k => e.results[k].groups.dark;
  drift.push({ ledSd, mode, legacy: r2(g('legacy').biasLow), diverse: r2(g('diverse').biasLow), pigment: r2(g('pigment').biasLow), pigmentCI: g('pigment').biasLowCI.map(r2), rmseDiverse: r2(g('diverse').rmse), rmsePigment: r2(g('pigment').rmse) });
}
console.table(drift);

// 6) sensitivity: one tissue parameter at a time, dark (30.5 %) vs a light-skin (2 %) calibration, 4 mm, SaO2 75 / 88 %
const sens = [];
{
  const ring = 1, base = { ...DEFAULT_TISSUE };
  const variants = [
    ['baseline', {}, '1.0', 1, 0.02],
    ['blood volume x0.5', { blood: base.blood.map(b => b * 0.5) }, '1.0', 1, 0.02],
    ['blood volume x2', { blood: base.blood.map(b => b * 2) }, '1.0', 1, 0.02],
    ['venous share 0.5', { venousShare: 0.5 }, '1.0', 1, 0.02],
    ['venous share 0.9', { venousShare: 0.9 }, '1.0', 1, 0.02],
    ['SaO2 - SvO2 = 15', { avDiff: 0.15 }, '1.0', 1, 0.02],
    ['SaO2 - SvO2 = 35', { avDiff: 0.35 }, '1.0', 1, 0.02],
    ['scattering x0.8', {}, '0.8', 1, 0.02],
    ['scattering x1.2', {}, '1.2', 1, 0.02],
    ['melanin dose x0.67 (thinner epidermis)', {}, '1.0', 0.67, 0.02],
    ['melanin dose x1.67 (thicker epidermis)', {}, '1.0', 1.67, 0.02],
    ['light reference 1.3 %', {}, '1.0', 1, 0.013],
    ['light reference 6.3 %', {}, '1.0', 1, 0.063],
    ['subcutis blood 0.5 % (fat-like)', { blood: [0, 0.01, 0.005, 0.005] }, '1.0', 1, 0.02],
    ['subcutis +0.1 /cm at 940 nm (water, lipid)', { extraMua: { 940: [0, 0, 0, 0.1] } }, '1.0', 1, 0.02],
  ];
  for (const [depth, pulse] of Object.entries(PULSE)) for (const [name, over, sc, dose, ref] of variants) {
    const T = f => ({ ...base, ...over, fmel: f, pulse });
    const set = A.runs[sc];
    const c = polyfit(SAS.map(s => ratioR(set, ring, T(ref), s).R), SAS, 2);
    sens.push({ depth, name, err: [0.75, 0.88].map(s => r2((polyval(c, ratioR(set, ring, T(Math.min(0.6, 0.305 * dose)), s).R) - s) * 100)) });
  }
  for (const d of Object.keys(PULSE)) { const v = sens.filter(x => x.depth === d); console.log(d, 'range at 75%:', Math.min(...v.map(x => x.err[0])), Math.max(...v.map(x => x.err[0]))); }
}

// 7) comparison with measured data: dark minus light skin bias, finger probes, SaO2 60-70 % (Bickler et al. 2005)
const bickler = { source: 'Bickler, Feiner & Severinghaus, Anesthesiology 2005;102:715', sao2: '60-70%', devices: { Nonin: 2.35, Novametrix: 3.38, Nellcor: 4.30 } };

writeFileSync(join(ROOT, 'site', 'data', 'results.json'), JSON.stringify({ generated: new Date().toISOString(), photonsPerRun: A.manifest.photonsPerRun, bootstrapReps: NB, biasMap, paths, lines, experiment: exp, drift, sens, bickler }, null, 1));
for (const b of biasMap.filter(b => b.fmel === 0.305)) console.log(b.depth.padEnd(12), b.sds + 'mm', b.err.join(' / '), 'rep', b.replicate.join(' / '), 'ci', JSON.stringify(b.ci));
console.log(JSON.stringify(paths)); console.table(lines);
console.log('total', ((Date.now() - t0) / 1000).toFixed(0), 's');
