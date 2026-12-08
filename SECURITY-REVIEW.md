# Security review — Ming Layer Studio (initial, contract v1 + current tree)

Scope: `src/types.ts`, `src/state/contract.ts`, `INTERFACES.md`, and the implementations as landed by A1–A5
(`src/providers/*`, `src/state/connection.ts`, `src/export/sanitize.ts`, `src/export/archive.ts`,
`src/persistence/read.ts`, `bridge/ming_bridge.py`). Status tags: **OK** = verified by a test or code read in this review;
**GAP** = a defect or contract conflict; **CHECK** = needs an integration-time test (listed in §7).

## 1. Credential handling

- **OK** — Key travels only in `Authorization: Bearer` (`src/providers/net.ts`); URL query keys are never produced, and
  `net.ts` rejects URLs with userinfo (`username`/`password`).
- **OK** — Redirects are refused when a key is set (`net.ts`), so a redirect cannot forward `Authorization` cross-origin.
- **OK** — `src/state/connection.ts` writes persisted fields via an explicit allow-list that excludes `apiKey`.
- **GAP (contract conflict)** — `src/types.ts` `EndpointConfig.apiKey` comment says "memory only **unless user opts in**",
  but `contract.ts` says "API keys live in memory only". No opt-in path exists in the code. **Proposal:** delete the
  opt-in wording from `types.ts` (keys are never persisted); if opt-in is wanted later, it needs its own design review.
- **GAP (type hazard)** — `EndpointConfig` is one object containing `apiKey` and `baseUrl`/`protocol`. The persist
  path is safe only because of the explicit field list. **Proposal:** split into `EndpointSettings` (persistable) and
  `EndpointSecret` (memory-only) types so the compiler enforces it.
- **CHECK** — Exported ZIP/ORA/PNG/SVG and `.mlsproj` never contain a key or endpoint URL (`exportZip` guard runs over the
  exact bytes; the e2e `connection.spec` checks storage, URL, console, and request URLs for the synthetic key).

## 2. User-initiated network only

- **OK** — `connection.spec` asserts no bridge traffic before the user clicks Test; `load.spec` asserts no external and no
  inference-looking requests on load. Playwright blocks all non-loopback requests in the harness.
- **CHECK** — Demo loading (`public/demos/`) must be same-origin only; no CDN fonts or analytics in `index.html`.
  Grep for `https?://` outside `assets/` found none in the scaffold; re-run at integration.

## 3. LNA / CORS strategy (against the Chrome guide)

Per the guide: an `https://` page reaching `127.0.0.1` needs the **`loopback-network`** permission; RFC1918 needs
**`local-network`**; `fetch` must declare `targetAddressSpace`; the deprecated PNA headers are not required.

- **OK** — `net.ts`/`space.ts` set `targetAddressSpace` only for https-page → http-local targets. Permission queries use the
  granular names (`local-network`, `loopback-network`), never the legacy `local-network-access` (verified by grep).
- **OK (correction to my earlier hypothesis)** — The bridge still emits `Access-Control-Allow-Private-Network` (line 782).
  The guide says this is harmless but unnecessary. No change needed; do not treat it as a bug.
- **GAP (classification)** — `classifyFetchError` maps a closed loopback port to **"Blocked by CORS"** in the live app
  (observed in e2e `connection.spec` "closed port"). Browsers do not distinguish refused connections from CORS failures for
  cross-origin fetches. **Proposal:** when the target is cross-origin and the error is a bare `TypeError`, show a combined
  message ("Could not reach … — check it is running, then check CORS/allowed origins") and keep the specific label only
  when a preflight response was actually observed.
- **CHECK** — Deployed origin `https://…github.io` → `http://127.0.0.1` must trigger the permission prompt; the guide
  says `localhost` pages bypass LNA. Playwright cannot grant `loopback-network` by name in this version, so the deployed
  run will need a manual or profile-level permission setup. Document this in the test README.
- **CHECK** — Permission `denied` state renders remediation UI (`errors.ts` `queryPermission`), and no request is fired on
  page load when the state is `prompt` (guide step 1).

## 4. SVG injection (model output, project files, vector markup)

- **OK** — `src/export/sanitize.ts` is an allow-list tokenizer (only listed elements/attributes survive; `style`, `on*`,
  `href` other than `#id`, `<use>`, `<foreignObject>`, `<script>`, `<animate>`, DOCTYPE/entities are dropped). Verified by
  the corpus: 22 hostile files + 22 inline payloads (unquoted/slash-separated attrs, entity-encoded schemes, comments and
  CDATA hiding markup, namespaced `on*`, xhtml-namespace script, svg-in-data-URI) — **47/47 pass against the real module**.
  The checker fails a known-bad identity stub 22/22 and passes an allow-list stub.
- **GAP (contract)** — `INTERFACES.md` says `sanitizeSvgMarkup` takes markup with **no `<svg>` wrapper**, but
  inner markup that uses an `xlink:` prefix whose namespace is declared on the stripped root does not parse standalone.
  **Proposal:** the sanitizer should accept either wrapped SVG or inner markup, and namespace-qualify (or reject) prefixes
  it cannot resolve. Fixture `benign-02` now uses SVG2 `href` to stay valid.
- **CHECK** — `validateSvg(svg, 'vector')` must reject `<image>` and any `data:` substring; `validateSvg` is a second line
  of defence, so run both on export (demo.spec does this through the output file).
- **CHECK** — Layer `vector.svg` (`VectorData`) is re-sanitized on **load** (`persistence/project.ts`), not only on export.
  Verify with a `.mlsproj` containing a hostile `vector.svg` (fixture `malicious-project/*`).

## 5. Zip-slip and project load

- **OK** — `src/persistence/read.ts` rejects: unsafe paths (`..`, absolute, drive, backslash, empty segment via
  `isSafeArchivePath`), duplicate entries, names outside an allow-list, entry counts over `maxEntries` (2000), declared
  and actual uncompressed size over 500 MiB. Symlink entries have no filesystem effect because nothing is extracted to disk;
  they are read as opaque bytes and then fail the allow-list or validation.
- **OK** — `project.ts` bounds `MAX_LAYERS` (1000) and `MAX_DIM` (16384) and checks types through `vInt`/`vArr`.
- **GAP (corpus coverage)** — The zip corpus (`tests/unit/project-zip-corpus.test.ts`) is written to fail naive loaders
  (malformed and missing manifest must reject, not load empty). It was validated against stubs (naive 9 fail, checker 11
  pass). It has **not yet been run against the real `loadProject`** — the module imports `src/export/index.ts`, and the
  run result is in §8.
- **CHECK** — A decompressed-bomb fixture (high ratio) should fail on `maxBytes`, not on time. Add a generated fixture.

## 6. Bridge exposure (`bridge/ming_bridge.py`)

- **OK** — Default bind is loopback. `--api-key-file` with a minimum length of 16 characters, read once; no key on the
  command line. Routes take JSON bodies only; no path or command inputs. Size limits: `MAX_INPUT_SIDE` 4096,
  `MAX_OUTPUT_SIDE` 2048, `MAX_LAYERS` 10, `MAX_STEPS` 50, `MAX_CFG` 20, `MAX_PROMPT_CHARS` 8000, `MAX_QUEUE` 2, plus a
  `decode_data_url` byte cap. Preflight and `Vary: Origin` are set. Connection specs and `bridge-selftest` pass the
  401 (no key / wrong key), 200 (exact allowed origin), and preflight checks.
- **GAP (real defect, verified)** — `_gate` compares the **hostname only** (`same_origin`), so
  `http://127.0.0.1:<any port>` is treated as same-origin and served **without** an `--allow-origin` match.
  `bridge-selftest` "origin on another loopback port" returns **200** where 403 is required. Impact: any local web page
  (any port) that knows the key can drive GPU jobs; without a key configured it is also an open endpoint on that path.
  **Proposal (A1):** exact origin match against the allow-list (scheme+host+port), and a separate loopback-origin exemption
  only if explicitly requested. Also reject `Origin: null`.
- **GAP (test/bridge coupling)** — Defaults include `https://vcruz305.github.io` and `localhost:5173`, but not
  `127.0.0.1:4173` (the harness origin). Expected; the e2e harness passes `--allow-origin` explicitly.
- **CHECK** — Host header validation (DNS rebinding): requests with a non-loopback `Host:` must be refused. The
  `bridge-selftest` includes a Host check; confirm it passes once the origin fix lands.
- **CHECK** — Foreign listener on the default port: the harness now refuses a busy port rather than adopting it (the
  test-run bridge on 8799 belongs to another worker and was not touched).

## 7. Integration checklist (re-run at integration)

1. `npx vitest run tests/unit` — sanitize and zip corpora against real modules (must be green, no skips).
2. `bash tests/…` / `npx playwright test tests/e2e/bridge-selftest.spec.ts` — origin-port 403 must pass after the fix.
3. `npx playwright test tests/e2e/connection.spec.ts` — closed-port label per §3; key-leak check per §1.
4. `npx playwright test tests/e2e/demo.spec.ts` — hybrid and vector exports pass `expectSafe`; vector has zero `<image>`;
   reopened file renders.
5. `npx playwright test tests/e2e/decompose.spec.ts` — layers back-to-front; composite excluded; bbox prompt in 0..999.
6. `npx playwright test tests/e2e/mobile.spec.ts` — no horizontal overflow at 412px.
7. Grep: `https?://` outside `assets/`, `innerHTML`, `dangerouslySetInnerHTML`, `eval(`, `new Function(`, `localStorage` writes.
8. Deployed run: `PLAYWRIGHT_BASE_URL=https://vcruz305.github.io/ming-layer-studio/ npm run test:e2e` after LNA prompt setup.
