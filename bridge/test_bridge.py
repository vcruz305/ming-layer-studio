#!/usr/bin/env python3
"""Stdlib unittest suite for bridge/ming_bridge.py (fake mode, real HTTP on loopback).

Run:  python3 -m unittest -v bridge/test_bridge.py
"""

from __future__ import annotations

import base64
import concurrent.futures
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
BRIDGE = HERE / "ming_bridge.py"
sys.path.insert(0, str(HERE))
import ming_bridge as mb  # noqa: E402

KEY = "test-key-0123456789abcdef"
DESIGN_ID = "inclusionAI/Ming-Image-0.2-Design"
LAYER_ID = "inclusionAI/Ming-Image-0.2-Design-Layer"


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def png_bytes(w: int, h: int, rgb=(200, 30, 30)) -> bytes:
    rows = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def data_url(raw: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(raw).decode()


def read_png_rgba(data: bytes):
    """Decode an 8-bit RGBA (colour type 6) non-interlaced PNG written by the bridge. Returns (w, h, rows)."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    idat = b""
    w = h = ctype = None
    while pos < len(data):
        ln = struct.unpack(">I", data[pos : pos + 4])[0]
        tag = data[pos + 4 : pos + 8]
        body = data[pos + 8 : pos + 8 + ln]
        if tag == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", body[:10])
            assert depth == 8 and ctype == 6, (depth, ctype)
        elif tag == b"IDAT":
            idat += body
        pos += 12 + ln
    raw = zlib.decompress(idat)
    stride = w * 4 + 1
    rows = []
    for y in range(h):
        line = raw[y * stride : (y + 1) * stride]
        assert line[0] == 0  # filter None (bridge always writes filter 0)
        rows.append(line[1:])
    return w, h, rows


class BridgeProc:
    def __init__(self, *extra: str, model="design", port=None, expect_ok=True):
        self.port: int = port or free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        cmd = [sys.executable, str(BRIDGE), "--model", model, "--fake", "--port", str(self.port), *extra]
        self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        deadline = time.time() + 15
        if expect_ok:
            while time.time() < deadline:
                if self.proc.poll() is not None:
                    raise RuntimeError("bridge exited: " + self.proc.stderr.read())
                try:
                    urllib.request.urlopen(self.base + "/v1/health", timeout=1).read()
                    return
                except urllib.error.HTTPError:
                    return  # any HTTP answer (e.g. 401 with a key) means the socket is up
                except OSError:
                    time.sleep(0.1)
            raise RuntimeError("bridge did not become ready")

    def stop(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        for stream in (self.proc.stdout, self.proc.stderr):
            if stream is not None:
                stream.close()


def call(base, method, path, body=None, headers=None, raw=None, timeout=60):
    hdrs = dict(headers or {})
    data = raw
    if body is not None:
        data = json.dumps(body).encode()
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(base + path, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        try:
            return e.code, dict(e.headers), e.read()
        finally:
            e.close()


def layer_request(n=4, prompt=None, img=None, extra=None):
    img = img or png_bytes(300, 200, (10, 200, 100))
    if prompt is None:
        prompt = (f"Decompose this image into {n} layers with the following specifications:\n\n"
                  f"Number of layers: {n}\nLayer 1: front.\n"
                  + "".join(f"Layer {i}: part {i}.\n" for i in range(2, n))
                  + f"Layer {n}: Background. plain.\n")
    ex = {"num_layers": n, "resolution": 512, "num_inference_steps": 12, "guidance_scale": 2.0, "seed": 42}
    ex.update(extra or {})
    return {"model": LAYER_ID, "messages": [{"role": "user", "content": [
        {"type": "image_url", "image_url": {"url": data_url(img)}},
        {"type": "text", "text": prompt}]}], "modalities": ["image"], "extra_body": ex}


def jbody(raw: bytes):
    return json.loads(raw.decode())


class ProtocolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.design = BridgeProc(model="design")
        cls.layer = BridgeProc(model="layer")
        cls.key_path = cls._key_file()
        cls.authed = BridgeProc("--api-key-file", cls.key_path)

    @classmethod
    def tearDownClass(cls):
        for p in (cls.design, cls.layer, cls.authed):
            p.stop()
        os.unlink(cls.key_path)

    @staticmethod
    def _key_file():
        fd, path = tempfile.mkstemp(prefix="mls-key-", suffix=".txt")
        with os.fdopen(fd, "w") as fh:
            fh.write(KEY + "\n")
        return path

    # ---- health / models
    def test_health_design(self):
        s, _, raw = call(self.design.base, "GET", "/v1/health")
        self.assertEqual(s, 200)
        h = jbody(raw)
        self.assertEqual(h["role"], "design")
        self.assertEqual(h["model"], DESIGN_ID)
        self.assertTrue(h["fake"])
        self.assertFalse(h["busy"])
        caps = h["capabilities"]
        self.assertTrue(caps["generate"])
        self.assertTrue(caps["edit"])
        self.assertFalse(caps["decompose"])
        self.assertEqual(caps["buckets"], [1024, 2048])

    def test_health_layer(self):
        h = jbody(call(self.layer.base, "GET", "/v1/health")[2])
        caps = h["capabilities"]
        self.assertEqual(h["model"], LAYER_ID)
        self.assertFalse(caps["generate"])
        self.assertTrue(caps["decompose"])
        self.assertTrue(caps["bbox"])
        self.assertTrue(caps["rig"])
        self.assertEqual(caps["buckets"], [512, 1024])
        self.assertEqual(caps["maxLayers"], 10)

    def test_models_list(self):
        s, _, raw = call(self.design.base, "GET", "/v1/models")
        self.assertEqual(s, 200)
        body = jbody(raw)
        self.assertEqual(body["object"], "list")
        self.assertEqual([m["id"] for m in body["data"]], [DESIGN_ID])

    def test_unknown_endpoint_404_and_wrong_method_405(self):
        self.assertEqual(call(self.design.base, "GET", "/v1/nope")[0], 404)
        s, hdrs, _ = call(self.design.base, "GET", "/v1/chat/completions")
        self.assertEqual(s, 405)
        self.assertEqual(hdrs.get("Allow"), "POST")

    # ---- generation
    def test_generate_t2i_returns_rgba_png_at_requested_size(self):
        body = {"model": DESIGN_ID, "messages": [{"role": "user", "content": "a red cube"}],
                "modalities": ["image"],
                "extra_body": {"height": 64, "width": 128, "num_inference_steps": 12, "guidance_scale": 1.0, "seed": 42}}
        s, _, raw = call(self.design.base, "POST", "/v1/chat/completions", body)
        self.assertEqual(s, 200, raw[:300])
        resp = jbody(raw)
        content = resp["choices"][0]["message"]["content"]
        self.assertEqual(len(content), 1)
        self.assertEqual(content[0]["type"], "image_url")
        url = content[0]["image_url"]["url"]
        self.assertTrue(url.startswith("data:image/png;base64,"))
        png = base64.b64decode(url.split(",", 1)[1])
        w, h, rows = read_png_rgba(png)
        self.assertEqual((w, h), (128, 64))
        self.assertEqual(resp["ming_bridge"]["size"], [128, 64])
        self.assertEqual(resp["ming_bridge"]["seed"], 42)
        self.assertTrue(resp["ming_bridge"]["fake"])

    def test_top_level_fields_accepted_and_extra_body_wins(self):
        body = {"model": DESIGN_ID, "messages": [{"role": "user", "content": "x"}], "modalities": ["image"],
                "width": 64, "height": 32, "seed": 7,
                "extra_body": {"width": 96, "height": 96, "seed": 9}}
        resp = jbody(call(self.design.base, "POST", "/v1/chat/completions", body)[2])
        self.assertEqual(resp["ming_bridge"]["size"], [96, 96])
        self.assertEqual(resp["ming_bridge"]["seed"], 9)

    def test_images_generations_b64_json(self):
        body = {"model": DESIGN_ID, "prompt": "a blue cone", "size": "64x64", "response_format": "b64_json"}
        s, _, raw = call(self.design.base, "POST", "/v1/images/generations", body)
        self.assertEqual(s, 200)
        d = jbody(raw)["data"][0]
        w, h, _ = read_png_rgba(base64.b64decode(d["b64_json"]))
        self.assertEqual((w, h), (64, 64))

    def test_images_generations_rejects_url_format_and_layer_bridge(self):
        s, _, _ = call(self.design.base, "POST", "/v1/images/generations",
                       {"prompt": "x", "size": "64x64", "response_format": "url"})
        self.assertEqual(s, 400)
        s, _, raw = call(self.layer.base, "POST", "/v1/images/generations", {"prompt": "x"})
        self.assertEqual(s, 404)

    def test_validation_rejects_bad_sizes_and_knobs(self):
        def post(extra, base=self.design.base):
            return call(base, "POST", "/v1/chat/completions",
                        {"messages": [{"role": "user", "content": "x"}], "extra_body": extra})[0]
        self.assertEqual(post({"width": 100, "height": 64}), 400)   # not multiple of 16
        self.assertEqual(post({"width": 4096, "height": 4096}), 400)  # over design max
        self.assertEqual(post({"width": 1024, "height": 128}), 400)   # ratio 8:1
        self.assertEqual(post({"steps": 51}), 400)
        self.assertEqual(post({"seed": -1}), 400)
        self.assertEqual(post({"seed": True}), 400)
        self.assertEqual(post({"guidance_scale": 99}), 400)
        self.assertEqual(post({"negative_prompt": "blurry"}), 400)
        self.assertEqual(post({"n": 2}), 400)

    def test_stream_and_non_image_modalities_rejected(self):
        s, _, _ = call(self.design.base, "POST", "/v1/chat/completions",
                       {"messages": [{"role": "user", "content": "x"}], "stream": True})
        self.assertEqual(s, 400)
        s, _, _ = call(self.design.base, "POST", "/v1/chat/completions",
                       {"messages": [{"role": "user", "content": "x"}], "modalities": ["text"]})
        self.assertEqual(s, 400)

    def test_remote_image_urls_not_fetched(self):
        body = {"messages": [{"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": "http://192.168.1.100/x.png"}},
            {"type": "text", "text": "edit"}]}]}
        s, _, raw = call(self.design.base, "POST", "/v1/chat/completions", body)
        self.assertEqual(s, 400)
        self.assertIn("not fetched", jbody(raw)["error"]["message"])

    def test_model_mismatch_is_404(self):
        s, _, raw = call(self.layer.base, "POST", "/v1/chat/completions",
                         {"model": DESIGN_ID, "messages": [{"role": "user", "content": "x"}]})
        self.assertEqual(s, 404)
        self.assertEqual(jbody(raw)["error"]["code"], "model_not_found")

    # ---- layer decomposition
    def _layer_request(self, n=4, prompt=None, img=None, extra=None):
        return layer_request(n=n, prompt=prompt, img=img, extra=extra)

    def test_decompose_returns_composite_then_layers_in_model_order(self):
        s, _, raw = call(self.layer.base, "POST", "/v1/chat/completions", self._layer_request(n=4))
        self.assertEqual(s, 200, raw[:300])
        resp = jbody(raw)
        content = resp["choices"][0]["message"]["content"]
        self.assertEqual(len(content), 5, "composite + 4 layers")
        meta = resp["ming_bridge"]
        self.assertEqual(meta["layer_order"], "front-to-back")
        self.assertEqual(meta["composite_index"], 0)
        self.assertEqual(meta["layer_count"], 4)
        imgs = [read_png_rgba(base64.b64decode(c["image_url"]["url"].split(",", 1)[1])) for c in content]
        # layer sizes follow the input aspect ratio (300x200 -> 512 bucket)
        self.assertEqual(imgs[0][:2], (512, 341))
        self.assertTrue(all(i[:2] == (512, 341) for i in imgs))
        # last model layer is the background: fully opaque everywhere
        bg_alpha = [row[3::4] for row in imgs[-1][2]]
        self.assertTrue(all(all(a == 255 for a in r) for r in bg_alpha))
        # front-most layer (index 1) is transparent somewhere (it is a shape, not a full plate)
        front_alpha = [a for row in imgs[1][2] for a in row[3::4]]
        self.assertIn(0, front_alpha)
        self.assertIn(255, front_alpha)

    def test_decompose_requires_image(self):
        body = {"messages": [{"role": "user", "content": "Decompose this image into 3 layers."}]}
        s, _, _ = call(self.layer.base, "POST", "/v1/chat/completions", body)
        self.assertEqual(s, 400)

    def test_decompose_layer_count_mismatch_rejected(self):
        req = self._layer_request(n=4, extra={"num_layers": 6})
        s, _, _ = call(self.layer.base, "POST", "/v1/chat/completions", req)
        self.assertEqual(s, 400)

    def test_decompose_layer_limit(self):
        s, _, _ = call(self.layer.base, "POST", "/v1/chat/completions", self._layer_request(n=11))
        self.assertEqual(s, 400)

    def test_decompose_default_prompt_when_none_given(self):
        req = self._layer_request(n=3, prompt="")
        s, _, raw = call(self.layer.base, "POST", "/v1/chat/completions", req)
        self.assertEqual(s, 200)
        self.assertEqual(jbody(raw)["ming_bridge"]["prompt"], "Decompose this image into 3 layers.")

    def test_input_image_dimension_limit(self):
        big = png_bytes(1, 1)  # valid PNG
        # forge an IHDR claiming 5000 x 10 (header only is enough for the sniffer)
        hdr = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 5000, 10) + b"\x08\x06\x00\x00\x00" + b"\x00\x00\x00\x00"
        self.assertNotEqual(len(big), 0)
        s, _, raw = call(self.layer.base, "POST", "/v1/chat/completions", self._layer_request(img=hdr))
        self.assertEqual(s, 400)
        self.assertIn("4096", jbody(raw)["error"]["message"])

    def test_oversize_body_rejected_with_413(self):
        import http.client
        proc = BridgeProc("--max-mb", "1", model="design")
        try:
            # Send only the headers claiming 2 MB: the bridge must answer 413 before reading the body.
            conn = http.client.HTTPConnection("127.0.0.1", proc.port, timeout=10)
            conn.putrequest("POST", "/v1/chat/completions")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", str(2 * 1024 * 1024))
            conn.endheaders()
            r = conn.getresponse()
            self.assertEqual(r.status, 413)
            self.assertIn("payload_too_large", r.read().decode())
            conn.close()
        finally:
            proc.stop()

    def test_missing_content_length_rejected(self):
        import http.client
        conn = http.client.HTTPConnection("127.0.0.1", self.design.port, timeout=10)
        conn.putrequest("POST", "/v1/chat/completions")
        conn.putheader("Content-Type", "application/json")
        conn.endheaders()
        r = conn.getresponse()
        self.assertEqual(r.status, 411)
        conn.close()

    # ---- CORS
    def test_preflight_allowed_origin(self):
        s, hdrs, _ = call(self.design.base, "OPTIONS", "/v1/chat/completions",
                          headers={"Origin": "http://localhost:5173",
                                   "Access-Control-Request-Method": "POST",
                                   "Access-Control-Request-Headers": "content-type,authorization"})
        self.assertEqual(s, 204)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), "http://localhost:5173")
        self.assertIn("POST", hdrs.get("Access-Control-Allow-Methods", ""))
        self.assertIn("Authorization", hdrs.get("Access-Control-Allow-Headers", ""))
        self.assertEqual(hdrs.get("Vary"), "Origin")
        self.assertNotEqual(hdrs.get("Access-Control-Allow-Origin"), "*")

    def test_preflight_private_network_header_for_allowed_origin_only(self):
        s, hdrs, _ = call(self.design.base, "OPTIONS", "/v1/chat/completions",
                          headers={"Origin": "http://127.0.0.1:5173", "Access-Control-Request-Method": "POST",
                                   "Access-Control-Request-Private-Network": "true"})
        self.assertEqual(s, 204)
        self.assertEqual(hdrs.get("Access-Control-Allow-Private-Network"), "true")
        s, hdrs, _ = call(self.design.base, "OPTIONS", "/v1/chat/completions",
                          headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST",
                                   "Access-Control-Request-Private-Network": "true"})
        self.assertEqual(s, 403)
        self.assertNotIn("Access-Control-Allow-Private-Network", hdrs)

    def test_preflight_github_pages_origin_allowed(self):
        s, hdrs, _ = call(self.design.base, "OPTIONS", "/v1/health",
                          headers={"Origin": "https://vcruz305.github.io", "Access-Control-Request-Method": "GET"})
        self.assertEqual(s, 204)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), "https://vcruz305.github.io")

    def test_disallowed_origin_rejected_and_no_acao(self):
        s, hdrs, raw = call(self.design.base, "OPTIONS", "/v1/chat/completions",
                            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
        self.assertEqual(s, 403)
        self.assertIsNone(hdrs.get("Access-Control-Allow-Origin"))
        s, hdrs, _ = call(self.design.base, "GET", "/v1/health", headers={"Origin": "https://evil.example"})
        self.assertEqual(s, 403)
        self.assertIsNone(hdrs.get("Access-Control-Allow-Origin"))

    def test_allowed_origin_get_gets_acao(self):
        s, hdrs, _ = call(self.design.base, "GET", "/v1/health", headers={"Origin": "http://127.0.0.1:5173"})
        self.assertEqual(s, 200)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), "http://127.0.0.1:5173")

    def test_origin_with_path_or_wildcard_refused_at_startup(self):
        for bad in ("*", "https://example.com/path", "ftp://x.y"):
            r = subprocess.run([sys.executable, str(BRIDGE), "--model", "design", "--fake", "--port", str(free_port()),
                                "--allow-origin", bad], capture_output=True, text=True, timeout=20)
            self.assertEqual(r.returncode, 2, bad)

    def test_host_header_guard_on_loopback(self):
        s, _, _ = call(self.design.base, "GET", "/v1/health", headers={"Host": "evil.example"})
        self.assertEqual(s, 403)

    # ---- exact origin matching (scheme + host + port)
    def test_loopback_origin_with_other_port_rejected(self):
        other = self.design.port + 1
        for origin in (f"http://127.0.0.1:{other}", f"http://localhost:{other}", f"http://[::1]:{other}"):
            for method, path in (("GET", "/v1/health"), ("OPTIONS", "/v1/chat/completions")):
                hdrs = {"Origin": origin}
                if method == "OPTIONS":
                    hdrs["Access-Control-Request-Method"] = "POST"
                s, h, _ = call(self.design.base, method, path, headers=hdrs)
                self.assertEqual(s, 403, (origin, method))
                self.assertIsNone(h.get("Access-Control-Allow-Origin"), origin)

    def test_loopback_origin_with_wrong_scheme_rejected(self):
        s, h, _ = call(self.design.base, "GET", "/v1/health", headers={"Origin": f"https://127.0.0.1:{self.design.port}"})
        self.assertEqual(s, 403)
        self.assertIsNone(h.get("Access-Control-Allow-Origin"))

    def test_origin_null_rejected_even_with_valid_key(self):
        s, h, _ = call(self.authed.base, "GET", "/v1/health",
                       headers={"Origin": "null", "Authorization": f"Bearer {KEY}"})
        self.assertEqual(s, 403)
        self.assertIsNone(h.get("Access-Control-Allow-Origin"))
        s, _, _ = call(self.design.base, "OPTIONS", "/v1/health",
                       headers={"Origin": "null", "Access-Control-Request-Method": "GET"})
        self.assertEqual(s, 403)

    def test_allowlisted_origin_must_match_port_exactly(self):
        port = free_port()
        proc = BridgeProc("--allow-origin", "http://127.0.0.1:7777", model="design", port=port)
        try:
            s, h, _ = call(proc.base, "GET", "/v1/health", headers={"Origin": "http://127.0.0.1:7777"})
            self.assertEqual(s, 200)
            self.assertEqual(h.get("Access-Control-Allow-Origin"), "http://127.0.0.1:7777")
            s, h, _ = call(proc.base, "GET", "/v1/health", headers={"Origin": "http://127.0.0.1:7778"})
            self.assertEqual(s, 403)
            self.assertIsNone(h.get("Access-Control-Allow-Origin"))
        finally:
            proc.stop()

    def test_no_origin_header_needs_auth_only_when_key_configured(self):
        # curl / server-side callers send no Origin: allowed without a key, otherwise bearer auth decides.
        self.assertEqual(call(self.design.base, "GET", "/v1/health")[0], 200)
        self.assertEqual(call(self.authed.base, "GET", "/v1/health")[0], 401)
        self.assertEqual(call(self.authed.base, "GET", "/v1/health",
                              headers={"Authorization": f"Bearer {KEY}"})[0], 200)

    # ---- auth
    def test_auth_required_when_key_configured(self):
        base = self.authed.base
        self.assertEqual(call(base, "GET", "/v1/health")[0], 401)
        self.assertEqual(call(base, "GET", "/v1/models")[0], 401)
        self.assertEqual(call(base, "POST", "/v1/chat/completions", {"messages": []})[0], 401)

    def test_auth_invalid_key_rejected_and_not_echoed(self):
        base = self.authed.base
        s, hdrs, raw = call(base, "GET", "/v1/health", headers={"Authorization": "Bearer wrong-key-000000000000"})
        self.assertEqual(s, 401)
        self.assertNotIn(b"wrong-key", raw)
        self.assertIn("Bearer", hdrs.get("WWW-Authenticate", ""))

    def test_auth_valid_key_accepted(self):
        s, _, raw = call(self.authed.base, "GET", "/v1/health", headers={"Authorization": f"Bearer {KEY}"})
        self.assertEqual(s, 200)
        self.assertNotIn(KEY.encode(), raw)

    def test_key_not_in_query_string_is_not_accepted(self):
        s, _, _ = call(self.authed.base, "GET", f"/v1/health?api_key={KEY}")
        self.assertEqual(s, 401)

    def test_options_preflight_does_not_need_auth(self):
        s, _, _ = call(self.authed.base, "OPTIONS", "/v1/health",
                       headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
        self.assertEqual(s, 204)

    # ---- static
    def test_static_serves_index_and_blocks_traversal(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "index.html").write_text("<!doctype html><title>mls</title>")
            Path(d, "assets").mkdir()
            Path(d, "assets", "a.js").write_text("console.log(1)")
            proc = BridgeProc("--static", d, model="design")
            try:
                s, hdrs, raw = call(proc.base, "GET", "/")
                self.assertEqual(s, 200)
                self.assertIn(b"<title>mls</title>", raw)
                self.assertIn("text/html", hdrs.get("Content-Type", ""))
                self.assertEqual(call(proc.base, "GET", "/assets/a.js")[0], 200)
                self.assertEqual(call(proc.base, "GET", "/..%2f..%2fetc%2fpasswd")[0], 404)
                self.assertEqual(call(proc.base, "GET", "/%2e%2e/%2e%2e/etc/passwd")[0], 404)
                self.assertEqual(call(proc.base, "GET", "/missing.js")[0], 404)
                # same-origin page calls the API without CORS
                s, _, raw = call(proc.base, "GET", "/v1/health", headers={"Origin": proc.base})
                self.assertEqual(s, 200)
            finally:
                proc.stop()


class BusyTests(unittest.TestCase):
    def test_queue_limit_returns_503_with_retry_after(self):
        proc = BridgeProc(model="layer")
        try:
            body = layer_request(n=5)
            with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
                futs = [ex.submit(call, proc.base, "POST", "/v1/chat/completions", body, None, None, 60) for _ in range(5)]
                results = [f.result() for f in futs]
            statuses = sorted(r[0] for r in results)
            self.assertIn(503, statuses, statuses)
            self.assertEqual(statuses.count(200), 3, statuses)  # 1 running + MAX_QUEUE(2) waiting
            busy = [r for r in results if r[0] == 503][0]
            self.assertEqual(busy[1].get("Retry-After"), str(mb.RETRY_AFTER_S))
        finally:
            proc.stop()


class SecurityStartupTests(unittest.TestCase):
    def _run(self, *args):
        return subprocess.run([sys.executable, str(BRIDGE), "--model", "design", "--fake", *args],
                              capture_output=True, text=True, timeout=20)

    def test_host_0000_refused_without_allow_lan(self):
        r = self._run("--host", "0.0.0.0", "--port", str(free_port()))
        self.assertEqual(r.returncode, 2)
        self.assertIn("--allow-lan", r.stderr)

    def test_private_ip_refused_without_allow_lan(self):
        r = self._run("--host", "192.168.1.100", "--port", str(free_port()))
        self.assertEqual(r.returncode, 2)

    def test_key_file_too_short_refused(self):
        with tempfile.NamedTemporaryFile("w", delete=False) as fh:
            fh.write("short\n")
        try:
            r = self._run("--port", str(free_port()), "--api-key-file", fh.name)
            self.assertEqual(r.returncode, 2)
            self.assertNotIn("short", r.stderr.replace("at least", ""))
        finally:
            os.unlink(fh.name)


class UnitHelpers(unittest.TestCase):
    def test_image_size_png_and_jpeg(self):
        self.assertEqual(mb.image_size(png_bytes(7, 9))[:2], (7, 9))
        # minimal JPEG SOF0 header: SOI, APP0-less, SOF0 with h=11 w=13
        jpeg = b"\xff\xd8" + b"\xff\xc0" + struct.pack(">H", 17) + b"\x08" + struct.pack(">HH", 11, 13) + b"\x03" + b"\x00" * 9
        self.assertEqual(mb.image_size(jpeg), (13, 11, "jpeg"))
        self.assertIsNone(mb.image_size(b"not an image at all"))

    def test_layer_count_parsing_matches_infer_rule(self):
        self.assertEqual(mb.parse_layer_count("Decompose this image into 6 layers with"), 6)
        self.assertEqual(mb.parse_layer_count("Number of layers: 8\n"), 8)
        self.assertIsNone(mb.parse_layer_count("describe it"))

    def test_layer_bucket_snapping_matches_infer(self):
        self.assertEqual(mb.snap_layer_bucket(512), 512)
        self.assertEqual(mb.snap_layer_bucket(700), 512)
        self.assertEqual(mb.snap_layer_bucket(900), 1024)
        self.assertEqual(mb.snap_layer_bucket(2048), 1024)


class HandlerCorsRegressionTests(unittest.TestCase):
    """_send reads self._cors on every response path; it must exist even when no _gate ran."""

    def test_handler_instance_without_setup_has_cors_and_can_send(self):
        import io
        h = mb.Handler.__new__(mb.Handler)  # bypasses __init__/setup: the worst case
        h.request_version = "HTTP/1.0"
        h.command = "GET"
        h.path = "/v1/health"
        h.wfile = io.BytesIO()
        h.client_address = ("127.0.0.1", 0)
        self.assertEqual(h._cors, {})
        h._send(404, b"{}", "application/json")  # AttributeError before the fix
        self.assertTrue(h.wfile.getvalue().startswith(b"HTTP/1.0 404"))
        self.assertIn(b"Content-Length: 2", h.wfile.getvalue())

    def test_error_paths_before_gate_answer_cleanly_over_socket(self):
        # Unknown route, bad method and missing Content-Length all answer through _send.
        proc = BridgeProc(model="design")
        try:
            self.assertEqual(call(proc.base, "GET", "/v1/nope")[0], 404)
            self.assertEqual(call(proc.base, "POST", "/v1/health", body={})[0], 405)
            import http.client
            conn = http.client.HTTPConnection("127.0.0.1", proc.port, timeout=10)
            conn.putrequest("POST", "/v1/chat/completions")
            conn.endheaders()
            self.assertEqual(conn.getresponse().status, 411)
            conn.close()
        finally:
            proc.stop()


class DisconnectRegressionTests(unittest.TestCase):
    """A client that closes the socket before the bridge finishes its job must not crash the server."""

    def test_client_disconnect_during_post_does_not_affect_next_get(self):
        proc = BridgeProc(model="design")
        try:
            # Open a raw socket, send a POST that would trigger a job, close immediately.
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.connect(("127.0.0.1", proc.port))
            req = b"POST /v1/images/generations HTTP/1.0\r\nHost: 127.0.0.1\r\nContent-Length: 2\r\n\r\n{}"
            s.sendall(req)
            s.close()
            # Server must still answer a GET /v1/health after the abrupt close.
            time.sleep(0.05)  # brief settle
            status, _, _ = call(proc.base, "GET", "/v1/health", timeout=5)
            self.assertEqual(status, 200)
        finally:
            proc.stop()


if __name__ == "__main__":
    unittest.main(verbosity=2)
