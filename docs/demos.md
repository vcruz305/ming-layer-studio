# Bundled demos

Three precomputed demos ship with the app under `public/demos/`. Choose one from the demo picker
(**Try Demo**). Nothing is generated live: the layers, composite and thumbnails are already in the
bundle, so you can edit, vectorize and export without a GPU or an endpoint.

The demos are original artwork made for this project. Each was generated on a local NVIDIA DGX Spark
(GB10) with the two Ming-Image 0.2 models in bf16 with eager attention. The provenance, run records
and the packaging script are in [`demo-src/`](../demo-src/README.md).

Every demo uses seed 42. Measured times are from the Spark's own run records: single runs, one per
job, not averages. The timings are for context and are not benchmarks.

## Summary

| Demo (`public/demos/<id>`) | Layers (back to front) | Document | Decomposition | Source image |
| --- | --- | --- | --- | --- |
| `product-ad` | 6, semantic | 1152 x 864 | bucket 1024, working 1152 x 864 | 2432 x 1824, downscaled |
| `character` | 11, rig | 426 x 640 | bucket 512, working 426 x 640 | 1664 x 2496, downscaled |
| `retro-scene` | 6, semantic | 1280 x 720 | bucket 1024, working 1280 x 720 | 2560 x 1440, downscaled |

"Semantic" means the layer prompt names each layer. "Rig" is the character-rigging layout (body parts
in occlusion order, background last). The layer prompts were written by hand; the PE rewriter was not
used (see [`demo-src/character/README.md`](../demo-src/character/README.md)).

## Settings

| Run | Steps | cfg | Seed | Resolution | Notes |
| --- | --- | --- | --- | --- | --- |
| Text-to-image (`inclusionAI/Ming-Image-0.2-Design`) | 12 | 1.0 | 42 | see each demo | `generate_s` from `generation.job.json` |
| Layer decomposition (`inclusionAI/Ming-Image-0.2-Design-Layer`) | 12 | 2.0 | 42 | bucket 512 or 1024 | `decomposition.run.json` |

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
| `product-ad` | 2432 x 1824: **148.5 s** (min 44.2 GiB during generation) | bucket 1024, 6 layers: **764.1 s** | 29.87 GiB | 74.01 GiB (reserved 85.55 GiB) |
| `character` | 1664 x 2496: **131.5 s** (min 44.6 GiB) | bucket 512, 11 layers: **215.2 s** | 49.46 GiB | 59.12 GiB (reserved 66.16 GiB) |
| `retro-scene` | 2560 x 1440: **110.7 s** (min 44.6 GiB) | bucket 1024, 6 layers: **669.7 s** | 32.6 GiB | 71.97 GiB (reserved 82.85 GiB) |

Model load times: Design 290.4 s ([`demo-src/README.md`](../demo-src/README.md)); Layer 196.1 s (product-ad
server start) and 224.7 s (retro-scene server start), from the `LOADED` log lines in
[`demo-src/character/aborted-1024-run.log`](../demo-src/character/aborted-1024-run.log).

The bridge timings from `docs/api.md` (same Spark, bridge run, different session) are listed in the
[README](../README.md#measured) and in [`docs/api.md`](api.md#verified-against-the-real-model).

## Demo details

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

### character: robot courier (character rig)

Original stylized robot courier: cream head with a teal visor, orange antenna, teal torso with a satchel
strap, a parcel box, dark-blue legs and black boots.

- Layers (back to front): Background, Legs and Footwear (Both), Bottomwear, Arms and Hands, Held Parcel
  Box, Topwear, Satchel Strap, Head (Source Base), Antenna, Eyewear (Visor Band), Eyes.
- Decomposed at bucket **512**, not 1024. A 1024-bucket run with 11 layers was stopped by the Spark's
  4 GiB MemAvailable guard at about 31 minutes, with no output (`demo-src/character/aborted-1024-run.log`).
  The working size is therefore 426 x 640, which is lower resolution than the other two demos.
- Alpha-composited layers against the model composite: 36.3 dB PSNR.

Known quirks (`demo-src/character/README.md`):

- The viewer-left arm stops at its wrist cuff. Its gripping hand is in the **Held Parcel Box** layer, so
  ownership is split and there are no duplicate pixels. The viewer-right arm includes its hand.
- The smile sits inside the **Eyewear (Visor Band)** layer. The model made no separate Mouth layer.
- **Eyes** are only the two cyan glows, with no sclera or outline.
- The background is pale grey with faint model-inferred texture.
- Hidden pixels behind overlapping parts (the head behind the visor, the torso behind the arms) are
  model inferences.

<details>
<summary>Text-to-image prompt (verbatim, <code>demo-src/character/prompt.txt</code>)</summary>

```text
Original stylized full-body character illustration, flat vector style with clean dark outlines, portrait 2:3 composition, one character centred and standing in a neutral front-facing pose on a plain pale grey background. A cheerful round-headed robot courier: a rounded cream-white head with a teal visor band and two small cyan eyes, and a short orange antenna with a yellow ball on top. A compact teal torso with a yellow chest badge and a brown leather satchel strap crossing the chest. Two thin articulated cream arms with cyan hands, the right hand holding a small brown parcel box. A dark-blue waist with a yellow belt. Two sturdy dark-blue legs ending in rounded black boots. No text, no letters, no logos, no background scenery.
```

</details>

<details>
<summary>Layer prompt (verbatim, <code>demo-src/character/layer_prompt.txt</code>)</summary>

```text
Decompose this image into 11 layers with the following specifications:

Number of layers: 11
Layer 1: Eyes. Two small glowing cyan robot eyes set in the teal visor band on the upper face.
Layer 2: Eyewear (Visor Band). Teal visor band across the upper face of the cream-white robot head.
Layer 3: Antenna. Short orange antenna with a yellow ball on top, rising from the crown of the head.
Layer 4: Head (Source Base). Rounded cream-white robot head with a dark outline, without the visor and eyes.
Layer 5: Satchel Strap. Brown leather strap crossing the teal chest diagonally from the left shoulder to the right hip.
Layer 6: Topwear. Compact teal robot torso with a yellow chest badge and a short neck joint to the head.
Layer 7: Held Parcel Box. Small brown parcel box held in the robot's right hand, intact and separate from the hand.
Layer 8: Arms and Hands. Two thin articulated cream arms with cyan hands hanging at the sides of the torso.
Layer 9: Bottomwear. Dark-blue robot waist with a yellow belt around the hips.
Layer 10: Legs and Footwear (Both). Two sturdy dark-blue legs ending in rounded black boots, standing side by side without overlapping.
Layer 11: Background. Plain pale grey backdrop with no scenery, text, shadows or symbols.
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
