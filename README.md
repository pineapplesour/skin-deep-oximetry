# Skin Deep

**A photon-level lab for skin-tone bias in pulse oximetry.**

Pulse oximeters miss low oxygen more often in patients with darker skin: in 10,789 paired hospital measurements, "occult hypoxemia" (arterial saturation below 88% while the oximeter showed 92-96%) was found in 11.7% of Black patients and 3.6% of White patients (Sjoding et al., NEJM 2020). Skin Deep asks a narrower, testable question: **how much of that can the optics of melanin cause, in which direction, and can a device correct for it?**

It answers with a Monte Carlo simulation of light in four-layer skin, written from scratch in plain JavaScript, validated against textbook benchmarks, and turned into a six-step interactive web app where you can drag the pulsating arteries deeper or shallower and watch the reading error change sign.

- Live app: https://skin-deep-oximetry.pages.dev
- Demo video: see the Devpost page
- Track: Biology & Healthcare

> Research and teaching tool. Not a medical device. Every number comes from a simulation with literature-average tissue values, not from patients.

## Findings (all reproducible with the commands below)

Reflectance sensor (LED and detector side by side, as in watches, rings and forehead probes), 660 nm / 940 nm, 4 mm source-detector distance unless stated. "Error" = device reading minus true arterial saturation, in percentage points, for a device whose curve was fitted on light skin (2% melanosome fraction).

1. **Melanin can shift the reading by up to about 5 points at 75% saturation, and the sign depends on where the pulsating blood is.** With dark skin (30.5% melanosomes):

   | pulsating blood in | 2 mm | 4 mm | 6 mm |
   |---|---|---|---|
   | superficial dermis (60-300 µm) | +3.7 | **+4.9** | +4.9 |
   | superficial + deep dermis | -0.2 | -0.6 | -0.2 |
   | all three layers | -0.3 | -1.0 | -0.5 |
   | subcutis (> 2 mm) | -3.1 | **-5.0** | -3.1 |

   (true SaO2 75%; at 88% and 97% the same pattern is about two thirds and two fifths as large; full table in `site/data/results.json`, `biasMap`.)

2. **Why.** Melanin absorbs about 3.3x more at 660 nm than at 940 nm (Jacques: µa ∝ λ^-3.33). It preferentially removes red photons that travel along the top of the skin. The red photons that still reach the detector spent 40% less path in the superficial dermis (2.17 → 1.30 mm) and 17% more in the subcutis (3.93 → 4.61 mm). If the pulse is superficial, the red pulse looks weaker, the ratio R falls and the device reads high; if the pulse is deep, the opposite. This is a possible explanation for why published Monte Carlo studies disagree: they place the pulsating blood differently.

3. **A pigment-aware calibration removes the melanin part, when anatomy is consistent.** 300 virtual subjects (100 per skin group, melanin drawn from Jacques' ranges, ±35% blood, three scattering levels, random LED drift of 5%, 1% noise on R), half used to fit, half held out. Mean error of dark-skinned test subjects at SaO2 70-85%:

   | calibration | pulse shallow | pulse deep | depth varies per person |
   |---|---|---|---|
   | light-skin subjects only, R | +3.4 | -3.5 | +0.1 |
   | all subjects, R only ("diverse panel") | +1.4 | -1.4 | +0.6 |
   | all subjects, R + pigment index ln(DC940/DC660) | **+0.1** | **-0.2** | +1.2 |

   The pigment index is a number the device already measures (how much brighter the infrared light comes back than the red). RMS error for dark skin falls from 2.57 to 0.88 points (shallow) and 2.77 to 0.99 (deep). Adding a 530 nm LED gave no further gain.

4. **Limits of the fix.** When the depth of the pulsating blood varies from person to person, that variation dominates (RMS about 2 points in every skin group) and the pigment index does not help (it even adds about one point of bias for dark skin, because the depth variation confounds the brightness ratio). No simulated case produced occult hypoxemia by the Sjoding definition: the largest mean overestimate at SaO2 70-85% was +3.4 points, and no held-out reading below 88% was pushed to 92% or more. So in this model, optics explains part of the bias, and the rest has to come from other sources (calibration populations, perfusion, probe site, firmware), which is consistent with the FDA's 2025 draft guidance asking for 150+ diverse subjects rather than a formula.

## How it works

```
Monte Carlo (src/mc.js)                    post-processing (src/oximetry.js)
  semi-infinite skin, n = 1.4, g = 0.9      melanin in epidermis, blood in 3 dermal zones
  baseline absorption only                  W * exp(-sum_k dmua_k * L_k)    (exact for absorption changes)
  for each photon reaching a ring:          DC = sum of weights, AC/DC = sum_k pulse_k * dmua_art * <L_k>
  store weight + path length in 4 zones     R = (AC/DC)660 / (AC/DC)940 -> calibration curve -> SpO2
```

- **Transport.** MCML-style (Wang, Jacques & Zheng 1995): exponential free paths, implicit absorption, Henyey-Greenstein scattering, Fresnel reflection and total internal reflection at the skin surface, Russian roulette. Seeded RNG, so every run is reproducible.
- **Perturbation ("white") Monte Carlo.** Scattering does not depend on melanin or oxygen, so the photons are simulated once per wavelength with baseline absorption, and every detected photon keeps its path length in each depth zone. Any melanin level, blood volume or saturation is then applied analytically. This is why the sliders respond instantly in the browser while still using 2 million photons per table.
- **Depth zones:** epidermis 0-60 µm (Jacques' convention for melanosome fractions), superficial dermis 60-300 µm (venous plexus), deep dermis 0.3-2 mm, subcutis > 2 mm. Blood volume fractions 1%, 0.5%, 2%; non-pulsatile blood is 75% venous with SvO2 = SaO2 - 25 points.
- **Optical data.** Hemoglobin molar extinction from Prahl's OMLC table at 530/660/940 nm with 150 g/L hemoglobin; melanosome absorption 6.6e11 λ^-3.33 cm⁻¹, skin baseline absorption, and dermal reduced scattering 2e12 λ^-4 + 2e5 λ^-1.5 cm⁻¹ from Jacques' 1998 skin optics summary; melanosome fractions light 1.3-6.3%, moderate 11-16%, dark 18-43%.
- **Precomputed tables.** 3 wavelengths × 3 scattering levels (0.8, 1.0, 1.2 × the Jacques value) × 2 million photons = 18 million photons, about 4.5 minutes on 8 CPU threads. Detector rings at 2, 4 and 6 mm (±0.5 mm). For each ring an unbiased reservoir sample of 24,000 detected photons is stored (Float32, 1.4 MB per table).
- **In the browser.** The app loads the three 1.0-scattering tables (4.3 MB) and computes every reading live. "Fire 300 photons" runs the same `mc.js` in a Web Worker.

## Validation (`npm test`, 10 tests)

| check | result |
|---|---|
| van de Hulst slab (albedo 0.9, g 0.75, optical depth 2, matched boundary) | Rd 0.0965 vs 0.0974, Tt 0.6620 vs 0.6610 (400k photons, within 0.0015 / 0.0025) |
| Beer-Lambert (no scattering) | transmission = e^-1 within 0.006 |
| Energy conservation | specular + reflected + transmitted + absorbed + dropped = 1 within 1% |
| Spatially resolved reflectance, 3-11 mm | within 25% of Farrell 1992 and Kienle & Patterson 1997 diffusion theory (diffusion theory is itself approximate) |
| Perturbation vs direct run | adding absorption after the run matches a separate run with that absorption within 5% |
| Fresnel, Henyey-Greenstein sampling, optical constants, regression | exact values from the sources |

`e2e/smoke.py` drives the real site at 1440 px and 390 px, fails on console errors or horizontal overflow, and checks that dragging the pulsating band from shallow to deep flips the error from "too high" to "too low".

## Limitations

- **Reflectance geometry only.** Most hospital oximeters shine light through the finger (transmission); that geometry is not simulated yet. Published transmission studies disagree on whether melanin alone biases them.
- Flat, homogeneous layers; real vessels are discrete and skin thickness varies. Epidermis thickness is fixed at 60 µm.
- Literature-average optical properties, not measured people. Scattering is the same in all layers. No patient data were used, so the size of each effect is a model estimate, not a clinical number.
- Optics only: no motion, low perfusion, ambient light, nail polish, LED wavelength spread or manufacturer firmware.
- The pigment-index calibration was tested only on simulated subjects. It would need a clinical desaturation study across skin tones before any use.

## Run it yourself

```bash
npm test                                  # 10 physics and math tests (Node 20+)
node scripts/simulate.mjs 2000000 8       # regenerate photon tables (about 4.5 min, 8 threads)
node scripts/experiment.mjs               # bias map, path analysis, virtual-subject experiment -> site/data/results.json
./scripts/build.sh                        # site/ + src/ -> dist/
python3 -m http.server 8000 -d dist       # open http://localhost:8000
python e2e/smoke.py http://localhost:8000 shots   # Playwright end-to-end test + screenshots
```

No dependencies besides Node (tests, simulation) and Playwright (end-to-end test only).

## Files

- `src/mc.js` Monte Carlo transport; `src/optics.js` optical constants; `src/oximetry.js` readings, ratio R, fitting; `src/population.js` virtual subjects and calibration experiment; `src/data.js` table loader
- `scripts/` simulation, experiment, build; `site/` the web app; `test/` unit tests; `e2e/` browser test; `video/` demo video recorder

## Acknowledgments and disclosure

- Built by Hyeongbin Park, biomedical engineering student at Yonsei University, during STEM For Tomorrow 2026 (all code written for this event, December 2026).
- AI assistance: the code, text and video narration were written with Claude Code (Anthropic) as a coding assistant; I directed the work, chose the model and checked the results against the tests and sources above. The demo-video recorder in `video/` is adapted from a recorder I wrote for an earlier hackathon project.
- Data: Scott Prahl, hemoglobin absorption (OMLC); Steven L. Jacques, "Skin Optics", OMLC News 1998. Narration voice: Microsoft Edge text-to-speech. Font: Pretendard (SIL OFL).
- References: Sjoding MW et al., NEJM 2020;383:2477; U.S. FDA draft guidance "Pulse Oximeters for Medical Purposes" (Jan 2025); Wang L, Jacques SL, Zheng L, Comput Methods Programs Biomed 1995;47:131; Farrell TJ, Patterson MS, Wilson B, Med Phys 1992;19:879; Kienle A, Patterson MS, JOSA A 1997;14:246; Al-Halawani R, Qassem M, Kyriacou PA, Sensors 2025;25:559.

MIT License.
