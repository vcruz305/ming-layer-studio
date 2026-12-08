# demo-src/western-set

Original photoreal staged scene, the default bundled demo (`public/demos/western-set/`, title "Painted set (photoreal)"). A hand-painted canvas backdrop of a pink and blue sunset sky with fabric folds, rolling green hills, a mossy meadow with pink wildflowers, a large sandstone boulder with a smaller rock beside it, a worn leather cowboy hat resting on the boulder, a tan leather western saddle on a rock on the right, and a young person in a long embroidered suede coat in the centre. No third-party artwork.

**Generated locally** on an NVIDIA DGX Spark (GB10, 121.7 GiB unified memory), `Ming-Image-0.2-Design` (rev `3538f4c3…`) and `Ming-Image-0.2-Design-Layer` (rev `8cee63bf…`), bf16, eager attention.

## Files

- `prompt.txt`: the chosen text-to-image prompt (seed 42, prompt variant C).
- `candidates.json`: all six candidates (prompts, seeds, verdicts, measured times). `make_jobs.py` and `make_jobs2.py` regenerate the job files.
- `candidates/*.job.json`: sanitized Design job records for each candidate (`outputs` relative, home paths removed).
- `layer_prompt.txt`: the 7-layer semantic decomposition prompt, front to back (layer 1 = hat).
- `generation.job.json`, `decomposition.run.json`: sanitized records for the chosen candidate and the layer run.
- `composite.png`: the model's own 1280 x 720 reconstruction. Kept here, **not bundled** (see below).

## Process

1. **Round 1, three candidates** (2560 x 1440, steps 12, cfg 1.0): seeds 42 and 7 with prompt A, seed 123 with prompt B. Design server load 271.8 s (MemAvailable 68.2 GiB after load). Generation: 113.4 s, 111.3 s, 110.5 s; min MemAvailable 48.5 / 48.7 / 48.7 GiB.
   - Seed 42: best composition and separate hat, but both bare hands are visible at the sleeve ends. Rejected.
   - Seeds 7 and 123: black gloves visible. Rejected.
2. **Round 2, the "no hands" rule.** The person sentence was changed; nothing else. Design load 300.3 s. Generation: C seed 42 113.7 s (min 48.5 GiB), D seed 42 111.0 s (min 48.7 GiB), C seed 7 111.2 s (min 48.7 GiB).
   - C (arms clasped behind the back): no hands visible. **Chosen: seed 42.** Runner-up: C seed 7.
   - D (hands in the coat pockets): hands at the pocket openings are ambiguous on zoom. Rejected.
3. **Decomposition** of the chosen 2560 x 1440 image (fed at full size, like the other demos): Ming-Image-0.2-Design-Layer, bucket 1024 (working 1280 x 720), 7 layers, seed 42, steps 12, cfg 2.0. Layer server load 208.4 s. Decomposition generate_s 816.2 s. Min MemAvailable 28.11 GiB (guard at 4 GiB never reached). CUDA peak allocated 75.61 GiB (reserved 87.29 GiB). Recorded in `decomposition.run.json`.
4. **Layer check** on a checkerboard contact sheet, plus a hat-only check on a green background.
5. **Packaging** with `package_demos.py western-set`, then `optimize_pngs.sh western-set` (lossless).

## Layers (back to front)

| Index | File | Content (vision check) |
| --- | --- | --- |
| 01 | `painted-sky-backdrop` | Pink and blue sky, the canvas folds, hill silhouette in the lower band. Opaque pale-grey fill below the hill line (inferred). |
| 02 | `rolling-hills` | Green hills band, clean. |
| 03 | `meadow-ground` | Mossy meadow with pink flowers. **Includes the right-hand rock under the saddle** (should have been with the saddle). |
| 04 | `left-boulders` | Large sandstone boulder and smaller rock beside it. Hat is **not** here. |
| 05 | `saddle-on-rock` | Tan leather saddle only. No rock beneath it (see 03). |
| 06 | `person-in-coat` | Full figure, embroidered coat, dark shirt, boots, arms behind the back. Nothing else. |
| 07 | `leather-hat` | The hat alone (vision check on green). Faint alpha residue over about 5% of the canvas, not visible. |

Known quirks:

- The right-hand rock is assigned to Meadow ground, not Saddle on rock. The prompt named the saddle "on a rock". The model split them. I did not re-run to fix it: the split is usable (hat, person, boulders and saddle each hold their own content), and the one defect is documented here.
- Every alpha bounding box is the full canvas (faint residue, alpha 1 to 127, over about 2 to 7% of pixels). Layers are stored as returned, with no thresholding.
- Alpha-composited layers against the model composite: **27.5 dB PSNR**. The other demos are 34.7 and 38.0 dB. I did not investigate the cause; visually the stack matches the composite.
- Hidden pixels (the backdrop behind the hills, the meadow behind the person, the boulder under the hat) are model inferences.

## Bundle

- `public/demos/western-set/`: `source.png` (1280 x 720, the generation downscaled, RGB), `thumbnail.jpg` (640 px), `manifest.json` (`precomputed: true`), 7 RGBA layers under `layers/`. **No `composite.png`**: the manifest has no `composite` field, which is optional in `DemoManifest`. Leaving it out brings the bundle under the 6 MB budget with lossless PNGs only (the composite alone is 1.49 MB). It is kept in this folder.
- Lossless optimisation: the packager writes PIL PNGs (`optimize=True`), then `demo-src/optimize_pngs.sh western-set` runs optipng -o5 and zopflipng per file, keeping the smaller file. Each file was decoded before and after and is pixel-identical to the packager output.
- Bundle size: 5,010,584 bytes (4.78 MiB) in total; the seven layers are 3,363,201 bytes of that (all files under `public/demos/western-set/`).
