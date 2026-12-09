<p align="center">
  <img src="docs/assets/header.svg" alt="Ming Layer Studio: Your images. Your layers. Your hardware." width="100%">
</p>

# Ming Layer Studio

**Your images. Your layers. Your hardware.**

Ming Layer Studio is a browser-based editor for layered images. Generate a visual design or split a
flattened image into editable RGBA layers with the open Ming-Image models, then edit those layers,
trace them to vector paths, and export layered files. The app runs in your browser. Your images go
only to the inference endpoint you configure, on your own machine or your own server.

Layered image editing is getting attention; this is an open, local-first option.

> Ming Layer Studio is an independent community project. It is not an official inclusionAI product
> and is not affiliated with inclusionAI or Google.

## Try it

**Live app:** <https://vcruz305.github.io/ming-layer-studio/>

Demo mode needs no setup. Open the app and choose a demo from the demo picker. The demo layers are
precomputed and bundled with the app, so you can edit, vectorize and export them without a GPU or an
endpoint. Details of the three demos are in [docs/demos.md](docs/demos.md). The default demo is `western-set`, a photoreal staged scene.

![Welcome screen with the demo button, the connect button and the drop zone](docs/assets/screenshots/01-welcome.png)

![Edit view of the photoreal Painted set demo: seven Ming layers, the leather hat selected with a frame that hugs the hat, no endpoint needed](docs/assets/screenshots/02-demo-edit.png)

## Features

- **Generate:** text-to-image with Ming-Image-0.2-Design through your endpoint.
- **Decompose:** split a flattened image into transparent RGBA layers with Ming-Image-0.2-Design-Layer.
- **Bounding-box extraction:** draw boxes on the source and extract those objects as layers.
- **Edit:** move, rotate and scale layers, reorder them, change opacity and visibility, recolour with
  tint, and undo or redo.
- **Exploded view:** pull the layers apart in 3D to check overlaps and stacking.

  ![Exploded view of the Painted set demo: each layer floats as a cropped card in a 3D stack](docs/assets/screenshots/03-exploded-view.png)

- **Source compare:** compare the layers against the original image.
- **Vectorize:** trace any layer to SVG paths in a Web Worker with VTracer. Presets: logo, flat, pixel,
  detailed, photo.

  ![Vectorize tab on the product-ad demo: the headline layer traced in the browser, raster and vector previews side by side (15 paths, 11.4 KB)](docs/assets/screenshots/04-vectorize.png)

- **Layered SVG export:** hybrid (recommended), raster or full-vector modes. See [docs/svg-export.md](docs/svg-export.md).

  ![Project and export menu: hybrid, raster and full-vector SVG, flattened PNG, layer PNGs, ZIP and ORA](docs/assets/screenshots/05-export-menu.png)

- **Other exports:** PNG (flattened or per layer), ZIP (layers, composite, SVGs and a manifest without
  keys), and OpenRaster (ORA).
- **Project files:** save and reopen your work as `.mlsproj` (a ZIP).

## Quick start: connect your local AI

The app needs an inference endpoint for Generate and Decompose. Demo mode does not. Pick one of three ways
to connect. Full details and troubleshooting are in [docs/connect.md](docs/connect.md).

![Connection wizard in shared-server mode, connected to a local ming-bridge (fake mode, for the screenshot)](docs/assets/screenshots/06-connect-wizard.png)

1. **Direct from the Pages site to a local server.** Run a vLLM-Omni server on your machine, for example
   at `http://127.0.0.1:8091/v1`, and make sure your server sends
   `Access-Control-Allow-Origin: https://vcruz305.github.io`. Chrome may show a *Local Network Access*
   prompt. Whether and how it appears is **to be verified in the release test**, so treat this route as
   unconfirmed until then.
2. **Trusted HTTPS endpoint.** Put your server behind HTTPS and authentication (for example a reverse
   proxy), then use its URL, such as `https://ming.example.com/v1`. Browsers block an HTTPS page from
   calling plain `http://` endpoints on other machines, so this is the route for servers on another
   machine.
3. **Bridge, same-origin (fallback).** The optional bridge wraps the Ming-Image code and can serve the app
   from the same origin, which avoids CORS. The bridge needs a checkpoint **directory**, so download the
   checkpoints first:

   ```bash
   npm run build:local
   python3 bridge/ming_bridge.py --model layer \
     --model-path /path/to/Ming-Image-0.2-Design-Layer \
     --ming-repo /path/to/Ming-Image \
     --static dist
   ```

   Setup, the full flag reference (taken from `--help`) and the origin and bind rules are in
   [docs/bridge.md](docs/bridge.md). Run `python3 bridge/ming_bridge.py --help` for the flags in your
   checkout. Endpoint protocols and HTTP routes are in [docs/api.md](docs/api.md).

## Privacy

- Your images and prompts go only to the endpoint you configure. The app has no backend of its own.
- API keys are kept in memory only. They are never written to exports or logs. Saving the endpoint
  configuration is an explicit opt-in.
- Do not expose an unauthenticated inference server to the public internet. For a remote GPU box, use an
  SSH tunnel. See [SECURITY.md](SECURITY.md).

## What Ming does, and what this app does

| Ming-Image models | This app |
| --- | --- |
| Generate visual designs from a prompt (Ming-Image-0.2-Design). | Connects to your endpoint, sends prompts and parameters, and keeps the results. |
| Decompose a flattened design into transparent RGBA layers (Ming-Image-0.2-Design-Layer). | Places the layers on a canvas and lets you edit them. |
| Output raster images. Ming does **not** output SVG. | Traces layers to vector paths (VTracer, in your browser) and assembles layered SVG files. |
| Run inference on your GPU. | Runs everything else in your browser: editing, vectorization, SVG assembly and export. |

## Measured

Every number below is copied from a file in this repository. The link on each table points at the source.
Each figure is from a single run on the hardware named, so treat them as context, not as benchmarks.
See [Limitations](#limitations).

### Generation and decomposition (NVIDIA DGX Spark, GB10)

bf16, eager attention, seed 42. Text-to-image uses 12 steps and cfg 1.0. Decomposition uses 12 steps and cfg 2.0.

| Run | Resolution / bucket | Time | Source |
| --- | --- | --- | --- |
| Text-to-image, product-ad | 2432 x 1824 | **148.5 s** | [`public/demos/product-ad/manifest.json`](public/demos/product-ad/manifest.json) |
| Text-to-image, western-set (default demo) | 2560 x 1440 | **113.7 s** | [`public/demos/western-set/manifest.json`](public/demos/western-set/manifest.json) |
| Text-to-image, character (removed from the bundle) | 1664 x 2496 | **131.5 s** | [`demo-src/character/generation.job.json`](demo-src/character/generation.job.json) |
| Text-to-image, retro-scene | 2560 x 1440 | **110.7 s** | [`public/demos/retro-scene/manifest.json`](public/demos/retro-scene/manifest.json) |
| Decompose, product-ad (semantic, 6 layers) | bucket 1024, working 1152 x 864 | **764.1 s** | [`demo-src/product-ad/decomposition.run.json`](demo-src/product-ad/decomposition.run.json) |
| Decompose, retro-scene (semantic, 6 layers) | bucket 1024, working 1280 x 720 | **669.7 s** | [`demo-src/retro-scene/decomposition.run.json`](demo-src/retro-scene/decomposition.run.json) |
| Decompose, western-set (semantic, 7 layers) | bucket 1024, working 1280 x 720 | **816.2 s** | [`demo-src/western-set/decomposition.run.json`](demo-src/western-set/decomposition.run.json) |
| Decompose, character (rig, 11 layers; removed from the bundle) | bucket 512, working 426 x 640 | **215.2 s** | [`demo-src/character/decomposition.run.json`](demo-src/character/decomposition.run.json) |
| Bridge, decompose `retro-scene/source.png` (5 layers, server time) | bucket 512 | **91.1 s** | [`docs/api.md`, Timings](docs/api.md#timings-single-run-each-the-first-call-after-a-model-load-is-included) |
| Bridge, bounding-box decompose `product-ad` (2 boxes + background) | bucket 512 | **57.8 s** | [`docs/api.md`, Timings](docs/api.md#timings-single-run-each-the-first-call-after-a-model-load-is-included) |
| Bridge, text-to-image 1024 x 1024 (`/v1/images/generations`) | 1024 | **23.9 s** | [`docs/api.md`, Timings](docs/api.md#timings-single-run-each-the-first-call-after-a-model-load-is-included) |
| Model load, Design / Layer | — | 290.4 s / 196.1 s and 224.7 s (demo logs); 4 min 29 s / 3 min 22 s (bridge run) | [`demo-src/README.md`](demo-src/README.md), [`docs/api.md`](docs/api.md#timings-single-run-each-the-first-call-after-a-model-load-is-included) |

The demo rows use the Spark's own run records (single run each). The memory and CUDA numbers for each
demo are in [docs/demos.md](docs/demos.md). The bridge rows come from a separate session and include the
first call after a model load.

### Vectorization (VTracer in WebAssembly, headless Chrome 155)

23 layers from the three demos, each traced with 5 presets, 3 timed runs each. Medians across the layers.
Median colour PSNR is over pixels both masks call opaque. Median IoU is alpha IoU at threshold 128. Totals are sums of the
per-layer medians.

| Preset | Median in-worker ms (min / max) | Median colour PSNR (dB) | Median alpha IoU | Total bytes (23 layers) |
| --- | --- | --- | --- | --- |
| `logo` | 66.5 (17.7 / 286.7) | 27.85 | 0.9816 | 702,919 |
| `flat` | 64.7 (18.0 / 158.3) | 26.76 | 0.9829 | 53,153 |
| `pixel` | 82.3 (23.3 / 1009.2) | 45.56 | 1.0000 | 8,187,255 |
| `detailed` | 73.2 (19.3 / 799.0) | 31.55 | 0.9810 | 2,357,047 |
| `photo` | 69.8 (18.0 / 615.2) | 25.95 | 0.9726 | 287,367 |

Cold first call (worker start and WASM init, wall clock): 185.8 ms. Warm repeat: 44.1 ms.
Source: [`bench/results/vectorize.md`](bench/results/vectorize.md) (per-preset, per-demo and per-layer tables).

### SVG and archive sizes (bundled demos, headless Chrome 155)

| Demo | Layered SVG (raster) | Hybrid SVG | Full vector SVG |
| --- | --- | --- | --- |
| `product-ad` | 3,281,909 B | 1,856,721 B | 814,006 B |
| `character` | 656,248 B | 127,098 B | 127,063 B |
| `retro-scene` | 3,189,113 B | 3,189,136 B | 1,419,776 B |

Reopened in a fresh Chrome page, PSNR (dB) against the original un-vectorized demo: hybrid 23.88 / 25.43 / 100.00
and full vector 18.89 / 25.43 / 33.16 for `product-ad` / `character` / `retro-scene`. Layered SVG (raster) is 100.00 for all three.
ORA: `character` 260,799 B, `product-ad` 2,767,310 B, `retro-scene` 3,834,900 B. ZIP: `character` 1,675,751 B
(the other two ZIPs were kept out of the examples, at 9.31 MB and 10.26 MB).
Sources: [`bench/results/export.md`](bench/results/export.md) and [`bench/results/export.raw.json`](bench/results/export.raw.json).

## Limitations

- **Timings are single runs** on one GPU class (the DGX Spark, GB10). The bridge numbers include the first call after
  a model load. They are not benchmarks, and other GPUs are untested.
- **The default demo, `western-set`, has 7 layers, and the right-hand rock under the saddle is in the meadow layer.** Its
  composite is not bundled, to stay under 6 MB. See [docs/demos.md](docs/demos.md).
- **The former `character` demo was removed from the bundle** (after review, as stylised art). Its vectorize and export
  benchmark results in `bench/results/` still describe it. They have not been re-run for `western-set`.
- **Layers carry low-level alpha residue.** In the product-ad demo, every layer has alpha 1 to 15 over about 2 to 8% of
  its pixels, so the alpha bounding box is the full canvas. Layers are stored as returned, with no thresholding.
- **Hidden pixels are model inferences.** The pixels behind occluded objects (for example the background behind the
  headphones) were invented by the model. They are not photographs.
- **Full-vector SVG is lossy for photographic layers.** Gradients become flat regions. On `product-ad` the full-vector
  reopen measures 18.89 dB against the original. Use hybrid or raster when you need fidelity. See
  [docs/svg-export.md](docs/svg-export.md).
- **Text in SVG is live `<text>`** in hybrid and vector exports, and it needs the font installed where the file is opened.
  Raster exports store text as a PNG.
- **Ming does not output SVG.** Every Ming layer is raster. Vectors come from the local VTracer step.
- **vLLM-Omni was not tested.** Only the bridge was run against the real models, from the Spark itself. The
  `vllm-omni` adapter has only been checked against the bridge's responses. A live vLLM-Omni server has not been checked.
- **Only headless Chrome on Linux has been tested** (Chrome 155.0.8059.39). Firefox, Safari, Edge, Chrome on Android,
  iOS and Windows or macOS are untested. See the table below.
- **Local Network Access is not yet verified.** Connecting the HTTPS Pages site to a local `http://127.0.0.1` endpoint
  depends on Chrome's Local Network Access permission and on mixed-content rules. Both are **to be verified in the
  release test**. Until that test is recorded, use the bridge in same-origin mode or an HTTPS endpoint.
- **Only the Spark was used.** This project has not established a minimum GPU for the models. Results here are for the
  DGX Spark (GB10) only.

## Browser compatibility

| Browser | Status |
| --- | --- |
| Chrome 155.0.8059.39, headless, Linux | Tested: demo mode, vectorization, SVG / ZIP / ORA / project export. |
| Chrome, mobile viewport (412 x 915, Linux host) | Demo-mode screenshot captured at this size. No full mobile workflow record yet. |
| Microsoft Edge (desktop) | Untested |
| Firefox (desktop) | Untested |
| Safari (macOS) | Untested |
| Chrome (Android), Safari (iOS) | Untested, no real device tested |

The screenshot above (07) is the Chrome mobile viewport. Full table, the feature-by-feature record and how to add a
result: [docs/browser-support.md](docs/browser-support.md).

![Mobile viewport at 412 x 915: the Painted set demo in the Edit view](docs/assets/screenshots/07-mobile-demo-edit.png)

## Development

Requirements: Node.js. CI uses Node 24 (`.github/workflows/ci.yml`); `package.json` declares no `engines` minimum.

```bash
npm ci
npm run dev            # Vite dev server
npm run lint           # oxlint
npm run typecheck      # tsc -b --noEmit
npm test               # Vitest
npm run test:e2e       # Playwright, system Chrome (/usr/bin/google-chrome; override with CHROME_PATH). Not run in CI.
npm run build          # production build, base path /ming-layer-studio/ (GitHub Pages)
npm run build:local    # production build with base path / (bridge and local preview)
npm run preview        # serve the built app locally
```

The architecture and source map are in [docs/architecture.md](docs/architecture.md).

## Documentation

- [Connect your local AI](docs/connect.md): connection strategies, CORS, Local Network Access, troubleshooting
- [Running the bridge](docs/bridge.md): setup, flags and security rules
- [The bundled demos](docs/demos.md): prompts, settings, measured times and model quirks
- [SVG export and vectorization](docs/svg-export.md): export modes, ids, tint, text and validation
- [Architecture](docs/architecture.md)
- [Browser compatibility](docs/browser-support.md): the tested matrix and how to record a result
- [API reference](docs/api.md): endpoint protocols, bridge routes, timings and the real-model record

## Contributing

Issues and pull requests are welcome. Before you open a pull request, run `npm run lint`,
`npm run typecheck`, `npm test` and `npm run build`. The same checks run in CI on every pull request.
Keep changes focused, and do not commit model weights or API keys.

Security problems: report them privately through the repository's **Security** tab. See
[SECURITY.md](SECURITY.md).

## Credits

- Models: [Ming-Image-0.2-Design](https://huggingface.co/inclusionAI/Ming-Image-0.2-Design) and
  [Ming-Image-0.2-Design-Layer](https://huggingface.co/inclusionAI/Ming-Image-0.2-Design-Layer) by
  inclusionAI. Inference code: [inclusionAI/Ming-Image](https://github.com/inclusionAI/Ming-Image).
- Vectorization: [VTracer](https://github.com/visioncortex/vtracer) by visioncortex (MIT; the vendored copy also
  carries the Apache-2.0 text, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
- Other dependencies are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

Ming Layer Studio is released under the [MIT License](LICENSE). Model weights are not included in this
repository and are governed by their own model licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
