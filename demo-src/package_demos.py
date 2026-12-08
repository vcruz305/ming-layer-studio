#!/usr/bin/env python3
"""A8: package the three Spark-generated demos into public/demos/ (lossless PNG layers).

Inputs (staged by the caller from the Spark, read-only):
  RAW/<rid>/run.json, frame_00_composite.png, layer_NN.png   (serve_layer.py output)
  DESIGN/<design>.png                                       (serve_t2i.py output)
  DESIGN/<design>.job.json, RAW/<rid>.run.json              (copies, also archived to demo-src)
Writes: public/demos/<id>/{source.png,composite.png,thumbnail.jpg,layers/NN-slug.png,manifest.json}
        public/demos/index.json
        demo-src/<id>/{prompt.txt,layer_prompt.txt,generation.job.json,decomposition.run.json}
Model output order is FRONT-to-BACK (layer_01 = prompt Layer 1 = frontmost); layers are written BACK-to-FRONT.
"""
import os
import json
import math
import re
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SCR = Path(os.environ.get('MLS_DEMO_WORK', 'demo-work'))  # raw outputs copied from the GPU box
RAW = SCR / 'raw'
DESIGN = SCR / 'design'
PRIVATE_NAMES = [n for n in os.environ.get('MLS_PRIVATE_NAMES', '').split(',') if n]  # e.g. user,host to redact
REPO = Path(__file__).resolve().parent.parent
OUT = REPO / 'public' / 'demos'
SRC = REPO / 'demo-src'
SHEETS = SCR / 'sheets'
GEN_MODEL = 'inclusionAI/Ming-Image-0.2-Design'
DEC_MODEL = 'inclusionAI/Ming-Image-0.2-Design-Layer'
RUNTIME = 'Ming-Image infer.py (bf16, eager attention) via resident serve_layer.py on NVIDIA DGX Spark (GB10)'

# Order = index.json order. western-set is the default showcase (first).
# The 'character' demo was removed from the bundle (rejected as stylized); its source record stays in demo-src/character.
DEMOS = [
    dict(id='western-set', design='d1_western_c42', rid='layer_d1_western_set', mode='semantic',
         bundle_composite=False,  # 6 MB budget; composite.png stays in demo-src/western-set/
         title='Painted set (photoreal)',
         description='Original photoreal staged scene: a hand-painted pink and blue sunset backdrop, rolling hills, '
                     'a mossy meadow with wildflowers, a sandstone boulder with a separate leather hat, a saddle on a rock '
                     'and a person in an embroidered suede coat, decomposed into 7 semantic layers.'),
    dict(id='product-ad', design='mls_product_ad', rid='layer_mls_product_ad', mode='semantic',
         title='Product ad: wireless headphones',
         description='Original generated product advertisement (matte-teal headphones, headline and subline text, '
                     'accent shapes, contact shadow) decomposed into 6 semantic layers.'),
    dict(id='retro-scene', design='mls_retro_scene', rid='layer_mls_retro_scene', mode='semantic',
         title='Retro pixel-art side-scroller',
         description='Original 16-bit pixel-art side-scroller scene decomposed into 6 semantic layers: background, '
                     'far mountains, midground ruins, terrain, foreground grass and actors.'),
]


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def parse_layer_names(prompt_text):
    names = {}
    for m in re.finditer(r'^Layer (\d+): ([^\n]+)$', prompt_text, re.M):
        idx = int(m.group(1))
        desc = m.group(2).strip()
        names[idx] = desc.split('.')[0].strip()
    return names


def psnr(a, b):
    from PIL import ImageChops, ImageStat
    diff = ImageChops.difference(a.convert('RGB'), b.convert('RGB'))
    st = ImageStat.Stat(diff)
    n = diff.size[0] * diff.size[1] * 3
    mse = sum(st.sum2) / n
    return float('inf') if mse == 0 else 10 * math.log10(255.0 ** 2 / mse)


def package(d):
    sid = d['id']
    raw = RAW / d['rid']
    run = json.loads((raw / 'run.json').read_text())
    job = json.loads((DESIGN / f"{d['design']}.job.json").read_text())
    prompt_text = (SRC / sid / 'layer_prompt.txt').read_text()
    names = parse_layer_names(prompt_text)
    n = len(names)
    # output_count includes the leading composite frame_00 (not a layer)
    assert run['output_count'] == n + 1, f"{sid}: prompt has {n} layers, run returned {run['output_count']} outputs"
    layer_files = [raw / f'layer_{i:02d}.png' for i in range(1, n + 1)]
    for p in layer_files:
        assert p.exists(), p
    comp_src = raw / 'frame_00_composite.png'
    composite = Image.open(comp_src).convert('RGBA')
    W, H = composite.size
    design = Image.open(DESIGN / f"{d['design']}.png")
    gen_w, gen_h = design.size
    dest = OUT / sid
    if dest.exists():
        shutil.rmtree(dest)
    (dest / 'layers').mkdir(parents=True)

    # source: the generated image downscaled to the working size (opaque RGB if alpha is all 255)
    src_img = design.convert('RGBA')
    if src_img.getchannel('A').getextrema() == (255, 255):
        src_img = src_img.convert('RGB')
    source = src_img.resize((W, H), Image.LANCZOS)
    source.save(dest / 'source.png', optimize=True)
    # composite is optional in DemoManifest. Demos with bundle_composite=False keep it in demo-src only,
    # to stay under the 6 MB bundle budget (lossless PNG only; no quantising).
    if d.get('bundle_composite', True):
        composite.save(dest / 'composite.png', optimize=True)
    else:
        composite.save(SRC / sid / 'composite.png', optimize=True)
    th_h = round(H * 640 / W)
    source.convert('RGB').resize((640, th_h), Image.LANCZOS).save(dest / 'thumbnail.jpg', quality=88, optimize=True)

    # layers: model index i (front-to-back) -> written back-to-front
    order = list(range(n, 0, -1))
    layers, stats, report = [], [], []
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for pos, i in enumerate(order, start=1):
        im = Image.open(layer_files[i - 1]).convert('RGBA')
        assert im.size == (W, H), f"{sid} layer {i} size {im.size} != {(W, H)}"
        a = im.getchannel('A')
        bbox = a.getbbox()
        name = names.get(i, f'layer {i}')
        fname = f'{pos:02d}-{slug(name)}.png'
        hist = a.histogram()
        coverage = 1 - hist[0] / (W * H)
        if bbox is None:
            report.append(f'{fname}: EMPTY layer (no alpha)')
            continue
        x0, y0, x1, y1 = bbox
        crop = im.crop(bbox)
        crop.save(dest / 'layers' / fname, optimize=True)
        layers.append({'name': name, 'file': f'layers/{fname}', 'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0})
        canvas.alpha_composite(im)
        stats.append({'file': fname, 'model_index': i, 'bbox': [x0, y0, x1, y1], 'coverage': round(coverage, 4),
                      'bytes': (dest / 'layers' / fname).stat().st_size})
    recomp_psnr = psnr(canvas.convert('RGB'), composite.convert('RGB'))
    # alpha-composite of all layers vs the model's own composite (recomposition fidelity, not a quality claim)
    manifest = {
        'id': sid, 'title': d['title'], 'description': d['description'], 'width': W, 'height': H,
        **({'composite': 'composite.png'} if d.get('bundle_composite', True) else {}),
        'source': 'source.png', 'thumbnail': 'thumbnail.jpg',
        'layers': layers,
        'generation': {'model': GEN_MODEL, 'prompt': job['prompt'], 'width': gen_w, 'height': gen_h,
                       'seed': job['seed'], 'steps': job['steps'], 'cfg': job['cfg'],
                       'ms': round(float(job['generate_s']) * 1000), 'precomputed': True},
        'decomposition': {'model': DEC_MODEL, 'runtime': RUNTIME, 'mode': d['mode'],
                          'prompt': prompt_text, 'workingSize': [W, H],
                          'ms': round(float(run['generate_s']) * 1000), 'seed': run['seed'],
                          'steps': run['steps'], 'cfg': run['cfg'], 'bucket': run['resolution_bucket'],
                          'precomputed': True},
    }
    (dest / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    # demo-src provenance (paths made relative / host-free)
    s = SRC / sid
    s.mkdir(parents=True, exist_ok=True)
    (s / 'generation.job.json').write_text(scrub(json.dumps(job, indent=1)) + '\n')
    (s / 'decomposition.run.json').write_text(scrub(json.dumps(run, indent=1)) + '\n')
    total = sum(p.stat().st_size for p in dest.rglob('*') if p.is_file())
    return dict(id=sid, size=[W, H], n=n, layers=[l['name'] for l in layers], stats=stats, report=report,
                recomposite_psnr_vs_model_composite=round(recomp_psnr, 2), bytes=total,
                gen_ms=manifest['generation']['ms'], dec_ms=manifest['decomposition']['ms'],
                min_mem=run.get('host_memory', {}).get('min_mem_available_gib'),
                cuda_peak=run.get('cuda_memory', {}).get('max_allocated_gib'))


def scrub(text):
    text = re.sub(r'/home/[^/\s"\']+/?', '~/', text)  # strip home directories / usernames
    for k in PRIVATE_NAMES:
        text = text.replace(k, '<redacted>')
    return text


def contact_sheet(sid, out_path):
    """Each layer on a checkerboard, labelled, for vision inspection."""
    d = OUT / sid
    man = json.loads((d / 'manifest.json').read_text())
    W, H = man['width'], man['height']
    cell_w = 360
    scale = cell_w / W
    cell_h = int(H * scale)
    cols = 3
    rows = math.ceil((len(man['layers']) + 1) / cols)
    pad, label_h = 10, 22
    sheet = Image.new('RGB', (cols * (cell_w + pad) + pad, rows * (cell_h + label_h + pad) + pad), (255, 255, 255))
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 14)
    except OSError:
        font = ImageFont.load_default()
    items = [('SOURCE (back-to-front index 0 = back)', None)] + [(f"{k:02d} {l['name']}", l) for k, l in enumerate(man['layers'], 1)]
    for idx, (label, lay) in enumerate(items):
        r, c = divmod(idx, cols)
        x0 = pad + c * (cell_w + pad)
        y0 = pad + r * (cell_h + label_h + pad)
        bg = Image.new('RGB', (cell_w, cell_h))
        bd = ImageDraw.Draw(bg)
        for yy in range(0, cell_h, 12):
            for xx in range(0, cell_w, 12):
                col = (150, 150, 150) if ((xx // 12) + (yy // 12)) % 2 == 0 else (215, 215, 215)
                bd.rectangle([xx, yy, xx + 11, yy + 11], fill=col)
        if lay is None:
            img = Image.open(d / 'source.png').convert('RGBA')
            img = img.resize((cell_w, cell_h), Image.LANCZOS)
            bg.paste(img, (0, 0), img)
        else:
            img = Image.open(d / lay['file']).convert('RGBA')
            w = max(1, round(lay['w'] * scale)); h = max(1, round(lay['h'] * scale))
            img = img.resize((w, h), Image.LANCZOS)
            bg.paste(img, (round(lay['x'] * scale), round(lay['y'] * scale)), img)
        sheet.paste(bg, (x0, y0 + label_h))
        ImageDraw.Draw(sheet).text((x0, y0 + 3), label, fill=(0, 0, 0), font=font)
    SHEETS.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)
    return out_path


def main():
    which = sys.argv[1:] or [d['id'] for d in DEMOS]
    results = []
    for d in DEMOS:
        if d['id'] in which:
            results.append(package(d))
            print(json.dumps(results[-1], indent=1))
            print('sheet', contact_sheet(d['id'], SHEETS / f"{d['id']}-sheet.png"))
    index = {'demos': [json.loads((OUT / d['id'] / 'manifest.json').read_text()) for d in DEMOS
                       if (OUT / d['id'] / 'manifest.json').exists()]}
    (OUT / 'index.json').write_text(json.dumps(index, indent=2, ensure_ascii=False) + '\n')
    print('index demos:', [m['id'] for m in index['demos']])


if __name__ == '__main__':
    main()
