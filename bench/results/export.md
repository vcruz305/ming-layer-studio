# Export validation (B4): real bundled demos, headless Chrome

Each demo imported with `docFromDemo`; flat-vector and text layers vectorized with the benchmark default preset (see vectorize.md); everything else stays raster. Three SVG modes, ZIP, ORA and a project round-trip were produced from that same document.

## Vectorized layers

| demo | layer | preset | paths | bytes | ms |
|---|---|---|---|---|---|
| product-ad | Accent shapes | detailed | 58 | 19417 | 221.2 |
| product-ad | Headline text | detailed | 16 | 13370 | 85.7 |
| product-ad | Subline text | detailed | 89 | 16909 | 73.8 |
| character | Background | detailed | 1 | 115 | 45.2 |
| character | Legs and Footwear (Both) | detailed | 33 | 15329 | 30.3 |
| character | Bottomwear | detailed | 23 | 6773 | 22.1 |
| character | Arms and Hands | detailed | 116 | 28303 | 31.9 |
| character | Held Parcel Box | detailed | 43 | 10929 | 24.0 |
| character | Topwear | detailed | 56 | 17452 | 28.0 |
| character | Satchel Strap | detailed | 76 | 19248 | 37.8 |
| character | Head (Source Base) | detailed | 40 | 11142 | 35.6 |
| character | Antenna | detailed | 14 | 2522 | 20.9 |
| character | Eyewear (Visor Band) | detailed | 38 | 11541 | 25.5 |
| character | Eyes | detailed | 8 | 2005 | 19.4 |

## SVG exports (exportSvg + validateSvg + static Inkscape checks)

| demo | mode | bytes | paths | <image> | data: | validateSvg | warnings | layer groups (inkscape:groupmode=layer + label) |
|---|---|---|---|---|---|---|---|---|
| product-ad | raster | 3281909 | 0 | 6 | 6 | ok | 0 | 6 (0 missing) |
| product-ad | hybrid | 1856721 | 163 | 3 | 3 | ok | 0 | 6 (0 missing) |
| product-ad | vector | 814006 | 2272 | 0 | 0 | ok | 0 | 6 (0 missing) |
| character | raster | 656248 | 0 | 11 | 11 | ok | 0 | 11 (0 missing) |
| character | hybrid | 127098 | 448 | 0 | 0 | ok | 0 | 11 (0 missing) |
| character | vector | 127063 | 448 | 0 | 0 | ok | 0 | 11 (0 missing) |
| retro-scene | raster | 3189113 | 0 | 6 | 6 | ok | 0 | 6 (0 missing) |
| retro-scene | hybrid | 3189136 | 0 | 6 | 6 | ok | 0 | 6 (0 missing) |
| retro-scene | vector | 1419776 | 4996 | 0 | 0 | ok | 0 | 6 (0 missing) |

## Reopened in fresh Chrome pages (PSNR dB / IoU vs exportFlattenedPng)

| demo | mode | <img> vs vectorized | inline vs vectorized | <img> vs original | inline vs original | inline parse error | HTTP errors |
|---|---|---|---|---|---|---|---|
| product-ad | raster | 23.88 / 1.0000 | 23.88 / 1.0000 | 100.00 / 1.0000 | 100.00 / 1.0000 | no | 0 |
| product-ad | hybrid | 100.00 / 1.0000 | 59.44 / 1.0000 | 23.88 / 1.0000 | 23.88 / 1.0000 | no | 0 |
| product-ad | vector | 20.36 / 1.0000 | 20.36 / 1.0000 | 18.89 / 1.0000 | 18.89 / 1.0000 | no | 0 |
| character | raster | 25.43 / 1.0000 | 25.43 / 1.0000 | 100.00 / 1.0000 | 100.00 / 1.0000 | no | 0 |
| character | hybrid | 100.00 / 1.0000 | 57.16 / 1.0000 | 25.43 / 1.0000 | 25.43 / 1.0000 | no | 0 |
| character | vector | 100.00 / 1.0000 | 57.16 / 1.0000 | 25.43 / 1.0000 | 25.43 / 1.0000 | no | 0 |
| retro-scene | raster | 100.00 / 1.0000 | 100.00 / 1.0000 | 100.00 / 1.0000 | 100.00 / 1.0000 | no | 0 |
| retro-scene | hybrid | 100.00 / 1.0000 | 100.00 / 1.0000 | 100.00 / 1.0000 | 100.00 / 1.0000 | no | 0 |
| retro-scene | vector | 33.16 / 1.0000 | 33.16 / 1.0000 | 33.16 / 1.0000 | 33.16 / 1.0000 | no | 0 |

## ZIP and ORA

| file | bytes | shipped | entries / layers | python checks |
|---|---|---|---|---|
| character.zip | 1675751 | yes | 29 | ok (manifest, no leaks, SVG checks) |
| product-ad.zip | 9310630 | no (over 5 MB, kept in scratch) | 15 | ok (manifest, no leaks, SVG checks) |
| retro-scene.zip | 10256029 | no (over 5 MB, kept in scratch) | 12 | ok (manifest, no leaks, SVG checks) |
| character.ora | 260799 | yes | 11 layers | ok (mimetype first & stored, stack top-first: Eyes > Eyewear (Visor Band) > Antenna > Head (Source Base) > Satchel Strap > Topwear > Held Parcel Box > Arms and Hands > Bottomwear > Legs and Footwear (Both) > Background) |
| product-ad.ora | 2767310 | yes | 6 layers | ok (mimetype first & stored, stack top-first: Subline text > Headline text > Product > Contact shadow > Accent shapes > Background) |
| retro-scene.ora | 3834900 | yes | 6 layers | ok (mimetype first & stored, stack top-first: Foreground > Actors > Terrain > Midground > Far > Background) |

## Project round-trip (saveProject -> loadProject), compared field by field and decoded raster pixels

| demo | layers | raster pixels compared | vector layers compared | equal | differences |
|---|---|---|---|---|---|
| product-ad | 6 | 6 | 3 | yes | 0 |
| character | 11 | 11 | 11 | yes | 0 |
| retro-scene | 6 | 6 | 0 | yes | 0 |

## Release examples (bench/examples)

| file | bytes |
|---|---|
| bench/examples/character/character.ora | 260799 |
| bench/examples/character/character.zip | 1675751 |
| bench/examples/character/export-hybrid.svg | 127098 |
| bench/examples/character/export-raster.svg | 656248 |
| bench/examples/character/export-vector.svg | 127063 |
| bench/examples/product-ad/export-hybrid.svg | 1856721 |
| bench/examples/product-ad/export-raster.svg | 3281909 |
| bench/examples/product-ad/export-vector.svg | 814006 |
| bench/examples/product-ad/product-ad.ora | 2767310 |
| bench/examples/retro-scene/export-hybrid.svg | 3189136 |
| bench/examples/retro-scene/export-raster.svg | 3189113 |
| bench/examples/retro-scene/export-vector.svg | 1419776 |
| bench/examples/retro-scene/retro-scene.ora | 3834900 |

Total shipped: 23.20 MB (23199830 bytes) against the 25 MB budget: within budget.
Not shipped (size): product-ad.zip 9.31 MB, retro-scene.zip 10.26 MB.

## Method

- **build**: vite build --config bench/vite.bench.config.mjs (production bundle of the real src/ modules)
- **vectorizedLayers**: flat-vector and text layers only (character: 11, product-ad: Accent shapes + Headline + Subline), each with the default preset chosen by bench/summarize-vectorize.mjs for its type; pixel-art and photo/gradient layers stay raster
- **exports**: exportSvg(doc, raster|hybrid|vector) validated by validateSvg(); exportZip(doc) with default modes; exportOra(doc); saveProject->loadProject
- **reference**: exportFlattenedPng(doc) of the vectorized doc (as specified) and of the original un-vectorized demo (added to show the loss from tracing)
- **quality**: PSNR (RGBA over alpha>0 pixels, cap 100 dB) and alpha IoU at threshold 128, as in the benchmark. Reopen: <img> = drawImage(svg) at doc size in a fresh page; inline = screenshot (transparent) of the SVG opened as the top-level document in a fresh page.

Generated by bench/summarize-export.mjs from export.raw.json, reopen.json and archives.json.
