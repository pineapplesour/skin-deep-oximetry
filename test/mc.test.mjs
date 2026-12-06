import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, fresnel, sampleHG, rng } from '../src/mc.js';

test('Fresnel: normal incidence and total internal reflection', () => {
  assert.ok(Math.abs(fresnel(1.4, 1.0, 1) - (0.4 / 2.4) ** 2) < 1e-12);
  const crit = Math.sqrt(1 - (1 / 1.4) ** 2); // cos of the critical angle
  assert.equal(fresnel(1.4, 1.0, crit * 0.99), 1);
  assert.ok(fresnel(1.4, 1.0, 0.9) < 0.1);
});

test('Henyey-Greenstein sampling has mean cosine g', () => {
  const r = rng(11);
  for (const g of [0, 0.5, 0.9]) {
    let s = 0; const n = 200000; for (let i = 0; i < n; i++) s += sampleHG(g, r());
    assert.ok(Math.abs(s / n - g) < 0.01, `g=${g} mean=${s / n}`);
  }
});

test('Beer-Lambert limit: non-scattering slab transmits exp(-mua d)', () => {
  const o = simulate({ mua: 5, mus: 1e-9, g: 0, nIn: 1, nOut: 1, thickness: 0.2, photons: 100000, seed: 2 });
  assert.ok(Math.abs(o.Tt - Math.exp(-1)) < 0.006, `Tt=${o.Tt}`);
});

test('van de Hulst benchmark (MCML paper): a=0.9, g=0.75, tau=2, matched boundaries', () => {
  // reference values Rd = 0.09739, Tt = 0.66096 (van de Hulst 1980, as tabulated by Wang et al. 1995)
  const o = simulate({ mua: 10, mus: 90, g: 0.75, nIn: 1, nOut: 1, thickness: 0.02, photons: 400000, seed: 3 });
  assert.ok(Math.abs(o.Rd - 0.09739) < 0.0015, `Rd=${o.Rd}`);
  assert.ok(Math.abs(o.Tt - 0.66096) < 0.0025, `Tt=${o.Tt}`);
});

test('energy is conserved (specular + diffuse + transmitted + absorbed + dropped = 1)', () => {
  const o = simulate({ mua: 1, mus: 100, g: 0.9, nIn: 1.4, nOut: 1, thickness: 0.3, photons: 30000, seed: 4 });
  const sum = o.Rsp + o.Rd + o.Tt + o.A + o.lost;
  assert.ok(Math.abs(sum - 1) < 0.01, `sum=${sum}`);
});

test('spatially resolved reflectance agrees with diffusion theory far from the source', () => {
  // Diffusion theory is itself approximate near the source; we require agreement within 25 %
  // for 3-11 mm with Farrell et al. 1992 (flux only) and Kienle & Patterson 1997 (flux + fluence, n = 1.4).
  const mua = 0.1, musp = 10, g = 0.9, n = 1.4;
  const o = simulate({ mua, mus: musp / (1 - g), g, nIn: n, nOut: 1, photons: 150000, seed: 5, radialBins: { dr: 0.05, n: 24 } });
  const mutp = mua + musp, D = 1 / (3 * mutp), meff = Math.sqrt(mua / D), z0 = 1 / mutp;
  const Reff = -1.440 / n ** 2 + 0.710 / n + 0.668 + 0.0636 * n, A = (1 + Reff) / (1 - Reff), zb = 2 * A * D;
  const geo = r => [Math.hypot(z0, r), Math.hypot(z0 + 2 * zb, r)];
  const flux = r => { const [r1, r2] = geo(r);
    return (1 / (4 * Math.PI)) * (z0 * (meff + 1 / r1) * Math.exp(-meff * r1) / r1 ** 2 + (z0 + 2 * zb) * (meff + 1 / r2) * Math.exp(-meff * r2) / r2 ** 2); };
  const fluence = r => { const [r1, r2] = geo(r); return (1 / (4 * Math.PI * D)) * (Math.exp(-meff * r1) / r1 - Math.exp(-meff * r2) / r2); };
  const kp = r => 0.118 * fluence(r) + 0.306 * flux(r);
  for (let bin = 6; bin < 22; bin += 3) {
    const r = (bin + 0.5) * 0.05, mc = o.radial[bin];
    for (const [name, th] of [['Farrell', flux(r)], ['Kienle-Patterson', kp(r)]])
      assert.ok(Math.abs(mc / th - 1) < 0.25, `${name} r=${r} mc/theory=${mc / th}`);
  }
});

test('perturbation: adding absorption after the run matches a direct run with that absorption', () => {
  const base = { mus: 150, g: 0.9, nIn: 1.4, nOut: 1, zones: [0.01, 0.05], rings: [[0.2, 0.4]], zCut: 3, photons: 60000 };
  const white = simulate({ ...base, mua: 0.2, seed: 6 });
  const dmua = [3, 0.5, 1.0];
  const d = white.rings[0].data; let s = 0;
  for (let i = 0; i < d.length; i += 4) s += d[i] * Math.exp(-(dmua[0] * d[i + 1] + dmua[1] * d[i + 2] + dmua[2] * d[i + 3]));
  const post = s / base.photons;
  // direct run: layered absorption is equivalent; emulate with a single zone check via uniform dmua
  const uni = 0.8; let su = 0; for (let i = 0; i < d.length; i += 4) su += d[i] * Math.exp(-uni * (d[i + 1] + d[i + 2] + d[i + 3]));
  const direct = simulate({ ...base, mua: 0.2 + uni, seed: 7 });
  const dd = direct.rings[0].data; let sd = 0; for (let i = 0; i < dd.length; i += 4) sd += dd[i];
  assert.ok(Math.abs((su / base.photons) / (sd / base.photons) - 1) < 0.05, `post=${su / base.photons} direct=${sd / base.photons}`);
  assert.ok(post > 0 && post < white.rings[0].sumW);
});
