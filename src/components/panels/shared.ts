// Helpers shared by the mode panels. No JSX here so it stays trivially testable.
import type { Capabilities } from '../../types';
import { DESIGN_MODEL, LAYER_MODEL } from '../links';

/**
 * Model id a request must name for one role. With "one server for both" the design and layer roles share
 * an endpoint, so the id has to name the role: sending the Design id for a layer job (or the reverse) is
 * rejected by the bridge with HTTP 404. Candidates are tried in order; a candidate is skipped when it names
 * the other role. Preference: an id naming this role, then any other usable candidate, then the constant.
 */
export function roleModelId(role: 'design' | 'layer', candidates: (string | undefined)[]): string {
  const namesLayer = (m: string) => /layer/i.test(m);
  const namesDesign = (m: string) => /design/i.test(m) && !/layer/i.test(m);
  const wrongRole = role === 'design' ? namesLayer : namesDesign;
  const ownRole = role === 'design' ? namesDesign : namesLayer;
  const usable = candidates.filter((m): m is string => !!m && m.trim().length > 0 && !wrongRole(m));
  return usable.find(ownRole) ?? usable[0] ?? (role === 'design' ? DESIGN_MODEL : LAYER_MODEL);
}

export function parseSeed(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  const n = Math.floor(Number(t));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function randomSeed(): string {
  return String(Math.floor(Math.random() * 2_147_483_647));
}

/**
 * The layer endpoint config to use for decomposition. With one server for both roles, the config must
 * inherit the design entry's URL/key/protocol but name the Layer model and use a timeout long enough for
 * the longest real decomposition (bucket 1024, 6-7 layers, 10-15 min), so we take the max of all three.
 */
export function decomposeLayerConfig(
  shared: boolean,
  design: { timeoutMs: number },
  layer: { timeoutMs: number },
): { timeoutMs: number } {
  if (!shared) return { timeoutMs: layer.timeoutMs };
  return { timeoutMs: Math.max(design.timeoutMs, layer.timeoutMs, 1_800_000) };
}

/** Capability gate. Before the first test, capabilities are unknown, so the action stays enabled and the provider reports real errors. */
export function supports(caps: Capabilities | undefined, key: 'generate' | 'edit' | 'decompose' | 'bbox' | 'rig'): boolean {
  return caps ? caps[key] : true;
}

/** Capabilities has no transparency flag yet (contract proposal). Treat transparency as available only when an endpoint says so. */
export function supportsTransparent(caps: Capabilities | undefined): boolean {
  return !!caps && (caps as Capabilities & { transparent?: boolean }).transparent === true;
}

export function elapsedSeconds(startedAt: number, now: number): string {
  return Math.max(0, (now - startedAt) / 1000).toFixed(1);
}
