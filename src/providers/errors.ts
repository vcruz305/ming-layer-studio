// Error taxonomy for inference endpoints. classifyFetchError turns any thrown value into a ConnTest
// with an actionable message. Browsers hide the difference between CORS, Local Network Access and
// "bridge not running" (all surface as an opaque TypeError), so the messages list every likely cause.
import type { ConnStatus, ConnTest } from '../types';
import { addressSpaceOfUrl, currentPage, isMixedContentBlocked, parseUrl } from './space';

export class ProviderError extends Error {
  readonly status: ConnStatus;
  readonly httpStatus?: number;
  readonly hint?: string;

  constructor(status: ConnStatus, message: string, opts: { httpStatus?: number; hint?: string } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.httpStatus = opts.httpStatus;
    this.hint = opts.hint;
  }
}

/** A cross-origin fetch that fails with a TypeError is either a refused/closed port or a CORS/LNA block. */
export const CROSS_ORIGIN_MESSAGE = 'Could not reach the server, or it blocked this site (CORS)';

function crossOriginHint(targetOrigin: string, pageOrigin: string): string {
  return `Check (1) is the bridge running on ${targetOrigin} (right host and port)? and (2) does its --allow-origin list include ${pageOrigin} (exact scheme, host and port)? The browser does not say which one failed.`;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/** Map any fetch/provider failure to a ConnTest. `url` is the request URL (never logged with credentials). */
export function classifyFetchError(err: unknown, url: string): ConnTest {
  if (err instanceof ProviderError) {
    return { ok: false, status: err.status, message: err.message, hint: err.hint };
  }
  const target = parseUrl(url);
  const page = currentPage();
  if (isAbortError(err)) {
    return { ok: false, status: 'timeout', message: 'The request was cancelled before the endpoint answered.' };
  }
  if (err instanceof TypeError) {
    if (target && isMixedContentBlocked(target, page)) {
      return {
        ok: false,
        status: 'mixed-content',
        message: `This page is HTTPS but ${target.origin} is plain HTTP on a public host; the browser blocks it.`,
        hint: 'Run the app from http://localhost (dev/build:local), or serve the bridge behind HTTPS.',
      };
    }
    if (!target || !page || target.origin === page.origin) {
      return {
        ok: false,
        status: 'unreachable',
        message: `Could not connect to ${target?.origin ?? url}.`,
        hint: 'Is the bridge running on that host and port? Start it with python3 bridge/ming_bridge.py --model design|layer --model-path ... --ming-repo ...',
      };
    }
    // Browsers hide the difference between a refused port and a CORS/LNA block for cross-origin
    // requests, so report both possibilities under one status. 'cors' is reserved for a server that
    // answered with an origin refusal (see net.ts httpError).
    return {
      ok: false,
      status: 'unreachable',
      message: CROSS_ORIGIN_MESSAGE,
      hint: crossOriginHint(target.origin, page.origin),
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { ok: false, status: 'bad-response', message: message || 'Unexpected error talking to the endpoint.' };
}

/**
 * Refine a 'cors'/'unreachable' result for local targets from a public page: if the browser reports the
 * LNA permission as denied, say so. Probed names, in order: the granular Chrome names 'loopback-network' /
 * 'local-network', then the combined 'local-network-access'. Unsupported names reject and are caught
 * (-> 'unknown'), so probing extra names is harmless.
 */
export async function refineLnaStatus(test: ConnTest, url: string): Promise<ConnTest> {
  if (test.ok || (test.status !== 'cors' && test.status !== 'unreachable')) return test;
  const target = parseUrl(url);
  const page = currentPage();
  if (!target || !page || (page.protocol !== 'http:' && page.protocol !== 'https:')) return test;
  const space = addressSpaceOfUrl(target);
  // LNA only gates a public page reaching into local/loopback space.
  if (space === 'public' || addressSpaceOfUrl(page) !== 'public') return test;
  const names: PermissionName[] = space === 'loopback'
    ? ['loopback-network', 'local-network-access']
    : ['local-network', 'local-network-access'];
  for (const name of names) {
    if ((await queryPermission(name)) === 'denied') {
      return {
        ok: false,
        status: 'lna-denied',
        message: `Browser Local Network Access is denied for ${target.origin}.`,
        hint: 'Open the site settings (padlock icon) and set "Local network access" (or "Loopback network access") to Allow, reload, then test again.',
      };
    }
  }
  return test;
}

export type PermissionResult = 'granted' | 'denied' | 'prompt' | 'unknown';
export type PermissionName = 'local-network' | 'loopback-network' | 'local-network-access';

/** Read a Permissions API state; 'unknown' when unsupported or the name is not known to the browser. */
export async function queryPermission(name: PermissionName): Promise<PermissionResult> {
  try {
    const nav = (globalThis as { navigator?: Navigator }).navigator;
    if (!nav?.permissions?.query) return 'unknown';
    const status = await nav.permissions.query({ name } as unknown as PermissionDescriptor);
    return status.state;
  } catch {
    return 'unknown';
  }
}
