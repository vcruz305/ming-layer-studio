// Provider factory and public exports (contract: docs/INTERFACES.md, A1).
import type { EndpointConfig, Provider } from '../types';
import { MingBridgeProvider } from './ming-bridge';
import { OpenAIImagesProvider } from './openai-images';
import { VllmOmniProvider } from './vllm-omni';

export function createProvider(cfg: EndpointConfig): Provider {
  switch (cfg.protocol) {
    case 'vllm-omni':
      return new VllmOmniProvider(cfg);
    case 'ming-bridge':
      return new MingBridgeProvider(cfg);
    case 'openai-images':
      return new OpenAIImagesProvider(cfg);
    default:
      throw new Error(`Unknown inference protocol: ${String(cfg.protocol)}`);
  }
}

export { classifyFetchError, ProviderError } from './errors';
export { buildBBoxPrompt, toNormalizedBox } from './bbox';
export { DEFAULT_DESIGN_ENDPOINT, DEFAULT_LAYER_ENDPOINT, MODEL_IDS } from './defaults';
export { normalizeBaseUrl } from './net';
export { planDecompose, parseLayerCount } from './chat';
