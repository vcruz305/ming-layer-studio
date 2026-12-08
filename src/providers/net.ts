// Shared HTTP plumbing for every adapter: URL policy, Authorization header only (never a query string),
// timeouts, refused redirects when a key is set, LNA targetAddressSpace, and HTTP error mapping.
import type { EndpointConfig } from '../types';
import { ProviderError } from './errors';
import { currentPage, isMixedContentBlocked, parseUrl, targetAddressSpaceFor } from './space';

/** Validate and normalise an endpoint base URL to `scheme://host[:port]/path/v1` (no trailing slash). */
export function normalizeBaseUrl(raw: string): string {
  const u = parseUrl(raw.trim());
  if (!u) throw new Error('Endpoint URL is not valid. Use something like http://127.0.0.1:8091/v1');
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Endpoint URL must start with http:// or https://');
  if (u.username || u.password) throw new Error('Do not put credentials in the URL; use the API key field');
  if (u.search || u.hash) throw new Error('Endpoint URL must not contain a query string or #fragment');
  let path = u.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/v1')) path += '/v1';
  return `${u.protocol}//${u.host}${path}`;
}

export interface ApiRequest {
  method: 'GET' | 'POST';
  path: string;             // relative to the normalised base URL, e.g. '/models'
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  timeoutMs?: number;       // defaults to cfg.timeoutMs
}

function httpError(status: number, text: string): ProviderError {
  let serverMsg = '';
  try {
    const j = JSON.parse(text) as { error?: { message?: unknown }; detail?: unknown };
    const m = j?.error?.message ?? j?.detail;
    serverMsg = typeof m === 'string' ? m.slice(0, 300) : '';
  } catch {
    serverMsg = '';
  }
  if (status === 401) {
    return new ProviderError('auth', 'The endpoint rejected the API key (HTTP 401).', {
      httpStatus: status,
      hint: 'Check the key matches the bridge --api-key-file. Keys live in memory only, so re-enter it after a reload.',
    });
  }
  if (status === 403) {
    if (/origin/i.test(serverMsg)) {
      return new ProviderError('cors', serverMsg, {
        httpStatus: status,
        hint: 'Add this page\'s origin with --allow-origin when starting the bridge.',
      });
    }
    return new ProviderError('auth', `The endpoint refused the request (HTTP 403)${serverMsg ? `: ${serverMsg}` : ''}.`, { httpStatus: status });
  }
  if (status === 503) {
    return new ProviderError('http-error', 'The bridge is busy with another job (HTTP 503).', {
      httpStatus: status,
      hint: 'Wait for the current job to finish, then retry.',
    });
  }
  return new ProviderError('http-error', `HTTP ${status}${serverMsg ? `: ${serverMsg}` : ''}`, { httpStatus: status });
}

/**
 * Call the endpoint and return parsed JSON. Throws ProviderError for policy/HTTP/JSON problems and the
 * raw TypeError/AbortError for network failures (classifyFetchError maps those).
 */
export async function callApi(cfg: EndpointConfig, base: string, req: ApiRequest): Promise<unknown> {
  const url = parseUrl(base.replace(/\/+$/, '') + req.path);
  if (!url) throw new ProviderError('bad-response', 'Endpoint URL is not valid.');
  const page = currentPage();
  if (isMixedContentBlocked(url, page)) {
    throw new ProviderError('mixed-content', `This page is HTTPS but ${url.origin} is plain HTTP on a public host; the browser blocks it.`, {
      hint: 'Run the app from http://localhost, or serve the bridge behind HTTPS.',
    });
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`; // header only; never in the URL
  let body: BodyInit | undefined;
  if (req.form) {
    body = req.form; // browser sets the multipart boundary itself
  } else if (req.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(req.json);
  }

  const ctrl = new AbortController();
  let timedOut = false;
  const timeoutMs = req.timeoutMs ?? cfg.timeoutMs;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  if (req.signal) {
    if (req.signal.aborted) ctrl.abort();
    else req.signal.addEventListener('abort', onAbort, { once: true });
  }

  // `targetAddressSpace` is not in every TS DOM lib; it is ignored by browsers without LNA support.
  const init: RequestInit & { targetAddressSpace?: 'loopback' | 'local' } = {
    method: req.method,
    headers,
    body,
    signal: ctrl.signal,
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    // With a key set, never follow redirects: the browser would forward the Authorization header.
    redirect: cfg.apiKey ? 'manual' : 'follow',
  };
  const space = targetAddressSpaceFor(url, page);
  if (space) init.targetAddressSpace = space;

  try {
    const res = await fetch(url.toString(), init);
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      throw new ProviderError('bad-response', 'The endpoint redirected the request. Redirects are refused while an API key is set.', {
        hint: 'Set the endpoint URL to its final address.',
      });
    }
    if (cfg.apiKey && res.url && parseUrl(res.url)?.origin !== url.origin) {
      throw new ProviderError('bad-response', 'The response came from a different origin; the API key was not sent there.', {
        hint: 'Set the endpoint URL to its final address.',
      });
    }
    const text = await res.text();
    if (!res.ok) throw httpError(res.status, text);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ProviderError('bad-response', `${url.pathname} did not return JSON (HTTP ${res.status}).`, {
        httpStatus: res.status,
        hint: 'Check the URL points at the bridge /v1 API, not at a web page.',
      });
    }
  } catch (err) {
    if (timedOut) {
      throw new ProviderError('timeout', `No complete response from ${url.origin} within ${Math.round(timeoutMs / 1000)} s.`, {
        hint: 'Generation can be slow on first use; raise the timeout in the connection settings and retry.',
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);
  }
}
