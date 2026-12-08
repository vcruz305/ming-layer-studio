// Helpers shared by the mode panels. No JSX here so it stays trivially testable.
import type { Capabilities } from '../../types';

export function parseSeed(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  const n = Math.floor(Number(t));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function randomSeed(): string {
  return String(Math.floor(Math.random() * 2_147_483_647));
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
