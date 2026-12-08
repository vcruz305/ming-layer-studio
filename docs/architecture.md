# Architecture

Ming Layer Studio is a client-side React app. The browser does all editing, vectorization
and export. Model inference happens only on an endpoint you configure. The app has no backend
of its own, and GitHub Pages only serves the static files.

## Components

```mermaid
flowchart LR
    subgraph Browser["Browser (your machine)"]
        direction TB
        UI["React UI<br/>src/App.tsx, src/components/"]
        Canvas["Canvas workspace<br/>src/canvas/"]
        Store[("Editor store (zustand)<br/>src/state/store.ts<br/>+ connection store<br/>src/state/connection.ts")]
        Providers["Providers<br/>src/providers/<br/>vllm-omni · openai-images · ming-bridge"]
        Worker["Vectorize worker + WASM (VTracer)<br/>src/workers/, src/vectorization/"]
        Export["Exporters<br/>src/export/<br/>PNG · ZIP · ORA · SVG · .mlsproj"]
        Persist["Project files<br/>src/persistence/"]

        UI --> Canvas
        UI --> Store
        Canvas --> Store
        UI --> Providers
        UI --> Worker
        UI --> Export
        Export --> Persist
        Worker --> Store
        Providers --> Store
    end

    Providers -- "HTTP(S) JSON<br/>images and prompts<br/>(only the endpoint you configure)" --> VLLM
    Providers --> Bridge

    subgraph Endpoint["Your endpoint"]
        direction TB
        VLLM["vLLM-Omni server"]
        Bridge["Optional bridge<br/>bridge/ming_bridge.py"]
    end

    VLLM --> Models
    Bridge --> Models
    Models[("Local Ming models<br/>Ming-Image-0.2-Design<br/>Ming-Image-0.2-Design-Layer")]

    Pages["GitHub Pages<br/>(serves static files only)"]
    Pages -. "delivers the app bundle" .-> Browser

    classDef ext fill:#1f2937,stroke:#6b7280,color:#e5e7eb;
    class Pages ext;
```

Reading the diagram:

- **Browser app.** React renders the UI. The editor store (zustand) holds the document, layers,
  view and jobs. Providers talk to the endpoint. The vectorize worker runs VTracer compiled to
  WebAssembly, off the main thread. Exporters build PNG, ZIP, ORA, SVG and project files locally.
- **Your endpoint.** Either a vLLM-Omni server or the bridge, which wraps the Ming-Image inference
  code. Both run on hardware you control. See [connect.md](connect.md).
- **Local Ming models.** Loaded by the inference server. Weights are downloaded from Hugging Face
  by you. They are not part of this repository.
- **GitHub Pages.** Delivers the static bundle. It receives no images, prompts or keys.

## Data flow

1. You pick a source image or a demo. It stays in the browser.
2. For generation, decomposition or editing, the provider sends the image and prompt to your
   endpoint. Keys are sent only to that endpoint.
3. The response (layer PNGs, optional composite) becomes layers in the editor store. Layers
   keep their original RGBA raster.
4. Vectorization runs in the worker on the layer's raster and writes sanitized SVG paths back to
   the layer.
5. Exports are generated in the browser and saved with a download. A ZIP manifest records models,
   parameters and seed. It never records endpoints or keys.

## Trust boundaries

| Boundary | What crosses it | Controls |
| --- | --- | --- |
| Pages → browser | Static JS, CSS, WASM, demo assets | Standard same-origin rules; no third-party scripts. |
| Browser → your endpoint | Images, prompts, parameters, API key (if set) | You choose the URL. Keys are in memory unless you opt in to persistence. |
| Endpoint → models | Requests in the model's own protocol | Server-side authentication and network binding (see [SECURITY.md](../SECURITY.md)). |
| Layers → SVG export | Vector markup | Allow-list sanitizer; no `<script>`, event handlers or external references. |

## Source map

| Path | Owner area | Role |
| --- | --- | --- |
| `src/App.tsx`, `src/components/`, `src/demo/` | UI | Layout, panels, demo picker |
| `src/canvas/` | Editor | Workspace, box tool, rendering |
| `src/state/` | Editor and connection | Store contracts, history, importers, connection state |
| `src/providers/` | Inference | Protocol adapters, connection error classification |
| `src/vectorization/`, `src/workers/` | Vectorize | Presets, worker, VTracer |
| `src/export/` | Export | PNG, ZIP, ORA, SVG and sanitizer |
| `src/persistence/` | Persistence | `.mlsproj` save and load |
| `bridge/` | Inference | Optional Python bridge (stdlib only) |
| `public/demos/` | Demo | Precomputed demo layers |

Paths are from the repository layout at the time of writing. The source of truth is the tree in the
repository.
