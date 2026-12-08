# Security policy

## Supported versions

Only the latest release on the `main` branch and the GitHub Pages deployment
built from it receive security fixes. There are no long-term-support branches.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately using GitHub's private vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Click **Report a vulnerability**.
3. Describe the issue, the steps to reproduce it, the affected commit or URL,
   and the impact you expect.

If you cannot use GitHub's reporting flow, contact the maintainer through the
GitHub profile of the repository owner (`vcruz305`) and ask for a private channel
before sending details.

Expect an acknowledgement within a few days. We will confirm whether the report is
in scope, work on a fix, and credit you in the release notes if you wish.

## Scope

In scope:

- The static web app served from GitHub Pages or from a local build
  (`src/**`, `public/**`, the built `dist/` output).
- The optional Python bridge (`bridge/ming_bridge.py`) and its HTTP API.
- The build and release workflows in `.github/workflows/`.
- Export and import paths: SVG export and sanitizing, ZIP/ORA/`.mlsproj` files,
  and any unsafe handling of user-supplied images or project files.

Out of scope:

- Vulnerabilities in the Ming models, the inclusionAI Ming-Image code, vLLM,
  vLLM-Omni, or other upstream projects. Report those upstream.
- Your own inference server, reverse proxy, or network configuration, unless the
  app's documented guidance is wrong.
- Findings that require a browser or OS that is already compromised.

## How the app handles data

- The app has no backend of its own. Images and prompts are sent only to the
  endpoint(s) you configure in the Connection panel.
- API keys are kept in memory only by default. They are never written to exports
  (ZIP, ORA, project files) or to logs. Saving the endpoint configuration to
  `localStorage` is an explicit opt-in.
- SVG export is run through an allow-list sanitizer. The SVG output must not
  contain `<script>`, `on*` handlers, or external references.

## Hardening notes for bridge users

The bridge (`bridge/ming_bridge.py`) runs a model server on your own machine.
Treat it as a private service.

- **Do not expose the bridge or any inference endpoint to the public internet
  without authentication and TLS.** Anyone who can reach an unauthenticated
  endpoint can run GPU jobs on your hardware.
- Bind to loopback (`127.0.0.1`) by default. For a remote GPU box, reach it with
  an SSH tunnel instead of opening a port:
  `ssh -N -L 8091:127.0.0.1:8091 user@gpu-box.example`.
- If you publish an HTTPS endpoint, put it behind a reverse proxy that enforces
  authentication, sets a request size limit and timeouts, and sends
  `Access-Control-Allow-Origin` only for the origins you trust (see
  [docs/connect.md](docs/connect.md)).
- Do not use `Access-Control-Allow-Origin: *` on an endpoint that accepts
  requests with your API key.
- Keep the Python environment, the Ming-Image checkout, and CUDA drivers up to
  date. The bridge uses only the Python standard library itself, but the model
  code it loads comes from the Ming-Image repository and its dependencies.
- Only load model checkpoints from sources you trust.
