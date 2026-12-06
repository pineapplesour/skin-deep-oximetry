import test from 'node:test';
import assert from 'node:assert/strict';
import { muaBlood, muaMelanosome, muspDermis } from '../src/optics.js';
import { polyfit, polyval, linfit } from '../src/oximetry.js';

test('blood absorption from Prahl extinction, 150 g/L hemoglobin', () => {
  // 2.303 * 3226.56 * 150/64500 = 17.28 cm^-1 (deoxygenated, 660 nm)
  assert.ok(Math.abs(muaBlood(660, 0) - 17.28) < 0.02);
  assert.ok(Math.abs(muaBlood(940, 1) - 6.50) < 0.02);
  // deoxy absorbs more at 660, oxy more at 940: the contrast pulse oximetry relies on
  assert.ok(muaBlood(660, 0) > 9 * muaBlood(660, 1));
  assert.ok(muaBlood(940, 1) > muaBlood(940, 0));
});

test('Jacques 1998 melanosome and dermis values', () => {
  assert.ok(Math.abs(muaMelanosome(694) - 230) < 5); // ruby laser example in the source
  assert.ok(Math.abs(muaMelanosome(755) - 170) < 5);
  assert.ok(muspDermis(660) > muspDermis(940));
});

test('polyfit and linfit recover known coefficients', () => {
  const xs = [0, 0.5, 1, 1.5, 2], ys = xs.map(x => 1 - 2 * x + 0.5 * x * x);
  const c = polyfit(xs, ys, 2);
  [1, -2, 0.5].forEach((v, i) => assert.ok(Math.abs(c[i] - v) < 1e-6));
  assert.ok(Math.abs(polyval(c, 3) - (1 - 6 + 4.5)) < 1e-6);
  const X = [[1, 0, 1], [1, 1, 0], [1, 2, 3], [1, 3, 1]], y = X.map(r => 2 + 3 * r[1] - r[2]);
  const b = linfit(X, y); [2, 3, -1].forEach((v, i) => assert.ok(Math.abs(b[i] - v) < 1e-5));
});
