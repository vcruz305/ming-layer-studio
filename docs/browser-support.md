# Browser support

Only one browser has been tested: **headless Google Chrome 155.0.8059.39 on Linux** (the output of
`/usr/bin/google-chrome --version`). Every other browser, OS and device below is **untested**. Untested does not
mean unsupported. It means nothing in this project has verified it yet.

## Tested

| Environment | Version tested | Viewport | What was exercised |
| --- | --- | --- | --- |
| Google Chrome, headless, Linux | 155.0.8059.39 | Desktop 1440 x 900 | Demo mode, vectorization (Web Worker + WASM), SVG / ZIP / ORA / project export. |
| Google Chrome, headless, Linux (mobile viewport) | 155.0.8059.39 | 412 x 915 viewport | Demo-mode screenshot captured at this size. No full mobile workflow record yet. |

Test records:

- **Demo mode:** the screenshots in the [README](../README.md#try-it) were taken in Chrome 155 at the
  desktop and mobile sizes above.
- **Vectorization:** `bench/results/vectorize.md`. A production build of the real `src/` modules, run in headless
  Chrome 155: 115 layer-and-preset records, 3 timed runs each, real worker and WASM. The bench header reports the
  browser as "Headless Chrome 155.0.0.0", which is the same major version as the binary.
- **Export:** `bench/results/export.md`. SVG in three modes checked by `validateSvg` and static Inkscape-attribute
  checks; each file reopened in a fresh Chrome page; ZIP and ORA checked; a project save and load compared field
  by field.
- **Connection wizard:** opened in Chrome 155 with the default loopback examples shown. No endpoint was tested and no
  request was made from the wizard in that check. A connection test against a real or fake bridge has not been recorded.

## Not tested

| Browser / environment | Status |
| --- | --- |
| Chrome on Windows or macOS | Untested. |
| Microsoft Edge (desktop) | Untested. Chromium-based, but not verified. |
| Firefox (desktop) | Untested. |
| Safari (macOS) | Untested. |
| Chrome on Android (real device) | Untested. Only a 412 x 915 desktop-Chrome viewport was checked. |
| Safari on iOS | Untested. |

## Feature by feature

| Feature | Chrome 155, Linux | Other browsers |
| --- | --- | --- |
| Demo mode | Tested (desktop and mobile emulation) | Untested |
| Vectorize (Web Worker + WASM) | Tested (headless, production bundle) | Untested |
| SVG / ZIP / ORA / `.mlsproj` export | Tested (headless, production bundle) | Untested |
| Generate, direct to an endpoint on another origin | Not tested | Untested |
| Connection test (Test connection button) | Not recorded | Untested |
| Generate through the bridge (same-origin, `--static`) with a real model | Not tested | Untested |
| Decompose from the UI with a real model | Not tested. The bundled demos are precomputed. Real-model decompositions were run from the Spark itself (see [api.md](api.md#verified-against-the-real-model)), not through the browser UI. | Untested |
| Local Network Access prompt (HTTPS Pages site to `http://127.0.0.1`) | **To be verified in the release test.** Do not rely on the direct route until that test is recorded. | Untested |

## Environments

| Environment | Version tested | Notes |
| --- | --- | --- |
| Linux host with headless Chrome 155 | Kernel 6.8.0-39-generic | Browser tests above. |
| NVIDIA DGX Spark (GB10) with the bridge and real models | Bridge `ming-bridge 0.1.0` | Real-model runs, bf16, eager attention. See [demos.md](demos.md) and [api.md](api.md#verified-against-the-real-model). |
| Other NVIDIA GPUs | Untested | |
| macOS, Windows (native or WSL2) | Untested | |
| vLLM-Omni server | Not tested | Only the bridge was run against real models. See [api.md](api.md). |

## Recording a new result

Add a row only with a test record. A record needs:

- Browser name, exact version (for Chrome, the output of `google-chrome --version`), and OS.
- Whether the app was loaded from the Pages URL or from a same-origin bridge (`--static`).
- The endpoint type and the connection-test status (see [connect.md](connect.md)).
- Pass or fail for a generate, decompose, vectorize and export run, with the demo assets and with one real image.
- For a Local Network Access result, the exact permission prompt and what the browser reported.

Report issues with the browser version and the steps to reproduce.

The Playwright suite in `tests/e2e/` is not part of CI (CI runs lint, typecheck, unit tests and the build). Run it
locally with `npm run test:e2e`.
