// Tissue optical properties. Units: cm^-1, nm.
// Sources (all public, see README "Data sources"):
//  - Hemoglobin molar extinction: S. Prahl, OMLC "Optical absorption of hemoglobin" (compiled from Gratzer & Kollias).
//  - Melanosome absorption, skin baseline absorption, dermal reduced scattering, melanosome volume fractions:
//    S. L. Jacques, "Skin Optics", OMLC News, Jan 1998.

// molar extinction coefficients [cm^-1 / (mol/L)], Prahl table rows (HbO2, Hb)
export const EXTINCTION = {
  530: { hbo2: 39956.8, hb: 39036.4 },
  660: { hbo2: 319.6, hb: 3226.56 },
  810: { hbo2: 864, hb: 717.08 },
  850: { hbo2: 1058, hb: 691.32 },
  940: { hbo2: 1214, hb: 693.44 },
};

export const HB_G_PER_L = 150;      // whole blood hemoglobin, g/L
export const HB_G_PER_MOL = 64500;  // molecular weight used by Prahl
const LN10 = Math.LN10;

/** absorption coefficient of whole blood [cm^-1] at saturation s (0..1) */
export function muaBlood(nm, s) {
  const e = EXTINCTION[nm];
  if (!e) throw new Error(`no extinction data for ${nm} nm`);
  const molar = HB_G_PER_L / HB_G_PER_MOL; // mol/L
  return LN10 * molar * (s * e.hbo2 + (1 - s) * e.hb);
}

/** absorption coefficient of the melanosome interior [cm^-1] (Jacques 1998) */
export function muaMelanosome(nm) {
  return 6.6e11 * Math.pow(nm, -3.33);
}

/** baseline absorption of bloodless, melanin-free skin [cm^-1] (Jacques 1998, rat skin fit) */
export function muaSkinBaseline(nm) {
  return 0.244 + 85.3 * Math.exp(-(nm - 154) / 66.2);
}

/** reduced scattering of dermis [cm^-1] = Rayleigh + Mie(collagen fibers) (Jacques 1998) */
export function muspDermis(nm) {
  return 2e12 * Math.pow(nm, -4) + 2e5 * Math.pow(nm, -1.5);
}

// Jacques 1998 melanosome volume-fraction ranges (assumes a 60 um epidermis)
export const MELANIN_RANGES = [
  { label: 'light', lo: 0.013, hi: 0.063 },
  { label: 'moderately pigmented', lo: 0.11, hi: 0.16 },
  { label: 'darkly pigmented', lo: 0.18, hi: 0.43 },
];

/** epidermal absorption [cm^-1] for melanosome volume fraction fmel */
export function muaEpidermis(nm, fmel) {
  return fmel * muaMelanosome(nm) + (1 - fmel) * muaSkinBaseline(nm);
}
