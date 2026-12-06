// Monte Carlo photon transport in a laterally infinite, optically homogeneous turbid slab
// (thickness may be Infinity) with a refractive-index mismatch at the surfaces.
// Follows the MCML scheme (Wang, Jacques & Zheng 1995): exponential steps, implicit absorption
// (weight *= albedo), Henyey-Greenstein scattering, Fresnel reflection decided by a random draw,
// Russian roulette. Units: cm.
//
// For pulse-oximetry work the medium carries only the *baseline* absorption. For every photon that
// leaves the top surface inside a detector ring we store its path length inside each depth zone.
// Extra absorbers (melanin in the epidermis, blood in the dermis) are applied afterwards with
// W * exp(-sum_k dmua_k * L_k)  ("perturbation" / "white" Monte Carlo), which is exact as long as
// the scattering does not change and the extra absorption is >= 0.

/** small, fast, seedable RNG (mulberry32) */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296; // (0,1), never 0
  };
}

/** Fresnel reflectance for unpolarised light going from index n1 into n2, incidence cosine ci */
export function fresnel(n1, n2, ci) {
  if (n1 === n2) return 0;
  ci = Math.abs(ci);
  if (ci > 0.99999) { const r = (n1 - n2) / (n1 + n2); return r * r; }
  const si = Math.sqrt(1 - ci * ci);
  const st = (n1 / n2) * si;
  if (st >= 1) return 1; // total internal reflection
  const ct = Math.sqrt(1 - st * st);
  const rs = (n1 * ci - n2 * ct) / (n1 * ci + n2 * ct);
  const rp = (n1 * ct - n2 * ci) / (n1 * ct + n2 * ci);
  return 0.5 * (rs * rs + rp * rp);
}

/** cosine of the deflection angle sampled from Henyey-Greenstein */
export function sampleHG(g, u) {
  if (Math.abs(g) < 1e-6) return 2 * u - 1;
  const t = (1 - g * g) / (1 - g + 2 * g * u);
  let c = (1 + g * g - t * t) / (2 * g);
  return c < -1 ? -1 : c > 1 ? 1 : c;
}

/**
 * Run photons.
 * @param {object} o
 *   mua, mus [cm^-1], g, nIn (tissue), nOut (outside), thickness [cm] (Infinity = semi-infinite)
 *   photons, seed
 *   zones: depth boundaries [z1, z2, ...] -> zones [0,z1),[z1,z2),...,[zlast,inf)
 *   rings: [[r1,r2],...] detector annuli on the top surface; detected photons are stored
 *   maxStore: cap of stored photons per ring (reservoir sampling keeps an unbiased subset)
 *   radialBins: {dr, n} optional histogram of diffuse reflectance vs exit radius
 *   track: number of photon trajectories to record for drawing (x,z polylines)
 *   zCut: photons deeper than this are dropped (default Infinity)
 */
export function simulate(o) {
  const mua = o.mua, mus = o.mus, g = o.g ?? 0.9;
  const mut = mua + mus, albedo = mus / mut;
  const nIn = o.nIn ?? 1.4, nOut = o.nOut ?? 1.0;
  const D = o.thickness ?? Infinity, zCut = o.zCut ?? Infinity;
  const N = o.photons, rand = rng(o.seed ?? 1);
  const zb = o.zones ?? [];
  const nz = zb.length + 1;
  const zlo = [0, ...zb], zhi = [...zb, Infinity];
  const rings = o.rings ?? [];
  const maxStore = o.maxStore ?? Infinity;
  const stride = 1 + nz; // W, L0..L(nz-1)
  const store = rings.map(() => ({ data: [], seen: 0, sumW: 0 }));
  const bRings = o.bottomRings ?? []; // detector annuli on the bottom surface (transmission, e.g. finger probe)
  const bstore = bRings.map(() => ({ data: [], seen: 0, sumW: 0 }));
  const keep = (st, w) => {
    st.seen++; st.sumW += w;
    if (st.data.length / stride < maxStore) { st.data.push(w); for (let j = 0; j < nz; j++) st.data.push(L[j]); }
    else { // reservoir sampling keeps a uniform subset of all detected photons
      const j0 = Math.floor(rand() * st.seen);
      if (j0 < maxStore) { const b = j0 * stride; st.data[b] = w; for (let j = 0; j < nz; j++) st.data[b + 1 + j] = L[j]; }
    }
  };
  const rb = o.radialBins;
  const radial = rb ? new Float64Array(rb.n) : null;
  const tracks = [];
  const nTrack = o.track ?? 0;
  const L = new Float64Array(nz);
  const rsp = fresnel(nOut, nIn, 1);
  let Rd = 0, Tt = 0, A = 0, lost = 0;
  const wTh = 1e-4, chance = 0.1;

  for (let p = 0; p < N; p++) {
    let x = 0, y = 0, z = 0, ux = 0, uy = 0, uz = 1, w = 1 - rsp;
    L.fill(0);
    const tr = p < nTrack ? [0, 0] : null;
    let alive = true;
    while (alive) {
      let s = -Math.log(rand()) / mut;
      // move, handling the surfaces (possibly several internal reflections inside one step)
      while (s > 0) {
        let db = Infinity; // distance to the boundary along the current direction
        if (uz < 0) db = -z / uz; else if (uz > 0 && D !== Infinity) db = (D - z) / uz;
        if (s < db) {
          addPath(L, zlo, zhi, nz, z, uz, s);
          x += ux * s; y += uy * s; z += uz * s; s = 0;
        } else {
          addPath(L, zlo, zhi, nz, z, uz, db);
          x += ux * db; y += uy * db; z = uz < 0 ? 0 : D; s -= db;
          const ci = Math.abs(uz);
          const r = fresnel(nIn, nOut, ci);
          if (rand() < r) { uz = -uz; }
          else {
            if (uz < 0) {
              Rd += w;
              const rr = Math.sqrt(x * x + y * y);
              if (radial) { const b = Math.floor(rr / rb.dr); if (b < rb.n) radial[b] += w; }
              for (let k = 0; k < rings.length; k++) if (rr >= rings[k][0] && rr < rings[k][1]) keep(store[k], w);
            } else {
              Tt += w;
              if (bRings.length) { const rr = Math.sqrt(x * x + y * y); for (let k = 0; k < bRings.length; k++) if (rr >= bRings[k][0] && rr < bRings[k][1]) keep(bstore[k], w); }
            }
            alive = false; s = 0;
          }
          if (tr) tr.push(x, z);
        }
      }
      if (!alive) break;
      if (tr && tr.length < 1600) tr.push(x, z);
      if (z > zCut) { lost += w; break; }
      // absorb
      const dw = w * (1 - albedo); A += dw; w -= dw;
      // scatter
      const ct = sampleHG(g, rand());
      const st = Math.sqrt(1 - ct * ct);
      const phi = 2 * Math.PI * rand();
      const cp = Math.cos(phi), sp = Math.sin(phi);
      if (Math.abs(uz) > 0.99999) {
        ux = st * cp; uy = st * sp; uz = uz > 0 ? ct : -ct;
      } else {
        const tmp = Math.sqrt(1 - uz * uz);
        const nux = st * (ux * uz * cp - uy * sp) / tmp + ux * ct;
        const nuy = st * (uy * uz * cp + ux * sp) / tmp + uy * ct;
        const nuz = -st * cp * tmp + uz * ct;
        ux = nux; uy = nuy; uz = nuz;
      }
      // roulette
      if (w < wTh) {
        if (rand() < chance) w /= chance; else { A += w; w = 0; alive = false; }
      }
    }
    if (tr) tracks.push(tr);
  }
  return {
    photons: N, Rsp: rsp, Rd: Rd / N, Tt: Tt / N, A: A / N, lost: lost / N,
    zones: zb, stride,
    rings: rings.map((r, k) => ({
      r, seen: store[k].seen, sumW: store[k].sumW / N,
      data: Float32Array.from(store[k].data),
    })),
    bottomRings: bRings.map((r, k) => ({ r, seen: bstore[k].seen, sumW: bstore[k].sumW / N, data: Float32Array.from(bstore[k].data) })),
    radial: radial ? Array.from(radial, (v, i) => v / N / (Math.PI * rb.dr * rb.dr * (2 * i + 1))) : null, // per cm^2
    tracks,
  };
}

function addPath(L, zlo, zhi, nz, z, uz, s) {
  if (nz === 1) { L[0] += s; return; }
  const z1 = z + uz * s;
  const a = Math.min(z, z1), b = Math.max(z, z1);
  if (b - a < 1e-12) { for (let k = 0; k < nz; k++) if (z >= zlo[k] && z < zhi[k]) { L[k] += s; return; } L[nz - 1] += s; return; }
  const f = s / (b - a);
  for (let k = 0; k < nz; k++) {
    const lo = zlo[k] > a ? zlo[k] : a, hi = zhi[k] < b ? zhi[k] : b;
    if (hi > lo) L[k] += (hi - lo) * f;
  }
}

/**
 * Direct (MCML-style) layered simulation used only to verify the perturbation method:
 * every depth zone has its own absorption (zoneMua), same scattering; photons cross zone
 * boundaries by spending their dimensionless optical path, and absorb with the local albedo.
 * Returns detected reflectance (per launched photon) in each ring.
 */
export function simulateLayered({ zoneMua, mus, g = 0.9, nIn = 1.4, nOut = 1, zones, rings, photons, seed = 1, zCut = Infinity }) {
  const rand = rng(seed), zlo = [0, ...zones], zhi = [...zones, Infinity], nz = zlo.length;
  const det = rings.map(() => 0);
  const rsp = fresnel(nOut, nIn, 1);
  for (let p = 0; p < photons; p++) {
    let x = 0, y = 0, z = 0, ux = 0, uy = 0, uz = 1, w = 1 - rsp, alive = true;
    while (alive) {
      let tau = -Math.log(rand()), k = 0;
      while (tau > 0) {
        k = 0; while (k < nz - 1 && (z > zhi[k] || (z === zhi[k] && uz > 0))) k++;
        if (k > 0 && z === zlo[k] && uz < 0) k--;
        const mut = mus + zoneMua[k], dist = tau / mut;
        const dB = uz > 0 ? (zhi[k] - z) / uz : uz < 0 ? (z - zlo[k]) / -uz : Infinity;
        if (dist <= dB) { x += ux * dist; y += uy * dist; z += uz * dist; tau = 0; }
        else {
          x += ux * dB; y += uy * dB; z = uz > 0 ? zhi[k] : zlo[k]; tau -= dB * mut;
          if (k === 0 && uz < 0) { // skin surface
            if (rand() < fresnel(nIn, nOut, Math.abs(uz))) uz = -uz;
            else {
              const rr = Math.hypot(x, y);
              rings.forEach((r, i) => { if (rr >= r[0] && rr < r[1]) det[i] += w; });
              alive = false; tau = 0;
            }
          }
        }
      }
      if (!alive) break;
      if (z > zCut) break;
      k = 0; while (k < nz - 1 && z >= zhi[k]) k++;
      w *= mus / (mus + zoneMua[k]);
      const ct = sampleHG(g, rand()), st = Math.sqrt(1 - ct * ct), phi = 2 * Math.PI * rand(), cp = Math.cos(phi), sp = Math.sin(phi);
      if (Math.abs(uz) > 0.99999) { ux = st * cp; uy = st * sp; uz = uz > 0 ? ct : -ct; }
      else { const t = Math.sqrt(1 - uz * uz); const a = st * (ux * uz * cp - uy * sp) / t + ux * ct, b = st * (uy * uz * cp + ux * sp) / t + uy * ct; uz = -st * cp * t + uz * ct; ux = a; uy = b; }
      if (w < 1e-4) { if (rand() < 0.1) w /= 0.1; else alive = false; }
    }
  }
  return det.map(d => d / photons);
}
