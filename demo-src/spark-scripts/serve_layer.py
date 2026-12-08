"""Resident Ming-Image-0.2-Design-Layer server for Relic Zero Phase 2 (load once, serialized jobs).

Run inside the Spark GPU queue:  spark_gpu_unit.py --no-restore -- bash serve_layer.sh
Job file: <queue>/<run_id>.json
  {"run_id": str, "input_image": abs path, "prompt_file": abs path, "resolution": 512|1024,
   "steps": 12, "cfg": 2.0, "seed": int}
Output: <raw_root>/<run_id>/frame_00_composite.png (the leading composite the model returns; the upstream CLI
discards it, kept here for provenance), layer_01.png ... layer_NN.png (identical naming/order to infer.py
_save_outputs: layer_01 = first prompt layer = frontmost), run.json (timings, host + CUDA memory).
Memory accounting (GB10 unified memory, reported separately, never summed):
  host: /proc/meminfo MemAvailable sampled every 0.2 s (system-wide min during the job) + swap growth;
  cuda: torch.cuda.max_memory_allocated / max_memory_reserved for this process during the job (peak counters).
Guard: exits hard if MemAvailable < 4 GiB or swap grows > 512 MiB (the job is then recorded as failed by its absence).
Stop: touch <root>/layer.stop (exits after the current job).
"""
import hashlib
import json
import os
import sys
import threading
import time
import types
from pathlib import Path

MING = Path.home() / 'ming-demo'
ROOT = Path.home() / 'mls-demo'
sys.path.insert(0, str(MING / 'Ming-Image'))
os.chdir(MING / 'Ming-Image')
import infer  # noqa: E402
import torch  # noqa: E402

MODEL = Path.home() / 'models/Ming-Image-0.2-Design-Layer'
QUEUE, RAW, STOP = ROOT / 'logs' / 'queue', ROOT / 'raw', ROOT / 'logs' / 'layer.stop'
QUEUE.mkdir(parents=True, exist_ok=True)


def meminfo():
    d = {}
    for line in open('/proc/meminfo'):
        k, v = line.split(':')
        d[k] = int(v.split()[0])
    return d


m0 = meminfo()
swap0 = m0['SwapTotal'] - m0['SwapFree']
state = {'min_avail': m0['MemAvailable'], 'max_swap': swap0}


def log(*a):
    print(time.strftime('%Y-%m-%d %H:%M:%S'), *a, flush=True)


def watchdog():
    while True:
        m = meminfo()
        sw = m['SwapTotal'] - m['SwapFree']
        state['min_avail'] = min(state['min_avail'], m['MemAvailable'])
        state['max_swap'] = max(state['max_swap'], sw)
        if m['MemAvailable'] < 4 * 2**20 or sw - swap0 > 512 * 1024:
            log(f'WATCHDOG MemAvailable={m["MemAvailable"] // 1024} MiB swap_growth={(sw - swap0) // 1024} MiB -> exit')
            os._exit(86)
        time.sleep(0.2)


threading.Thread(target=watchdog, daemon=True).start()
args = types.SimpleNamespace(processor=None, dtype='bfloat16', attn_implementation='eager',
                             device='cuda:0', device_map='none', num_gpus=1)
profile = infer.load_checkpoint_capabilities(MODEL)
t = time.time()
before = meminfo()['MemAvailable']
model, processor = infer.load_model_and_processor(MODEL, args)
load_s = round(time.time() - t, 1)
after = meminfo()['MemAvailable']
ready = {'load_s': load_s, 'host_mem_available_before_gib': round(before / 2**20, 2),
         'host_mem_available_after_gib': round(after / 2**20, 2),
         'cuda_allocated_after_load_gib': round(torch.cuda.memory_allocated() / 2**30, 2),
         'cuda_reserved_after_load_gib': round(torch.cuda.memory_reserved() / 2**30, 2),
         'vae_input_channels': profile.vae_input_channels, 'ts': time.time()}
(ROOT / 'logs' / 'layer_server_ready.json').write_text(json.dumps(ready, indent=1) + '\n')
log('LOADED', json.dumps(ready))

while not STOP.exists():
    jobs = sorted(QUEUE.glob('*.json'), key=lambda p: p.stat().st_mtime)
    if not jobs:
        time.sleep(1)
        continue
    jp = jobs[0]
    work = jp.with_suffix('.running')
    jp.rename(work)
    job = json.loads(work.read_text())
    rid = job['run_id']
    out = RAW / rid
    prompt = Path(job['prompt_file']).read_text(encoding='utf-8')
    n = infer.parse_num_layers(prompt)
    sampling = profile.resolve_sampling_parameters(steps=job.get('steps'), cfg=job.get('cfg'))
    res = infer.resolve_task_resolution('layer-decompose', job.get('resolution', 1024))
    rec = {'run_id': rid, 'task': 'layer-decompose', 'model': str(MODEL), 'input_image': job['input_image'],
           'input_sha256': hashlib.sha256(Path(job['input_image']).read_bytes()).hexdigest(),
           'prompt_file': job['prompt_file'], 'prompt_sha256': hashlib.sha256(prompt.encode()).hexdigest(),
           'num_layers_parsed': n, 'resolution_bucket': res, 'steps': sampling.steps, 'cfg': sampling.cfg,
           'seed': job.get('seed', 42), 'dtype': 'bfloat16', 'attn_implementation': 'eager',
           'started': time.strftime('%Y-%m-%dT%H:%M:%S%z')}
    m = meminfo()
    state['min_avail'] = m['MemAvailable']
    swap_start = m['SwapTotal'] - m['SwapFree']
    state['max_swap'] = swap_start
    torch.cuda.reset_peak_memory_stats()
    log(f'JOB {rid}: layers={n} bucket={res} steps={sampling.steps} cfg={sampling.cfg} seed={rec["seed"]}')
    t = time.time()
    try:
        images = infer.run_generation(model, processor, profile, task='layer-decompose', prompt=prompt,
                                      input_image=Path(job['input_image']), resolution=res, sampling=sampling,
                                      seed=rec['seed'], num_layers=n, dtype=infer._dtype('bfloat16'))
        rec['generate_s'] = round(time.time() - t, 1)
        out.mkdir(parents=True, exist_ok=True)
        files = []
        for i, img in enumerate(images):
            name = 'frame_00_composite.png' if i == 0 else f'layer_{i:02d}.png'
            img.save(out / name)
            files.append({'file': name, 'size': list(img.size), 'mode': img.mode})
        rec.update(ok=True, outputs=files, output_count=len(images))
    except Exception as e:  # keep the model resident on a bad job
        rec.update(ok=False, error=f'{type(e).__name__}: {e}', generate_s=round(time.time() - t, 1))
        out.mkdir(parents=True, exist_ok=True)
    rec['host_memory'] = {'method': '/proc/meminfo MemAvailable sampled every 0.2 s, system-wide',
                          'min_mem_available_gib': round(state['min_avail'] / 2**20, 2),
                          'mem_total_gib': round(m['MemTotal'] / 2**20, 2),
                          'swap_growth_mib': round((state['max_swap'] - swap_start) / 1024, 1)}
    rec['cuda_memory'] = {'method': 'torch.cuda peak counters for this process during the job',
                          'max_allocated_gib': round(torch.cuda.max_memory_allocated() / 2**30, 2),
                          'max_reserved_gib': round(torch.cuda.max_memory_reserved() / 2**30, 2)}
    rec['finished'] = time.strftime('%Y-%m-%dT%H:%M:%S%z')
    (out / 'run.json').write_text(json.dumps(rec, indent=1) + '\n')
    with open(ROOT / 'metadata' / 'runs.jsonl', 'a') as fh:
        fh.write(json.dumps(rec) + '\n')
    work.rename(jp.with_suffix('.done'))
    torch.cuda.empty_cache()
    log('DONE', json.dumps({k: rec.get(k) for k in ('run_id', 'ok', 'generate_s', 'output_count', 'host_memory', 'cuda_memory', 'error')}))
log('stop file seen; exiting')
