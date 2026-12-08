// Address-space helpers for Chrome Local Network Access (LNA). No imports: shared by net.ts and errors.ts.
// Ranges follow https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
export type AddressSpace = 'loopback' | 'local' | 'public';

/** Parse a URL string; null when invalid. */
export function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** Classify a URL's host into LNA address space. `.local` mDNS names and RFC1918/link-local/ULA are 'local'. */
export function addressSpaceOfUrl(u: URL): AddressSpace {
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || /^127\./.test(h)) return 'loopback';
  if (
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^\[f[cd]/.test(h) || // IPv6 ULA fc00::/7
    /^\[fe[89ab]/.test(h) || // IPv6 link-local fe80::/10
    h.endsWith('.local')
  ) {
    return 'local';
  }
  return 'public';
}

/** The current document URL when running in a browser; null in Node tests. */
export function currentPage(): URL | null {
  const loc = (globalThis as { location?: { href?: string } }).location;
  if (!loc || typeof loc.href !== 'string') return null;
  return parseUrl(loc.href);
}

/**
 * `targetAddressSpace` is declared only for https pages reaching an http local/loopback target,
 * as Chrome's guide requires (mixed-content exemption + DNS address-space check).
 */
export function targetAddressSpaceFor(url: URL, page: URL | null): 'loopback' | 'local' | undefined {
  if (!page || page.protocol !== 'https:' || url.protocol !== 'http:') return undefined;
  const space = addressSpaceOfUrl(url);
  return space === 'public' ? undefined : space;
}

/** https page -> plain http on a public host: browsers block this outright (mixed content). */
export function isMixedContentBlocked(url: URL, page: URL | null): boolean {
  return !!page && page.protocol === 'https:' && url.protocol === 'http:' && addressSpaceOfUrl(url) === 'public';
}
