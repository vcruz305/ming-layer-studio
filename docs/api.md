# Inference HTTP protocol (A1)

Ming Layer Studio talks to an inference endpoint over HTTP. Two protocols are supported:

| Protocol (`EndpointConfig.protocol`) | Server | Routes used |
|---|---|---|
| `vllm-omni` | vLLM-Omni (or the bridge) | `GET /v1/models`, `POST /v1/chat/completions` |
| `ming-bridge` | `bridge/ming_bridge.py` | the above plus `GET /v1/health` (capabilities) |
| `openai-images` | any OpenAI-images server | `GET /v1/models`, `POST /v1/images/generations` (+ `/v1/images/edits`, unverified) |

The bridge serves one model per process: `design` (text-to-image and edit) or `layer` (layer
decomposition). Model ids: `inclusionAI/Ming-Image-0.2-Design`, `inclusionAI/Ming-Image-0.2-Design-Layer`.

Example base URLs (not real hosts): `http://127.0.0.1:8091/v1`, `http://192.168.1.100:8091/v1`,
`https://ming.example.com/v1`. Put the API key in the key field, never in the URL.

## Bridge endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/health` | JSON with `ok, server, role, model, fake, busy, queued` and `capabilities` (no GPU work). |
| GET | `/v1/models` | OpenAI list with the one served id. |
| POST | `/v1/chat/completions` | vLLM-Omni shape. Design: text-to-image or edit. Layer: decomposition. |
| POST | `/v1/images/generations` | Design only. `response_format` must be `b64_json`. |

Unknown `/v1/*` paths return 404; wrong methods return 405 with `Allow`. Streaming, non-image
`modalities`, and remote image URLs are refused (400); the bridge never fetches URLs.

### `/v1/health` capabilities

```json
{"ok": true, "server": "ming-bridge 0.1.0", "role": "layer", "model": "inclusionAI/Ming-Image-0.2-Design-Layer",
 "fake": false, "busy": false, "queued": 0,
 "capabilities": {"generate": false, "edit": false, "decompose": true, "bbox": true, "rig": true,
   "maxLayers": 10, "buckets": [512, 1024], "notes": ["..."],
   "limits": {"maxInputSide": 4096, "maxOutputSide": 2048, "maxLayers": 10, "maxSteps": 50,
              "maxBodyBytes": 41943040, "maxQueue": 2}}}
```

The design role reports `generate: true, edit: true, buckets: [1024, 2048]`.

## Chat completions request

Knobs go under `extra_body` (vLLM-Omni style). The bridge also accepts the same keys at the top
level; `extra_body` wins when both are present.

```json
{
  "model": "inclusionAI/Ming-Image-0.2-Design",
  "messages": [{"role": "user", "content": "a red cube on a white table"}],
  "modalities": ["image"],
  "extra_body": {"height": 1024, "width": 1024, "num_inference_steps": 12, "guidance_scale": 1.0, "seed": 42}
}
```

Image edit: `content` is a list: `[{"type": "image_url", "image_url": {"url": "data:image/png;base64,..."}}, {"type": "text", "text": "..."}]`.
Exactly one reference image is allowed. Input is PNG or JPEG only, at most 4096 px per side.

Layer decomposition: the same list shape, with the decomposition prompt as the text part, and
`extra_body` with `num_layers` (optional when the prompt states a count), `resolution` (or
`height`/`width`, the larger is used), `num_inference_steps`, `guidance_scale`, `seed`.

| Knob | Design | Layer | Range / rule |
|---|---|---|---|
| `height`, `width` | t2i only | `height`/`width` as bucket fallback | t2i: multiples of 16, 16..2048, ratio 1:4..4:1 |
| `resolution` | — | bucket | 512 or 1024 (`snap_layer_bucket`) |
| `num_inference_steps` | 1..50, default 12 | 1..50, default 12 | |
| `guidance_scale` | 0..20, default 1.0 | 0..20, default 2.0 | |
| `seed` | 0..2^31-1, default 42 | same | |
| `num_layers` | — | 1..10 | must equal the count in the prompt if both are given |

`negative_prompt` is refused (Ming uses zero negative conditioning). Prompt length: 8000 chars.

Text-to-image sizes default to 1024x1024 if no size is given. Edit output is a 1024 bucket.

### Response

```json
{"id": "chatcmpl-...", "object": "chat.completion", "created": 1700000000, "model": "...",
 "choices": [{"index": 0, "message": {"role": "assistant", "content": [
   {"type": "image_url", "image_url": {"url": "data:image/png;base64,..."}}]}, "finish_reason": "stop"}],
 "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
 "ming_bridge": {"role": "design", "task": "text-to-image", "fake": false, "seed": 42, "steps": 12,
   "cfg": 1.0, "ms": 9123, "working_size": [1024, 1024]}}
```

Every returned image is a `data:image/png;base64,...` URL with an alpha channel (RGBA). The
client decodes the PNG itself.

### Layer ordering (the contract)

For a decomposition with `N` layers the response has `N+1` images:

- `content[0]` is the **reconstructed composite**. It is never a layer.
- `content[1]` is **Layer 1 = front-most**, and `content[N]` is the **background**, in the order the
  prompt lists them. Ming `infer.py` writes `layer_NN` files in prompt order with the background last.

The client (`src/providers/vllm-omni.ts`, `decomposeImage`) removes index 0, then reverses the rest,
so `DecomposeResult.layers` is **back-to-front** (index 0 = background), as the app requires.
`modelIndex` keeps the model's own 1-based index. Layer names come from the prompt text.

Bridge meta for decomposition: `layer_order: "front-to-back"`, `composite_index: 0`,
`layer_count`, `resolution_bucket`, `working_size`.

## Bounding-box decomposition

Prompt grammar, as produced by `buildBBoxPrompt` (`src/providers/bbox.ts`), and identical to
phase2 `bbox_prompt()` (byte for byte, checked by `bbox.test.ts`):

```
Decompose this image into {N+1} layers with the following specifications:

Number of layers: {N+1}
Layer 1: The foreground element at bbox [x1, y1, x2, y2] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: {name}.
...
Layer {N+1}: The remaining background.
```

Box values are integers in `0..999`, `xyxy`, with `x2 > x1` and `y2 > y1`. Layer 1 is the front-most target.
Targets are limited to 1..9 (10 layers in total). The bridge also accepts the bbox prompt through the
`semantic` path, because it parses the count from the prompt.

Source lines for the grammar and the mapping:

- [`inclusionAI/Ming-Image` README.md](https://github.com/inclusionAI/Ming-Image) L316-335: the 0-999 `xyxy` description and the six-layer example
  (`Layer N: The foreground element at bbox [..] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: ...`).
- the crop-normalisation helper of an earlier internal pipeline that produced working layers: inclusive pixel edges,
  `round(999 * v / (W - 1))`, clamped to `0..999`, and `assert x2 > x1`. The client uses this for
  the full-frame crop (`toNormalizedBox`, inclusive `x + w - 1` edge).
- the same pipeline's bbox-prompt builder: the exact line format above.
- `inclusionAI/Ming-Image` `infer.py` L26-30 `TASK_RESOLUTION_BUCKETS` and L31-35
  `TASK_DEFAULT_RESOLUTIONS` (layer: buckets 512 and 1024, default 1024; edit: 1024; t2i: 1024/2048, default 2048),
  L109 `parse_num_layers`, L124-132 `resolve_task_resolution`.

**Open discrepancy:** the README describes the 0-999 mapping on a "1000x1000 scale", while the
pipeline that produced working layers (`make_crops.py`) maps to `999/(W-1)`. The client follows the
pipeline (`999/(W-1)` inclusive edges). For a full-frame box the two differ by less than 0.1%. The real-model run
below confirms that the 0-999 xyxy prompt places the named objects correctly. It does not tell the two
mappings apart, since they differ by less than 0.1%.

## Image-generation endpoint (design)

`POST /v1/images/generations`:

```json
{"model": "inclusionAI/Ming-Image-0.2-Design", "prompt": "...", "n": 1, "size": "1024x1024",
 "response_format": "b64_json", "seed": 42, "steps": 12, "cfg": 1.0}
```

Response: `{"created": ..., "data": [{"b64_json": "...", "width": 1024, "height": 1024}], "ming_bridge": {...}}`.
`size` must be `WIDTHxHEIGHT`, with sides that are multiples of 16 up to 2048 and a ratio within 1:4..4:1.
Layer bridges return 404 for this route.

## Errors

Error bodies (bridge): `{"error": {"message": "...", "type": "invalid_request_error", "code": "..."}}`.

| HTTP | Meaning | Client status |
|---|---|---|
| 400 | validation (sizes, knobs, prompt, image) | `http-error` |
| 401 | missing or invalid bearer key | `auth` |
| 403 | Host or Origin not allowed | `cors` (origin) / `auth` |
| 404 | unknown endpoint or model id | `http-error` |
| 405 | method not allowed | `http-error` |
| 411 / 413 | no Content-Length / body over `--max-mb` | `http-error` |
| 500 | generation failed (details only in the bridge log) | `http-error` |
| 503 | GPU busy and queue full; `Retry-After: 30` | `http-error` ("busy") |

Client-side failures use the `ConnStatus` values in `src/types.ts`: `unreachable`, `cors`,
`lna-denied`, `mixed-content`, `timeout`, `auth`, `http-error`, `bad-response`.

`cors` means the server answered with an origin refusal (403). A cross-origin request that fails with no
HTTP answer is reported as `unreachable` with the message "Could not reach the server, or it blocked this site (CORS)".
The browser does not say whether the port is closed or the origin was blocked, so the hint lists both checks.
`lna-denied` replaces it when the browser reports Local Network Access as denied.

## Security rules

- The bridge binds to `127.0.0.1` by default. Any other host requires `--allow-lan`, and it prints a warning.
  `0.0.0.0` is refused without `--allow-lan`.
- Host header (DNS-rebinding guard): when bound to a loopback address, only `localhost`, `127.0.0.1` or `::1`
  Host values are accepted. With `--allow-lan` the Host check is off, so use `--api-key-file` and a
  TLS-terminating proxy that enforces its own Host allowlist.
- Origin: exact match on scheme, host and port against `--allow-origin` (default `http://localhost:5173`,
  `http://127.0.0.1:5173`, `https://vcruz305.github.io`). `http://127.0.0.1:<other port>`, a different scheme, and
  `Origin: null` are refused with 403, even with a valid key. No `*`. Responses carry `Vary: Origin`.
- A page served by the bridge itself (`--static`) is same-origin only when its Origin equals `http://<Host header>`
  exactly, port included. Requests with no Origin header (curl, server-side) are not origin-checked; they pass when no
  key is set, and need a valid bearer key otherwise.
- Preflight (`OPTIONS`) does not need auth. For an allowed origin it returns `Access-Control-Allow-Private-Network: true`
  when the request asks for it (best-effort; Chrome has moved on to Local Network Access).
- Bearer auth (`--api-key-file`, at least 16 chars): constant-time compare. The key is never read from a query
  string, never logged, and never echoed in errors. Logs contain only the method, path and status.
- Requests never carry file paths, shell commands, or proxy targets.
- Client: `Authorization` header only; `redirect: 'manual'` when a key is set (redirects are refused, so the key
  is not forwarded); `credentials: 'omit'`; keys live in memory and are never written to `localStorage`.

## Browser access to a local bridge

- `https://vcruz305.github.io` reaching `http://127.0.0.1` or RFC1918 addresses is a Local Network Access
  case. The client sets `targetAddressSpace: 'loopback' | 'local'` on `fetch` in that case
  (`src/providers/space.ts`). Chrome's guide is at
  https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access.
- `https://` page to a public `http://` host is blocked as mixed content before any request (`mixed-content`).
- Run the app from `http://localhost:5173` in dev, or serve the bridge's `--static` build same-origin.

## Fake mode

`--fake` returns deterministic synthetic RGBA results with the real response shape and no torch
import (`FakeEngine`). Use it for tests only. Health reports `"fake": true`, and the client shows a hint.

## Verified against the real model

**Status.** Verified on this bridge (`bridge/ming_bridge.py`, real mode, not `--fake`) on an NVIDIA DGX Spark
(GB10, 128 GB unified memory, 2026-12-08). Runtime: the Ming repo's own `infer.py` (bf16, eager attention, `cuda:0`) inside
a Python venv. **vLLM-Omni itself was NOT tested**: it is not installed on the Spark. The `vllm-omni` adapter
is protocol-compatible with the bridge only as far as the requests and responses below were exercised.

Each model ran as one transient systemd unit at a time (GPU lock wrapper), bound to `127.0.0.1` with
`--api-key-file`. The key is not shown here. Both units were stopped afterwards. Requests were sent from the Spark
itself, because the bridge only listens on loopback. Layer runs used port 8091, design runs port 8092.

### Timings (single run each; the first call after a model load is included)

| Run | Bucket | Steps / cfg | Output | Server `ming_bridge.ms` | Client wall |
|---|---|---|---|---|---|
| Layer model load (bridge `loading` → `ready`) | — | — | — | 3 min 22 s | — |
| Decompose `retro-scene/source.png`, 5 layers | 512 | 12 / 2.0 | 6 PNG (composite + 5), 1,177,598 B | 91,081 ms | 91.3 s |
| Bbox decompose `product-ad/source.png`, 2 boxes + background | 512 | 12 / 2.0 | 4 PNG (composite + 3), 850,438 B | 57,764 ms | 59.0 s |
| Design model load (bridge `loading` → `ready`) | — | — | — | 4 min 29 s | — |
| `POST /v1/images/generations`, 1024x1024 | 1024 | 12 / 1.0 | 1 PNG, 1,906,208 B | 23,897 ms | 24.3 s |
| `POST /v1/chat/completions` text-to-image, 1024x1024 | 1024 | 12 / 1.0 | 1 PNG, 1,906,491 B | 22,070 ms | 22.4 s |

Memory: `MemAvailable` was sampled every 30 s during the bbox run and the design generation runs, and it stayed above
60 GiB. It was also above 60 GiB at each design health check during load. The retro decompose run was checked only before
and after, not sampled. The 4 GiB stop threshold was never reached.

### Requests (sanitized)

Endpoint for decompose and bbox: `http://127.0.0.1:8091/v1` (`/chat/completions`). Generate: `http://127.0.0.1:8092/v1`.
Every request carries `Authorization: Bearer <key>` and `Content-Type: application/json`. The base64 image payload is elided.

Decompose (`retro-scene/source.png`, 743,120 bytes, base64 in `image_url.url`):

```json
{
  "model": "inclusionAI/Ming-Image-0.2-Design-Layer",
  "messages": [{"role": "user", "content": [
    {"type": "image_url", "image_url": {"url": "data:image/png;base64,<base64 of retro-scene/source.png>"}},
    {"type": "text", "text": "Decompose this image into 5 layers."}
  ]}],
  "modalities": ["image"],
  "extra_body": {"num_layers": 5, "resolution": 512, "num_inference_steps": 12, "guidance_scale": 2.0, "seed": 42}
}
```

Bbox (`product-ad/source.png`, 1152x864; the boxes are doc px `headphones (x 528, y 190, w 472, h 500)`,
`headline (x 56, y 128, w 528, h 202)`, converted with `toNormalizedBox`; the text is `buildBBoxPrompt` output):

```json
{
  "model": "inclusionAI/Ming-Image-0.2-Design-Layer",
  "messages": [{"role": "user", "content": [
    {"type": "image_url", "image_url": {"url": "data:image/png;base64,<base64 of product-ad/source.png, 1077760 chars>"}},
    {"type": "text", "text": "Decompose this image into 3 layers with the following specifications:\n\nNumber of layers: 3\nLayer 1: The foreground element at bbox [458, 220, 867, 798] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: Wireless noise-cancelling headphones.\nLayer 2: The foreground element at bbox [49, 148, 506, 381] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: Headline text \"SOUND, UNLAYERED\".\nLayer 3: The remaining background.\n"}
  ]}],
  "modalities": ["image"],
  "extra_body": {"num_layers": 3, "resolution": 512, "num_inference_steps": 12, "guidance_scale": 2.0, "seed": 42}
}
```

Generate, OpenAI style (`POST http://127.0.0.1:8092/v1/images/generations`):

```json
{"model": "inclusionAI/Ming-Image-0.2-Design", "prompt": "A ceramic teapot on a wooden table, soft morning light, studio photo",
 "n": 1, "size": "1024x1024", "response_format": "b64_json", "seed": 42, "num_inference_steps": 12, "guidance_scale": 1.0}
```

Generate, chat style (`POST http://127.0.0.1:8092/v1/chat/completions`):

```json
{"model": "inclusionAI/Ming-Image-0.2-Design", "messages": [{"role": "user", "content": "A ceramic teapot on a wooden table, soft morning light, studio photo"}],
 "modalities": ["image"], "extra_body": {"width": 1024, "height": 1024, "seed": 42, "num_inference_steps": 12, "guidance_scale": 1.0}}
```

### Responses (structure, from the real runs)

Chat decompose (`composite` at `choices[0].message.content[0]`, layers after it, front-to-back):

```json
{"id": "chatcmpl-…", "object": "chat.completion", "model": "inclusionAI/Ming-Image-0.2-Design-Layer",
 "choices": [{"index": 0, "message": {"role": "assistant", "content": [
   {"type": "image_url", "image_url": {"url": "data:image/png;base64,…"}}, "… 5 more image_url parts …"]}, "finish_reason": "stop"}],
 "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
 "ming_bridge": {"role": "layer", "task": "layer-decompose", "model": "inclusionAI/Ming-Image-0.2-Design-Layer",
   "runtime": "ming-bridge 0.1.0", "fake": false, "seed": 42, "steps": 12, "cfg": 2.0,
   "prompt": "Decompose this image into 5 layers.", "ms": 91081, "layer_order": "front-to-back",
   "composite_index": 0, "layer_count": 5, "resolution_bucket": 512, "working_size": [682, 384]}}
```

The bbox run returns the same shape with 4 parts (`layer_count: 3`, `working_size: [576, 432]`, `ms: 57764`).

Generate (`data[0]`): `{"created": …, "data": [{"b64_json": "…", "width": 1024, "height": 1024}], "ming_bridge": {"role": "design",
"task": "text-to-image", "fake": false, "seed": 42, "steps": 12, "cfg": 1.0, "ms": 23897, "size": [1024, 1024], "working_size": [1024, 1024]}}`.
The chat-style text-to-image response has the same `choices[0].message.content` shape as decompose, with one part.

### What the output showed

- **Decompose, 5 layers.** Six RGBA PNGs at 682x384, in the order composite, then layers 1-5. The composite is nearly opaque
  (alpha 249-255). Layer alpha transparent fractions are 0.98, 0.95, 0.96, 0.39 and 0.00. Layer 5, the last one, is the opaque
  background (alpha 253-255).
- **Bbox, 2 boxes + background.** Inspected on a checkerboard contact sheet (composite, Layer 1, Layer 2, Layer 3):
  Layer 1 contains only the headphones, at the right-centre position of the box. Layer 2 contains only the
  "SOUND, UNLAYERED" headline, top-left. Layer 3 is the background (gradient, sun disc, accent shapes) with neither object.
  Layer 1 is 81% transparent and Layer 2 is 86% transparent. Layer 3 is opaque. The subtitle "Wireless noise-cancelling
  headphones" was not boxed, and I could not find it in any of the three layers at this scale, only in the composite.
  This confirms the 0-999 `xyxy` mapping and the prompt syntax against the real model for these two boxes.
- **Design.** Both 1024x1024 requests returned a 1024x1024 RGBA PNG. The `images/generations` output was inspected: a
  coherent ceramic teapot on a wooden table, matching the prompt.

### Limitations

- One run per request, one seed. These are not benchmark numbers; they include first-call warm-up.
- The bbox run used 2 non-overlapping boxes, so Layer 1 vs Layer 2 stacking order was not tested.
- vLLM-Omni was not tested (see status). Only the bridge's OpenAI-style and vLLM-Omni-style request shapes above were exercised.
- The bridge logs `FutureWarning`s from the Ming repo (torch `autocast`, `torch_dtype`), which are not bridge errors.
- Only the Spark (GB10) was used. Other GPUs are untested.
