// Turn stored photon path lengths into what a reflectance pulse oximeter would measure.
// A "run" = Monte Carlo result for one wavelength and one scattering level, with per-photon
// partial path lengths in 4 depth zones:
//   Z0 epidermis [0, 60 um) | Z1 superficial dermis [60, 300 um) | Z2 deep dermis [0.3, 2 mm) | Z3 subcutis [2 mm, inf)
import { muaBlood, muaEpidermis, muaSkinBaseline } from './optics.js';

export const ZONES = [0.006, 0.03, 0.2]; // cm
export const ZONE_NAMES = ['epidermis', 'superficial dermis', 'deep dermis', 'subcutis'];

export const DEFAULT_TISSUE = {
  fmel: 0.02,              // melanosome volume fraction of the epidermis
  blood: [0, 0.01, 0.005, 0.02], // blood volume fraction per zone
  venousShare: 0.75,       // share of the non-pulsatile blood that is venous
  avDiff: 0.25,            // SaO2 - SvO2
  pulse: [0, 0, 1, 1],     // relative arterial volume change per zone (only the ratio matters)
};

/** absorption coefficients per zone at wavelength nm for saturation sa (arterial) */
export function zoneMua(nm, t, sa) {
  const base = muaSkinBaseline(nm);
  const sv = Math.max(0, sa - t.avDiff);
  const sMix = (1 - t.venousShare) * sa + t.venousShare * sv;
  const mb = muaBlood(nm, sMix);
  const out = new Float64Array(4);
  out[0] = muaEpidermis(nm, t.fmel);
  for (let k = 1; k < 4; k++) out[k] = t.blood[k] * mb + (1 - t.blood[k]) * base;
  const extra = t.extraMua?.[nm]; // optional extra absorber per zone (e.g. water/lipid in the subcutis), cm^-1
  if (extra) for (let k = 0; k < 4; k++) out[k] += extra[k] ?? 0;
  return { mua: out, base, arterial: muaBlood(nm, sa) - base };
}

/**
 * Detected DC intensity (per launched photon) and the pulsatile modulation for one ring.
 * ring: { data: Float32Array [W, L0, L1, L2, L3]*, photons } with W already scaled so that
 *       sum(W) / photons = detected reflectance for the baseline medium.
 * returns { dc, acdc, meanL: [4] }
 *   acdc = -d ln(DC) for a unit arterial pulse = sum_k pulse_k * dmua_art * <L_k>
 *   (first-order, small-pulse approximation; checked against a finite difference in test/oximetry.test.mjs)
 */
export function measure(ring, photons, nm, t, sa, dcNoise = 1) {
  const { mua, base, arterial } = zoneMua(nm, t, sa);
  const d0 = mua[0] - base, d1 = mua[1] - base, d2 = mua[2] - base, d3 = mua[3] - base;
  const a = ring.data;
  let sw = 0, s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  for (let i = 0; i < a.length; i += 5) {
    const w = a[i] * Math.exp(-(d0 * a[i + 1] + d1 * a[i + 2] + d2 * a[i + 3] + d3 * a[i + 4]));
    sw += w; s0 += w * a[i + 1]; s1 += w * a[i + 2]; s2 += w * a[i + 3]; s3 += w * a[i + 4];
  }
  const meanL = [s0 / sw, s1 / sw, s2 / sw, s3 / sw];
  let acdc = 0;
  for (let k = 0; k < 4; k++) acdc += t.pulse[k] * arterial * meanL[k];
  return { dc: (sw / photons) * dcNoise, acdc, meanL };
}

/** ratio of ratios R = (AC/DC)_red / (AC/DC)_ir */
export function ratioR(runs, ringIdx, t, sa, red = 660, ir = 940) {
  const r = measure(runs[red].rings[ringIdx], runs[red].photons, red, t, sa);
  const i = measure(runs[ir].rings[ringIdx], runs[ir].photons, ir, t, sa);
  return { R: r.acdc / i.acdc, red: r, ir: i };
}

/** least-squares polynomial fit y = c0 + c1 x + c2 x^2 ... */
export function polyfit(xs, ys, deg = 2) {
  const n = deg + 1;
  const A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < xs.length; i++) {
    const p = []; for (let j = 0; j < n; j++) p.push(xs[i] ** j);
    for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) A[r][c] += p[r] * p[c]; A[r][n] += p[r] * ys[i]; }
  }
  return solve(A, n);
}

/** multiple linear regression y = X b (X rows include the intercept column) */
export function linfit(X, y) {
  const n = X[0].length;
  const A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < X.length; i++) {
    for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) A[r][c] += X[i][r] * X[i][c]; A[r][n] += X[i][r] * y[i]; }
  }
  for (let r = 0; r < n; r++) A[r][r] += 1e-9; // tiny ridge for stability
  return solve(A, n);
}

function solve(A, n) {
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return Array.from({ length: n }, (_, r) => A[r][n] / A[r][r]);
}

export const polyval = (c, x) => c.reduce((s, ci, j) => s + ci * x ** j, 0);
