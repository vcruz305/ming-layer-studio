// Protocol-independent helpers for chat-completions adapters: decomposition planning, response parsing,
// layer naming and capability inference from model ids.
import type { Capabilities, DecomposeMode, DecomposeParams } from '../types';
import { buildBBoxPrompt } from './bbox';
import { ProviderError } from './errors';
import { dataUrlToImage, type ParsedImage } from './image';

export const DEFAULT_NUM_LAYERS = 5;   // Ming layer specs use 4-6 layers in practice
export const MAX_LAYERS = 10;          // bridge and model limit (infer.py / bridge MAX_LAYERS)

/** Layer count written inside a prompt (same rule as infer.parse_num_layers); null if none. */
export function parseLayerCount(prompt: string): number | null {
  const m = /decompose this image into\s+(\d+)\s+layers?/i.exec(prompt);
  if (m) return Number(m[1]);
  for (const line of prompt.split('\n')) {
    const s = line.trim().toLowerCase();
    if (s.startsWith('number of layers:')) {
      const n = Number(s.slice('number of layers:'.length).trim());
      if (Number.isInteger(n)) return n;
    }
  }
  return null;
}

function shortDescription(desc: string): string {
  const first = desc.split(/[.;]/)[0].trim();
  if (first.length <= 44) return first;
  return first.slice(0, 44).replace(/\s+\S*$/, '') + '…';
}

/** Names in MODEL order (index 0 = Layer 1 = front-most; last = Background). */
export function promptLayerNames(prompt: string, n: number): string[] {
  const names = Array.from({ length: n }, (_, i) => (i === n - 1 ? 'Background' : `Layer ${i + 1}`));
  for (const line of prompt.split('\n')) {
    const m = /^\s*Layer (\d+):\s*(.+)$/.exec(line);
    if (!m) continue;
    const k = Number(m[1]);
    if (k >= 1 && k < n) {
      const short = shortDescription(m[2]);
      if (short) names[k - 1] = `Layer ${k} · ${short}`;
    }
  }
  return names;
}

export interface DecomposePlan {
  mode: Exclude<DecomposeMode, 'auto'>;
  prompt: string;
  numLayers: number;
  bucket: number;
  names: string[];   // model order, length numLayers
}

/** Resolve mode/prompt/layer count exactly as the request will be sent. Pure; no network. */
export function planDecompose(p: DecomposeParams): DecomposePlan {
  const boxes = p.boxes ?? [];
  const mode: DecomposePlan['mode'] = p.mode === 'auto' ? (boxes.length ? 'bbox' : 'semantic') : p.mode;
  const bucket = p.bucket ?? 1024;
  if (mode === 'bbox') {
    const ordered = [...boxes].sort((a, b) => a.order - b.order);
    const prompt = buildBBoxPrompt(ordered);
    return {
      mode,
      prompt,
      numLayers: ordered.length + 1,
      bucket,
      names: [...ordered.map((b) => b.name.trim() || 'Foreground element'), 'Background'],
    };
  }
  const requested = p.numLayers ?? DEFAULT_NUM_LAYERS;
  if (!Number.isInteger(requested) || requested < 1 || requested > MAX_LAYERS) {
    throw new Error(`numLayers must be an integer from 1 to ${MAX_LAYERS}`);
  }
  const custom = p.prompt?.trim();
  const prompt = custom ? custom : `Decompose this image into ${requested} layers.`;
  const numLayers = parseLayerCount(prompt) ?? requested;
  if (!Number.isInteger(numLayers) || numLayers < 1 || numLayers > MAX_LAYERS) {
    throw new Error(`The layer count in the prompt (${numLayers}) must be from 1 to ${MAX_LAYERS}`);
  }
  return { mode, prompt, numLayers, bucket, names: promptLayerNames(prompt, numLayers) };
}

export function chatBody(model: string, content: unknown, extra: Record<string, unknown>) {
  return { model, messages: [{ role: 'user', content }], modalities: ['image'], extra_body: compact(extra) };
}

/** Drop undefined values so optional knobs are simply absent from the request. */
export function compact(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

/** Image parts of a chat-completions response (data: URLs only) plus the optional bridge metadata. */
export function parseChatImages(json: unknown): { images: ParsedImage[]; serverMeta: unknown } {
  const obj = (json ?? {}) as { choices?: unknown; ming_bridge?: unknown };
  const choices = obj.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new ProviderError('bad-response', 'The response has no choices.');
  }
  const content = (choices[0] as { message?: { content?: unknown } })?.message?.content;
  if (!Array.isArray(content)) {
    throw new ProviderError('bad-response', 'The response content is not a list of image parts.');
  }
  const images: ParsedImage[] = [];
  for (const part of content as { type?: unknown; image_url?: { url?: unknown } }[]) {
    if (part?.type !== 'image_url') continue;
    const url = part.image_url?.url;
    if (typeof url !== 'string') throw new ProviderError('bad-response', 'An image part has no URL.');
    images.push(dataUrlToImage(url));
  }
  if (images.length === 0) throw new ProviderError('bad-response', 'The response contains no images.');
  return { images, serverMeta: obj.ming_bridge ?? null };
}

/** Capabilities inferred from the model id when the protocol cannot advertise them (vLLM-Omni). */
export function capsForModel(model?: string): Capabilities {
  if (!model) {
    return {
      generate: true, edit: true, decompose: true, bbox: true, rig: true,
      notes: ['Model id not set: capabilities are assumed, not verified.'],
    };
  }
  if (/layer/i.test(model)) {
    return {
      generate: false, edit: false, decompose: true, bbox: true, rig: true,
      maxLayers: MAX_LAYERS, buckets: [512, 1024],
      notes: ['Inferred from the model id (Design-Layer): layer decomposition needs a reference image.'],
    };
  }
  return {
    generate: true, edit: true, decompose: false, bbox: false, rig: false,
    buckets: [1024, 2048],
    notes: ['Inferred from the model id (Design): text-to-image and image editing only.'],
  };
}
