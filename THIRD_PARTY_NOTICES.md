# Third-party notices

Ming Layer Studio is MIT licensed (see [LICENSE](LICENSE)). It depends on the
third-party software below. Each is used under its own license, reproduced or
linked here. Versions are the ones pinned in `package-lock.json`.

## Runtime dependencies (bundled into the app)

| Package | Version | License | Copyright |
| --- | --- | --- | --- |
| [react](https://github.com/facebook/react) / react-dom | 19.x | MIT | Copyright (c) Meta Platforms, Inc. and affiliates |
| [zustand](https://github.com/pmndrs/zustand) | 5.x | MIT | Copyright (c) 2019 Paul Henschel |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.x | MIT | Copyright (c) 2026 Arjun Barrett |
| [VTracer](https://github.com/visioncortex/vtracer) (vectorization, WASM build) | 1.x | MIT | Copyright (c) 2024 TSANG, Hao Fung |

## Build and development tools (not shipped in the app bundle)

| Package | License |
| --- | --- |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) (`tailwindcss`, `@tailwindcss/vite`) | MIT |
| [Vite](https://github.com/vitejs/vite) | MIT |
| [Vitest](https://github.com/vitest-dev/vitest), [Playwright](https://github.com/microsoft/playwright), [TypeScript](https://github.com/microsoft/typescript), [oxlint](https://github.com/oxc-project/oxc) | see each project's license |

The full text of each license is in the package's own distribution
(`node_modules/<package>/LICENSE`) after `npm ci`.

## Models (not bundled)

No model weights are included in this repository or in the built app.

- **Ming-Image-0.2-Design** (visual-design generation) —
  <https://huggingface.co/inclusionAI/Ming-Image-0.2-Design>. The model card
  states: "This model is released under the MIT License."
- **Ming-Image-0.2-Design-Layer** (editable layer decomposition) —
  <https://huggingface.co/inclusionAI/Ming-Image-0.2-Design-Layer>. The model
  card states: "This model is released under the MIT License."
- Inference code: <https://github.com/inclusionAI/Ming-Image> (MIT License).

Ming Layer Studio is an independent community project. It is not an official
inclusionAI product and is not affiliated with inclusionAI or Google.

## Demo assets

The precomputed demo layers shipped under `public/demos/` were produced locally
with the Ming models above. Their generation settings and provenance are recorded
in `demo-src/`. Check that directory for the exact model revisions used.
