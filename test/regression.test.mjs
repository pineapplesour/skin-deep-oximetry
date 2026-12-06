// Regression tests on the shipped photon tables: protect the headline numbers and check the
// first-order AC/DC formula against a finite difference of the detected intensity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadRuns } from '../src/data.js';
import { DEFAULT_TISSUE, measure, ratioR, polyfit, polyval, zoneMua } from '../src/oximetry.js';

const D = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'data');
const manifest = JSON.parse(readFileSync(join(D, 'manifest.json')));
const runs = await loadRuns({ runs: manifest.runs.filter(r => r.scale === 1) }, async f => readFileSync(join(D, f)).buffer.slice(0));
const set = runs['1.0'];
const SAS = []; for (let s = 70; s <= 100; s += 2) SAS.push(s / 100);
function error(pulse, fmel, sa, ring = 1) {
  const T = f => ({ ...DEFAULT_TISSUE, fmel: f, pulse });
  const c = polyfit(SAS.map(s => ratioR(set, ring, T(0.02), s).R), SAS, 2);
  return (polyval(c, ratioR(set, ring, T(fmel), sa).R) - sa) * 100;
}

test('headline numbers (4 mm, SaO2 75 %, 30.5 % melanosomes) stay where the README says', () => {
  const shallow = error([0, 1, 0, 0], 0.305, 0.75), deep = error([0, 0, 0, 1], 0.305, 0.75), spread = error([0, 1, 1, 1], 0.305, 0.75);
  assert.ok(Math.abs(shallow - 4.93) < 0.05, `shallow ${shallow}`);
  assert.ok(Math.abs(deep + 4.97) < 0.05, `deep ${deep}`);
  assert.ok(spread < 0 && spread > -1.5, `all layers ${spread}`);
  assert.ok(Math.abs(error([0, 1, 0, 0], 0.02, 0.75)) < 0.2, 'light skin reads correctly on its own calibration');
});

test('first-order AC/DC equals a finite difference of ln(DC)', () => {
  for (const nm of [660, 940]) for (const pulse of [[0, 1, 0, 0], [0, 0.3, 0.3, 0.4], [0, 0, 0, 1]]) {
    const t = { ...DEFAULT_TISSUE, fmel: 0.2, pulse }, sa = 0.85, eps = 1e-3;
    const ring = set[nm].rings[1], N = set[nm].photons;
    const m0 = measure(ring, N, nm, t, sa);
    const art = zoneMua(nm, t, sa).arterial;
    const m1 = measure(ring, N, nm, { ...t, extraMua: { [nm]: pulse.map(p => p * eps * art) } }, sa);
    const fd = -(Math.log(m1.dc) - Math.log(m0.dc)) / eps;
    assert.ok(Math.abs(fd / m0.acdc - 1) < 0.01, `${nm} nm ${pulse}: fd ${fd} vs ${m0.acdc}`);
  }
});
