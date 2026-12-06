# Skin Deep

**A photon-level lab for skin-tone bias in pulse oximetry.**

Pulse oximeters miss low oxygen more often in patients with darker skin: among hospital readings where the oximeter showed 92-96%, arterial saturation was below 88% ("occult hypoxemia") in 11.7% of readings from Black patients and 3.6% from White patients (Sjoding et al., NEJM 2020, University of Michigan cohort). Skin Deep asks a narrower, testable question: **how much of that can the optics of melanin cause, in which direction, and can a device correct for it?**

It answers with a Monte Carlo simulation of light in four-layer skin, written from scratch in plain JavaScript, validated against textbook benchmarks and published calibration data, and turned into a six-step interactive web app where you can drag the pulsating arteries deeper or shallower and watch the reading error change sign.

- Live app: https://skin-deep-oximetry.pages.dev
- Demo video: see the Devpost page
- Track: Biology & Healthcare

> Research and teaching tool. Not a medical device. Every number comes from a simulation with literature-average tissue values, not from patients.

## Findings (all reproducible with the commands below)

Reflectance sensor (LED and detector side by side, as in watches, rings and forehead probes), 660 nm / 940 nm, 4 mm source-detector distance unless stated. "Error" = device reading minus true arterial saturation, in percentage points, for a device whose curve was fitted on light skin (2% melanosome fraction). Brackets are 95% bootstrap intervals (100 resamples of the stored photons): they measure Monte Carlo noise only. "rep." is an independent simulation with new random seeds. Tissue-parameter uncertainty is larger and is reported separately (finding 3).

1. **The sign of the melanin error depends on where the pulsating blood is; its size depends on how concentrated the pulse is in one layer.** With the pulse in a single layer the error reaches about ±5 points at 75% saturation; with the pulse spread over two or three layers it is only -0.2 to -1.0 point. Dark skin (30.5% melanosomes), true SaO2 75%:

   | pulsating blood in | 2 mm | 4 mm | 6 mm |
   |---|---|---|---|
   | superficial dermis (60-300 µm) | +3.7 [3.4, 3.9], rep. +3.5 | **+4.9 [4.6, 5.2], rep. +5.0** | +4.9 [4.6, 5.4], rep. +4.8 |
   | superficial + deep dermis | -0.2 | -0.6 | -0.2 |
   | all three layers | -0.3 | -1.0 | -0.5 |
   | subcutis (> 2 mm) | -3.1 [-4.2, -2.2], rep. -3.5 | **-5.0 [-5.9, -4.2], rep. -4.6** | -3.1 [-3.9, -2.4], rep. -3.0 |

   The ±5-point rows are single-layer extremes, not typical values. At 88% and 97% the same pattern is about two thirds and two fifths as large (`site/data/results.json`, `biasMap`). The deep-pulse error peaks at 4 mm: at 2 mm few detected photons reach the subcutis (red path there 0.76 mm), and at 6 mm the infrared path in the subcutis also grows with melanin (8.49 → 9.22 mm), so the red/infrared imbalance is largest near 4 mm (red 3.60 → 4.24 mm, infrared 4.21 → 4.37 mm).

2. **Why.** Melanin absorbs about 3.3x more at 660 nm than at 940 nm (Jacques: µa ∝ λ^-3.33). It preferentially removes red photons that travel along the top of the skin. At 4 mm and SaO2 75%, the red photons that still reach the detector spend 40% less path in the superficial dermis (2.17 → 1.30 mm) and 18% more in the subcutis (3.60 → 4.24 mm). If the pulse is superficial, the red pulse looks weaker, the ratio R falls and the device reads high; if the pulse is deep, the opposite. This is a hypothesis for why published Monte Carlo studies report different sizes and signs of the effect (they place the pulsating blood differently); I have not re-run their models.

3. **Within each depth scenario the sign survives the tissue uncertainty.** Varying one parameter at a time (blood volume ×0.5/×2, venous share 0.5/0.9, SaO2-SvO2 15/35 points, scattering ×0.8/×1.2, epidermal melanin dose ×0.67/×1.67 as a stand-in for a thinner or thicker epidermis, light-skin reference 1.3%/6.3%, a fat-like subcutis with 0.5% blood, extra water/lipid absorption of 0.1 cm⁻¹ at 940 nm in the subcutis) gives at 4 mm and 75%: shallow +2.3 to +5.5, superficial + deep dermis -1.1 to -0.2, all three layers -1.4 to -0.7, deep -6.1 to -2.9. The light-skin reference and scattering matter most. This range, not the bootstrap interval, is the honest uncertainty of the size; across depth scenarios the sign itself is not robust, which is the point of finding 1.

4. **Where does the pulse actually sit?** It is debated. The classical view is that arterial blood-volume pulsation in deeper arterioles modulates the light; Kamshilin et al. (Sci Rep 2015) showed that the capillary bed of the dermis is modulated too, compressed by the pulsing arteries. The superficial-only case is therefore an upper bound on overestimation, not the typical case, which is why the app makes depth a slider and the experiments below report three depth scenarios.

   **The calibration slope is a clue.** Fitting SaO2 = a - b·R on light skin for each depth scenario (4 mm): shallow 107.0 - 24.4R, superficial + deep dermis 107.3 - 23.1R, all layers 107.8 - 26.6R, deep only 110.2 - 43.0R (71R at 2 mm). Published curves have slopes of about 25-30 (commercial approximation 110 - 25R; reflectance simulation 110.8 - 30.0R). So the deep-only extreme, the one that gives underestimation, is inconsistent with real calibration slopes, while scenarios that include the dermis are consistent. This is indirect evidence, not proof, that real pulse signals involve the dermis.

5. **A pigment-aware calibration removes most of the melanin part, when anatomy is consistent.** 300 virtual subjects (100 per skin group, melanin drawn from Jacques' ranges, ±35% blood, three scattering levels, LED/contact drift 5%, 1% noise on R). Calibration curves are fitted on 150 subjects using one set of photon tables and tested on the other 150 using the independent replicate tables. Mean error of dark-skinned test subjects at SaO2 70-87% (grid 70, 75, 80, 84, 86, 87), with 95% subject-bootstrap intervals:

   | calibration | pulse shallow | pulse deep | depth varies per person |
   |---|---|---|---|
   | light-skin subjects only, R | +3.4 [3.2, 3.5] | -2.6 [-3.1, -2.2] | +0.2 [-0.6, 0.9] |
   | all subjects, R only ("diverse panel") | +1.5 [1.3, 1.6] | -0.8 [-1.3, -0.4] | +0.7 [-0.1, 1.4] |
   | all subjects, R + pigment index ln(DC940/DC660) | **+0.3 [0.0, 0.6]** | **+0.3 [-0.1, 0.6]** | +1.2 [0.6, 1.9] |

   The pigment index is a number the device already measures (how much brighter the infrared light comes back than the red). RMS error for dark skin falls from 2.73 to 0.88 points (shallow) and 2.52 to 1.15 (deep). With 15% and 30% LED/contact drift the pigment-index bias stays at +0.4 / +0.7 (shallow) and +0.1 / -0.2 (deep). Adding a 530 nm LED gave no further gain. Costs: in the deep scenario light skin moves from +0.5 to +0.7, and single readings can still be 5-6 points off. Important caveat: training and test subjects come from the same forward model (same layers and optical constants, only new random seeds), so this shows the correction is self-consistent and robust to noise and drift, not that it would work on real devices.

6. **Limits.** When the depth of the pulsating blood varies from person to person, that variation dominates (RMS about 2 points in every skin group) and the pigment index makes dark skin slightly worse, because depth also changes the brightness ratio. No held-out reading met the Sjoding occult-hypoxemia rule (true below 88%, shown 92% or more; 300 such dark-skin readings per scenario, including true 86% and 87%): at 86-87% the melanin bias was about 3-4 points, short of the 5-6 needed. Within this model's simplifications, optics explains part of the bias, and the rest must come from elsewhere (calibration populations, perfusion, probe site, firmware). That is consistent with, not the reason for, the FDA's 2025 draft guidance asking for 150+ diverse subjects.

7. **In a hospital finger clip the melanin effect leans towards overestimation, the clinical direction.** Transmission model: LED on the nail side, detector (6 mm wide) under the pad, a 10 mm slab with skin on both faces and a blood-rich pulp, 4 million photons per wavelength (`scripts/finger.mjs`). Error at SaO2 75%, dark vs light skin, with an independent re-run in brackets:

   | pulsating blood | melanin on pad only, 30.5% | pad only, 10% (palmar skin is lighter) | both faces, 30.5% |
   |---|---|---|---|
   | superficial dermis | +1.5 (+1.4) | +1.7 (+1.7) | **+3.4 (+3.4)** |
   | deep dermis | -0.2 (-0.3) | +0.2 (+0.1) | -0.4 (-0.6) |
   | pulp | -0.2 (-0.3) | -0.1 (-0.1) | -0.5 (-0.7) |
   | all layers | -0.2 (-0.3) | +0.1 (0.0) | -0.4 (-0.6) |

   The deep-pulse underestimation of the reflectance model almost disappears, because transmitted light crosses every layer; what remains is an overestimate only when the pulse is confined to the superficial dermis (+1.5 to +3.4 at 75%, +1.7 to +3.8 at 70%); if deeper layers pulse too, the error is -0.2 to -0.6. At 60-70% Bickler et al. measured dark-minus-light differences of +2.35 to +4.30 points on three finger oximeters, the same direction and size as that extreme. Every finger scenario gives a calibration slope of 23-27, matching the commercial 110 - 25R. Simplifications: no bone, no nail plate, flat geometry.

## Comparison with published data

| | this model | published |
|---|---|---|
| light-skin calibration line, SaO2 = a - b·R (4 mm) | shallow 107.0 - 24.4R; dermis 107.3 - 23.1R; all layers 107.8 - 26.6R; deep only 110.2 - 43.0R | commercial approximation 110 - 25R; reflectance Monte Carlo (Al-Halawani et al. 2025, 3 mm) 110.8 - 30.0R |
| dark minus light skin error at low saturation, finger-clip model (same geometry as the measurement) | SaO2 70%: +1.7 to +3.8 if the pulse is confined to the superficial dermis, -0.5 to +0.1 if all layers pulse | +2.35 to +4.30 points at SaO2 60-70% for three finger oximeters (Bickler et al. 2005) |
| same, reflectance model (different geometry, not directly comparable) | SaO2 70%: +4.1 to +5.5 (shallow pulse), -3.7 to -5.9 (deep pulse), 2-4 mm | (same measurement as above) |

Without any fitting, the calibration slope lands in the published range for every scenario that includes the dermis, and far outside it for the deep-only extreme. The measured dark-minus-light overestimates match the finger-clip model only when its pulse is confined to the superficial dermis; with all layers pulsing the model gives almost no bias. So this is a plausibility check, not a validation of the sign or of where the pulse sits.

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
- **Prior work.** Monte Carlo studies of melanin in pulse oximetry exist (e.g. Al-Halawani et al. 2025), and melanin-corrected ratio-of-ratios models have been evaluated in reflective pulsatile simulations ("Skin tone corrected pulse oximetry models evaluated through reflective pulsatile Monte Carlo simulations", Biophotonics Discovery). What this project adds: making the depth of the pulse an explicit variable, showing it decides the sign, testing the correction against person-to-person depth variation and LED drift (where it fails), and an interactive tool anyone can check.
- **Precomputed tables.** 3 wavelengths × 3 scattering levels (0.8, 1.0, 1.2 × the Jacques value) × 2 million photons = 18 million photons per set, about 4.5 minutes on 8 CPU threads; a second set with new seeds (another 18 million) is used for held-out testing and repeatability. Detector rings at 2, 4 and 6 mm (±0.5 mm). For each ring an unbiased reservoir sample of 24,000 detected photons is stored (Float32, 1.4 MB per table).
- **In the browser.** The app loads the three 1.0-scattering tables (4.3 MB) and computes every reading live. "Fire 300 photons" runs the same `mc.js` in a Web Worker.

## Validation (`npm test`, 12 tests, plus `scripts/experiment.mjs`)

| check | result |
|---|---|
| van de Hulst slab (albedo 0.9, g 0.75, optical depth 2, matched boundary) | Rd 0.0965 vs 0.0974, Tt 0.6620 vs 0.6610 (400k photons, within 0.0015 / 0.0025) |
| Beer-Lambert (no scattering) | transmission = e^-1 within 0.006 |
| Energy conservation | specular + reflected + transmitted + absorbed + dropped = 1 within 1% |
| Spatially resolved reflectance, 3-11 mm | within 25% of Farrell 1992 and Kienle & Patterson 1997 diffusion theory (diffusion theory is itself approximate) |
| Perturbation vs direct layered run | per-layer absorption added after the run matches an independent MCML-style layered simulation (each layer its own absorption, new seed) within 2.2% for three absorption sets at 80,000 photons (test limit 4%; 1.3% at 150,000); uniform absorption within 5% |
| Fresnel, Henyey-Greenstein sampling, optical constants, regression | exact values from the sources |
| Monte Carlo noise | 95% bootstrap intervals over the stored photons; an independent replicate run (new seeds) lands inside them |
| Tissue-parameter sensitivity | one-at-a-time variation of 9 parameters (finding 3); within each depth scenario the sign does not change |
| Regression (`test/regression.test.mjs`) | headline errors from the shipped tables; first-order AC/DC vs a finite difference of ln(DC) within 1% |

`e2e/smoke.py` drives the real site at 1440 px and 390 px, fails on console errors or horizontal overflow, and checks that dragging the pulsating band from shallow to deep flips the error from "too high" to "too low".

## Limitations

- **Simplified geometries.** The main model is a reflectance sensor; the finger-clip model is a flat 10 mm slab without bone, nail plate or curvature, and only its precomputed results are shown in the app.
- Flat, homogeneous layers; real vessels are discrete and skin thickness varies. Epidermis thickness is fixed at 60 µm.
- Literature-average optical properties, not measured people. Scattering is the same in all layers. No patient data were used, so the size of each effect is a model estimate, not a clinical number.
- Optics only: no motion, low perfusion, ambient light, nail polish, LED wavelength spread or manufacturer firmware.
- The pigment-index calibration was tested only on simulated subjects. It would need a clinical desaturation study across skin tones before any use.

## Run it yourself (eight commands, about twelve minutes on 8 CPU threads)

```bash
npm test                                  # 12 physics, math and regression tests (Node 20+)
node scripts/simulate.mjs 2000000 8       # regenerate photon tables (about 4.5 min, 8 threads)
node scripts/simulate.mjs 2000000 8 1 data-b   # independent replicate tables (test subjects, repeatability)
node scripts/finger.mjs 4000000 8         # finger-clip transmission model (+ '8 1' for the replicate)
node scripts/experiment.mjs               # bias map + bootstrap, paths, calibration lines, experiment, drift sweep -> site/data/results.json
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
- AI assistance: most code and text (including the video narration) were drafted with Claude Code (Anthropic) under my direction; I chose the problem and model, set the parameters from the cited sources, and checked every result against the tests and sources above. The demo-video recorder in `video/` is adapted from a recorder I wrote for an earlier hackathon project.
- Data: Scott Prahl, hemoglobin absorption (OMLC); Steven L. Jacques, "Skin Optics", OMLC News 1998. Narration voice: Microsoft Edge text-to-speech. Font: Pretendard (SIL OFL).
- References: Sjoding MW et al., NEJM 2020;383:2477; U.S. FDA draft guidance "Pulse Oximeters for Medical Purposes" (Jan 2025); Wang L, Jacques SL, Zheng L, Comput Methods Programs Biomed 1995;47:131; Farrell TJ, Patterson MS, Wilson B, Med Phys 1992;19:879; Kienle A, Patterson MS, JOSA A 1997;14:246; Al-Halawani R, Qassem M, Kyriacou PA, Sensors 2025;25:559; Kamshilin AA et al., Sci Rep 2015;5:10494; Bickler PE, Feiner JR, Severinghaus JW, Anesthesiology 2005;102:715.

MIT License.
