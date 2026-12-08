# Running the bridge

The bridge is a small local HTTP server that wraps the Ming-Image inference code. It exposes an
API that the app can call (see [api.md](api.md)) and, optionally, serves the app itself so the
browser can use one origin.

- **Stdlib only.** `bridge/ming_bridge.py` imports only the Python standard library. The model code,
  PyTorch and the other dependencies come from the Ming-Image checkout you point it at.
- **Hardware.** Ming-Image needs an NVIDIA CUDA GPU. The model card's validated configuration for
  the 0.2 Design model is one CUDA GPU with 80 GiB VRAM. Smaller GPUs are not covered by this
  document. Test on your own hardware before relying on them.
- **Loopback by default.** Keep the bridge bound to `127.0.0.1`. See
  [SECURITY.md](../SECURITY.md) before changing the bind address.

## 1. Install the Ming-Image checkout

If you already have a Ming-Image checkout with a working virtual environment, reuse it. Otherwise:

```bash
git clone https://github.com/inclusionAI/Ming-Image
cd Ming-Image
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
```

Requirements from the Ming-Image README: Python 3.10 or newer, CUDA-capable PyTorch, and a local
checkpoint directory or a Hugging Face Hub repository ID for each model. `flash_attention_2` is
optional. The CLI defaults to `eager` attention.

Run the bridge with the same interpreter that has the Ming-Image requirements installed (the
`.venv/bin/python` above, or activate the venv first).

## 2. Check the bridge

From the Ming Layer Studio repository:

```bash
python3 bridge/ming_bridge.py --help
```

The flags below are the ones the app's setup depends on. Treat `--help` on your checkout as the
source of truth. If the flag names differ, use the names from `--help`.

| Flag | Purpose | Example |
| --- | --- | --- |
| `--model` | Which model the bridge loads: `design` (generation) or `layer` (decomposition). | `--model layer` |
| `--model-path` | Local checkpoint directory or Hugging Face repo ID. | `--model-path inclusionAI/Ming-Image-0.2-Design-Layer` |
| `--ming-repo` | Path to the Ming-Image checkout that contains the inference code. | `--ming-repo /path/to/Ming-Image` |
| `--static` | Directory of the built app to serve at `/` (same-origin mode). Build it first with `npm run build:local`. | `--static dist` |

Other flags for host, port, timeouts and attention implementation: see `python3 bridge/ming_bridge.py --help`.

## 3. Start the bridge

Decomposition with the layer model:

```bash
python3 bridge/ming_bridge.py --model layer \
  --model-path inclusionAI/Ming-Image-0.2-Design-Layer \
  --ming-repo /path/to/Ming-Image
```

Generation uses the design model, `inclusionAI/Ming-Image-0.2-Design`. Select it with the bridge's
model option as shown by `--help`; the `--model` value for the design model is not repeated here
until it is confirmed against the bridge source.

Same-origin mode, serving the app from the bridge (no CORS needed):

```bash
npm run build:local
python3 bridge/ming_bridge.py --model layer \
  --model-path inclusionAI/Ming-Image-0.2-Design-Layer \
  --ming-repo /path/to/Ming-Image \
  --static dist
```

The bridge prints its address when it starts. Use that address as the endpoint in the
Connection panel: `http://127.0.0.1:<port>/v1`. If the page cannot connect, see
[connect.md](connect.md).

## 4. Verify

Replace the port with the one the bridge printed:

```bash
curl -s http://127.0.0.1:<port>/v1/models
```

A JSON response means the API is up. Then run the connection test in the app.

## Notes

- If `--model-path` is a Hugging Face repo ID, the Ming-Image loader downloads the weights. Download
  them ahead of time and pass the local directory to `--model-path` if you run offline.
- Only load checkpoints from sources you trust.
- Do not put the bridge behind a public address without authentication and TLS.
- Do not change the bind address to `0.0.0.0` on a shared network.
