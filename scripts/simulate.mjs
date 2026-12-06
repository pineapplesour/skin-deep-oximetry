// Precompute the Monte Carlo photon tables used by the web app.
// usage: node scripts/simulate.mjs [photonsPerRun=2000000] [threads=8] [seedOffset=0] [outDir=site/data]
//   seedOffset != 0 gives an independent replicate (used as held-out test tables by scripts/experiment.mjs)
// writes site/data/manifest.json and site/data/run_<nm>_s<scale>.bin (Float32: W,L0,L1,L2,L3 per photon)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { simulate } from '../src/mc.js';
import { muspDermis, muaSkinBaseline } from '../src/optics.js';
import { ZONES } from '../src/oximetry.js';

const G = 0.9, N_TISSUE = 1.4;
const RINGS = [[0.15, 0.25], [0.35, 0.45], [0.55, 0.65]]; // source-detector distance 2, 4, 6 mm
const WAVELENGTHS = [530, 660, 940];
const SCALES = [0.8, 1.0, 1.2];       // inter-subject scattering variation
const MAX_STORE = 24000;              // stored photons per ring per run (unbiased reservoir subset)
const Z_CUT = 3;                      // cm, photons deeper than this never return to a 6 mm ring in practice

if (isMainThread) {
  const total = Number(process.argv[2] ?? 2e6), threads = Number(process.argv[3] ?? 8), seedOff = Number(process.argv[4] ?? 0);
  const here = dirname(fileURLToPath(import.meta.url));
  const out = process.argv[5] ? resolve(process.cwd(), process.argv[5]) : join(here, '..', 'site', 'data'); mkdirSync(out, { recursive: true });
  const manifest = { generated: new Date().toISOString(), g: G, nTissue: N_TISSUE, zones: ZONES, rings: RINGS, photonsPerRun: total, seedOffset: seedOff, zCut: Z_CUT, runs: [] };
  const t0 = Date.now();
  for (const nm of WAVELENGTHS) for (const sc of SCALES) {
    const mus = sc * muspDermis(nm) / (1 - G), mua = muaSkinBaseline(nm);
    const per = Math.ceil(total / threads);
    const parts = await Promise.all(Array.from({ length: threads }, (_, k) => new Promise((res, rej) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: {
        mua, mus, g: G, nIn: N_TISSUE, nOut: 1, photons: per, seed: 1000 * nm + Math.round(100 * sc) * 17 + k + 7919 * seedOff,
        zones: ZONES, rings: RINGS, maxStore: Math.ceil(MAX_STORE / threads), zCut: Z_CUT,
        radialBins: { dr: 0.01, n: 100 }, track: nm === 660 && sc === 1 && k === 0 ? 160 : 0 } });
      w.on('message', res); w.on('error', rej);
    })));
    const N = per * threads;
    const rings = RINGS.map((r, i) => {
      const chunks = parts.map(p => { const ring = p.rings[i]; const f = ring.seen / (ring.data.length / 5 || 1); const d = Float32Array.from(ring.data); for (let j = 0; j < d.length; j += 5) d[j] *= f; return d; });
      const len = chunks.reduce((s, c) => s + c.length, 0); const d = new Float32Array(len); let o = 0; for (const c of chunks) { d.set(c, o); o += c.length; }
      return { r, seen: parts.reduce((s, p) => s + p.rings[i].seen, 0), data: d };
    });
    const file = `run_${nm}_s${sc.toFixed(1)}.bin`;
    const buf = Buffer.concat(rings.map(r => Buffer.from(r.data.buffer)));
    writeFileSync(join(out, file), buf);
    const avg = k => parts.reduce((s, p) => s + p[k], 0) / threads;
    const radial = parts[0].radial.map((_, b) => parts.reduce((s, p) => s + p.radial[b], 0) / threads);
    manifest.runs.push({ nm, scale: sc, mua, mus, musp: mus * (1 - G), photons: N, file,
      rings: rings.map(r => ({ r: r.r, seen: r.seen, stored: r.data.length / 5 })),
      Rd: avg('Rd'), A: avg('A'), lost: avg('lost'), Rsp: parts[0].Rsp, radial,
      tracks: parts[0].tracks.length ? parts[0].tracks.map(t => t.map(v => Math.round(v * 1e4) / 1e4)) : undefined });
    console.log(nm, sc, 'Rd', avg('Rd').toFixed(4), 'rings', rings.map(r => r.seen).join('/'), `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
} else {
  const r = simulate(workerData);
  parentPort.postMessage({ ...r, rings: r.rings.map(x => ({ ...x, data: Array.from(x.data) })) });
}
