# SVG export and vectorization

This page describes what the app writes today. The source of truth is `src/export/svg.ts`
(export and validation), `src/vectorization/index.ts` (presets) and `src/export/bundle.ts` (ZIP).

Ming does not output SVG. Ming produces RGBA raster layers. Everything vector in the app comes from the
local vectorization step (VTracer compiled to WebAssembly, run in a Web Worker) and from the SVG assembly
in `src/export/svg.ts`.

## Vectorization

Each layer can be traced to vector paths. The app ships five presets (labels and descriptions from
`PRESETS` in `src/vectorization/index.ts`):

| Preset | Label | What the code says it is for |
| --- | --- | --- |
| `logo` | Logo | Crisp, few colours, smooth curves. Logos, icons, flat art with clean edges. |
| `flat` | Flat colour | Poster-like flat regions with straight edges and fewer nodes. |
| `pixel` | Pixel art | Hard pixel-lattice edges for low-resolution pixel art. |
| `detailed` | Detailed | Keeps fine detail and small shapes. More paths, bigger files. |
| `photo` | Photo | Heavier speckle filtering and coarse colour layers for photographic input. |

The traced result is sanitized before it is stored on the layer. Tracing happens in the worker, so the UI
stays responsive, and a running trace can be cancelled.

Measured trace times, colour PSNR, alpha IoU and sizes per preset (23 layers from the three demos, headless
Chrome) are in [`bench/results/vectorize.md`](../bench/results/vectorize.md). Summary:

| Preset | Median in-worker ms | Median colour PSNR (dB) | Median alpha IoU |
| --- | --- | --- | --- |
| `logo` | 66.5 | 27.85 | 0.9816 |
| `flat` | 64.7 | 26.76 | 0.9829 |
| `pixel` | 82.3 | 45.56 | 1.0000 |
| `detailed` | 73.2 | 31.55 | 0.9810 |
| `photo` | 69.8 | 25.95 | 0.9726 |

Medians are across the 23 layers. Minimum IoU is low for some text and photo layers (the `photo` preset
has a minimum of 0.2310); see the per-layer table in `vectorize.md`.

## Export modes

Three SVG modes are available in the **Project & export** menu: **Hybrid SVG** (recommended), **Layered SVG
(raster)** and **Full vector SVG**.

| Mode | Raster layer | Vector layer (traced) | Text layer |
| --- | --- | --- | --- |
| `raster` | Embedded PNG (tinted if a tint is set) | Embedded PNG of the raster | Embedded PNG (from the stored raster, or drawn from the text if none is stored) |
| `hybrid` | Embedded PNG | Vector paths | Live `<text>` |
| `vector` | Traced to vector paths with the `detailed` preset | Vector paths | Live `<text>` |

Details that matter when you open the file:

- **Hybrid:** layers with traced vector data become paths, text layers become `<text>`, and everything else
  stays an embedded PNG. A layer marked as vector but with no vector data is embedded as a PNG with a warning.
- **Vector:** raster-only layers (photographic or pixel art) are traced with the `detailed` preset. A layer that
  cannot be traced is left out, and the export lists a warning. The output has no `<image>` and no `data:`
  payloads.
- **Raster:** text layers are PNG, not `<text>`. Only hybrid and vector keep text editable.
- **Hidden layers** are never exported. The app does not pass the option that would include them.

The SVG has one `<g>` group per layer, in back-to-front order (the same order as the canvas, because SVG paints
in document order). The root `<svg>` sets `width`, `height` and `viewBox` to the document size in pixels.

## Layer groups and ids

Each exported layer is a `<g>` with:

- `id="layer-<slug>"`: the layer id in lowercase, with non-alphanumeric characters replaced by `-`. A repeated
  id gets a suffix (`-2`, `-3`, ...).
- `inkscape:groupmode="layer"` and `inkscape:label="<layer name>"`. Inkscape's Layers panel should show the
  names from the app. Opening the files in Inkscape has not been tested.
- `opacity` when the layer opacity is not 1.
- `transform="matrix(...)"` when the layer has a position, scale or rotation. The matrix is the editor's own
  affine, so the SVG and the workspace agree.
- `fill="<tint>"` when a vector or text layer has a tint.

Traced paths get ids prefixed with `v<layer index>-`, so they never collide with another layer's ids.

## Tint

- **Embedded PNGs with a stored raster** (any layer in any mode): each pixel's RGB is multiplied by the tint, and
  alpha is kept, so the image itself is recoloured. If canvas APIs are missing, the layer is exported untinted with
  a warning. A text layer drawn from its text (no stored raster, `raster` mode) is not tinted.
- **Vector paths:** explicit `fill` values are replaced by the tint (`fill="none"` is kept). The group also gets
  `fill`, for paths with an implicit fill.
- **Text:** the tint is the text fill.

## Text

Text layers are written as live `<text>` with one `<tspan>` per line, using the layer's `font-family`,
`font-size`, `font-weight`, `letter-spacing`, `text-anchor` (from the alignment) and
`dominant-baseline="hanging"`. The text is not converted to outlines. **The font must be installed on the
machine that opens the SVG**, or the browser or editor substitutes another face. In `raster` mode text is a PNG
and does not depend on the font.

## Full-vector fidelity caveat

Tracing turns pixels into paths. The result approximates the image:

- Gradients, soft shadows, fine texture and anti-aliasing are simplified. A gradient inside a traced layer
  becomes flat colour regions.
- Very small details can disappear. File size depends strongly on the source.
- Semi-transparent edges are approximated.

Measured reopen fidelity against the original (PSNR in dB, from `bench/results/export.md`; the
un-vectorized demo is the reference):

| Demo | Raster | Hybrid | Vector |
| --- | --- | --- | --- |
| `product-ad` | 100.00 | 23.88 | 18.89 |
| `character` | 100.00 | 25.43 | 25.43 |
| `retro-scene` | 100.00 | 100.00 | 33.16 |

For an exact copy, use `raster` or `hybrid`. Use `vector` when you need editable paths and accept the
approximation.

## Validation

`validateSvg(svg, mode)` runs on every SVG the app produces. The export dialog shows the problems and warnings.
The ZIP export refuses to build if any SVG fails validation.

All modes:

- Well-formed XML (checked with `DOMParser` when it exists, otherwise by tag balance).
- No `<script>`, `<foreignObject>`, `DOCTYPE` or `ENTITY`, no `on*` event attributes, no `javascript:` or
  `vbscript:` URLs, no `@import`, no `expression()`.
- No external `url()`, `href` or `src`. Only `#` references and PNG data URIs are allowed.
- Only allow-listed elements: `svg`, `g`, `path`, `polygon`, `polyline`, `rect`, `circle`, `ellipse`, `line`,
  `text`, `tspan`, `defs`, `clipPath`, `mask`, gradients, `stop`, `title`, `desc` and `image`.

Raster and hybrid: every `data:` URI must be `data:image/png;base64,`.

Vector: no `<image>` and no `data:` at all.

The sanitizer that runs on traced markup (`src/export/sanitize.ts`) drops disallowed elements and attributes
and keeps `id` values to a local-name pattern.

## Other export formats

- **PNG:** flattened composite of the visible layers, or one PNG per layer.
- **ZIP bundle:** `flattened.png`, `composite.png` (when present), `layers/*.png`, `vectors/*.svg` (one standalone
  SVG per traced layer), `export-raster.svg`, `export-hybrid.svg`, and `manifest.json`. The app always writes the
  raster and hybrid SVGs into the ZIP. The manifest holds the app version, the layer list and the generation and
  decomposition settings (models, prompts, seeds, steps, cfg, bucket). It never holds endpoints or API keys. Sizes
  of the bundled examples are in `bench/results/export.md`.
- **ORA (OpenRaster):** layered file for other editors. The bundled examples were checked for `mimetype` first
  and stored, and for the stack order.
- **`.mlsproj`:** project file. It is a ZIP with `project.json`, `rasters/` and `vectors/`. Saving and reopening
  round-trips every demo field by field; see `bench/results/export.md`.
