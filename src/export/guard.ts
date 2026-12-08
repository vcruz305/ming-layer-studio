// Leak guard and metadata scrubbing (owner A5). Everything that leaves the app as a file passes through here.
import type { StudioDoc } from '../types';
import { useConnection } from '../state/connection';
import { sniffMime } from './png';

/** Namespace URIs that are part of SVG/XLink/Inkscape syntax, not endpoints. Nothing else may contain a scheme.
 *  The Inkscape URI is declared on every SVG export root (svg.ts), so omitting it blocked every default ZIP. */
const ALLOWED_URIS = [
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'http://www.inkscape.org/namespaces/inkscape',
];

const CREDENTIAL_RE = /apikey|api[_-]key|authorization|bearer\s/i;
const URL_RE = /https?:\/\//i;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LOCALHOST_RE = /localhost/i;
// IPv4 in private/loopback ranges, as a whole dotted quad (not a fragment of a decimal or path number).
const PRIVATE_IP_PATTERN =
  '(?<![\\d]\\.?)(?:10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}|192\\.168\\.\\d{1,3}\\.\\d{1,3}|127\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})(?!\\.?\\d)';
const PRIVATE_IP_RE = new RegExp(PRIVATE_IP_PATTERN);

const REDACTED = '[credential removed]';

/** Current endpoint values held in memory: API keys, base URLs and their hostnames. */
export function collectSecrets(): string[] {
  const st = useConnection.getState();
  const out = new Set<string>();
  for (const ep of [st.design, st.layer]) {
    if (!ep) continue;
    if (ep.apiKey) out.add(ep.apiKey);
    if (ep.baseUrl) {
      out.add(ep.baseUrl);
      try {
        out.add(new URL(ep.baseUrl).hostname);
      } catch {
        /* not a parseable URL; the string itself is already recorded */
      }
    }
  }
  return [...out].filter((s) => s.length >= 4);
}

/** Redacts URLs, loopback/private hosts, credentials and known secrets from free user text. */
export function scrubText(s: string, secrets: string[]): string {
  let t = s
    .replace(/https?:\/\/[^\s"'<>]*/gi, '[link removed]')
    .replace(/localhost/gi, '[host removed]')
    .replace(new RegExp(PRIVATE_IP_PATTERN, 'g'), '[address removed]')
    .replace(/bearer\s+\S+/gi, REDACTED)
    .replace(/apikey|api[_-]key|authorization/gi, REDACTED);
  for (const secret of secrets) t = t.split(secret).join(REDACTED);
  return t;
}

/** Copy of the doc with free-text metadata (names, prompts, text content) scrubbed. Geometry/pixels untouched. */
export function scrubDocText(doc: StudioDoc, secrets: string[]): StudioDoc {
  const s = (x: string) => scrubText(x, secrets);
  const meta = doc.meta;
  return {
    ...doc,
    name: s(doc.name),
    ...(doc.source ? { source: { ...doc.source, name: s(doc.source.name) } } : {}),
    layers: doc.layers.map((l) => ({
      ...l,
      name: s(l.name),
      ...(l.text ? { text: { ...l.text, text: s(l.text.text) } } : {}),
      ...(l.provenance?.prompt !== undefined
        ? { provenance: { ...l.provenance, prompt: s(l.provenance.prompt) } }
        : {}),
    })),
    meta: {
      ...meta,
      ...(meta.generation ? { generation: { ...meta.generation, prompt: s(meta.generation.prompt) } } : {}),
      ...(meta.decomposition
        ? { decomposition: { ...meta.decomposition, prompt: s(meta.decomposition.prompt) } }
        : {}),
    },
  };
}

function latin1(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return out;
}

export interface GuardOptions {
  /** Exports (strict): also forbid URLs, localhost and private IPv4 and credential-looking tokens.
   *  Project files (non-strict): only configured secret values are forbidden, since user prompts may legitimately contain text. */
  strict: boolean;
  secrets: string[];
}

/** Returns the reasons this entry must not be written. Empty array = clean. */
export function findLeaks(bytes: Uint8Array, opts: GuardOptions): string[] {
  const isBinary = sniffMime(bytes) !== null;
  let text = isBinary ? latin1(bytes) : new TextDecoder('utf-8').decode(bytes);
  const problems: string[] = [];
  if (opts.strict) {
    // Only an exact namespace token is exempt: the next character must end the URI (quote, space, '>', ...).
    // A longer URL that merely starts with a namespace string stays a URL.
    for (const allowed of ALLOWED_URIS) text = text.replace(new RegExp(escapeRe(allowed) + '(?![\\w.~/%-])', 'g'), '');
    if (CREDENTIAL_RE.test(text)) problems.push('credential-like token');
    if (URL_RE.test(text)) problems.push('URL');
    if (LOCALHOST_RE.test(text)) problems.push('localhost reference');
    if (!isBinary && PRIVATE_IP_RE.test(text)) problems.push('private IPv4 address');
  }
  for (const secret of opts.secrets) {
    if (text.includes(secret)) problems.push('configured endpoint or key value');
  }
  return problems;
}

/** Throws if any entry would leak an endpoint or key. Call on the final entry map, right before zipping. */
export function assertArchiveClean(entries: Map<string, Uint8Array>, opts: GuardOptions): void {
  const failures: string[] = [];
  for (const [name, bytes] of entries) {
    const problems = findLeaks(bytes, opts);
    if (problems.length) failures.push(name + ': ' + problems.join(', '));
  }
  if (failures.length) {
    throw new Error('Export blocked, it would contain endpoint or key material (' + failures.join('; ') + ')');
  }
}
