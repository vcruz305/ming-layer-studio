/// <reference types="node" />
// @vitest-environment node
// Integration tests: real HTTP against the stdlib fake bridge (bridge/ming_bridge.py --fake), plus
// local node:http stubs for failure modes. Each bridge is a child process on a free loopback port.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DecomposeResult, Provider } from '../types';
import { buildBBoxPrompt } from './bbox';
import { createProvider, ProviderError } from './index';
import { MODEL_IDS } from './defaults';
import { encodePng, decodePngRgba, alphaStats, freePort } from './test-utils';

const BRIDGE = fileURLToPath(new URL('../../bridge/ming_bridge.py', import.meta.url));
const KEY = 'integration-key-0123456789';
const PAGE_HTTPS = { href: 'https://vcruz305.github.io/ming-layer-studio/', protocol: 'https:', origin: 'https://vcruz305.github.io' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Started { base: string; port: number; child: ChildProcess }

async function startBridge(role: 'design' | 'layer', extra: string[] = []): Promise<Started> {
  const port = await freePort();
  const child = spawn('python3', [BRIDGE, '--model', role, '--fake', '--port', String(port), ...extra], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr?.on('data', (d: Buffer) => {
    stderr += String(d);
  });
  const base = `http://127.0.0.1:${port}/v1`;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`bridge exited early: ${stderr}`);
    try {
      await (await fetch(`${base}/health`)).arrayBuffer(); // any HTTP answer means the socket is up
      return { base, port, child };
    } catch {
      await sleep(100);
    }
  }
  child.kill('SIGTERM');
  throw new Error(`bridge did not start: ${stderr}`);
}

const srcPng = encodePng(300, 200, (x, y) => [x % 256, y % 256, 128, 255]);
const srcBlob = new Blob([srcPng], { type: 'image/png' });

const PROMPT4 = [
  'Decompose this image into 4 layers with the following specifications:',
  '',
  'Number of layers: 4',
  'Layer 1: Sun disc, top right.',
  'Layer 2: Tree on the left.',
  'Layer 3: Hill in the middle.',
  'Layer 4: Sky background.',
].join('\n');

async function pngOf(blob: Blob) {
  return decodePngRgba(new Uint8Array(await blob.arrayBuffer()));
}

describe('ming-bridge adapter (fake design bridge)', () => {
  let design: Started;
  beforeAll(async () => {
    design = await startBridge('design');
  }, 30_000);
  afterAll(() => design?.child.kill('SIGTERM'));
  const provider = (): Provider => createProvider({ baseUrl: design.base, protocol: 'ming-bridge', model: MODEL_IDS.design, timeoutMs: 60_000 });

  it('reports the design capabilities from /v1/health', async () => {
    const t = await provider().testConnection();
    expect(t.ok).toBe(true);
    expect(t.status).toBe('ok');
    expect(t.models).toEqual([MODEL_IDS.design]);
    expect(t.capabilities).toMatchObject({ generate: true, edit: true, decompose: false, bbox: false, rig: false });
    expect(t.hint).toMatch(/fake/);
  });

  it('generates a PNG at the requested size and seed', async () => {
    const r = await provider().generateImage({ prompt: 'a red cube', width: 128, height: 64, seed: 42, steps: 12, cfg: 1 });
    expect(r.image.type).toBe('image/png');
    expect([r.width, r.height]).toEqual([128, 64]);
    const dec = await pngOf(r.image);
    expect([dec.width, dec.height]).toEqual([128, 64]);
    expect(r.meta).toMatchObject({ model: MODEL_IDS.design, seed: 42 });
  });

  it('is deterministic for the same prompt and seed', async () => {
    const a = await provider().generateImage({ prompt: 'same', width: 64, height: 64, seed: 7 });
    const b = await provider().generateImage({ prompt: 'same', width: 64, height: 64, seed: 7 });
    expect(Buffer.from(await a.image.arrayBuffer()).equals(Buffer.from(await b.image.arrayBuffer()))).toBe(true);
  });

  it('edits a reference image through the chat endpoint (edit bucket 1024)', async () => {
    const r = await provider().editImage({ image: srcBlob, prompt: 'make the sky blue' });
    expect(r.width).toBe(1024);
    expect(r.height).toBe(1024);
  }, 30_000);

  it('rejects an out-of-range size with a readable HTTP 400', async () => {
    const err = await provider().generateImage({ prompt: 'x', width: 100, height: 64 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).httpStatus).toBe(400);
    expect((err as ProviderError).message).toMatch(/multiples of 16/);
  });
});

describe('ming-bridge layer decomposition (fake layer bridge)', () => {
  let layer: Started;
  beforeAll(async () => {
    layer = await startBridge('layer');
  }, 30_000);
  afterAll(() => layer?.child.kill('SIGTERM'));
  const provider = (): Provider => createProvider({ baseUrl: layer.base, protocol: 'ming-bridge', model: MODEL_IDS.layer, timeoutMs: 60_000 });

  it('reports layer capabilities and buckets', async () => {
    const t = await provider().testConnection();
    expect(t.ok).toBe(true);
    expect(t.capabilities).toMatchObject({ generate: false, decompose: true, bbox: true, rig: true, buckets: [512, 1024], maxLayers: 10 });
  });

  it('separates the composite and returns layers back-to-front with alpha intact', async () => {
    const r: DecomposeResult = await provider().decomposeImage({ image: srcBlob, mode: 'semantic', numLayers: 4, prompt: PROMPT4, seed: 42, bucket: 512 });
    expect(r.composite).toBeDefined();
    expect(r.layers).toHaveLength(4); // composite is NOT a layer
    expect(r.workingSize).toEqual([512, 341]); // 300x200 input, 512 bucket, aspect kept
    expect(r.layers.map((l) => l.modelIndex)).toEqual([4, 3, 2, 1]); // model indices, back-to-front order
    expect(r.layers.map((l) => l.name)).toEqual(['Background', 'Layer 3 · Hill in the middle', 'Layer 2 · Tree on the left', 'Layer 1 · Sun disc, top right']);
    expect(r.requestPrompt).toBe(PROMPT4);
    expect(r.meta).toMatchObject({ mode: 'semantic', numLayers: 4, layerOrder: 'back-to-front' });

    const background = await pngOf(r.layers[0].image);
    expect(alphaStats(background.rgba).transparent).toBe(0);
    expect([background.width, background.height]).toEqual([512, 341]);
    const front = await pngOf(r.layers[3].image);
    expect(alphaStats(front.rgba).transparent).toBeGreaterThan(0);
    expect(alphaStats(front.rgba).opaque).toBeGreaterThan(0);
  }, 30_000);

  it('uses the documented default prompt when none is given', async () => {
    const r = await provider().decomposeImage({ image: srcBlob, mode: 'semantic', numLayers: 3, seed: 1 });
    expect(r.requestPrompt).toBe('Decompose this image into 3 layers.');
    expect(r.layers).toHaveLength(3);
  }, 30_000);

  it('follows the layer count written in the prompt when it differs from numLayers', async () => {
    const r = await provider().decomposeImage({ image: srcBlob, mode: 'semantic', numLayers: 3, prompt: PROMPT4 });
    expect(r.layers).toHaveLength(4);
  }, 30_000);

  it('extracts bounding-box targets with the exact documented prompt, front-most first', async () => {
    const boxes = [
      { id: 'crystal', name: 'The glowing crystal', box: [100, 100, 300, 300] as [number, number, number, number], order: 1 },
      { id: 'orb', name: 'The round orb drone', box: [400, 400, 600, 700] as [number, number, number, number], order: 0 },
    ];
    const r = await provider().extractObjects({ image: srcBlob, mode: 'bbox', boxes, seed: 3 });
    expect(r.requestPrompt).toBe(buildBBoxPrompt(boxes));
    expect(r.requestPrompt).toContain('Layer 1: The foreground element at bbox [400, 400, 600, 700] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The round orb drone.');
    expect(r.layers.map((l) => l.name)).toEqual(['Background', 'The glowing crystal', 'The round orb drone']);
    expect(r.layers).toHaveLength(3);
  }, 30_000);

  it('accepts rig mode with an explicit prompt', async () => {
    const r = await provider().decomposeImage({ image: srcBlob, mode: 'rig', numLayers: 4, prompt: PROMPT4 });
    expect(r.meta).toMatchObject({ mode: 'rig' });
    expect(r.layers).toHaveLength(4);
  }, 30_000);

  it('refuses text-to-image on the layer bridge with the server message', async () => {
    const err = await provider().generateImage({ prompt: 'x', width: 64, height: 64 }).catch((e: unknown) => e);
    expect((err as ProviderError).httpStatus).toBe(400);
    expect((err as ProviderError).message).toMatch(/requires exactly one input image/);
  });
});

describe('vllm-omni adapter against the bridge (protocol compatibility)', () => {
  let design: Started;
  beforeAll(async () => {
    design = await startBridge('design');
  }, 30_000);
  afterAll(() => design?.child.kill('SIGTERM'));

  it('lists models, reports inferred capabilities and generates', async () => {
    const p = createProvider({ baseUrl: design.base, protocol: 'vllm-omni', model: MODEL_IDS.design, timeoutMs: 60_000 });
    const t = await p.testConnection();
    expect(t.ok).toBe(true);
    expect(t.models).toEqual([MODEL_IDS.design]);
    expect(t.capabilities).toMatchObject({ generate: true, edit: true, decompose: false });
    const r = await p.generateImage({ prompt: 'compat', width: 64, height: 32, seed: 1 });
    expect([r.width, r.height]).toEqual([64, 32]);
    expect(r.meta).toMatchObject({ runtime: 'vllm-omni' });
  });

  it('flags a configured model that the server does not list', async () => {
    const p = createProvider({ baseUrl: design.base, protocol: 'vllm-omni', model: 'other/model', timeoutMs: 60_000 });
    const t = await p.testConnection();
    expect(t.ok).toBe(true);
    expect(t.hint).toMatch(/not in \/models/);
  });
});

describe('openai-images adapter against the bridge', () => {
  let design: Started;
  beforeAll(async () => {
    design = await startBridge('design');
  }, 30_000);
  afterAll(() => design?.child.kill('SIGTERM'));

  it('generates through /v1/images/generations (b64_json)', async () => {
    const p = createProvider({ baseUrl: design.base, protocol: 'openai-images', model: MODEL_IDS.design, timeoutMs: 60_000 });
    const r = await p.generateImage({ prompt: 'images api', width: 64, height: 64, seed: 2 });
    expect([r.width, r.height]).toEqual([64, 64]);
  });

  it('reports that the bridge does not serve /v1/images/edits', async () => {
    const p = createProvider({ baseUrl: design.base, protocol: 'openai-images', model: MODEL_IDS.design, timeoutMs: 60_000 });
    const err = await p.editImage({ image: srcBlob, prompt: 'x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).httpStatus).toBe(404);
  });

  it('does not pretend to decompose layers', async () => {
    const p = createProvider({ baseUrl: design.base, protocol: 'openai-images', timeoutMs: 60_000 });
    await expect(p.decomposeImage({ image: srcBlob, mode: 'semantic' })).rejects.toThrow(/no layer decomposition/);
  });
});

describe('API key handling', () => {
  let keyed: Started;
  let keyDir: string;
  beforeAll(async () => {
    keyDir = mkdtempSync(join(tmpdir(), 'mls-a1-key-'));
    writeFileSync(join(keyDir, 'key.txt'), `${KEY}\n`);
    keyed = await startBridge('design', ['--api-key-file', join(keyDir, 'key.txt')]);
  }, 30_000);
  afterAll(() => {
    keyed?.child.kill('SIGTERM');
    rmSync(keyDir, { recursive: true, force: true });
  });
  afterAll(() => vi.restoreAllMocks());

  it('requires a key: missing or wrong key is reported as auth', async () => {
    const none = await createProvider({ baseUrl: keyed.base, protocol: 'ming-bridge', timeoutMs: 15_000 }).testConnection();
    expect(none).toMatchObject({ ok: false, status: 'auth' });
    const wrong = await createProvider({ baseUrl: keyed.base, protocol: 'ming-bridge', timeoutMs: 15_000, apiKey: 'nope-nope-nope-nope' }).testConnection();
    expect(wrong).toMatchObject({ ok: false, status: 'auth' });
    expect(wrong.message).not.toContain('nope-nope');
  });

  it('accepts the right key, sends it only as a Bearer header, never in the URL, and refuses redirects', async () => {
    const real = globalThis.fetch;
    const seen: { url: string; auth: string | undefined; redirect: RequestRedirect | undefined }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({ url: String(input), auth: headers.get('authorization') ?? undefined, redirect: init?.redirect });
      return real(input, init);
    });
    const t = await createProvider({ baseUrl: keyed.base, protocol: 'ming-bridge', timeoutMs: 15_000, apiKey: KEY }).testConnection();
    expect(t.ok).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((c) => !c.url.includes(KEY))).toBe(true);
    expect(seen.every((c) => c.auth === `Bearer ${KEY}`)).toBe(true);
    expect(seen.every((c) => c.redirect === 'manual')).toBe(true);
  });

  it('refuses a redirect while an API key is set (the key is not forwarded)', async () => {
    const stub = createServer((_req, res) => {
      res.writeHead(302, { Location: 'http://127.0.0.1:1/v1/health' });
      res.end();
    });
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', () => r()));
    const port = (stub.address() as { port: number }).port;
    try {
      const t = await createProvider({ baseUrl: `http://127.0.0.1:${port}/v1`, protocol: 'ming-bridge', timeoutMs: 5_000, apiKey: KEY }).testConnection();
      expect(t.ok).toBe(false);
      expect(t.status).toBe('bad-response');
      expect(t.message).toMatch(/redirect/i);
    } finally {
      stub.closeAllConnections();
      await new Promise<void>((r) => stub.close(() => r()));
    }
  });
});

describe('error classification against live endpoints', () => {
  const servers: Server[] = [];
  afterAll(async () => {
    for (const s of servers) {
      s.closeAllConnections();
      await new Promise<void>((r) => s.close(() => r()));
    }
    vi.unstubAllGlobals();
  });

  async function stub(handler: Parameters<typeof createServer>[1]): Promise<string> {
    const s = createServer(handler);
    servers.push(s);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
    return `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`;
  }

  it('closed port -> unreachable with a bridge-running hint', async () => {
    const port = await freePort();
    const t = await createProvider({ baseUrl: `http://127.0.0.1:${port}/v1`, protocol: 'ming-bridge', timeoutMs: 5_000 }).testConnection();
    expect(t.status).toBe('unreachable');
    expect(t.hint).toMatch(/bridge/);
  });

  it('non-JSON health response -> bad-response', async () => {
    const base = await stub((_q, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>hello</html>');
    });
    const t = await createProvider({ baseUrl: base, protocol: 'ming-bridge', timeoutMs: 5_000 }).testConnection();
    expect(t).toMatchObject({ ok: false, status: 'bad-response' });
  });

  it('a server without /v1/health is not a Ming bridge (http-error with a vllm-omni hint)', async () => {
    const base = await stub((_q, res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"error":{"message":"not found"}}');
    });
    const t = await createProvider({ baseUrl: base, protocol: 'ming-bridge', timeoutMs: 5_000 }).testConnection();
    expect(t.status).toBe('http-error');
    expect(t.hint).toMatch(/vllm-omni/);
  });

  it('a silent server -> timeout', async () => {
    const base = await stub(() => {
      // never answers
    });
    const err = await createProvider({ baseUrl: base, protocol: 'ming-bridge', timeoutMs: 300 })
      .generateImage({ prompt: 'x', width: 64, height: 64 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).status).toBe('timeout');
  });

  it('https page to a public http host is blocked as mixed content before any request', async () => {
    vi.stubGlobal('location', PAGE_HTTPS);
    const t = await createProvider({ baseUrl: 'http://ming.example.com/v1', protocol: 'ming-bridge', timeoutMs: 5_000 }).testConnection();
    expect(t.status).toBe('mixed-content');
  });

  it('https page reaching a loopback bridge declares targetAddressSpace and works', async () => {
    const design = await startBridge('design');
    try {
      vi.stubGlobal('location', PAGE_HTTPS);
      const real = globalThis.fetch;
      const inits: (RequestInit & { targetAddressSpace?: string })[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        inits.push(init as RequestInit & { targetAddressSpace?: string });
        return real(input, init);
      });
      const t = await createProvider({ baseUrl: design.base, protocol: 'ming-bridge', timeoutMs: 15_000 }).testConnection();
      expect(t.ok).toBe(true);
      expect(inits.some((i) => i.targetAddressSpace === 'loopback')).toBe(true);
    } finally {
      design.child.kill('SIGTERM');
    }
  });

  it('cross-origin failure from an https page with LNA denied -> lna-denied', async () => {
    const port = await freePort();
    vi.stubGlobal('location', PAGE_HTTPS);
    vi.stubGlobal('navigator', {
      permissions: { query: async (d: { name: string }) => ({ state: d.name === 'loopback-network' ? 'denied' : 'prompt' }) },
    });
    const t = await createProvider({ baseUrl: `http://127.0.0.1:${port}/v1`, protocol: 'ming-bridge', timeoutMs: 5_000 }).testConnection();
    expect(t.status).toBe('lna-denied');
    expect(t.hint).toMatch(/Local network access/);
  });
});
