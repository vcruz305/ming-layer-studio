<p align="center">
  <img src="docs/assets/header.svg" alt="Ming Layer Studio: Your images. Your layers. Your hardware." width="100%">
</p>

# Ming Layer Studio

**Your images. Your layers. Your hardware.**

Ming Layer Studio is a browser-based editor for layered images. Generate a visual design or split a
flattened image into editable RGBA layers with the open Ming-Image models, then edit those layers,
trace them to vector paths, and export layered files. The app runs in your browser. Your images go
only to the inference endpoint you configure, on your own machine or your own server.

Layered image editing is getting attention; this is an open, local-first option.

> Ming Layer Studio is an independent community project. It is not an official inclusionAI product
> and is not affiliated with inclusionAI or Google.

## Try it

**Live app:** <https://vcruz305.github.io/ming-layer-studio/>

Demo mode needs no setup. Open the app and choose a demo from the demo picker. The demo layers are
precomputed and bundled with the app, so you can edit, vectorize and export them without a GPU or an
endpoint.

## Features

- **Generate:** text-to-image with Ming-Image-0.2-Design through your endpoint.
- **Decompose:** split a flattened image into transparent RGBA layers with Ming-Image-0.2-Design-Layer.
- **Bounding-box extraction:** draw boxes on the source and extract those objects as layers.
- **Edit:** move, rotate and scale layers, reorder them, change opacity and visibility, recolour with
  tint, and undo or redo.
- **Exploded view:** pull the layers apart in 3D to check overlaps and stacking.
- **Source compare:** compare the layers against the original image.
- **Vectorize:** trace any layer to SVG paths in a Web Worker with VTracer. Presets: logo, flat, pixel,
  detailed, photo.
- **Layered SVG export:** raster, hybrid or full-vector modes. See [docs/svg-export.md](docs/svg-export.md).
- **Other exports:** PNG (flattened or per layer), ZIP (layers, composite, SVGs and a manifest without
  keys), and OpenRaster (ORA).
- **Project files:** save and reopen your work as `.mlsproj`.

## Quick start: connect your local AI

The app needs an inference endpoint. Pick one of three ways to connect. Full details and troubleshooting
are in [docs/connect.md](docs/connect.md).

1. **Direct from the Pages site to a local server.** Run a vLLM-Omni server on your machine, for example
   at `http://127.0.0.1:8091/v1`. Allow Chrome's *Local Network Access* prompt when it appears, and make
   sure your server sends `Access-Control-Allow-Origin: https://vcruz305.github.io`.
2. **Trusted HTTPS endpoint.** Put your server behind HTTPS and authentication (for example a reverse
   proxy), then use its URL, such as `https://ming.example.com/v1`. Browsers block an HTTPS page from
   calling plain `http://` endpoints, so this is the route for servers on another machine.
3. **Bridge, same-origin (fallback).** The optional bridge wraps the Ming-Image code and can serve the app
   from the same origin, which avoids CORS and the permission prompt:

   ```bash
   npm run build:local
   python3 bridge/ming_bridge.py --model layer \
     --model-path inclusionAI/Ming-Image-0.2-Design-Layer \
     --ming-repo /path/to/Ming-Image \
     --static dist
   ```

   Setup and the flag reference are in [docs/bridge.md](docs/bridge.md). Run
   `python3 bridge/ming_bridge.py --help` for the flags in your checkout.

Endpoint protocols and HTTP routes are documented in [docs/api.md](docs/api.md).

## Privacy

- Your images and prompts go only to the endpoint you configure. The app has no backend of its own.
- API keys are kept in memory only. They are never written to exports or logs. Saving the endpoint
  configuration is an explicit opt-in.
- Do not expose an unauthenticated inference server to the public internet. For a remote GPU box, use an
  SSH tunnel. See [SECURITY.md](SECURITY.md).

## What Ming does, and what this app does

| Ming-Image models | This app |
| --- | --- |
| Generate visual designs from a prompt (Ming-Image-0.2-Design). | Connects to your endpoint, sends prompts and parameters, and keeps the results. |
| Decompose a flattened design into transparent RGBA layers (Ming-Image-0.2-Design-Layer). | Places the layers on a canvas and lets you edit them. |
| Output raster images. Ming does **not** output SVG. | Traces layers to vector paths (VTracer, in your browser) and assembles layered SVG files. |
| Run inference on your GPU. | Runs everything else in your browser: editing, vectorization, SVG assembly and export. |

## Limitations

- Decomposition quality depends on the model and the input. Check the layers before you rely on them.
- Vector tracing approximates the image. Gradients, soft shadows and fine texture are simplified in vector
  output. See [docs/svg-export.md](docs/svg-export.md).
- The models need a CUDA GPU. The validated configuration on the model cards is one CUDA GPU with 80 GiB
  VRAM. Speed and memory on other hardware: TBD (measured at release).

## Browser compatibility

| Browser | Status |
| --- | --- |
| Chrome (desktop) | TBD (measured at release) |
| Microsoft Edge (desktop) | TBD (measured at release) |
| Firefox (desktop) | TBD (measured at release) |
| Safari (macOS) | TBD (measured at release) |

Full table and test method: [docs/browser-support.md](docs/browser-support.md).

## Development

Requirements: Node.js 22.12 or newer (CI uses Node 24).

```bash
npm ci
npm run dev            # Vite dev server
npm run lint           # oxlint
npm run typecheck      # tsc -b --noEmit
npm test               # Vitest
npm run test:e2e       # Playwright
npm run build          # production build, base path /ming-layer-studio/ (GitHub Pages)
npm run build:local    # production build with base path / (bridge and local preview)
npm run preview        # serve the built app locally
```

The architecture and source map are in [docs/architecture.md](docs/architecture.md).

## Documentation

- [Connect your local AI](docs/connect.md): connection strategies, CORS, Local Network Access, troubleshooting
- [Running the bridge](docs/bridge.md)
- [SVG export and vectorization](docs/svg-export.md)
- [Architecture](docs/architecture.md)
- [Browser compatibility](docs/browser-support.md)
- [API reference](docs/api.md)

## Contributing

Issues and pull requests are welcome. Before you open a pull request, run `npm run lint`,
`npm run typecheck`, `npm test` and `npm run build`. The same checks run in CI on every pull request.
Keep changes focused, and do not commit model weights or API keys.

Security problems: report them privately through the repository's **Security** tab. See
[SECURITY.md](SECURITY.md).

## Credits

- Models: [Ming-Image-0.2-Design](https://huggingface.co/inclusionAI/Ming-Image-0.2-Design) and
  [Ming-Image-0.2-Design-Layer](https://huggingface.co/inclusionAI/Ming-Image-0.2-Design-Layer) by
  inclusionAI. Inference code: [inclusionAI/Ming-Image](https://github.com/inclusionAI/Ming-Image).
- Vectorization: [VTracer](https://github.com/visioncortex/vtracer) (MIT).
- Other dependencies are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

Ming Layer Studio is released under the [MIT License](LICENSE). Model weights are not included in this
repository and are governed by their own model licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
