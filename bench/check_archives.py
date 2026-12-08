#!/usr/bin/env python3
"""Independent (non-browser) checks for the B4 export examples: SVG well-formedness and Inkscape layer structure,
full-vector purity, ZIP and ORA container rules, ORA stack order, and a leak scan. Writes bench/results/archives.json.

Usage: python3 bench/check_archives.py <repo-root>
"""
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()
EX = os.path.join(ROOT, "bench", "examples")
SCRATCH = "/root/.hermes/cache/scratch/b4"  # the two over-budget ZIPs live outside the repo (see report)
RAW = json.load(open(os.path.join(ROOT, "bench", "results", "export.raw.json")))
NAMES = {d["id"]: d["layerNames"] for d in RAW["demos"]}

INK = "http://www.inkscape.org/namespaces/inkscape"
SVGNS = "http://www.w3.org/2000/svg"
ALLOWED = [SVGNS, "http://www.w3.org/1999/xlink", INK]
URL_RE = re.compile(r"https?://", re.I)
PRIV_RE = re.compile(r"(?<!\d\.)(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3})(?!\.?\d)")


def leak_scan(text):
    for a in ALLOWED:
        text = re.sub(re.escape(a) + r"(?![\w.~/%-])", "", text)
    problems = []
    if URL_RE.search(text):
        problems.append("URL")
    if re.search(r"localhost", text, re.I):
        problems.append("localhost")
    if PRIV_RE.search(text):
        problems.append("private IPv4")
    if re.search(r"apikey|api[_-]key|authorization|bearer\s", text, re.I):
        problems.append("credential-like")
    return problems


def check_svg(text, mode, label):
    out = {"label": label, "mode": mode, "problems": []}
    try:
        root = ET.fromstring(text.encode("utf-8"))
    except ET.ParseError as e:
        out["problems"].append(f"not well-formed: {e}")
        return out
    # namespace declarations on the root
    decl = dict(re.findall(r'xmlns:(\w+)="([^"]+)"', text[: text.find(">", text.find("<svg")) + 1]))
    out["rootNamespaces"] = decl
    # Only the export-*.svg documents are Inkscape layer documents; vectors/*.svg are standalone layer files.
    if label.split("/")[-1].startswith("export-") and decl.get("inkscape") != INK:
        out["problems"].append("xmlns:inkscape not declared with the Inkscape URI")
    if root.tag != f"{{{SVGNS}}}svg":
        out["problems"].append("root is not svg in the SVG namespace")
    layers = [c for c in root if c.tag == f"{{{SVGNS}}}g"]
    ids = [c.get("id") for c in layers]
    out["layerGroups"] = len(layers)
    out["layerGroupsMissingInkscapeLayerAttrs"] = sum(
        1 for g in layers if g.get(f"{{{INK}}}groupmode") != "layer" or not g.get(f"{{{INK}}}label")
    ) if label.split("/")[-1].startswith("export-") else 0
    out["layerLabels"] = [g.get(f"{{{INK}}}label") for g in layers]
    out["duplicateIds"] = len(ids) - len(set(ids))
    if out["layerGroupsMissingInkscapeLayerAttrs"]:
        out["problems"].append("layer group without inkscape:groupmode=layer and inkscape:label")
    if out["duplicateIds"]:
        out["problems"].append("duplicate layer ids")
    tags = {str(e.tag).split("}")[-1] for e in root.iter()}
    out["elements"] = sorted(tags)
    allowed_tags = {"svg", "g", "path", "polygon", "polyline", "rect", "circle", "ellipse", "line", "text", "tspan",
                    "defs", "clipPath", "mask", "linearGradient", "radialGradient", "stop", "title", "desc", "image"}
    bad = tags - allowed_tags
    if bad:
        out["problems"].append("disallowed elements: " + ",".join(sorted(bad)))
    out["imageElements"] = len(re.findall(r"<image\b", text))
    out["dataUris"] = len(re.findall(r"data:", text))
    out["dataUriNotPng"] = len([u for u in re.findall(r"data:[^\"'\s)]*", text) if not u.startswith("data:image/png;base64,")])
    if mode == "vector" and (out["imageElements"] or out["dataUris"]):
        out["problems"].append("full-vector export contains <image> or data:")
    if out["dataUriNotPng"]:
        out["problems"].append("non-PNG data URI")
    if re.search(r"<script|<foreignObject|on[a-z]+=|javascript:|@import", text, re.I):
        out["problems"].append("script/foreignObject/on*/javascript")
    out["leaks"] = leak_scan(text)
    out["problems"] += out["leaks"]
    return out


def check_zip(path, demo):
    out = {"file": path, "bytes": os.path.getsize(path), "problems": []}
    z = zipfile.ZipFile(path)
    names = z.namelist()
    out["entries"] = len(names)
    out["svgEntries"] = sorted(n for n in names if n.endswith(".svg"))
    out["hasManifest"] = "manifest.json" in names
    out["hasFlattened"] = "flattened.png" in names
    if not out["hasManifest"]:
        out["problems"].append("manifest.json missing")
    else:
        manifest = json.loads(z.read("manifest.json"))
        out["manifestKeys"] = sorted(manifest.keys())
        blob = z.read("manifest.json").decode("utf-8")
        for bad in ["apiKey", "baseUrl", "endpoint", "localhost"]:
            if bad.lower() in blob.lower():
                out["problems"].append(f"manifest mentions {bad}")
    for n in names:
        if n.endswith(".svg"):
            sub = check_svg(z.read(n).decode("utf-8"), n.split("export-")[-1].split(".")[0] if n.startswith("export-") else "layer", n)
            out.setdefault("svgChecks", []).append({k: sub[k] for k in ("label", "problems", "layerGroups", "layerGroupsMissingInkscapeLayerAttrs", "imageElements", "dataUris")})
            out["problems"] += [f"{n}: {p}" for p in sub["problems"]]
        else:
            leaks = leak_scan(z.read(n).decode("latin-1")) if not n.endswith(".png") else []
            if leaks:
                out["problems"].append(f"{n}: leak scan {leaks}")
    return out


def check_ora(path, demo):
    out = {"file": path, "bytes": os.path.getsize(path), "problems": []}
    z = zipfile.ZipFile(path)
    infos = z.infolist()
    out["firstEntry"] = infos[0].filename
    out["firstEntryStored"] = infos[0].compress_type == zipfile.ZIP_STORED
    out["mimetype"] = z.read("mimetype").decode()
    if infos[0].filename != "mimetype":
        out["problems"].append("mimetype is not the first entry")
    if not out["firstEntryStored"]:
        out["problems"].append("mimetype is compressed")
    if out["mimetype"] != "image/openraster":
        out["problems"].append("mimetype content wrong")
    stack = ET.fromstring(z.read("stack.xml"))
    layers = stack.findall(".//layer")
    out["stackLayersTopFirst"] = [l.get("name") for l in layers]
    doc_names = NAMES.get(demo, [])
    if [l.get("name") for l in layers] != list(reversed(doc_names)):
        out["problems"].append("stack.xml order is not the reverse of the document (back-to-front) order")
    out["stackSrcExist"] = all(l.get("src") in z.namelist() for l in layers)
    if not out["stackSrcExist"]:
        out["problems"].append("a stack layer src is missing from the archive")
    out["w"], out["h"] = stack.get("w"), stack.get("h")
    out["layerVisibility"] = sorted({l.get("visibility") for l in layers})
    out["hasMergedimage"] = "mergedimage.png" in z.namelist()
    out["hasThumbnail"] = "Thumbnails/thumbnail.png" in z.namelist()
    for need in ("mergedimage.png", "Thumbnails/thumbnail.png"):
        if need not in z.namelist():
            out["problems"].append(need + " missing")
    out["entries"] = len(infos)
    return out


report = {"svg": [], "zip": [], "ora": []}
for demo in sorted(os.listdir(EX)):
    d = os.path.join(EX, demo)
    for f in sorted(os.listdir(d)):
        p = os.path.join(d, f)
        if f.endswith(".svg"):
            mode = f[len("export-"):-4]
            with open(p, encoding="utf-8") as fh:
                c = check_svg(fh.read(), mode, f"{demo}/{f}")
            c["bytes"] = os.path.getsize(p)
            report["svg"].append(c)
        elif f.endswith(".zip"):
            report["zip"].append(check_zip(p, demo))
        elif f.endswith(".ora"):
            report["ora"].append(check_ora(p, demo))
# ZIPs kept out of the deliverable (size budget): still checked.
for f in sorted(os.listdir(SCRATCH + "/skipped")):
    if f.endswith(".zip"):
        demo = f[:-4]
        c = check_zip(os.path.join(SCRATCH, "skipped", f), demo)
        c["shipped"] = False
        report["zip"].append(c)
for c in report["zip"]:
    c.setdefault("shipped", True)
json.dump(report, open(os.path.join(ROOT, "bench", "results", "archives.json"), "w"), indent=2)
for c in report["svg"]:
    print("SVG", c["label"], "bytes", c["bytes"], "problems", c["problems"], "groups", c["layerGroups"], "missingInk", c["layerGroupsMissingInkscapeLayerAttrs"], "img", c["imageElements"], "data", c["dataUris"])
for c in report["zip"]:
    print("ZIP", os.path.basename(c["file"]), c["bytes"], "entries", c["entries"], "shipped", c["shipped"], "problems", c["problems"])
for c in report["ora"]:
    print("ORA", os.path.basename(c["file"]), c["bytes"], "first", c["firstEntry"], "stored", c["firstEntryStored"], "order-ok", not any("order" in p for p in c["problems"]), "problems", c["problems"])
