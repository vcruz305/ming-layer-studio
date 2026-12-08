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

- `~/ming-demo/Ming-Image/README.md` L316-335: the 0-999 `xyxy` description and the six-layer example
  (`Layer N: The foreground element at bbox [..] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: ...`).
- `~/ming-image-to-game/phase2/scripts/make_crops.py` `norm()` (about L37-44): inclusive pixel edges,
  `round(999 * v / (W - 1))`, clamped to `0..999`, and `assert x2 > x1`. The client uses this for
  the full-frame crop (`toNormalizedBox`, inclusive `x + w - 1` edge).
- `make_crops.py` `bbox_prompt()` (about L53-62): the exact line format above.
- `~/ming-demo/Ming-Image/infer.py` L26-30 `TASK_RESOLUTION_BUCKETS` and L31-35
  `TASK_DEFAULT_RESOLUTIONS` (layer: buckets 512 and 1024, default 1024; edit: 1024; t2i: 1024/2048, default 2048),
  L109 `parse_num_layers`, L124-132 `resolve_task_resolution`.

**Open discrepancy:** the README describes the 0-999 mapping on a "1000x1000 scale", while the
pipeline that produced working layers (`make_crops.py`) maps to `999/(W-1)`. The client follows the
pipeline (`999/(W-1)` inclusive edges). For a full-frame box the two differ by less than 0.1%. This
has not been checked against model output, and no real-model run has been done yet.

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

## Security rules

- The bridge binds to `127.0.0.1` by default. Any other host requires `--allow-lan`, and it prints a warning.
  `0.0.0.0` is refused without `--allow-lan`.
- Host header (DNS-rebinding guard): when bound to a loopback address, only `localhost`, `127.0.0.1` or `::1`
  Host values are accepted. With `--allow-lan` the Host check is off, so use `--api-key-file` and a
  TLS-terminating proxy that enforces its own Host allowlist.
- Origin: exact match against `--allow-origin` (default `http://localhost:5173`, `http://127.0.0.1:5173`,
  `https://vcruz305.github.io`). No `*`. Responses carry `Vary: Origin`.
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
