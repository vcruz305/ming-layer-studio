# demo-src: precomputed demo provenance (A8)

Raw inputs for the three bundled demos in `public/demos/` (`product-ad`, `character`, `retro-scene`). Each demo folder holds the prompts, generation job, layer run record and a README with measurements.

- `package_demos.py`: packages the Spark outputs into `public/demos/<id>/` (lossless PNG layers cropped to alpha bbox, source at working size, composite, 640 px thumbnail, manifest) and writes `public/demos/index.json`. It reads staged copies of the Spark outputs from a scratch directory, so paths are not portable. Model output order is front to back; the script writes back to front.
- `spark-scripts/serve_layer.py` and `serve_layer.sh`: copies of the resident layer server from the Spark project, with only the root path changed (to a separate demo directory). The upstream project was not modified.
- Model repos pinned by revision: `inclusionAI/Ming-Image-0.2-Design` `3538f4c311cf8f5256d631ddb7f47793f741aa2e`; `inclusionAI/Ming-Image-0.2-Design-Layer` `8cee63bf56703672f8a3a3b0a92fb34b9424d1ec`. Ming-Image code at commit `041945f5c36d20cbf0fc6debc0a810a747e19644`. torch 2.13.0+cu130, transformers 4.57.1, diffusers 0.36.0, driver 580.178.04, NVIDIA GB10 (DGX Spark), attention `eager`, bf16.
- Settings: seed 42 for every run. Text-to-image steps 12 / cfg 1.0. Layer steps 12 / cfg 2.0. Layer bucket 1024 (512 for `character`, see its README).
- Timings are from the Spark's own records (`generate_s`, `/proc/meminfo` MemAvailable sampler, torch CUDA peak counters). Model load times are from the server logs: Design 290.4 s, Layer 196.1 s and 224.7 s (two server starts).
- Every demo: hidden pixels behind occluded objects are model inferences, not photographs.
