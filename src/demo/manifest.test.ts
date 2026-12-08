import { describe, expect, it } from 'vitest';
import { demoAssetUrl, demoBaseUrl, loadDemoManifest, parseDemoIndex } from './manifest';

const demo = {
  id: 'pixel-cat',
  title: 'Pixel cat',
  description: 'A cat split into five layers.',
  width: 1024,
  height: 1024,
  source: 'source.png',
  thumbnail: 'thumb.webp',
  layers: [{ name: 'body', file: 'body.png', x: 0, y: 0, w: 1024, h: 1024 }],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('demo manifest', () => {
  it('builds bundle paths under <base>demos/<id>/', () => {
    expect(demoBaseUrl('/ming-layer-studio/', 'pixel-cat')).toBe('/ming-layer-studio/demos/pixel-cat/');
    expect(demoAssetUrl('/', 'pixel-cat', 'thumb.webp')).toBe('/demos/pixel-cat/thumb.webp');
  });

  it('skips malformed entries and rejects a wrong top-level shape', () => {
    expect(parseDemoIndex({ demos: [demo, { id: 'Bad Id' }, null] })).toEqual([demo]);
    expect(parseDemoIndex([demo])).toBeNull();
    expect(parseDemoIndex({ demos: 'nope' })).toBeNull();
  });

  it('treats a 404 index as not bundled', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
    expect(await loadDemoManifest('/base/', fetchImpl)).toEqual({ status: 'missing' });
  });

  it('loads the index from <base>demos/index.json', async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      seen.push(url);
      return jsonResponse({ demos: [demo] });
    }) as unknown as typeof fetch;
    const out = await loadDemoManifest('/base/', fetchImpl);
    expect(seen).toEqual(['/base/demos/index.json']);
    expect(out).toEqual({ status: 'ok', demos: [demo] });
  });

  it('reports network and HTTP failures without throwing', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect((await loadDemoManifest('/b/', down)).status).toBe('error');

    const broken = (async () => new Response('x', { status: 500 })) as unknown as typeof fetch;
    const out = await loadDemoManifest('/b/', broken);
    expect(out).toEqual({ status: 'error', message: 'The demo index returned HTTP 500.' });
  });
});
