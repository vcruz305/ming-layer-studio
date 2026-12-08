# Browser compatibility

Status: **TBD (measured at release).** Nothing in this table has been tested yet. The lead fills it in
after the release test pass. Do not treat blank cells as support.

## Browsers

| Browser | Version tested | Demo mode | Generate (direct) | Generate (bridge, same-origin) | Vectorize (Web Worker + WASM) | SVG / ZIP / ORA export | Local Network Access prompt | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chrome (desktop) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| Microsoft Edge (desktop) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| Firefox (desktop) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| Safari (macOS) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| Chrome (Android) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| Safari (iOS) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |

## Operating systems and hardware

| Environment | Version tested | Notes |
| --- | --- | --- |
| Linux (x86_64) with NVIDIA GPU (bridge / vLLM-Omni server) | TBD | TBD |
| macOS | TBD | TBD |
| Windows (WSL2 or native) | TBD | TBD |

## How this is measured

Record the following for each row before filling it in:

- Browser version and OS.
- Whether the app was loaded from the Pages URL or from a same-origin bridge.
- The endpoint type and the connection test status (see [connect.md](connect.md)).
- Pass or fail for a generate, decompose, vectorize and export run with the demo assets and with one
  real image.

Please do not add claims without a test record. Report issues with the browser version and the steps
to reproduce.
