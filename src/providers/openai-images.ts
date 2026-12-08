// OpenAI Images protocol adapter: /v1/images/generations (+ /v1/images/edits for OpenAI-compatible servers).
// No layer decomposition: this protocol cannot express it, so decompose/extract throw a clear error.
import type {
  Capabilities, ConnTest, DecomposeParams, DecomposeResult, EndpointConfig, GenerateParams, ImageResult, Provider,
} from '../types';
import { callApi, normalizeBaseUrl } from './net';
import { classifyFetchError, ProviderError, refineLnaStatus } from './errors';
import { dataUrlToImage } from './image';
import { MODEL_IDS } from './defaults';
import { TEST_TIMEOUT_MS } from './vllm-omni';

const NO_DECOMPOSE =
  'The openai-images protocol has no layer decomposition. Use protocol "ming-bridge" or "vllm-omni" on the layer endpoint.';

export class OpenAIImagesProvider implements Provider {
  readonly config: EndpointConfig;
  private readonly base: string;

  constructor(config: EndpointConfig) {
    this.base = normalizeBaseUrl(config.baseUrl);
    this.config = { ...config, baseUrl: this.base };
  }

  private get model(): string {
    return this.config.model ?? MODEL_IDS.design;
  }

  async testConnection(signal?: AbortSignal): Promise<ConnTest> {
    const t0 = performance.now();
    const url = `${this.base}/models`;
    try {
      const models = await this.listModels(signal);
      return {
        ok: true,
        status: 'ok',
        message: `Connected. ${models.length} model(s) listed.`,
        latencyMs: Math.round(performance.now() - t0),
        models,
        capabilities: await this.getCapabilities(),
        hint: 'Edits assume /v1/images/edits exists; the Ming bridge does not serve it.',
      };
    } catch (err) {
      return refineLnaStatus(classifyFetchError(err, url), url);
    }
  }

  async listModels(signal?: AbortSignal): Promise<string[]> {
    const json = await callApi(this.config, this.base, { method: 'GET', path: '/models', signal, timeoutMs: TEST_TIMEOUT_MS });
    const data = (json as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) throw new ProviderError('bad-response', '/models did not return a model list.');
    return data.map((d) => String((d as { id?: unknown })?.id ?? '')).filter((id) => id.length > 0);
  }

  async getCapabilities(_signal?: AbortSignal): Promise<Capabilities> {
    return {
      generate: true,
      edit: true,
      decompose: false,
      bbox: false,
      rig: false,
      notes: ['openai-images: text-to-image via /images/generations; edits via /images/edits (unverified).'],
    };
  }

  async generateImage(p: GenerateParams, signal?: AbortSignal): Promise<ImageResult> {
    const t0 = performance.now();
    const body: Record<string, unknown> = {
      model: this.model,
      prompt: p.prompt,
      n: 1,
      size: `${p.width}x${p.height}`,
      response_format: 'b64_json',
    };
    if (p.seed !== undefined) body.seed = p.seed;
    if (p.steps !== undefined) body.steps = p.steps;
    if (p.cfg !== undefined) body.cfg = p.cfg;
    const json = await callApi(this.config, this.base, { method: 'POST', path: '/images/generations', signal, json: body });
    const img = this.firstImage(json);
    return {
      image: img.blob, width: img.width, height: img.height, ms: Math.round(performance.now() - t0),
      meta: { model: this.model, runtime: 'openai-images', prompt: p.prompt, seed: p.seed, steps: p.steps, cfg: p.cfg, transparentRequested: !!p.transparent },
    };
  }

  async editImage(p: { image: Blob; prompt: string } & Partial<GenerateParams>, signal?: AbortSignal): Promise<ImageResult> {
    const t0 = performance.now();
    const form = new FormData();
    form.append('model', this.model);
    form.append('prompt', p.prompt);
    form.append('n', '1');
    form.append('response_format', 'b64_json');
    if (p.width && p.height) form.append('size', `${p.width}x${p.height}`);
    if (p.seed !== undefined) form.append('seed', String(p.seed));
    form.append('image', p.image, 'input.png');
    const json = await callApi(this.config, this.base, { method: 'POST', path: '/images/edits', signal, form });
    const img = this.firstImage(json);
    return {
      image: img.blob, width: img.width, height: img.height, ms: Math.round(performance.now() - t0),
      meta: { model: this.model, runtime: 'openai-images', prompt: p.prompt, seed: p.seed },
    };
  }

  private firstImage(json: unknown) {
    const data = (json as { data?: unknown } | null)?.data;
    const first = Array.isArray(data) ? (data[0] as { b64_json?: unknown; url?: unknown } | undefined) : undefined;
    if (!first) throw new ProviderError('bad-response', 'The response contains no image data.');
    if (typeof first.b64_json !== 'string') {
      throw new ProviderError('bad-response', 'Only b64_json responses are supported (remote image URLs are not fetched).');
    }
    return dataUrlToImage(`data:image/png;base64,${first.b64_json}`);
  }

  async decomposeImage(_p: DecomposeParams): Promise<DecomposeResult> {
    throw new Error(NO_DECOMPOSE);
  }

  async extractObjects(_p: DecomposeParams & { boxes: NonNullable<DecomposeParams['boxes']> }): Promise<DecomposeResult> {
    throw new Error(NO_DECOMPOSE);
  }
}
