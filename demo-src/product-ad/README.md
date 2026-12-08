# demo-src/product-ad

Original generated artwork (no third-party artwork or franchise characters).

**Generated locally** on an NVIDIA DGX Spark (GB10, 121.7 GiB unified memory) with the two Ming-Image 0.2 models, bf16, eager attention:

- Text-to-image: `inclusionAI/Ming-Image-0.2-Design` (rev `3538f4c3…`), prompt in `prompt.txt`, job in `generation.job.json`.
  - 2432×1824, seed 42, steps 12, cfg 1.0. Measured `generate_s` = 148.5 s. Min MemAvailable during the run: 44.2 GiB.
- Layer decomposition: `inclusionAI/Ming-Image-0.2-Design-Layer` (rev `8cee63bf…`), semantic mode, prompt in `layer_prompt.txt`, run record in `decomposition.run.json`.
  - Bucket 1024, working size 1152×864 (model output size). Seed 42, steps 12, cfg 2.0.
  - Measured decomposition `generate_s` = 764.1 s. Layer server load 196.1 s (first server start; the retro-scene run used a second start, load 224.7 s).
  - Min MemAvailable 29.87 GiB (guard 4 GiB never reached). CUDA peak allocated 74.01 GiB, reserved 85.55 GiB.

**Layers** (back to front, as bundled): 01 Background, 02 Accent shapes, 03 Contact shadow, 04 Product, 05 Headline text, 06 Subline text. The model's own order was front to back; the packager reversed it.

**Working vs generation resolution:** the app document is 1152×864 (decomposition working size). `source.png` is the generated 2432×1824 image downscaled to 1152×864 (Lanczos). The `composite.png` is the model's own reconstruction at working size. Manifest `generation.width/height` records 2432×1824.

**Quality notes (checked by vision on a checkerboard contact sheet and zoom):** headline `SOUND, UNLAYERED` and subline `Wireless noise-cancelling headphones` read exactly; headphones, accent shapes and background are complete. Alpha-composited layers vs the model composite: 34.7 dB PSNR.

**Caveats:**
- Hidden pixels behind objects (for example the background behind the headphones and the headline) are model-inferred, not photographed.
- Every layer's alpha has low-level residue across the whole canvas (alpha 1–15 over about 2–8% of pixels), so the alpha bounding box is the full canvas and cropping saved nothing. Layers are stored as returned; no thresholding was applied.

Files: `prompt.txt` (verbatim design prompt), `layer_prompt.txt` (verbatim layer prompt, sha256 verified against the Spark run record), `generation.job.json`, `decomposition.run.json`.
