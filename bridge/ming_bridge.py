#!/usr/bin/env python3
"""Ming Layer Studio local bridge.

Wraps ONE locally installed Ming-Image-0.2 checkpoint (design or layer) behind a
vLLM-Omni-compatible OpenAI-style HTTP API. Stdlib only in the HTTP/fake path;
torch/PIL are imported only in real mode (inside the Ming repo's infer.py).

Endpoints (all under /v1):
  GET  /v1/health              capabilities JSON (no GPU work)
  GET  /v1/models              OpenAI model list
  POST /v1/chat/completions    vLLM-Omni style (design: t2i / edit, layer: decompose)
  POST /v1/images/generations  OpenAI-style, design only, response_format=b64_json

Layer responses: content[0] is the leading reconstructed composite, content[1..N] are
the layers in MODEL order (Layer 1 = front-most, last = background). Clients must
drop index 0 and reverse the rest to get back-to-front. See docs/api.md.

Usage:
  python3 bridge/ming_bridge.py --model design --model-path PATH --ming-repo PATH
  python3 bridge/ming_bridge.py --model layer --fake --port 8092
"""

from __future__ import annotations

import argparse
import base64
import hmac
import ipaddress
import json
import math
import mimetypes
import os
import random
import re
import signal
import struct
import sys
import tempfile
import threading
import time
import traceback
import uuid
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from typing import NoReturn
from urllib.parse import unquote, urlsplit

VERSION = "0.1.0"
RUNTIME = f"ming-bridge {VERSION}"
SERVED_IDS = {
    "design": "inclusionAI/Ming-Image-0.2-Design",
    "layer": "inclusionAI/Ming-Image-0.2-Design-Layer",
}
DEFAULT_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173", "https://vcruz305.github.io"]
LOOPBACK_NAMES = {"localhost", "127.0.0.1", "::1"}

MAX_INPUT_SIDE = 4096          # input image limit (client-supplied reference image)
MAX_OUTPUT_SIDE = 2048         # design output limit
MAX_LAYERS = 10
MAX_STEPS = 50
MAX_CFG = 20.0
MAX_PROMPT_CHARS = 8000
MAX_QUEUE = 2                  # requests allowed to wait behind the running GPU job
QUEUE_WAIT_S = 900.0
RETRY_AFTER_S = 30
T2I_DEFAULT = 1024
EDIT_BUCKET = 1024             # infer.py TASK_DEFAULT_RESOLUTIONS['image-edit']
LAYER_BUCKETS = (512, 1024)    # infer.py TASK_RESOLUTION_BUCKETS['layer-decompose']
LAYER_DEFAULT_RES = 1024       # infer.py TASK_DEFAULT_RESOLUTIONS['layer-decompose']
DEFAULT_LAYERS = 5             # infer.py parse_num_layers fallback
SAMPLING_DEFAULTS = {"design": (12, 1.0), "layer": (12, 2.0)}   # README sampling table
FAKE_DELAY_S = 0.3
FAKE_LAYER_DELAY_S = 0.05


class Reject(Exception):
    """Client-visible error. Message must never contain paths, keys or tracebacks."""

    def __init__(self, status: int, message: str, code: str = "invalid_request", etype: str = "invalid_request_error", headers: dict | None = None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.code = code
        self.etype = etype
        self.headers = headers or {}


# --------------------------------------------------------------------------- images

class RGBA:
    """Fake-mode RGBA raster (rows of bytearrays, 4 bytes per pixel)."""

    def __init__(self, width: int, height: int, rows: list):
        self.width = width
        self.height = height
        self.rows = rows

    @property
    def size(self) -> tuple[int, int]:
        return (self.width, self.height)

    def to_png(self) -> bytes:
        raw = b"".join(b"\x00" + bytes(r) for r in self.rows)

        def chunk(tag: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

        return (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", self.width, self.height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 6))
            + chunk(b"IEND", b"")
        )


def encode_png(img) -> bytes:
    if isinstance(img, RGBA):
        return img.to_png()
    import io  # real mode only: PIL image from infer.py

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def image_size(data: bytes):
    """Return (width, height, fmt) for PNG/JPEG bytes using only the header, or None."""
    if len(data) >= 24 and data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        w, h = struct.unpack(">II", data[16:24])
        return w, h, "png"
    if len(data) >= 4 and data[:2] == b"\xff\xd8":
        i = 2
        n = len(data)
        while i + 4 <= n:
            if data[i] != 0xFF:
                return None
            marker = data[i + 1]
            if marker == 0xFF:  # fill byte
                i += 1
                continue
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            seglen = struct.unpack(">H", data[i + 2 : i + 4])[0]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                if i + 9 > n:
                    return None
                h, w = struct.unpack(">HH", data[i + 5 : i + 9])
                return w, h, "jpeg"
            i += 2 + seglen
    return None


_DATA_URL = re.compile(r"data:image/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)")


def decode_data_url(url, max_bytes: int):
    """Return (raw_bytes, w, h, fmt) for a base64 PNG/JPEG data URL. Never fetches URLs."""
    if not isinstance(url, str) or not url.startswith("data:"):
        raise Reject(400, "image_url must be a data:image/png or data:image/jpeg URL; remote URLs are not fetched")
    m = _DATA_URL.fullmatch(url)
    if not m:
        raise Reject(400, "unsupported image data URL (base64 PNG or JPEG only)")
    b64 = m.group(2)
    if len(b64) > (max_bytes * 4) // 3 + 8:
        raise Reject(413, "input image is too large", "payload_too_large", "invalid_request_error")
    try:
        raw = base64.b64decode(b64, validate=True)
    except ValueError:
        raise Reject(400, "image data is not valid base64")
    sniff = image_size(raw)
    if sniff is None:
        raise Reject(400, "image bytes are not a valid PNG or JPEG")
    w, h, fmt = sniff
    if w <= 0 or h <= 0 or w > MAX_INPUT_SIDE or h > MAX_INPUT_SIDE:
        raise Reject(400, f"input image must be at most {MAX_INPUT_SIDE}x{MAX_INPUT_SIDE}")
    return raw, w, h, fmt


# --------------------------------------------------------------------------- validation helpers

def parse_layer_count(prompt: str):
    """Same rule as infer.parse_num_layers, but returns None when no count is written."""
    m = re.search(r"decompose this image into\s+(\d+)\s+layers?", prompt.lower())
    if m:
        return int(m.group(1))
    for line in prompt.splitlines():
        s = line.strip().lower()
        if s.startswith("number of layers:"):
            try:
                return int(s.split(":", 1)[1].strip())
            except ValueError:
                pass
    return None


def snap_layer_bucket(requested: int) -> int:
    """Mirror infer.resolve_task_resolution('layer-decompose', requested)."""
    return min(LAYER_BUCKETS, key=lambda v: (abs(v - requested), v))


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _opt_int(v, default, lo, hi, name):
    if v is None:
        return default
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    if not _is_int(v) or not lo <= v <= hi:
        raise Reject(400, f"{name} must be an integer in [{lo}, {hi}]")
    return v


def _opt_float(v, default, lo, hi, name):
    if v is None:
        return default
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= float(v) <= hi:
        raise Reject(400, f"{name} must be a number in [{lo}, {hi}]")
    return float(v)


def _knob(body: dict, extra: dict, *names):
    """extra_body wins over top-level fields (both accepted for vLLM-Omni compatibility)."""
    for src in (extra, body):
        for n in names:
            if src.get(n) is not None:
                return src[n]
    return None


def _extract_messages(messages):
    if not isinstance(messages, list) or not messages:
        raise Reject(400, "messages must be a non-empty list")
    prompt = None
    image_urls = []
    for msg in messages:
        if not isinstance(msg, dict):
            raise Reject(400, "each message must be an object")
        role = msg.get("role")
        content = msg.get("content")
        texts = []
        if isinstance(content, str):
            texts.append(content)
        elif isinstance(content, list):
            for part in content:
                if not isinstance(part, dict):
                    raise Reject(400, "content parts must be objects")
                ptype = part.get("type")
                if ptype == "text":
                    texts.append(str(part.get("text", "")))
                elif ptype == "image_url":
                    iu = part.get("image_url")
                    url = iu.get("url") if isinstance(iu, dict) else iu
                    image_urls.append(url)
                else:
                    raise Reject(400, f"unsupported content part type: {ptype!r}")
        elif content is not None:
            raise Reject(400, "message content must be a string or a list of parts")
        if role == "user":
            prompt = "\n".join(texts).strip()
    if prompt is None:
        raise Reject(400, "no user message found")
    return prompt, image_urls


def plan_chat(role: str, body: dict, max_bytes: int, names: set) -> dict:
    """Validate a chat-completions request and return an execution plan. No GPU work here."""
    if not isinstance(body, dict):
        raise Reject(400, "request body must be a JSON object")
    model = body.get("model")
    if model is not None and model not in names:
        raise Reject(404, f"model not served by this bridge; expected {SERVED_IDS[role]}", "model_not_found", "invalid_request_error")
    if body.get("stream", False) is not False:
        raise Reject(400, "stream is not supported")
    mods = body.get("modalities", ["image"])
    if not isinstance(mods, list) or "image" not in mods or any(m != "image" for m in mods):
        raise Reject(400, 'only modalities ["image"] is supported')
    extra = body.get("extra_body") or {}
    if not isinstance(extra, dict):
        raise Reject(400, "extra_body must be an object")
    neg = _knob(body, extra, "negative_prompt")
    if isinstance(neg, str) and neg.strip():
        raise Reject(400, "negative_prompt is not supported (Ming uses zero negative conditioning)")
    _opt_int(_knob(body, extra, "n"), 1, 1, 1, "n")

    prompt, image_urls = _extract_messages(body.get("messages"))
    if len(prompt) > MAX_PROMPT_CHARS:
        raise Reject(400, f"prompt must be at most {MAX_PROMPT_CHARS} characters")
    if len(image_urls) > 1:
        raise Reject(400, "exactly one reference image is supported per request")
    image = None
    if image_urls:
        raw, w, h, fmt = decode_data_url(image_urls[0], max_bytes)
        image = {"raw": raw, "w": w, "h": h, "fmt": fmt}

    seed = _opt_int(_knob(body, extra, "seed"), 42, 0, 2**31 - 1, "seed")
    steps_default, cfg_default = SAMPLING_DEFAULTS[role]
    steps = _opt_int(_knob(body, extra, "num_inference_steps", "steps"), steps_default, 1, MAX_STEPS, "steps")
    cfg = _opt_float(_knob(body, extra, "guidance_scale", "cfg"), cfg_default, 0.0, MAX_CFG, "guidance_scale")

    plan = {"role": role, "prompt": prompt, "image": image, "seed": seed, "steps": steps, "cfg": cfg}
    if role == "design":
        if image is None:
            if not prompt:
                raise Reject(400, "prompt is required for text-to-image")
            w = _opt_int(_knob(body, extra, "width"), T2I_DEFAULT, 16, MAX_OUTPUT_SIDE, "width")
            h = _opt_int(_knob(body, extra, "height"), T2I_DEFAULT, 16, MAX_OUTPUT_SIDE, "height")
            if w % 16 or h % 16:
                raise Reject(400, "width and height must be multiples of 16")
            if not 0.25 <= w / h <= 4.0:
                raise Reject(400, "width/height ratio must be between 1:4 and 4:1")
            plan.update(task="text-to-image", width=w, height=h, bucket=None)
        else:
            if not prompt:
                raise Reject(400, "prompt is required for image editing")
            plan.update(task="image-edit", width=None, height=None, bucket=EDIT_BUCKET, num_layers=1)
    else:
        if image is None:
            raise Reject(400, "layer decomposition requires exactly one input image")
        requested_res = _knob(body, extra, "resolution")
        if requested_res is None:
            dims = [_knob(body, extra, "height"), _knob(body, extra, "width")]
            dims = [d for d in dims if d is not None]
            requested_res = max(dims) if dims else LAYER_DEFAULT_RES
        requested_res = int(_opt_int(requested_res, LAYER_DEFAULT_RES, 64, 4096, "resolution"))
        parsed = parse_layer_count(prompt) if prompt else None
        req_n = _opt_int(_knob(body, extra, "num_layers"), None, 1, MAX_LAYERS, "num_layers")
        if parsed is not None and req_n is not None and parsed != req_n:
            raise Reject(400, f"num_layers ({req_n}) disagrees with the layer count in the prompt ({parsed})")
        n = parsed if parsed is not None else (req_n if req_n is not None else DEFAULT_LAYERS)
        if not 1 <= n <= MAX_LAYERS:
            raise Reject(400, f"layer count must be in [1, {MAX_LAYERS}]")
        if not prompt:
            prompt = f"Decompose this image into {n} layers."
            plan["prompt"] = prompt
        plan.update(task="layer-decompose", width=None, height=None, bucket=snap_layer_bucket(requested_res), num_layers=n)
    return plan


def plan_images(role: str, body: dict, names: set) -> dict:
    if role != "design":
        raise Reject(404, "/v1/images/generations is served only by the design bridge", "not_found", "invalid_request_error")
    if not isinstance(body, dict):
        raise Reject(400, "request body must be a JSON object")
    model = body.get("model")
    if model is not None and model not in names:
        raise Reject(404, f"model not served by this bridge; expected {SERVED_IDS[role]}", "model_not_found", "invalid_request_error")
    prompt = body.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise Reject(400, "prompt is required")
    if len(prompt) > MAX_PROMPT_CHARS:
        raise Reject(400, f"prompt must be at most {MAX_PROMPT_CHARS} characters")
    _opt_int(body.get("n"), 1, 1, 1, "n")
    fmt = body.get("response_format", "b64_json")
    if fmt != "b64_json":
        raise Reject(400, 'only response_format "b64_json" is supported')
    size = body.get("size", f"{T2I_DEFAULT}x{T2I_DEFAULT}")
    m = re.fullmatch(r"(\d+)x(\d+)", size if isinstance(size, str) else "")
    if not m:
        raise Reject(400, 'size must be "WIDTHxHEIGHT"')
    w, h = int(m.group(1)), int(m.group(2))
    if not (16 <= w <= MAX_OUTPUT_SIDE and 16 <= h <= MAX_OUTPUT_SIDE) or w % 16 or h % 16:
        raise Reject(400, f"size sides must be multiples of 16 within 16..{MAX_OUTPUT_SIDE}")
    if not 0.25 <= w / h <= 4.0:
        raise Reject(400, "width/height ratio must be between 1:4 and 4:1")
    steps_default, cfg_default = SAMPLING_DEFAULTS[role]
    seed = _opt_int(_knob(body, {}, "seed"), 42, 0, 2**31 - 1, "seed")
    steps = _opt_int(_knob(body, {}, "num_inference_steps", "steps"), steps_default, 1, MAX_STEPS, "steps")
    cfg = _opt_float(_knob(body, {}, "guidance_scale", "cfg"), cfg_default, 0.0, MAX_CFG, "guidance_scale")
    return {"role": role, "prompt": prompt, "image": None, "seed": seed, "steps": steps, "cfg": cfg,
            "task": "text-to-image", "width": w, "height": h, "bucket": None, "num_layers": 1}


# --------------------------------------------------------------------------- engines

class FakeEngine:
    """CPU-only deterministic synthetic output with the same response shape as the real model."""

    fake = True

    def __init__(self, role: str):
        self.role = role

    def sampling(self, steps, cfg):
        d_steps, d_cfg = SAMPLING_DEFAULTS[self.role]
        return (steps if steps is not None else d_steps, cfg if cfg is not None else d_cfg)

    def run(self, plan: dict, image_path=None):  # image_path unused in fake mode
        task = plan["task"]
        rng = random.Random(f"{plan['seed']}|{plan['prompt']}|{task}")
        if task in ("text-to-image", "image-edit"):
            time.sleep(FAKE_DELAY_S)
            w = plan["width"] or EDIT_BUCKET
            h = plan["height"] or EDIT_BUCKET
            bg, shapes = _scene(rng, w, h)
            return [_composite(w, h, bg, shapes)]
        # layer-decompose: composite first, then layers front-to-back, background last
        n = plan["num_layers"]
        iw, ih = plan["image"]["w"], plan["image"]["h"]
        scale = plan["bucket"] / max(iw, ih)
        w, h = max(1, round(iw * scale)), max(1, round(ih * scale))
        bg, shapes = _scene(rng, w, h, n_fg=n - 1)
        time.sleep(FAKE_DELAY_S + FAKE_LAYER_DELAY_S * n)
        out = [_composite(w, h, bg, shapes)]
        for shape in reversed(shapes):  # front-most first
            rows = [bytearray(w * 4) for _ in range(h)]
            _paint(rows, w, shape)
            out.append(RGBA(w, h, rows))
        out.append(_background_layer(w, h, bg))
        return out


def _scene(rng, w, h, n_fg=None):
    c1 = (rng.randrange(10, 60), rng.randrange(40, 120), rng.randrange(50, 130))
    c2 = (rng.randrange(40, 120), rng.randrange(20, 80), rng.randrange(80, 170))
    if n_fg is None:
        n_fg = rng.randrange(3, 7)
    shapes = []
    for _ in range(n_fg):
        kind = rng.choice(("ellipse", "rect", "tri"))
        size = rng.uniform(0.08, 0.28) * min(w, h)
        cx = rng.uniform(0.15, 0.85) * w
        cy = rng.uniform(0.15, 0.85) * h
        rgba = (rng.randrange(40, 256), rng.randrange(40, 256), rng.randrange(40, 256), 255)
        if kind == "ellipse":
            shapes.append(("ellipse", (cx, cy, size * rng.uniform(0.6, 1.0), size * rng.uniform(0.6, 1.0)), rgba))
        elif kind == "rect":
            shapes.append(("rect", (cx - size, cy - size * 0.6, cx + size, cy + size * 0.6), rgba))
        else:
            shapes.append(("tri", (cx, cy - size, cy + size, size), rgba))
    return (c1, c2, h), shapes


def _bg_rows(w, h, bg):
    c1, c2, _ = bg
    rows = []
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(int(round(a + (b - a) * t)) for a, b in zip(c1, c2)) + (255,)
        rows.append(bytearray(bytes(c) * w))
    return rows


def _composite(w, h, bg, shapes):
    rows = _bg_rows(w, h, bg)
    for shape in shapes:  # back-to-front painter's order
        _paint(rows, w, shape)
    return RGBA(w, h, rows)


def _background_layer(w, h, bg):
    return RGBA(w, h, _bg_rows(w, h, bg))


def _fill(row, w, xa, xb, px):
    xa = max(0, int(math.floor(xa)))
    xb = min(w, int(math.ceil(xb)))
    if xb > xa:
        row[xa * 4 : xb * 4] = px * (xb - xa)


def _paint(rows, w, shape):
    kind, p, rgba = shape
    px = bytes(rgba)
    h = len(rows)
    if kind == "rect":
        x0, y0, x1, y1 = p
        for y in range(max(0, int(y0)), min(h, int(math.ceil(y1)))):
            _fill(rows[y], w, x0, x1, px)
    elif kind == "ellipse":
        cx, cy, rx, ry = p
        for y in range(max(0, int(cy - ry)), min(h, int(cy + ry) + 2)):
            dy = (y + 0.5 - cy) / ry
            if abs(dy) > 1:
                continue
            half = rx * math.sqrt(1 - dy * dy)
            _fill(rows[y], w, cx - half, cx + half, px)
    elif kind == "tri":
        cx, ay, by, size = p
        ay_i, by_i = int(ay), int(by)
        span = max(1, by_i - ay_i)
        for y in range(max(0, ay_i), min(h, by_i)):
            t = (y + 0.5 - ay_i) / span
            half = size * t
            _fill(rows[y], w, cx - half, cx + half, px)


class RealEngine:
    """Loads the checkpoint once via the Ming repo's infer.py (same code path as serve_t2i.py / serve_layer.py)."""

    fake = False

    def __init__(self, role: str, model_path: Path, ming_repo: Path):
        if not (ming_repo / "infer.py").is_file():
            raise SystemExit(f"--ming-repo does not contain infer.py: {ming_repo}")
        sys.path.insert(0, str(ming_repo))
        prev = os.getcwd()
        os.chdir(ming_repo)  # the Spark resident servers run from the Ming repo root
        try:
            import infer  # type: ignore[import-not-found]  # noqa: E402  (torch imported inside the Ming repo)

            self.infer = infer
            self.role = role
            self.profile = infer.load_checkpoint_capabilities(model_path)
            args = SimpleNamespace(processor=None, dtype="bfloat16", attn_implementation="eager",
                                   device="cuda:0", device_map="none", num_gpus=1)
            self.model, self.processor = infer.load_model_and_processor(model_path, args)
            self.dtype = infer._dtype("bfloat16")
        finally:
            os.chdir(prev)

    def sampling(self, steps, cfg):
        s = self.profile.resolve_sampling_parameters(steps=steps, cfg=cfg)
        return s.steps, s.cfg

    def run(self, plan: dict, image_path: Path | None):
        infer = self.infer
        sampling = self.profile.resolve_sampling_parameters(steps=plan["steps"], cfg=plan["cfg"])
        task = plan["task"]
        if task == "text-to-image":
            _, _, res = infer.resolve_t2i_size("text-to-image", None, plan["width"], plan["height"])
            return infer.run_generation(self.model, self.processor, self.profile, task=task, prompt=plan["prompt"],
                                        input_image=None, resolution=res, width=plan["width"], height=plan["height"],
                                        sampling=sampling, seed=plan["seed"], num_layers=1, dtype=self.dtype)
        if task == "image-edit":
            return infer.run_generation(self.model, self.processor, self.profile, task=task, prompt=plan["prompt"],
                                        input_image=image_path, resolution=plan["bucket"], sampling=sampling,
                                        seed=plan["seed"], num_layers=1, dtype=self.dtype)
        return infer.run_generation(self.model, self.processor, self.profile, task="layer-decompose",
                                    prompt=plan["prompt"], input_image=image_path, resolution=plan["bucket"],
                                    sampling=sampling, seed=plan["seed"], num_layers=plan["num_layers"], dtype=self.dtype)


# --------------------------------------------------------------------------- bridge state

class Bridge:
    def __init__(self, role, engine, *, origins, api_key, max_bytes, static_dir, loopback_only, bind_host, model_path_name):
        self.role = role
        self.engine = engine
        self.allowed_origins = set(origins)
        self.api_key = api_key
        self.max_bytes = max_bytes
        self.static_dir = static_dir
        self.loopback_only = loopback_only
        self.bind_host = bind_host
        self.names = {SERVED_IDS[role], model_path_name}
        self.gpu = threading.Lock()
        self.mutex = threading.Lock()
        self.waiting = 0
        self.served_id = SERVED_IDS[role]

    def acquire_gpu(self) -> bool:
        with self.mutex:
            if self.gpu.acquire(blocking=False):
                return True
            if self.waiting >= MAX_QUEUE:
                return False
            self.waiting += 1
        try:
            return self.gpu.acquire(timeout=QUEUE_WAIT_S)
        finally:
            with self.mutex:
                self.waiting -= 1

    def capabilities(self) -> dict:
        if self.role == "design":
            return {
                "generate": True, "edit": True, "decompose": False, "bbox": False, "rig": False,
                "maxLayers": None, "buckets": [1024, 2048],
                "notes": [
                    "text-to-image: width/height multiples of 16, 1:4..4:1, max 2048 per side (infer.py resolve_t2i_size)",
                    "image-edit: one reference image, 1024 working bucket",
                ],
            }
        return {
            "generate": False, "edit": False, "decompose": True, "bbox": True, "rig": True,
            "maxLayers": MAX_LAYERS, "buckets": list(LAYER_BUCKETS),
            "notes": [
                "layer-decompose requires one reference image; response = composite + layers (Layer 1 = front)",
                "bbox: 'Decompose this image into N layers' with normalized 0-999 xyxy targets",
            ],
        }

    def health(self) -> dict:
        return {
            "ok": True, "server": RUNTIME, "role": self.role, "model": self.served_id,
            "fake": bool(getattr(self.engine, "fake", False)), "busy": self.gpu.locked(), "queued": self.waiting,
            "capabilities": {**self.capabilities(), "limits": {
                "maxInputSide": MAX_INPUT_SIDE, "maxOutputSide": MAX_OUTPUT_SIDE, "maxLayers": MAX_LAYERS,
                "maxSteps": MAX_STEPS, "maxBodyBytes": self.max_bytes, "maxQueue": MAX_QUEUE}},
        }


# --------------------------------------------------------------------------- HTTP

def _host_name(hostport: str) -> str:
    try:
        return (urlsplit("//" + hostport).hostname or "").lower()
    except ValueError:
        return ""


def normalize_origin(origin: str):
    m = re.fullmatch(r"(https?)://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?", origin.strip())
    if not m:
        return None
    return f"{m.group(1).lower()}://{m.group(2).lower()}{m.group(3) or ''}"


def is_loopback_host(host: str) -> bool:
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


class Handler(BaseHTTPRequestHandler):
    server_version = "ming-bridge"
    sys_version = ""
    timeout = 60  # idle socket timeout (slowloris guard)
    protocol_version = "HTTP/1.0"
    # Always present, even on paths that answer before _gate runs (send_error, early rejects).
    # _gate replaces the dict instead of mutating it, so the shared class-level value is never written.
    _cors: dict = {}

    def setup(self):
        self._cors = {}
        super().setup()

    @property
    def bridge(self) -> Bridge:
        return self.server.bridge  # type: ignore[attr-defined]

    def log_request(self, code="-", size="-"):  # method, path, status only: no headers, bodies or keys
        sys.stderr.write(f"[bridge] {self.command} {urlsplit(self.path).path} {code}\n")

    def log_message(self, format, *args):  # noqa: A002 (base-class signature)
        sys.stderr.write(f"[bridge] {format % args}\n")

    def log_error(self, format, *args):  # noqa: A002
        sys.stderr.write(f"[bridge] error: {format % args}\n")

    # ---- response helpers
    def _send(self, status, data: bytes, ctype: str, headers: dict | None = None, head_only: bool = False):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Vary", "Origin")
        for k, v in self._cors.items():
            self.send_header(k, v)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if not head_only:
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                sys.stderr.write("[bridge] client disconnected before the response was sent\n")
                self.close_connection = True

    def _json(self, status, obj, headers=None):
        self._send(status, json.dumps(obj, separators=(",", ":")).encode("utf-8"),
                   "application/json; charset=utf-8", headers)

    def _error(self, rej: Reject):
        try:
            self._json(rej.status, {"error": {"message": rej.message, "type": rej.etype, "code": rej.code}}, rej.headers)
        except (BrokenPipeError, ConnectionResetError):
            sys.stderr.write("[bridge] client disconnected before the error response was sent\n")
            self.close_connection = True

    # ---- request gate: Host (DNS-rebinding guard), Origin allowlist, auth
    def _gate(self, method: str, path: str):
        host_hdr = self.headers.get("Host", "")
        host_name = _host_name(host_hdr)
        if self.bridge.loopback_only and host_name not in LOOPBACK_NAMES:
            raise Reject(403, "host header not allowed", "forbidden", "forbidden_error")
        self._cors = {}
        origin = self.headers.get("Origin")
        if origin is not None:
            # Exact origin (scheme + host + port). "Origin: null" and anything unparseable fail normalize_origin.
            norm = normalize_origin(origin) if origin.strip().lower() != "null" else None
            if norm is not None and norm in self.bridge.allowed_origins:
                self._cors = {"Access-Control-Allow-Origin": norm, "Access-Control-Expose-Headers": "Retry-After"}
            else:
                # Same-origin page served by this bridge (--static): the Origin must equal the Host the
                # client used, port included, and that host must be loopback or our bind address.
                own_names = set(LOOPBACK_NAMES) | {self.connection.getsockname()[0].lower()}
                host_full = host_hdr.strip().lower()
                same_origin = (norm is not None and host_name in own_names and bool(host_full)
                               and norm == f"http://{host_full}")
                if not same_origin:
                    raise Reject(403, "origin not allowed; add it with --allow-origin", "forbidden", "forbidden_error")
        if path.startswith("/v1/") and method != "OPTIONS" and self.bridge.api_key is not None:
            auth = self.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                raise Reject(401, "missing bearer token", "unauthorized", "authentication_error",
                             {"WWW-Authenticate": 'Bearer realm="ming-bridge"'})
            presented = auth[len("Bearer "):].strip().encode("utf-8", "replace")
            if not hmac.compare_digest(presented, self.bridge.api_key.encode("utf-8")):
                raise Reject(401, "invalid api key", "unauthorized", "authentication_error",
                             {"WWW-Authenticate": 'Bearer realm="ming-bridge"'})

    def _read_body(self) -> dict:
        length_hdr = self.headers.get("Content-Length")
        if length_hdr is None:
            raise Reject(411, "Content-Length required")
        try:
            length = int(length_hdr)
        except ValueError:
            raise Reject(400, "invalid Content-Length")
        if length < 0:
            raise Reject(400, "invalid Content-Length")
        if length > self.bridge.max_bytes:
            self.close_connection = True
            raise Reject(413, f"request body exceeds {self.bridge.max_bytes // (1024 * 1024)} MB", "payload_too_large")
        raw = self.rfile.read(length) if length else b""
        if len(raw) != length:
            raise Reject(400, "incomplete request body")
        try:
            obj = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise Reject(400, "body is not valid JSON")
        if not isinstance(obj, dict):
            raise Reject(400, "request body must be a JSON object")
        return obj

    # ---- routing
    def do_OPTIONS(self):
        self._handle("OPTIONS")

    def do_GET(self):
        self._handle("GET")

    def do_HEAD(self):
        self._handle("HEAD")

    def do_POST(self):
        self._handle("POST")

    def _handle(self, method: str):
        path = urlsplit(self.path).path
        self._cors = {}  # set by _gate; error responses may be sent before it runs
        try:
            self._gate(method, path)
            if method == "OPTIONS":
                return self._preflight()
            routes = {
                "/v1/health": ("GET",), "/v1/models": ("GET",),
                "/v1/chat/completions": ("POST",), "/v1/images/generations": ("POST",),
            }
            if path in routes:
                if method not in routes[path]:
                    raise Reject(405, "method not allowed", "method_not_allowed", "invalid_request_error", {"Allow": ", ".join(routes[path])})
                if path == "/v1/health":
                    return self._json(200, self.bridge.health())
                if path == "/v1/models":
                    return self._json(200, {"object": "list", "data": [
                        {"id": self.bridge.served_id, "object": "model", "created": 0, "owned_by": "ming-bridge"}]})
                if path == "/v1/chat/completions":
                    return self._chat()
                return self._images()
            if path.startswith("/v1/"):
                # Drain a bounded body first; answering before reading it resets the socket on the client.
                try:
                    n = int(self.headers.get("Content-Length") or 0)
                except ValueError:
                    n = 0
                if 0 < n <= self.bridge.max_bytes:
                    self.rfile.read(n)
                raise Reject(404, "unknown endpoint", "not_found", "invalid_request_error")
            if self.bridge.static_dir is not None and method in ("GET", "HEAD"):
                return self._static(path, head_only=(method == "HEAD"))
            raise Reject(404, "not found", "not_found", "invalid_request_error")
        except Reject as rej:
            self._error(rej)
        except Exception:  # never leak internals to the client
            traceback.print_exc(file=sys.stderr)
            if not self.close_connection:
                self._error(Reject(500, "internal bridge error (see bridge log)", "internal_error", "server_error"))

    def _preflight(self):
        origin = self.headers.get("Origin")
        if origin is None:
            return self._send(204, b"", "text/plain", {}, head_only=True)
        req_method = self.headers.get("Access-Control-Request-Method", "")
        if req_method not in ("GET", "POST"):
            raise Reject(405, "only GET and POST are allowed cross-origin", "method_not_allowed", "invalid_request_error")
        headers = {"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                   "Access-Control-Allow-Headers": "Authorization, Content-Type",
                   "Access-Control-Max-Age": "600"}
        # Best-effort Private Network Access answer (origin already allowlisted by _gate). Chrome has
        # deprecated PNA in favour of Local Network Access; this is harmless to older Chrome builds.
        if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
            headers["Access-Control-Allow-Private-Network"] = "true"
        self._send(204, b"", "text/plain", headers, head_only=True)

    def _chat(self):
        body = self._read_body()
        plan = plan_chat(self.bridge.role, body, self.bridge.max_bytes, self.bridge.names)
        self._execute(plan, want_composite=True)

    def _images(self):
        body = self._read_body()
        plan = plan_images(self.bridge.role, body, self.bridge.names)
        self._execute(plan, want_composite=False)

    def _execute(self, plan: dict, want_composite: bool):
        bridge = self.bridge
        tmp_path = None
        try:
            if plan["image"] is not None:
                fd, tmp_path = tempfile.mkstemp(prefix="mls-in-", suffix="." + plan["image"]["fmt"])
                with os.fdopen(fd, "wb") as fh:
                    fh.write(plan["image"]["raw"])
                plan["image"]["raw"] = None
            if not bridge.acquire_gpu():
                raise Reject(503, "bridge is busy with another job; retry later", "busy", "server_error",
                             {"Retry-After": str(RETRY_AFTER_S)})
            t0 = time.time()
            try:
                images = bridge.engine.run(plan, Path(tmp_path) if tmp_path else None)
            except Reject:
                raise
            except Exception:
                traceback.print_exc(file=sys.stderr)
                raise Reject(500, "generation failed (see bridge log)", "generation_failed", "server_error")
            finally:
                bridge.gpu.release()
            ms = int((time.time() - t0) * 1000)
        finally:
            if tmp_path:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass

        encoded = []
        for img in images:
            w, h = img.size
            encoded.append((base64.b64encode(encode_png(img)).decode("ascii"), w, h))

        meta = {"role": bridge.role, "task": plan["task"], "model": bridge.served_id, "runtime": RUNTIME,
                "fake": bool(bridge.engine.fake), "seed": plan["seed"], "steps": plan["steps"], "cfg": plan["cfg"],
                "prompt": plan["prompt"], "ms": ms}
        if plan["task"] == "layer-decompose":
            meta.update(layer_order="front-to-back", composite_index=0, layer_count=plan["num_layers"],
                        resolution_bucket=plan["bucket"], working_size=[encoded[0][1], encoded[0][2]])
        elif plan["task"] == "image-edit":
            meta.update(resolution_bucket=plan["bucket"], working_size=[encoded[0][1], encoded[0][2]])
        else:
            meta.update(size=[plan["width"], plan["height"]], working_size=[plan["width"], plan["height"]])

        if want_composite:
            content = [{"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}}
                       for b64, _, _ in encoded]
            return self._json(200, {
                "id": "chatcmpl-" + uuid.uuid4().hex[:24], "object": "chat.completion",
                "created": int(time.time()), "model": bridge.served_id,
                "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                "ming_bridge": meta,
            })
        b64, w, h = encoded[0]
        return self._json(200, {"created": int(time.time()),
                                "data": [{"b64_json": b64, "width": w, "height": h}],
                                "ming_bridge": meta})

    def _static(self, path: str, head_only: bool):
        root = self.bridge.static_dir.resolve()
        rel = unquote(path).lstrip("/") or "index.html"
        if "\x00" in rel:
            raise Reject(404, "not found", "not_found", "invalid_request_error")
        target = (root / rel).resolve()
        if not target.is_relative_to(root):
            raise Reject(404, "not found", "not_found", "invalid_request_error")
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            if "." in Path(rel).name:
                raise Reject(404, "not found", "not_found", "invalid_request_error")
            target = root / "index.html"  # SPA fallback
            if not target.is_file():
                raise Reject(404, "not found", "not_found", "invalid_request_error")
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        data = target.read_bytes()
        self._send(200, data, ctype, {"Cache-Control": "no-cache"}, head_only=head_only)


class BridgeServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


# --------------------------------------------------------------------------- CLI

def build_parser():
    p = argparse.ArgumentParser(description="Ming Layer Studio local bridge (vLLM-Omni-compatible, stdlib HTTP).")
    p.add_argument("--model", required=True, choices=("design", "layer"))
    p.add_argument("--model-path", help="local checkpoint directory (required unless --fake)")
    p.add_argument("--ming-repo", help="Ming-Image repo root containing infer.py (required unless --fake)")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8091)
    p.add_argument("--allow-origin", action="append", default=[], metavar="URL",
                   help="extra exact CORS origin, e.g. https://example.com (repeatable)")
    p.add_argument("--allow-lan", action="store_true", help="required to bind any non-loopback address")
    p.add_argument("--api-key-file", help="file containing a bearer key (read once; never logged)")
    p.add_argument("--static", help="directory of a built frontend served same-origin")
    p.add_argument("--fake", action="store_true", help="CPU-only synthetic outputs (no torch import)")
    p.add_argument("--max-mb", type=int, default=40, help="max request body size in MB")
    return p


def die(msg: str, code: int = 2) -> NoReturn:
    sys.stderr.write(f"ming_bridge: error: {msg}\n")
    raise SystemExit(code)


def main(argv=None):
    args = build_parser().parse_args(argv)

    loopback = is_loopback_host(args.host)
    if not loopback and not args.allow_lan:
        die(f"refusing to bind non-loopback host {args.host!r} without --allow-lan")
    if not loopback:
        sys.stderr.write("ming_bridge: warning: serving on the network; use --api-key-file and HTTPS-terminating proxy\n")
    if not 1 <= args.port <= 65535:
        die("--port out of range")
    if args.max_mb < 1 or args.max_mb > 512:
        die("--max-mb must be between 1 and 512")

    origins = list(DEFAULT_ORIGINS)
    for o in args.allow_origin:
        norm = normalize_origin(o)
        if norm is None or o.strip() == "*":
            die(f"invalid --allow-origin {o!r}: use an exact scheme://host[:port] origin (no '*', no path)")
        origins.append(norm)

    api_key = None
    if args.api_key_file:
        key_path = Path(args.api_key_file)
        if not key_path.is_file():
            die("--api-key-file does not exist")
        api_key = key_path.read_text(encoding="utf-8").strip()
        if len(api_key) < 16:
            die("API key in --api-key-file must be at least 16 characters")

    static_dir = None
    if args.static:
        static_dir = Path(args.static)
        if not static_dir.is_dir():
            die("--static is not a directory")

    if args.fake:
        engine = FakeEngine(args.model)
        model_path_name = "fake"
    else:
        if not args.model_path or not args.ming_repo:
            die("--model-path and --ming-repo are required unless --fake")
        model_path = Path(args.model_path).expanduser().resolve()
        if not model_path.is_dir():
            die("--model-path is not a directory")
        model_path_name = model_path.name
        sys.stderr.write(f"ming_bridge: loading {args.model} checkpoint (this can take minutes)\n")
        # Load once, before the socket is bound: no request can race the model load.
        engine = RealEngine(args.model, model_path, Path(args.ming_repo).expanduser().resolve())

    bridge = Bridge(args.model, engine, origins=origins, api_key=api_key,
                    max_bytes=args.max_mb * 1024 * 1024, static_dir=static_dir,
                    loopback_only=loopback, bind_host=args.host, model_path_name=model_path_name)

    server = BridgeServer((args.host, args.port), Handler)
    server.bridge = bridge  # type: ignore[attr-defined]

    def _term(signum, frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, _term)
    url = f"http://{args.host}:{args.port}/v1"
    print(json.dumps({"event": "ready", "role": args.model, "model": bridge.served_id, "url": url,
                      "fake": bool(args.fake), "auth": api_key is not None}), flush=True)
    try:
        server.serve_forever(poll_interval=0.5)
    except (KeyboardInterrupt, SystemExit):
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
