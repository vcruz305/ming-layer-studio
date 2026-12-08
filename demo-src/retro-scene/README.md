# demo-src/retro-scene

Original 16-bit pixel-art side-scroller scene (sky and sun, violet mountains, ruin towers and pines, grass-topped terrain, dark foreground grass, a knight and a gold coin). No third-party artwork.

**Generated locally** on an NVIDIA DGX Spark (GB10, 121.7 GiB unified memory), `Ming-Image-0.2-Design` (rev `3538f4c3…`) and `Ming-Image-0.2-Design-Layer` (rev `8cee63bf…`), bf16, eager attention.

- Text-to-image: 2560×1440, seed 42, steps 12, cfg 1.0. Measured `generate_s` = 110.7 s. Min MemAvailable 44.6 GiB. Prompt in `prompt.txt`, job in `generation.job.json`.
- Layer decomposition: semantic mode, 6 layers, bucket 1024, working size 1280×720, seed 42, steps 12, cfg 2.0. Prompt in `layer_prompt.txt`, run in `decomposition.run.json`.
  - Measured decomposition `generate_s` = 669.7 s (second layer-server start, load 224.7 s). Min MemAvailable 32.6 GiB (guard never reached). CUDA peak allocated 71.97 GiB (reserved 82.85 GiB).

**Layers** (back to front): 01 Background, 02 Far, 03 Midground, 04 Terrain, 05 Actors, 06 Foreground.

**Quality notes (vision check on a checkerboard contact sheet):**
- Far (violet ranges), Terrain (grass top and earth strip), Actors (knight with red cape and the coin) and Foreground (olive bushes) are complete and clean. No duplicates.
- The raised stone ledge that the prompt put in Terrain was assigned to **Midground** by the model; Terrain is only the grass and earth strip.
- Background is the sky and sun. Its lower half is a pale grey fill, which the model inferred behind the terrain and midground. It never shows in the composite.
- Alpha-composited layers vs the model composite: 38.0 dB PSNR.

**Working vs generation resolution:** the document is 1280×720 (working size). `source.png` is the 2560×1440 generation downscaled to 1280×720. The manifest `generation` block keeps 2560×1440.

Caveat: hidden pixels behind the midground and terrain are model-inferred.

Files: `prompt.txt`, `layer_prompt.txt`, `generation.job.json`, `decomposition.run.json`.
