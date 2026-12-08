// Shared Playwright fixtures for Ming Layer Studio e2e specs (owner A6).
//
// - Every browser context blocks ALL non-local network traffic (anything not 127.0.0.1 / localhost / [::1])
//   and records it in `net.external`. Specs assert that list is empty.
// - `net.all` records every local request so specs can assert "no inference call before user interaction".
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

export const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Origin the app is served from (local preview by default, or the PLAYWRIGHT_BASE_URL origin). */
export const APP_ORIGIN = process.env.PLAYWRIGHT_BASE_URL
  ? new URL(process.env.PLAYWRIGHT_BASE_URL).origin
  : 'http://127.0.0.1:4173';

/** Requests whose URL starts with the given prefix (e.g. the fake bridge on 127.0.0.1:8799). */
export function requestsTo(net: NetLog, prefix: string): string[] {
  return net.all.filter((u) => u.startsWith(prefix));
}

/** True if the URL is either not network at all (data:, blob:, about:, file:) or targets the loopback interface. */
export function isLocalUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return true; // data:, blob:, about:, file:
  return LOCAL_HOSTNAMES.has(u.hostname);
}

export interface NetLog {
  /** Every request URL seen in the context (local + external), in order. */
  all: string[];
  /** Requests to non-local hosts. Must be empty for a passing spec. */
  external: string[];
}

export const INFERENCE_PATTERN = /\/v1\/|chat\/completions|images\/generations|images\/edits|\/decompose|\/extract/i;

export const test = base.extend<{ net: NetLog }>({
  net: async ({}, use) => {
    await use({ all: [], external: [] });
  },

  context: async ({ context, net }, use) => {
    await context.route('**/*', (route) => {
      const url = route.request().url();
      net.all.push(url);
      if (isLocalUrl(url)) return route.continue();
      net.external.push(url);
      return route.abort('blockedbyclient');
    });
    // Catch requests that bypass routing (e.g. websocket / service workers) via the event stream too.
    context.on('request', (req) => {
      const url = req.url();
      if (!isLocalUrl(url) && !net.external.includes(url)) net.external.push(url);
    });
    await use(context);
  },
});

export { expect };

export function requestsMatching(net: NetLog, re: RegExp): string[] {
  return net.all.filter((u) => re.test(u));
}

/** Readable text of everything in localStorage/sessionStorage/IndexedDB-names for leak checks. */
export async function storageDump(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const parts: string[] = [];
    for (const s of [window.localStorage, window.sessionStorage]) {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i)!;
        parts.push(k, s.getItem(k) ?? '');
      }
    }
    try {
      const dbs = (await indexedDB.databases?.()) ?? [];
      for (const d of dbs) parts.push(d.name ?? '');
    } catch {
      /* ignore */
    }
    try {
      if (document.cookie) parts.push(document.cookie);
    } catch {
      /* ignore */
    }
    return parts.join('\n');
  });
}

export type { BrowserContext, Page };
