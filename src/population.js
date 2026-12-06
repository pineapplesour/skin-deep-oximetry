// Virtual-subject experiment: how much of a reading error does melanin cause, and can a
// pigment-aware calibration remove it?  Every subject differs in melanin, blood content,
// scattering and in where the pulsating (arterial) blood sits.  Deterministic (seeded).
import { rng } from './mc.js';
import { DEFAULT_TISSUE, measure, linfit } from './oximetry.js';

// dense just below 88 % so the occult-hypoxemia rule (true < 88 %, shown >= 92 %) can actually be triggered
export const SAO2_GRID = [0.70, 0.75, 0.80, 0.84, 0.86, 0.87, 0.88, 0.90, 0.92, 0.94, 0.96, 0.98, 1.00];
export const GROUPS = [
  { key: 'light', lo: 0.013, hi: 0.063 },
  { key: 'moderate', lo: 0.11, hi: 0.16 },
  { key: 'dark', lo: 0.18, hi: 0.43 },
];

function gauss(r) { return Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()); }

/** draw n subjects; pulseMode: 'mixed' (random depth mix) or a fixed pulse vector */
export function makeSubjects(n, seed = 7, pulseMode = 'mixed') {
  const r = rng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const grp = GROUPS[i % 3];
    const fmel = grp.lo + (grp.hi - grp.lo) * r();
    const lb = () => Math.exp(0.35 * gauss(r)); // +-35 % (log-normal) blood variation
    const blood = [0, 0.01 * lb(), 0.005 * lb(), 0.02 * lb()];
    const scale = [0.8, 1.0, 1.2][Math.floor(r() * 3)];
    let pulse;
    if (pulseMode === 'mixed') { const a = r(), b = r(), c = r(); const s = a + b + c; pulse = [0, a / s, b / s, c / s]; }
    else pulse = pulseMode.slice();
    out.push({ id: i, group: grp.key, fmel, blood, scale, pulse,
      venousShare: 0.65 + 0.2 * r(), avDiff: 0.2 + 0.1 * r(),
      noise: { led660: gauss(r), led940: gauss(r), led530: gauss(r) } }); // unit normals, scaled by ledSd
  }
  return out;
}

/** simulated device readout for one subject at one SaO2 */
export function reading(runs, ring, subj, sa, rNoise = 0, ledSd = 0.05) {
  const t = { ...DEFAULT_TISSUE, fmel: subj.fmel, blood: subj.blood, pulse: subj.pulse, venousShare: subj.venousShare, avDiff: subj.avDiff };
  const set = runs[subj.scale.toFixed(1)];
  const red = measure(set[660].rings[ring], set[660].photons, 660, t, sa, Math.exp(ledSd * subj.noise.led660));
  const ir = measure(set[940].rings[ring], set[940].photons, 940, t, sa, Math.exp(ledSd * subj.noise.led940));
  const out = { sa, R: (red.acdc / ir.acdc) * (1 + rNoise), pi: Math.log(ir.dc / red.dc) };
  if (set[530]) { const gr = measure(set[530].rings[ring], set[530].photons, 530, t, sa, Math.exp(ledSd * subj.noise.led530)); out.pi2 = Math.log(ir.dc / gr.dc); }
  return out;
}

const feats = {
  R: x => [1, x.R, x.R * x.R],
  'R+PI': x => [1, x.R, x.R * x.R, x.pi, x.pi * x.R],
  'R+PI+green': x => [1, x.R, x.R * x.R, x.pi, x.pi * x.R, x.pi2, x.pi2 * x.R],
};

/**
 * Full experiment.  Returns per-method, per-group error statistics on held-out subjects.
 *  methods: 'legacy' = R-only curve fitted on light-skinned training subjects (how older devices were calibrated)
 *           'diverse' = R-only curve fitted on all training subjects (diverse calibration panel)
 *           'pigment' = R + pigment index ln(DC940/DC660), all training subjects
 *           'pigment+green' = adds a 530 nm DC ratio
 */
export function experiment(runs, { ring = 1, n = 300, seed = 7, pulseMode = 'mixed', rNoiseSd = 0.01, ledSd = 0.05, testRuns = runs, boot = 500 } = {}) {
  // Training subjects are read from `runs`; held-out test subjects from `testRuns`, which can be photon
  // tables from an independent Monte Carlo run (different seed), so the test also carries fresh MC noise.
  const subs = makeSubjects(n, seed, pulseMode);
  const r = rng(seed + 1);
  const rows = [];
  for (const s of subs) {
    const train = s.id % 2 === 0;
    for (const sa of SAO2_GRID) rows.push({ ...reading(train ? runs : testRuns, ring, s, sa, rNoiseSd * gauss(r), ledSd), group: s.group, train, fmel: s.fmel, sid: s.id });
  }
  const train = rows.filter(x => x.train), test = rows.filter(x => !x.train);
  const fit = (rowsIn, f) => linfit(rowsIn.map(f), rowsIn.map(x => x.sa));
  const models = {
    legacy: { f: feats.R, b: fit(train.filter(x => x.group === 'light'), feats.R) },
    diverse: { f: feats.R, b: fit(train, feats.R) },
    pigment: { f: feats['R+PI'], b: fit(train, feats['R+PI']) },
  };
  if (rows[0].pi2 !== undefined) models['pigment+green'] = { f: feats['R+PI+green'], b: fit(train, feats['R+PI+green']) };
  const res = {};
  for (const [name, m] of Object.entries(models)) {
    const pred = x => m.f(x).reduce((s, v, j) => s + v * m.b[j], 0);
    res[name] = { coef: m.b, groups: {} };
    for (const g of GROUPS) {
      const ts = test.filter(x => x.group === g.key);
      const err = ts.map(x => (pred(x) - x.sa) * 100);
      const mean = err.reduce((a, b) => a + b, 0) / err.length;
      const rmse = Math.sqrt(err.reduce((a, b) => a + b * b, 0) / err.length);
      // occult hypoxemia: true SaO2 < 88 % while the device shows >= 92 % (Sjoding et al. 2020 definition)
      const low = ts.filter(x => x.sa < 0.88);
      const occult = low.filter(x => pred(x) >= 0.92).length;
      const lowSat = ts.map((x, i) => [x, err[i]]).filter(([x]) => x.sa < 0.88); // SaO2 70-87 %
      // 95 % bootstrap interval of the low-saturation mean error, resampling test subjects
      const per = new Map(); lowSat.forEach(([x, e]) => { const v = per.get(x.sid) ?? []; v.push(e); per.set(x.sid, v); });
      const subjMeans = [...per.values()].map(v => v.reduce((a, b) => a + b, 0) / v.length);
      const rb = rng(seed + 99), bs = [];
      for (let k = 0; k < boot; k++) { let t = 0; for (let j = 0; j < subjMeans.length; j++) t += subjMeans[Math.floor(rb() * subjMeans.length)]; bs.push(t / subjMeans.length); }
      bs.sort((a, b) => a - b);
      res[name].groups[g.key] = { n: ts.length, subjects: per.size, bias: mean, rmse, occult, lowN: low.length,
        biasLow: lowSat.reduce((a, [, e]) => a + e, 0) / lowSat.length,
        biasLowCI: [bs[Math.floor(0.025 * boot)], bs[Math.floor(0.975 * boot)]],
        maxErr: Math.max(...err),
        byS: SAO2_GRID.map(sa => { const e = ts.map((x, i) => [x, err[i]]).filter(([x]) => x.sa === sa).map(([, e]) => e); return e.reduce((a, b) => a + b, 0) / e.length; }) };
    }
  }
  return { ring, n, seed, pulseMode, ledSd, independentTest: testRuns !== runs, sao2: SAO2_GRID, results: res };
}
