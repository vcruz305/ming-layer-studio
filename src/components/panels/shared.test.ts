import { describe, expect, it } from 'vitest';
import { roleModelId, decomposeLayerConfig } from './shared';
import { DESIGN_MODEL, LAYER_MODEL } from '../links';

describe('roleModelId (one server for both roles)', () => {
  it('sends the Design id for generation when the design endpoint is configured with it', () => {
    expect(roleModelId('design', ['inclusionAI/Ming-Image-0.2-Design'])).toBe('inclusionAI/Ming-Image-0.2-Design');
  });

  it('never sends a Layer id for a design request, even when it is the configured model', () => {
    expect(roleModelId('design', [LAYER_MODEL, 'inclusionAI/Ming-Image-0.2-Design'])).toBe('inclusionAI/Ming-Image-0.2-Design');
    expect(roleModelId('design', [LAYER_MODEL])).toBe(DESIGN_MODEL);
  });

  it('picks the discovered Design id when the configured one names the Layer role', () => {
    expect(roleModelId('design', [LAYER_MODEL, 'server/ming-design-v2'])).toBe('server/ming-design-v2');
  });

  it('sends the Layer id for decomposition and never a Design-only id', () => {
    expect(roleModelId('layer', ['inclusionAI/Ming-Image-0.2-Design', LAYER_MODEL])).toBe(LAYER_MODEL);
    expect(roleModelId('layer', ['server/ming-layer-v1', 'inclusionAI/Ming-Image-0.2-Design'])).toBe('server/ming-layer-v1');
  });

  it('falls back to the role constant when nothing usable is known', () => {
    expect(roleModelId('design', [undefined, ''])).toBe(DESIGN_MODEL);
    expect(roleModelId('layer', ['inclusionAI/Ming-Image-0.2-Design'])).toBe(LAYER_MODEL);
  });
});

describe('decomposeLayerConfig (per-task timeouts)', () => {
  it('inherits the layer timeout when not shared', () => {
    const cfg = decomposeLayerConfig(false, { timeoutMs: 600_000 }, { timeoutMs: 1_800_000 });
    expect(cfg.timeoutMs).toBe(1_800_000);
  });

  it('takes the max of all three timeouts when shared, at least 1_800_000', () => {
    expect(decomposeLayerConfig(true, { timeoutMs: 180_000 }, { timeoutMs: 600_000 }).timeoutMs).toBe(1_800_000);
    expect(decomposeLayerConfig(true, { timeoutMs: 2_400_000 }, { timeoutMs: 600_000 }).timeoutMs).toBe(2_400_000);
    expect(decomposeLayerConfig(true, { timeoutMs: 180_000 }, { timeoutMs: 3_600_000 }).timeoutMs).toBe(3_600_000);
  });
});
