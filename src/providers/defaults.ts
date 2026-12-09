// Default endpoints and model ids. The Design and Layer bridges are separate processes (one model each).
import type { EndpointConfig } from '../types';

export const MODEL_IDS = {
  design: 'inclusionAI/Ming-Image-0.2-Design',
  layer: 'inclusionAI/Ming-Image-0.2-Design-Layer',
} as const;

export const DEFAULT_DESIGN_ENDPOINT: EndpointConfig = {
  baseUrl: 'http://127.0.0.1:8091/v1',
  protocol: 'ming-bridge',
  model: MODEL_IDS.design,
  timeoutMs: 600_000,
};

export const DEFAULT_LAYER_ENDPOINT: EndpointConfig = {
  baseUrl: 'http://127.0.0.1:8092/v1',
  protocol: 'ming-bridge',
  model: MODEL_IDS.layer,
  timeoutMs: 1_800_000,
};
