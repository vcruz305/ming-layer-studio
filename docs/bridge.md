# Running the bridge

The bridge is a small local HTTP server, written with the Python standard library only, that wraps the
Ming-Image inference code. It exposes the API described in [api.md](api.md). It can also serve the built
app from the same origin (`--static`), so the browser needs no CORS setup.

- **Stdlib only.** `bridge/ming_bridge.py` imports only the standard library. PyTorch and the model code come
  from the Ming-Image checkout you point it at (`--ming-repo`).
- **Hardware.** Ming-Image needs an NVIDIA CUDA GPU. The bridge has been run with real models on an NVIDIA DGX
  Spark (GB10); see [demos.md](demos.md) and [api.md](api.md#verified-against-the-real-model). Other GPUs are
  untested.
- **Loopback by default.** It binds to `127.0.0.1` unless you pass `--allow-lan`. See
  [Security rules](#security-rules) and [SECURITY.md](../SECURITY.md).

## 1. Install the Ming-Image checkout

Reuse a Ming-Image checkout that already has a working environment, or set one up:

```bash
git clone https://github.com/inclusionAI/Ming-Image
cd Ming-Image
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
```

Ming-Image requires Python 3.10 or newer and a CUDA-capable PyTorch. Run the bridge with the same interpreter
that has those requirements installed (`.venv/bin/python`, or activate the venv first).

## 2. Download the checkpoints

**`--model-path` must be a local directory.** The bridge checks that the path is a directory and refuses a
Hugging Face repo ID with `--model-path is not a directory`. Download each checkpoint ahead of time with any tool
you use for Hugging Face, then pass the directory:

- `inclusionAI/Ming-Image-0.2-Design` for generation (`--model design`)
- `inclusionAI/Ming-Image-0.2-Design-Layer` for decomposition and bounding boxes (`--model layer`)

Load checkpoints only from sources you trust.

## 3. Check the flags

From the Ming Layer Studio repository, run:

```bash
python3 bridge/ming_bridge.py --help
```

The output of `--help` on this checkout, verbatim:

```text
usage: ming_bridge.py [-h] --model {design,layer} [--model-path MODEL_PATH]
                      [--ming-repo MING_REPO] [--host HOST] [--port PORT]
                      [--allow-origin URL] [--allow-lan]
                      [--api-key-file API_KEY_FILE] [--static STATIC] [--fake]
                      [--max-mb MAX_MB]

Ming Layer Studio local bridge (vLLM-Omni-compatible, stdlib HTTP).

options:
  -h, --help            show this help message and exit
  --model {design,layer}
  --model-path MODEL_PATH
                        local checkpoint directory (required unless --fake)
  --ming-repo MING_REPO
                        Ming-Image repo root containing infer.py (required
                        unless --fake)
  --host HOST
  --port PORT
  --allow-origin URL    extra exact CORS origin, e.g. https://example.com
                        (repeatable)
  --allow-lan           required to bind any non-loopback address
  --api-key-file API_KEY_FILE
                        file containing a bearer key (read once; never logged)
  --static STATIC       directory of a built frontend served same-origin
  --fake                CPU-only synthetic outputs (no torch import)
  --max-mb MAX_MB       max request body size in MB
```

The table below explains each flag. If your checkout differs, its `--help` wins.

| Flag | Purpose | Default |
| --- | --- | --- |
| `--model {design,layer}` | Required. `design` serves generation and edit. `layer` serves decomposition and bounding-box decomposition. One process serves one role. | none |
| `--model-path DIR` | Local checkpoint directory. Required unless `--fake`. | none |
| `--ming-repo DIR` | Ming-Image checkout that contains `infer.py`. Required unless `--fake`. | none |
| `--host ADDR` | Bind address. Non-loopback needs `--allow-lan`. | `127.0.0.1` |
| `--port N` | TCP port (1 to 65535). | `8091` |
| `--allow-origin URL` | Adds one exact origin to the CORS allow-list. Repeatable. Does not replace the defaults. | none |
| `--allow-lan` | Required to bind any non-loopback address. | off |
| `--api-key-file FILE` | Bearer key, at least 16 characters. Read once, never logged. | off (no auth) |
| `--static DIR` | Serve the built app at `/`, same-origin. Build it first with `npm run build:local`. | off |
| `--fake` | Synthetic outputs, no torch import. For tests and UI checks only. | off |
| `--max-mb N` | Maximum request body size. Over the limit returns 413. | `40` |

The bridge does not have flags for timeouts or attention implementation. Attention is `eager`, and the timeout
is set in the app's Connection panel (default 180 s for design, 600 s for layer).

## 4. Start the bridge

Decomposition with the layer model:

```bash
python3 bridge/ming_bridge.py --model layer \
  --model-path /path/to/Ming-Image-0.2-Design-Layer \
  --ming-repo /path/to/Ming-Image \
  --port 8092
```

Generation with the design model, on its own port:

```bash
python3 bridge/ming_bridge.py --model design \
  --model-path /path/to/Ming-Image-0.2-Design \
  --ming-repo /path/to/Ming-Image \
  --port 8091
```

The Connection panel's defaults are design `http://127.0.0.1:8091/v1` and layer `http://127.0.0.1:8092/v1`. If you
use different ports, change the Base URL in the panel to match. Each role needs its own process, so the "use one
server for both" option does not apply to the bridge.

When the model has loaded, the bridge prints one JSON line on stdout with `"event": "ready"`, the role, the model
id, the endpoint `url` (for example `http://127.0.0.1:8092/v1`), and whether fake mode and auth are on. Loading takes
minutes. Wait for the ready line before you test.

Same-origin mode, serving the app from the bridge (no CORS needed):

```bash
npm run build:local
python3 bridge/ming_bridge.py --model layer \
  --model-path /path/to/Ming-Image-0.2-Design-Layer \
  --ming-repo /path/to/Ming-Image \
  --static dist
```

Then open the bridge's own address (for example `http://127.0.0.1:8092/`) and use `http://127.0.0.1:8092/v1` as
the endpoint in the Connection panel.

Fake mode, for checking the UI without a GPU:

```bash
python3 bridge/ming_bridge.py --model layer --fake --port 8092
```

Fake mode reports `"fake": true` in `/v1/health`, and the app shows a hint. Its outputs are synthetic.

## 5. Verify

Replace the port with the one you started the bridge on. These requests need no key on a bridge without
`--api-key-file`:

```bash
curl -s http://127.0.0.1:8092/v1/health
curl -s http://127.0.0.1:8092/v1/models
```

`/v1/health` returns JSON with `ok`, `role`, `model`, `fake`, `busy`, `queued` and the capabilities (no GPU work).
`/v1/models` returns the one served model id. Then run **Test connection** in the app.

## Security rules

These rules are enforced in `bridge/ming_bridge.py`. The full protocol and error table is in [api.md](api.md#security-rules).

**Bind address.**

- The default is `127.0.0.1`. Any other host, including `0.0.0.0`, is refused unless `--allow-lan` is set. With
  `--allow-lan` the bridge prints a warning that it is serving on the network.
- Keep it on loopback. For a remote GPU box, use an SSH tunnel instead (see [connect.md](connect.md#remote-gpu-box-use-an-ssh-tunnel)).

**Host header (DNS-rebinding guard).** When bound to loopback, only the `Host` values `localhost`, `127.0.0.1` and
`::1` are accepted. With `--allow-lan` this check is off, so put a TLS-terminating proxy in front of the bridge and
enforce a Host allow-list there.

**Origin.** The check is an exact match on scheme, host and port, after lower-casing.

- The defaults are `http://localhost:5173`, `http://127.0.0.1:5173` and `https://vcruz305.github.io`.
  `--allow-origin` adds to them.
- `*`, a path, or anything that is not an exact `scheme://host[:port]` origin is refused at startup (`--allow-origin`).
  An origin that is not on the list is refused per request with 403. Only listed origins are allowed, so
  `http://127.0.0.1:<other port>` and an `https` version of an `http` origin are refused unless you list them.
- `Origin: null` is refused with 403, even with a valid key.
- `http://127.0.0.1:<another port>` is refused with 403.
- A page served by the bridge itself (`--static`) is same-origin only when its `Origin` equals `http://<Host header>`
  exactly, port included.
- Requests with no `Origin` header (curl, server-side code) are not origin-checked. They pass when no key is set, and
  need a valid bearer key when one is set.
- Responses carry `Vary: Origin`. Preflight (`OPTIONS`) needs no key.

**Authentication.**

- With `--api-key-file`, every `/v1/*` request needs `Authorization: Bearer <key>`. A missing or wrong key gets 401.
- The comparison is constant-time. The key is never read from a query string, logged, or echoed in errors. Logs record
  only the method, path and status.
- The key file is read once at startup. Keep it readable only by the user that runs the bridge.

**Request size.** Bodies over `--max-mb` (default 40 MB) get 413. Requests with no `Content-Length` get 411.

## Notes

- If `--model-path` or `--ming-repo` is missing, or the path is not a directory, the bridge exits with an error and
  does not start. Its message names the problem.
- The bridge loads the model before it binds the socket, so no request can run during the load.
- The Ming-Image code logs `FutureWarning`s (torch `autocast`, `torch_dtype`). They are not bridge errors.
- Do not put the bridge behind a public address without authentication and TLS.
- Do not bind it to `0.0.0.0` on a shared network.
