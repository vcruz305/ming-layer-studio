# Bundled demos

Three precomputed demos ship with the app under `public/demos/`. The first one, `western-set`, is the
default showcase and is listed first in the demo picker (**Try Demo**). Nothing is generated live: the layers,
source and thumbnails are already in the bundle, so you can edit, vectorize and export without a GPU or an
endpoint.

The demos are original artwork made for this project. Each was generated on a local NVIDIA DGX Spark
(GB10) with the two Ming-Image 0.2 models in bf16 with eager attention. The provenance, run records
and the packaging script are in [`demo-src/`](../demo-src/README.md).

Every demo uses seed 42 for the final layers. Measured times are from the Spark's own run records: single runs,
one per job, not averages. The timings are for context and are not benchmarks.

The former `character` demo (a stylised robot courier) was removed from the bundle after review. Its source
record is kept in [`demo-src/character/`](../demo-src/character/README.md).

## Summary

| Demo (`public/demos/<id>`) | Layers (back to front) | Document | Decomposition | Source image |
| --- | --- | --- | --- | --- |
| `western-set` (default) | 7, semantic | 1280 x 720 | bucket 1024, working 1280 x 720 | 2560 x 1440, downscaled |
| `product-ad` | 6, semantic | 1152 x 864 | bucket 1024, working 1152 x 864 | 2432 x 1824, downscaled |
| `retro-scene` | 6, semantic | 1280 x 720 | bucket 1024, working 1280 x 720 | 2560 x 1440, downscaled |

"Semantic" means the layer prompt names each layer. The layer prompts were written by hand from the
composition; the PE rewriter was not used.

## Settings

| Run | Steps | cfg | Seed | Resolution | Notes |
| --- | --- | --- | --- | --- | --- |
| Text-to-image (`inclusionAI/Ming-Image-0.2-Design`) | 12 | 1.0 | 42 (`western-set`: 42 for the chosen candidate) | see each demo | `generate_s` from `generation.job.json` |
| Layer decomposition (`inclusionAI/Ming-Image-0.2-Design-Layer`) | 12 | 2.0 | 42 | bucket 1024 | `decomposition.run.json` |

Model revisions: Design `3538f4c311cf8f5256d631ddb7f47793f741aa2e`, Design-Layer
`8cee63bf56703672f8a3a3b0a92fb34b9424d1ec`, Ming-Image code `041945f5c36d20cbf0fc6debc0a810a747e19644`
(from [`demo-src/README.md`](../demo-src/README.md)). Stack: torch 2.13.0+cu130, transformers 4.57.1,
diffusers 0.36.0, driver 580.178.04.

## Measured times (DGX Spark GB10)

Source for every row: the demo's own record. `generation.ms` is in `public/demos/<id>/manifest.json`
and `generate_s` in `demo-src/<id>/*.json`. The memory columns come from the decomposition run records
(`host_memory`, `cuda_memory`). Values are single runs.

| Demo | Text-to-image | Decomposition | Min MemAvailable (decompose) | CUDA peak allocated (decompose) |
| --- | --- | --- | --- | --- |
| `western-set` | 2560 x 1440: **113.7 s** (min 48.5 GiB; chosen candidate, seed 42) | bucket 1024, 7 layers: **816.2 s** | 28.11 GiB | 75.61 GiB (reserved 87.29 GiB) |
| `product-ad` | 2432 x 1824: **148.5 s** (min 44.2 GiB during generation) | bucket 1024, 6 layers: **764.1 s** | 29.87 GiB | 74.01 GiB (reserved 85.55 GiB) |
| `retro-scene` | 2560 x 1440: **110.7 s** (min 44.6 GiB) | bucket 1024, 6 layers: **669.7 s** | 32.6 GiB | 71.97 GiB (reserved 82.85 GiB) |

Model load times: Design 271.8 s (`western-set` round 1) and 300.3 s (round 2), 290.4 s for the earlier demos
([`demo-src/README.md`](../demo-src/README.md)). Layer 208.4 s (`western-set`), 196.1 s (product-ad server start)
and 224.7 s (retro-scene server start), from the `LOADED` log lines of each run.

The bridge timings from `docs/api.md` (same Spark, bridge run, different session) are listed in the
[README](../README.md#measured) and in [`docs/api.md`](api.md#verified-against-the-real-model).

## Demo details

### western-set: painted set (photoreal)

Original photoreal staged scene, the default showcase: a hand-painted canvas backdrop of a pink and blue
sunset sky with visible fabric folds, rolling green hills, a mossy meadow with pink wildflowers, a large
sandstone boulder with a smaller rock beside it, a worn leather cowboy hat resting on the boulder, a tan
leather western saddle on a rock on the right, and a young person in a long embroidered suede coat in the centre.

- Layers (back to front): Painted sky backdrop, Rolling hills, Meadow ground, Left boulders, Saddle on rock,
  Person in coat, Leather hat. The hat is its own layer, so it can be lifted out.
- Chosen candidate: seed 42, prompt variant C (arms clasped behind the back, so no hands are visible).
  Six candidates were generated in two rounds; the rejects and the reasons are in
  [`demo-src/western-set/candidates.json`](../demo-src/western-set/candidates.json).
- The `composite.png` (the model's own 1280 x 720 reconstruction) is **not bundled**. It is kept in
  `demo-src/western-set/composite.png`. Leaving it out keeps the bundle under 6 MB with lossless PNGs only.
  `composite` is optional in the manifest, so the app loads the demo without it.
- Alpha-composited layers against the model composite: 27.5 dB PSNR. This is lower than the other two demos
  (34.7 and 38.0 dB), and I did not investigate the cause.

Known quirks (`demo-src/western-set/README.md`):

- The **right-hand rock under the saddle** was assigned to **Meadow ground**, not to the saddle. The saddle layer
  holds only the saddle, so lifting it leaves the rock behind.
- The **Painted sky backdrop** holds an opaque pale-grey fill below the hill line, which the model inferred behind
  the hills and meadow. It never shows in the layered view, because the hills and meadow cover it.
- Every layer's alpha has low-level residue across the full canvas (alpha 1 to 127 over about 2 to 7% of the
  pixels), so every alpha bounding box is the full canvas. Layers are stored as returned, with no thresholding.
- Hidden pixels behind the person, the boulders and the saddle are model inferences, not photographs.

<details>
<summary>Text-to-image prompt (verbatim, <code>demo-src/western-set/prompt.txt</code>)</summary>

```text
Photorealistic cinematic photograph of an outdoor theatrical film set at golden hour, shot on a full-frame camera with a 35 mm lens, natural soft light. In the background, a hand-painted canvas backdrop of a pink and blue sunset sky with visible fabric folds and brush texture, and rolling green hills beyond it. The meadow floor is mossy green grass with clusters of pink wildflowers. On the left, a large weathered sandstone boulder with a smaller rock lying beside it; resting on top of the large boulder is a worn brown leather cowboy hat, a separate object, fully visible with clear space around its brim. On the right, a tan leather western saddle rests on a flat rock. In the centre stands a young adult person, full body, facing the camera, wearing a long embroidered tan suede coat over a dark shirt, dark trousers and brown leather boots, arms clasped behind the back so that the hands are completely hidden behind the body; no hands, fingers or gloves are visible; the face is calm, natural and clearly rendered. Rich colour, high detail, realistic texture on suede, leather, stone and moss. 16:9 landscape composition. No text, no logos, no watermarks.
```

</details>

<details>
<summary>Layer prompt (verbatim, <code>demo-src/western-set/layer_prompt.txt</code>)</summary>

```text
Decompose this image into 7 layers with the following specifications:

Number of layers: 7
Layer 1: Leather hat. The worn brown leather cowboy hat resting on top of the large left boulder; isolate only the hat on a transparent canvas, transparent elsewhere.
Layer 2: Person in coat. The young person standing in the centre, full body facing the camera, in the long embroidered tan suede coat, dark shirt, dark trousers and brown leather boots; transparent elsewhere.
Layer 3: Saddle on rock. The tan leather western saddle resting on a flat rock on the right; transparent elsewhere.
Layer 4: Left boulders. The large weathered sandstone boulder on the left and the smaller rock beside it; transparent elsewhere.
Layer 5: Meadow ground. The mossy green meadow floor with clusters of pink wildflowers across the lower part of the frame; transparent elsewhere.
Layer 6: Rolling hills. The rolling green hills of the painted backdrop between the meadow and the sky; transparent elsewhere.
Layer 7: Painted sky backdrop. The hand-painted canvas backdrop of the pink and blue sunset sky with visible fabric folds, filling the full canvas.
```

</details>

### character: no longer bundled

The robot courier (11 body-part layers, bucket 512) was removed from `public/demos/` and from
`index.json` after review. It was rejected as stylised. The source record stays in
[`demo-src/character/`](../demo-src/character/README.md), including its aborted 1024-bucket log. Its
vectorize and export benchmark numbers in `bench/results/` were measured on this demo and are not
regenerated for the new set.

### product-ad: wireless headphones

Original generated product advertisement: matte-teal headphones on a teal gradient, headline and
subline text, accent shapes and a contact shadow.

- Layers (back to front): Background, Accent shapes, Contact shadow, Product, Headline text, Subline text.
- Layer text reads exactly: headline `SOUND, UNLAYERED`, subline `Wireless noise-cancelling headphones`
  (checked by vision on a checkerboard contact sheet).
- Alpha-composited layers against the model composite: 34.7 dB PSNR (`demo-src/product-ad/README.md`).

Known quirks:

- Every layer's alpha has low-level residue across the whole canvas (alpha 1-15 over about 2-8% of the
  pixels). The alpha bounding box is therefore the full canvas, and cropping saved nothing. Layers are
  stored as returned, with no thresholding.
- Hidden pixels behind objects (for example the background behind the headphones and the headline) are
  model inferences, not photographs.

<details>
<summary>Text-to-image prompt (verbatim, <code>demo-src/product-ad/prompt.txt</code>)</summary>

```text
Premium product advertisement, landscape 4:3 composition, studio lighting from the upper left. A sleek matte-teal wireless over-ear headphone floats centre-right on a smooth teal-to-deep-blue gradient stage, with soft highlights on the ear cups and a thin silver headband. Large bold white condensed sans-serif headline text reads exactly 'SOUND, UNLAYERED' in one line across the upper left third. Directly under the headline, a small light-grey sans-serif subline reads exactly 'Wireless noise-cancelling headphones'. Abstract geometric accent shapes: a large translucent coral circle behind the headphones at the upper right, a thin amber ring at the lower left, and a pale mint triangle near the bottom centre. A soft elliptical contact shadow sits on the ground under the headphones. Clean minimal high-end product-photography style. Render the text exactly as written, with no other text and no logos.
```

</details>

<details>
<summary>Layer prompt (verbatim, <code>demo-src/product-ad/layer_prompt.txt</code>)</summary>

```text
Decompose this image into 6 layers with the following specifications:

Number of layers: 6
Layer 1: Subline text. The small light-grey sans-serif line "Wireless noise-cancelling headphones" directly under the headline in the upper left; isolate only the letters on a transparent canvas.
Layer 2: Headline text. The large bold white condensed headline "SOUND, UNLAYERED" in one line across the upper left third; isolate only the letters on a transparent canvas.
Layer 3: Product. The sleek matte-teal wireless over-ear headphones floating centre-right, with the thin silver headband and soft highlights on the ear cups; keep the exact shape and position, transparent elsewhere.
Layer 4: Contact shadow. A soft dark translucent teal elliptical shadow on the ground directly beneath the headphones; transparent elsewhere.
Layer 5: Accent shapes. A large translucent coral circle at the upper right behind the headphones, a thin amber ring at the lower left, and a pale mint triangle near the bottom centre; transparent elsewhere.
Layer 6: Background. Smooth teal-to-deep-blue gradient stage filling the full canvas with soft studio lighting from the upper left.
```

</details>

### retro-scene: pixel-art side-scroller

Original 16-bit pixel-art side-scroller: pale sky and sun, violet mountains, ruin towers and pines,
grass-topped terrain, dark foreground grass, a knight and a gold coin.

- Layers (back to front): Background, Far, Midground, Terrain, Actors, Foreground.
- Alpha-composited layers against the model composite: 38.0 dB PSNR.

Known quirks (`demo-src/retro-scene/README.md`):

- The raised stone ledge that the prompt put in **Terrain** was assigned to **Midground** by the model.
  Terrain holds only the grass and earth strip.
- The **Background** is the sky and sun. Its lower half is a pale grey fill that the model inferred behind
  the terrain and midground. It never shows in the composite.
- Hidden pixels behind the midground and terrain are model inferences.

<details>
<summary>Text-to-image prompt (verbatim, <code>demo-src/retro-scene/prompt.txt</code>)</summary>

```text
16-bit pixel-art retro side-scrolling platformer environment, landscape 16:9, strict fixed side-on camera, crisp hard pixel edges, limited palette of warm dusk colours. Far background: a pale peach sky with a large pale-yellow sun near the top right. Far layer: distant layered violet mountain ranges across the horizon. Midground: crumbling grey-blue stone ruin towers and round dark-green pine trees on the left and right. Playable terrain: a continuous brown-earth ground strip with a bright green grass top along the lower third of the frame, with one raised stone ledge in the centre. Foreground: dark olive grass tufts and small bushes silhouetted along the very bottom edge, in front of the ground. Actors: a small pixel knight with a red cape and silver helmet standing on the grass at the left third, and one spinning gold coin collectible floating above the stone ledge on the right. No text, no HUD, no letters, no logos, no panels.
```

</details>

<details>
<summary>Layer prompt (verbatim, <code>demo-src/retro-scene/layer_prompt.txt</code>)</summary>

```text
Decompose this image into 6 layers with the following specifications:

Number of layers: 6
Layer 1: Foreground. Dark olive grass tufts and small bushes silhouetted along the very bottom edge of the scene; transparent elsewhere.
Layer 2: Actors. A small pixel knight with a red cape and silver helmet standing on the grass at the left third, and one spinning gold coin floating above the stone ledge on the right; transparent elsewhere.
Layer 3: Terrain. The continuous brown-earth ground strip with a bright green grass top along the lower third and one raised stone ledge in the centre; transparent elsewhere.
Layer 4: Midground. Crumbling grey-blue stone ruin towers and round dark-green pine trees on the left and right; transparent elsewhere.
Layer 5: Far. Distant layered violet mountain ranges across the horizon; transparent elsewhere.
Layer 6: Background. Pale peach sky with a large pale-yellow sun near the top right, filling the full canvas.
```

</details>

## Bundle format

Each demo folder holds:

- `manifest.json`: layer list (name, file, x, y, w, h), the generation and decomposition settings, and the
  prompts. `public/demos/index.json` lists the three demos.
- `source.png`: the source image at working size. `composite.png`: the model's own reconstruction at working
  size. `thumbnail.jpg`: 640 px preview.
- `layers/NN-name.png`: lossless RGBA layers, stored back to front.

Every layer in the three manifests spans the full working canvas (`x=0, y=0`, `w` and `h` equal to the document
size). That follows from the residue noted above.

[`demo-src/package_demos.py`](../demo-src/package_demos.py) writes this layout from staged Spark outputs. It
reads from a scratch directory, so its paths are not portable. The model's output order is front to back, and
the script writes back to front. `demo-src/spark-scripts/` holds copies of the resident layer server, with only
the root path changed. The upstream project was not modified.

## What to check before you rely on a demo

- Decomposition is model output. Check the layers against the composite before you use them. Hidden pixels
  are inferences.
- Do not treat a demo as evidence of what your own endpoint will produce. The bundled layers were produced on
  one GPU class (the Spark) with one seed.
