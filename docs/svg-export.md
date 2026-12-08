# SVG export and vectorization

> Status: this page describes the intended behaviour. Confirm each point against `src/export/svg.ts`
> and `src/vectorization/` before release.

Ming Layer Studio exports layered SVG in three modes. It does this with the same layer order as
the editor. The layer order is BACK to FRONT, and SVG draws in document order, so the file looks
the same as the canvas.

Important: **Ming does not output SVG.** Ming produces RGBA raster layers. Everything vector in the
app comes from the local vectorization step (VTracer, in a Web Worker) and from the SVG assembly
in this app.

## Vectorization

Each raster layer can be traced into vector paths. Pick a preset that matches the content:

| Preset | Best for | Notes |
| --- | --- | --- |
| `logo` | Flat logos and marks with few colours | Cleanest paths; small file size. |
| `flat` | Flat illustrations and UI elements | Good balance of fidelity and size. |
| `pixel` | Pixel art and hard-edged graphics | Keeps hard edges. |
| `detailed` | Textured or detailed illustrations | More paths; larger files. |
| `photo` | Photographic content | Largest output; use sparingly. |

Preset parameters (tolerances, colour counts, path simplification) are defined in
`src/vectorization/`. Measured timings and file sizes: TBD (measured at release).

Vectorization runs in a Web Worker, so the UI stays responsive. Cancel a running trace from the job
list. The result is sanitized before it is stored on the layer.

## Export modes

| Mode | Layer content in the SVG | Use it when |
| --- | --- | --- |
| `raster` | Every layer is an embedded raster image in the original RGBA. Layer groups and order are kept. | You want a faithful copy of the layered PNGs in one file. |
| `hybrid` | Layers that have a trace are vector paths. Layers that are not traced stay raster. | You want editable vector parts and keep photo-like layers as images. |
| `vector` | Every layer is traced vector paths. No `<image>` and no `data:` payloads. | You need a fully vector file for tools that do not handle embedded bitmaps. |

What is preserved in each mode:

- **Layer order** and group structure in all modes.
- **Visibility** (hidden layers are left out unless you choose to include them).
- **Transform, opacity and tint** where the SVG format supports them. Vector mode applies the
  transform to the paths.
- **Text layers** are written as `<text>` elements in all modes, with the font family you chose.
  The font must be installed on the machine that opens the SVG.

## Inkscape layers

Each layer is a `<g>` group with the Inkscape layer attributes (`inkscape:groupmode="layer"` and
`inkscape:label`). Inkscape shows them in its **Layers** panel with the names from the app.
Other editors may show them as plain groups.

## Full-vector fidelity caveat

Tracing turns pixels into paths. The result is an approximation of the original image:

- Gradients, soft shadows, fine texture and anti-aliasing are simplified or lost. Gradients inside
  a traced layer become flat colour regions.
- Very small details can disappear, and file size depends strongly on the source image.
- Semi-transparent edges are approximated. Layers with complex alpha may look different.

For an exact copy, use `raster` or `hybrid`. Use `vector` only when you need editable paths and
accept the approximation. Compare the result against the canvas before you publish it.

## Validation

The app checks each SVG before export:

- **All modes:** no `<script>`, no `on*` event attributes, no external references.
- **Vector mode:** no `<image>` and no `data:` payloads.

Export warnings (for example a layer that could not be traced) are listed next to the export.

## Other export formats

- **PNG:** flattened composite, or one layer at a time.
- **ZIP:** source image, RGBA layers, vector layers, composite, SVG files and `manifest.json`
  (models, parameters and seed). The manifest never includes endpoints or API keys.
- **ORA** (OpenRaster): layered image format for editors that support it.
- **`.mlsproj`:** project file (a ZIP) to save and reopen the editor state.
