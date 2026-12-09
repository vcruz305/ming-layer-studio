import { useState } from 'react';
import { useConnection } from '../state/connection';
import type { Capabilities, ConnStatus, ConnTest, EndpointConfig, Protocol } from '../types';
import { errorMessage } from './jobs';
import { Icon } from './icons';
import { DOCS_API_URL, EXAMPLE_ENDPOINTS } from './links';
import { Button, Checkbox, Disclosure, Field, INPUT_CLASS, Modal, Notice, NumberInput, SELECT_CLASS, Spinner, StatusDot, cx } from './ui';
import { useUi } from './ui-store';

const PROTOCOLS: { value: Protocol; label: string; hint: string }[] = [
  { value: 'vllm-omni', label: 'vLLM-Omni (chat completions)', hint: 'Ming served through vLLM-Omni’s chat-completions protocol.' },
  { value: 'ming-bridge', label: 'Ming bridge', hint: 'The bridge in this project. Covers generation, layers, boxes and rig.' },
  { value: 'openai-images', label: 'OpenAI-compatible images', hint: '/v1/images/generations. Generation and editing only.' },
];

const STATUS_LABEL: Record<ConnStatus, string> = {
  ok: 'Connected',
  cors: 'Blocked by CORS',
  'lna-denied': 'Local network access denied',
  unreachable: 'Endpoint unreachable',
  auth: 'Authentication failed',
  timeout: 'Timed out',
  'mixed-content': 'Blocked as mixed content',
  'http-error': 'Server returned an error',
  'bad-response': 'Unexpected response',
};

type Which = 'design' | 'layer';

export function ConnectionWizard() {
  const open = useUi((s) => s.dialog === 'connection');
  const closeDialog = useUi((s) => s.closeDialog);
  const design = useConnection((s) => s.design);
  const layer = useConnection((s) => s.layer);
  const shared = useConnection((s) => s.shared);
  const persist = useConnection((s) => s.persist);
  const lastTest = useConnection((s) => s.lastTest);
  const setEndpoint = useConnection((s) => s.setEndpoint);
  const setShared = useConnection((s) => s.setShared);
  const setPersist = useConnection((s) => s.setPersist);
  const [testing, setTesting] = useState<Which | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const pageIsHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';

  async function runTest(which: Which) {
    setTesting(which);
    setTestError(null);
    try {
      await useConnection.getState().test(which);
    } catch (e) {
      setTestError(errorMessage(e));
    } finally {
      setTesting(null);
    }
  }

  return (
    <Modal open={open} onClose={closeDialog} title="Connect Your Local AI" width="max-w-2xl" footer={<Button variant="primary" onClick={closeDialog}>Done</Button>}>
      <div className="flex flex-col gap-5">
        <p className="text-sm text-ink-300">
          Ming Layer Studio has no server of its own. Requests go straight from this browser to the endpoint you run. Nothing is generated until you start a job.
        </p>

        <Checkbox
          label="Use one server for both design and layer models"
          checked={shared}
          onChange={(e) => setShared(e.target.checked)}
        />

        <EndpointSection
          which="design"
          title="Design endpoint"
          hint="Used for Generate and whole-image AI edit."
          cfg={design}
          tested={lastTest.design}
          busy={testing === 'design'}
          pageIsHttps={pageIsHttps}
          onTest={() => runTest('design')}
          onPatch={(p) => setEndpoint('design', p)}
          onPickModel={(m) => setEndpoint('design', { model: m })}
        />

        {!shared && (
          <EndpointSection
            which="layer"
            title="Layer endpoint"
            hint="Used for Decompose (auto, semantic, rig, boxes)."
            cfg={layer}
            tested={lastTest.layer}
            busy={testing === 'layer'}
            pageIsHttps={pageIsHttps}
            onTest={() => runTest('layer')}
            onPatch={(p) => setEndpoint('layer', p)}
            onPickModel={(m) => setEndpoint('layer', { model: m })}
          />
        )}
        {shared && <p className="text-xs text-ink-400">Layer decomposition uses the design endpoint above. Untick “one server” to configure it separately.</p>}

        {testError && (
          <Notice tone="error" title="Test could not run">
            {testError}
          </Notice>
        )}

        <Checkbox
          label="Remember settings on this device (not the API key)"
          checked={persist}
          onChange={(e) => setPersist(e.target.checked)}
        />

        <Disclosure title="Troubleshooting connections">
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm text-ink-300 marker:text-ink-500">
            <li>
              <strong className="text-ink-100">HTTPS page, HTTP endpoint.</strong> The hosted studio runs over HTTPS. Browsers allow requests to <code>localhost</code> from HTTPS pages, but a LAN address such as <code>192.168.x.x</code> is a different origin. Chrome and Chromium may show a “Local network access” prompt the first time: allow it. Other browsers can block the request outright.
            </li>
            <li>
              <strong className="text-ink-100">CORS.</strong> The endpoint must answer with <code>Access-Control-Allow-Origin</code> for this site’s origin:{' '}
              <code className="break-all">{typeof window !== 'undefined' ? window.location.origin : 'this site'}</code>. Add it to the bridge’s allowed origins. Avoid wildcard origins on any server that takes an API key.
            </li>
            <li>
              <strong className="text-ink-100">Mixed content.</strong> An <code>http://</code> endpoint on an <code>https://</code> page is mixed content. Serve the endpoint over HTTPS (for example behind a reverse proxy with a certificate), or use a local address.
            </li>
            <li>
              <strong className="text-ink-100">Fallback: same-origin mode.</strong> Start the bridge with <code>--static</code> pointing at a build of this app, then open the studio from the bridge’s own address. Requests are then same-origin, so CORS and mixed content don’t apply.
            </li>
            <li>
              <strong className="text-ink-100">Keep it private.</strong> Never expose an unauthenticated server to the internet. Bind to <code>127.0.0.1</code> or a trusted LAN, set an API key, and use HTTPS for anything remote.
            </li>
          </ol>
          <a href={DOCS_API_URL} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-accent underline-offset-2 hover:underline">
            Bridge API reference (docs/api.md) <Icon name="external" className="h-3.5 w-3.5" />
          </a>
        </Disclosure>
      </div>
    </Modal>
  );
}

function EndpointSection({
  which,
  title,
  hint,
  cfg,
  tested,
  busy,
  pageIsHttps,
  onTest,
  onPatch,
  onPickModel,
}: {
  which: Which;
  title: string;
  hint: string;
  cfg: EndpointConfig;
  tested?: ConnTest;
  busy: boolean;
  pageIsHttps: boolean;
  onTest: () => void;
  onPatch: (p: Partial<EndpointConfig>) => void;
  onPickModel: (m: string) => void;
}) {
  const tone = tested ? (tested.ok ? 'ok' : 'bad') : 'idle';
  const plainHttp = cfg.baseUrl.startsWith('http://');
  return (
    <section aria-labelledby={`endpoint-${which}`} className="flex flex-col gap-3 rounded-lg border border-ink-700 bg-ink-900/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id={`endpoint-${which}`} className="text-sm font-semibold text-ink-100">
            {title}
          </h3>
          <p className="text-xs text-ink-400">{hint}</p>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-ink-400">
          <StatusDot tone={tone} label={tested ? (tested.ok ? 'connected' : 'failed') : 'not tested'} />
          {tested ? (tested.ok ? 'Connected' : STATUS_LABEL[tested.status]) : 'Not tested'}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Base URL" className="sm:col-span-2" hint={<>Example: <code>{EXAMPLE_ENDPOINTS.local}</code></>}>
          <input
            type="url"
            className={INPUT_CLASS}
            value={cfg.baseUrl}
            placeholder={EXAMPLE_ENDPOINTS.local}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => onPatch({ baseUrl: e.target.value.trim() })}
          />
        </Field>
        <Field label="Protocol" hint={PROTOCOLS.find((p) => p.value === cfg.protocol)?.hint}>
          <select className={SELECT_CLASS} value={cfg.protocol} onChange={(e) => onPatch({ protocol: e.target.value as Protocol })}>
            {PROTOCOLS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Model" hint="Filled from the server after a test, or type one.">
          <input
            list={`models-${which}`}
            className={INPUT_CLASS}
            value={cfg.model ?? ''}
            placeholder="Server default"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onPatch({ model: e.target.value || undefined })}
          />
          <datalist id={`models-${which}`}>
            {(tested?.models ?? []).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
        <Field label="API key" hint="Kept in memory only. Never saved, logged or exported.">
          <input
            type="password"
            className={INPUT_CLASS}
            value={cfg.apiKey ?? ''}
            placeholder="Only if the server requires one"
            autoComplete="new-password"
            onChange={(e) => onPatch({ apiKey: e.target.value || undefined })}
          />
        </Field>
        <Field label="Timeout (seconds)">
          <NumberInput value={Math.round(cfg.timeoutMs / 1000)} min={5} max={3600} step={1} onCommit={(v) => onPatch({ timeoutMs: v * 1000 })} />
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Per request. Layer decomposition at 1024 can take 10-15 min.
          </p>
        </Field>
      </div>

      {pageIsHttps && plainHttp && (
        <Notice tone="warn" title="Plain HTTP from an HTTPS page">
          Browsers may block this request. See “HTTPS page, HTTP endpoint” under troubleshooting.
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={busy || !cfg.baseUrl} onClick={onTest}>
          {busy ? (
            <>
              <Spinner /> Testing…
            </>
          ) : (
            <>
              <Icon name="refresh" /> Test connection
            </>
          )}
        </Button>
        <span className="text-xs text-ink-500">Only runs when you click. Nothing is contacted on page load.</span>
      </div>

      {tested ? (
        <TestResult test={tested} onPickModel={onPickModel} />
      ) : (
        <p className="text-xs text-ink-500">Not tested in this session.</p>
      )}
    </section>
  );
}

function TestResult({ test, onPickModel }: { test: ConnTest; onPickModel: (m: string) => void }) {
  return (
    <Notice tone={test.ok ? 'ok' : 'error'} title={test.ok ? 'Connected' : STATUS_LABEL[test.status]}>
      <p>{test.message}</p>
      {test.hint && <p className="mt-1 text-ink-300">{test.hint}</p>}
      <p className="mt-1 text-xs text-ink-400 tabular-nums">
        {test.latencyMs !== undefined ? `${test.latencyMs} ms` : ''}
        {test.models ? ` · ${test.models.length} model${test.models.length === 1 ? '' : 's'}` : ''}
      </p>
      {test.models && test.models.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Models on this server">
          {test.models.slice(0, 16).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onPickModel(m)}
              className="rounded border border-ink-600 bg-ink-900 px-2 py-0.5 font-mono text-[11px] text-ink-200 hover:border-accent hover:text-accent"
            >
              {m}
            </button>
          ))}
        </div>
      )}
      {test.capabilities && <CapabilityList caps={test.capabilities} />}
    </Notice>
  );
}

function CapabilityList({ caps }: { caps: Capabilities }) {
  const flags: [string, boolean][] = [
    ['Generate', caps.generate],
    ['Edit', caps.edit],
    ['Decompose', caps.decompose],
    ['Boxes', caps.bbox],
    ['Rig', caps.rig],
  ];
  return (
    <div className="mt-3 flex flex-col gap-2 text-xs">
      <div className="flex flex-wrap gap-1.5">
        {flags.map(([label, on]) => (
          <span key={label} className={cx('rounded px-1.5 py-0.5', on ? 'bg-accent/15 text-accent' : 'bg-ink-700 text-ink-500 line-through')}>
            {label}
          </span>
        ))}
      </div>
      {(caps.maxLayers !== undefined || (caps.buckets && caps.buckets.length > 0)) && (
        <p className="text-ink-400">
          {caps.maxLayers !== undefined ? `Up to ${caps.maxLayers} layers` : ''}
          {caps.maxLayers !== undefined && caps.buckets && caps.buckets.length > 0 ? ' · ' : ''}
          {caps.buckets && caps.buckets.length > 0 ? `buckets ${caps.buckets.join(', ')}` : ''}
        </p>
      )}
      {caps.notes.map((n) => (
        <p key={n} className="text-ink-400">
          {n}
        </p>
      ))}
    </div>
  );
}
