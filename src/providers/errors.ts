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

const CORS_HINT =
  'Check (1) the bridge is running and reachable at this URL, (2) this page\'s origin is listed in the bridge --allow-origin (defaults: localhost:5173, 127.0.0.1:5173, vcruz305.github.io), (3) the browser Local network access permission for this site is Allow.';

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
    const crossOrigin = !!target && !!page && target.origin !== page.origin;
    if (!crossOrigin) {
      return {
        ok: false,
        status: 'unreachable',
        message: `Could not connect to ${target?.origin ?? url}.`,
        hint: 'Is the bridge running on that host and port? Start it with python3 bridge/ming_bridge.py --model design|layer --model-path ... --ming-repo ...',
      };
    }
    const lnaCandidate = !!target && addressSpaceOfUrl(target) !== 'public';
    return {
      ok: false,
      status: 'cors',
      message: lnaCandidate
        ? 'The browser blocked the request to a local address (Local Network Access, CORS, or the bridge is down).'
        : 'The browser blocked the cross-origin request (CORS), or the endpoint is unreachable.',
      hint: CORS_HINT,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { ok: false, status: 'bad-response', message: message || 'Unexpected error talking to the endpoint.' };
}

/**
 * Refine a 'cors'/'unreachable' result for local targets from a public page: if the browser reports the
 * granular LNA permission as denied, say so. Chrome names: 'local-network' and 'loopback-network'
 * (never the legacy combined 'local-network-access', which crashes old Chrome).
 */
export async function refineLnaStatus(test: ConnTest, url: string): Promise<ConnTest> {
  if (test.ok || (test.status !== 'cors' && test.status !== 'unreachable')) return test;
  const target = parseUrl(url);
  const page = currentPage();
  if (!target || !page || (page.protocol !== 'http:' && page.protocol !== 'https:')) return test;
  const space = addressSpaceOfUrl(target);
  // LNA only gates a public page reaching into local/loopback space.
  if (space === 'public' || addressSpaceOfUrl(page) !== 'public') return test;
  const state = await queryPermission(space === 'loopback' ? 'loopback-network' : 'local-network');
  if (state === 'denied') {
    return {
      ok: false,
      status: 'lna-denied',
      message: `Browser Local Network Access is denied for ${target.origin}.`,
      hint: 'Open the site settings (padlock icon) and set "Local network access" (or "Loopback network access") to Allow, reload, then test again.',
    };
  }
  return test;
}

export type PermissionResult = 'granted' | 'denied' | 'prompt' | 'unknown';

/** Read a Permissions API state; 'unknown' when unsupported (treat as prompt: ask on a user gesture). */
export async function queryPermission(name: 'local-network' | 'loopback-network'): Promise<PermissionResult> {
  try {
    const nav = (globalThis as { navigator?: Navigator }).navigator;
    if (!nav?.permissions?.query) return 'unknown';
    const status = await nav.permissions.query({ name } as unknown as PermissionDescriptor);
    return status.state;
  } catch {
    return 'unknown';
  }
}
