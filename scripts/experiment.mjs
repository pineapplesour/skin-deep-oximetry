// Run the analyses shown in the app and README; writes site/data/results.json
// usage: node scripts/experiment.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadRuns } from '../src/data.js';
import { DEFAULT_TISSUE, ratioR, polyfit, polyval } from '../src/oximetry.js';
import { experiment } from '../src/population.js';

const D = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'data');
const manifest = JSON.parse(readFileSync(join(D, 'manifest.json')));
const runs = await loadRuns(manifest, f => readFileSync(join(D, f)).buffer.slice(0));
const set = runs['1.0'];
const SAS = []; for (let s = 70; s <= 100; s += 2) SAS.push(s / 100);
export const PULSE_PRESETS = { superficial: [0, 1, 0, 0], dermal: [0, 1, 1, 0], deep: [0, 0, 0, 1], mixed: [0, 1, 1, 1] };
const FMEL = [0.02, 0.06, 0.135, 0.25, 0.305, 0.43];

// 1) bias map: melanin-only error of a light-skin calibration, per pulsating depth and detector distance
const biasMap = [];
for (const [depth, pulse] of Object.entries(PULSE_PRESETS)) for (let ring = 0; ring < 3; ring++) {
  const T = f => ({ ...DEFAULT_TISSUE, fmel: f, pulse });
  const c = polyfit(SAS.map(s => ratioR(set, ring, T(0.02), s).R), SAS, 2);
  for (const f of FMEL) biasMap.push({ depth, ring, sds: [2, 4, 6][ring], fmel: f,
    err: [0.75, 0.88, 0.97].map(s => +((polyval(c, ratioR(set, ring, T(f), s).R) - s) * 100).toFixed(2)) });
}
// 2) why: mean path in each zone at 660 / 940 nm, light vs dark
const paths = {};
for (const f of [0.02, 0.305]) for (const nm of [660, 940]) {
  const t = { ...DEFAULT_TISSUE, fmel: f };
  const r = ratioR(set, 1, t, 0.9); paths[`${nm}_${f}`] = (nm === 660 ? r.red : r.ir).meanL.map(x => +(x * 10).toFixed(3)); // mm
}
// 3) virtual-subject calibration experiment (4 mm detector)
const t0 = Date.now();
const exp = {};
for (const mode of ['mixed', 'superficial', 'deep']) {
  exp[mode] = experiment(runs, { ring: 1, n: 300, seed: 7, pulseMode: mode === 'mixed' ? 'mixed' : PULSE_PRESETS[mode] });
  for (const [m, r] of Object.entries(exp[mode].results)) console.log(mode, m.padEnd(14), Object.entries(r.groups).map(([g, v]) => `${g} bias ${v.bias.toFixed(2)} low ${v.biasLow.toFixed(2)} rmse ${v.rmse.toFixed(2)} occult ${v.occult}/${v.lowN}`).join(' | '));
}
console.log('experiment', ((Date.now() - t0) / 1000).toFixed(0), 's');
writeFileSync(join(D, 'results.json'), JSON.stringify({ generated: new Date().toISOString(), photonsPerRun: manifest.photonsPerRun, biasMap, paths, experiment: exp }, null, 1));
for (const b of biasMap.filter(b => b.fmel === 0.305)) console.log(b.depth.padEnd(12), b.sds + 'mm', b.err.join(' / '));
console.log(paths);
