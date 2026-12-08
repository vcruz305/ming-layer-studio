// vLLM-Omni protocol adapter (POST /v1/chat/completions, modalities ["image"], knobs in extra_body).
// Works against real vLLM-Omni and against the Ming bridge (which accepts the same shape).
import type {
  Capabilities, ConnTest, DecomposeParams, DecomposeResult, EndpointConfig, GenerateParams,
  ImageResult, Provider,
} from '../types';
import { callApi, normalizeBaseUrl } from './net';
import { classifyFetchError, ProviderError, refineLnaStatus } from './errors';
import { blobToDataUrl } from './image';
import { capsForModel, chatBody, compact, parseChatImages, planDecompose } from './chat';
import { MODEL_IDS } from './defaults';

/** Connection tests use a short cap so an unreachable host does not hang the UI. */
export const TEST_TIMEOUT_MS = 15_000;

export class VllmOmniProvider implements Provider {
  readonly config: EndpointConfig;
  protected readonly base: string;
  protected runtimeName: string = 'vllm-omni';

  constructor(config: EndpointConfig) {
    this.base = normalizeBaseUrl(config.baseUrl);
    this.config = { ...config, baseUrl: this.base };
  }

  protected get model(): string {
    return this.config.model ?? MODEL_IDS.design;
  }

  async testConnection(signal?: AbortSignal): Promise<ConnTest> {
    const t0 = performance.now();
    const url = `${this.base}/models`;
    try {
      const models = await this.listModels(signal);
      const latencyMs = Math.round(performance.now() - t0);
      const listed = !this.config.model || models.includes(this.config.model);
      return {
        ok: true,
        status: 'ok',
        message: `Connected. ${models.length} model(s) listed.`,
        latencyMs,
        models,
        capabilities: capsForModel(this.config.model),
        hint: listed ? undefined : `The configured model ${this.config.model} is not in /models; check the model id.`,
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
    return capsForModel(this.config.model);
  }

  async generateImage(p: GenerateParams, signal?: AbortSignal): Promise<ImageResult> {
    const t0 = performance.now();
    const extra = compact({
      height: p.height, width: p.width, num_inference_steps: p.steps, guidance_scale: p.cfg, seed: p.seed,
    });
    const json = await callApi(this.config, this.base, {
      method: 'POST', path: '/chat/completions', signal,
      json: chatBody(this.model, p.prompt, extra),
    });
    const { images, serverMeta } = parseChatImages(json);
    const img = images[0];
    return {
      image: img.blob, width: img.width, height: img.height, ms: Math.round(performance.now() - t0),
      meta: {
        model: this.model, runtime: this.runtimeName, prompt: p.prompt, seed: p.seed, steps: p.steps, cfg: p.cfg,
        transparentRequested: !!p.transparent, serverMeta,
      },
    };
  }

  async editImage(p: { image: Blob; prompt: string } & Partial<GenerateParams>, signal?: AbortSignal): Promise<ImageResult> {
    const t0 = performance.now();
    const url = await blobToDataUrl(p.image);
    const extra = compact({
      height: p.height, width: p.width, num_inference_steps: p.steps, guidance_scale: p.cfg, seed: p.seed,
    });
    const json = await callApi(this.config, this.base, {
      method: 'POST', path: '/chat/completions', signal,
      json: chatBody(this.model, [{ type: 'image_url', image_url: { url } }, { type: 'text', text: p.prompt }], extra),
    });
    const { images, serverMeta } = parseChatImages(json);
    const img = images[0];
    return {
      image: img.blob, width: img.width, height: img.height, ms: Math.round(performance.now() - t0),
      meta: { model: this.model, runtime: this.runtimeName, prompt: p.prompt, seed: p.seed, steps: p.steps, cfg: p.cfg, serverMeta },
    };
  }

  async decomposeImage(p: DecomposeParams, signal?: AbortSignal): Promise<DecomposeResult> {
    const plan = planDecompose(p);
    const url = await blobToDataUrl(p.image);
    const t0 = performance.now();
    const extra = compact({
      num_layers: plan.numLayers,
      // Both spellings: vLLM-Omni recipe sends height/width; the Ming bridge reads resolution.
      resolution: plan.bucket, height: plan.bucket, width: plan.bucket,
      num_inference_steps: p.steps, guidance_scale: p.cfg, seed: p.seed,
    });
    const json = await callApi(this.config, this.base, {
      method: 'POST', path: '/chat/completions', signal,
      json: chatBody(this.model, [{ type: 'image_url', image_url: { url } }, { type: 'text', text: plan.prompt }], extra),
    });
    const ms = Math.round(performance.now() - t0);
    const { images, serverMeta } = parseChatImages(json);
    const expected = plan.numLayers + 1;
    if (images.length !== expected) {
      throw new ProviderError('bad-response', `Expected a composite plus ${plan.numLayers} layers (${expected} images), got ${images.length}.`, {
        hint: 'The layer count in the prompt and the number of returned images disagree.',
      });
    }
    // Response order: [composite, layer 1 (front-most) .. layer N (background)]. Drop the composite and
    // reverse so the result is BACK-to-FRONT. The composite is never returned as a layer.
    const [composite, ...modelLayers] = images;
    const layers = modelLayers
      .map((im, i) => ({
        name: plan.names[i] ?? `Layer ${i + 1}`, image: im.blob, width: im.width, height: im.height, modelIndex: i + 1,
      }))
      .reverse();
    return {
      composite: { image: composite.blob, width: composite.width, height: composite.height, ms, meta: {} },
      layers,
      workingSize: [composite.width, composite.height],
      ms,
      requestPrompt: plan.prompt,
      meta: {
        model: this.model, runtime: this.runtimeName, mode: plan.mode, numLayers: plan.numLayers, bucket: plan.bucket,
        seed: p.seed, steps: p.steps, cfg: p.cfg, layerOrder: 'back-to-front', serverMeta,
      },
    };
  }

  async extractObjects(p: DecomposeParams & { boxes: NonNullable<DecomposeParams['boxes']> }, signal?: AbortSignal): Promise<DecomposeResult> {
    return this.decomposeImage({ ...p, mode: 'bbox' }, signal);
  }
}
