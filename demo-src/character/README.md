# demo-src/character

> **Not bundled (removed).** This robot courier was rejected as stylised and is no longer in `public/demos/`
> or `index.json`. The record below is kept as historical source. The default showcase is now `western-set`.

Original stylized robot courier (cream head with teal visor, orange antenna, teal torso with satchel strap, parcel box, dark-blue legs and boots). No third-party artwork.

**Generated locally** on an NVIDIA DGX Spark (GB10, 121.7 GiB unified memory), `Ming-Image-0.2-Design` (rev `3538f4c3…`) and `Ming-Image-0.2-Design-Layer` (rev `8cee63bf…`), bf16, eager attention.

- Text-to-image: 1664×2496, seed 42, steps 12, cfg 1.0. Measured `generate_s` = 131.5 s. Min MemAvailable 44.6 GiB. Prompt in `prompt.txt`, job in `generation.job.json`.
- Rig decomposition: the prompt is hand-authored in the documented rigging layout (`Decompose this image into 11 layers…`, Background last). It was **not** produced by the PE rewriter, which needs a separate LLM the Spark did not have loaded. Prompt in `layer_prompt.txt`.

**Run history (two decomposition runs, both kept):**
1. **1024 bucket, 11 layers: aborted.** Started 10:26:14 (PT). The Spark watchdog (4 GiB MemAvailable guard) fired at 10:57:38 when MemAvailable fell to 3698 MiB (swap growth 90 MiB). The server exited with code 86 and wrote no output, about 31 min into the job. Journal excerpt: `demo-src/character/aborted-1024-run.log`. This matches the documented 11-layer/1024 pitfall (near-full unified memory).
2. **512 bucket, 11 layers: used for the bundle.** Same prompt, seed 42, steps 12, cfg 2.0. Measured decomposition `generate_s` = 215.2 s; min MemAvailable 49.46 GiB; CUDA peak allocated 59.12 GiB (reserved 66.16 GiB); no guard events. Record in `decomposition.run.json`. The working size is 426×640, so this demo is lower resolution than the other two.

**Layers** (back to front): 01 Background, 02 Legs and Footwear (Both), 03 Bottomwear, 04 Arms and Hands, 05 Held Parcel Box, 06 Topwear, 07 Satchel Strap, 08 Head (Source Base), 09 Antenna, 10 Eyewear (Visor Band), 11 Eyes.

**Quality notes (vision check on a checkerboard contact sheet):**
- Legs, bottomwear, topwear, satchel strap, head base, antenna and eyes are clean and complete.
- **Arms and Hands:** the viewer-left arm stops at its wrist cuff; its gripping hand is in the **Held Parcel Box** layer (split ownership, no duplicate pixels). The viewer-right arm has its hand.
- The smile sits inside the Eyewear (Visor Band) layer; the model made no separate Mouth layer.
- Eyes are only the two cyan glows (no sclera or outline).
- Background is pale grey with faint model-inferred texture.
- Alpha-composited layers vs the model composite: 36.3 dB PSNR.

**Working vs generation resolution:** the document is 426×640; `source.png` is the 1664×2496 generation downscaled to that size. The manifest `generation` block keeps 1664×2496.

Caveat: hidden pixels behind overlapping parts (for example the head behind the visor, the torso behind the arms) are model-inferred.

Files: `prompt.txt`, `layer_prompt.txt`, `generation.job.json`, `decomposition.run.json` (512-bucket run), `aborted-1024-run.log`.
