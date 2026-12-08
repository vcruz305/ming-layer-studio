# Connect your local AI

Ming Layer Studio is a static web app. It does not run any model itself. To generate
or decompose images you connect it to an inference endpoint you control, either a
vLLM-Omni server or the optional bridge in this repository. This page covers the three
ways to connect and how to fix the errors you are most likely to hit.

For the endpoint protocol and HTTP routes, see [api.md](api.md). For the bridge itself,
see [bridge.md](bridge.md).

## Pick a strategy

| # | Strategy | Where the app runs | Setup effort | When to use it |
| --- | --- | --- | --- | --- |
| 1 | **Direct:** Pages site → local server | `https://vcruz305.github.io/ming-layer-studio/` | Low, but needs Chrome's Local Network Access permission and CORS | You run the model on the same machine as your browser. |
| 2 | **Trusted HTTPS endpoint** | Same Pages site | Medium: TLS, auth, reverse proxy | The model runs on a box you reach over the network. |
| 3 | **Bridge, same-origin** (`--static`) | `http://127.0.0.1:<port>/` served by the bridge | Low: one command | You want no CORS and no permission prompts. Good fallback. |

Start with strategy 3 if you are unsure. It avoids most of the browser restrictions below.

---

## Strategy 1: Direct from the Pages site to a local server

The Pages site (`https://vcruz305.github.io`) is a public origin. It calls your local server
(for example `http://127.0.0.1:8091/v1`). Browsers treat that as a request from the public
internet to a private or loopback address, so two things must be true:

1. **Local Network Access (LNA) permission.** Chrome may ask for permission the first time the
   site talks to a local address. If it does, click **Allow**. Whether this prompt appears in a given Chrome
   version is **to be verified in the release test** (see [browser-support.md](browser-support.md)).
2. **CORS.** Your server must answer with an `Access-Control-Allow-Origin` header that
   matches the page origin, and it must answer the `OPTIONS` preflight request.

### Checklist

- [ ] Your server is listening on the address in the Connection panel
      (for example `http://127.0.0.1:8091/v1`).
- [ ] `Access-Control-Allow-Origin: https://vcruz305.github.io` is returned for the app's requests.
- [ ] If Chrome showed a local network access prompt, you allowed it (see below).
- [ ] The endpoint test in the Connection panel reports `ok`.

### Verify CORS from a terminal

This checks the headers without the browser. Replace the URL with your endpoint:

```bash
curl -s -o /dev/null -D - -X OPTIONS http://127.0.0.1:8091/v1/models \
  -H "Origin: https://vcruz305.github.io" \
  -H "Access-Control-Request-Method: GET"
```

The response headers should include `access-control-allow-origin: https://vcruz305.github.io`.
If it is missing, the browser will block the response even when the server is running.

### Local Network Access prompt

- If Chrome shows a permission prompt the first time the app connects to a local address,
  choose **Allow**. Whether the prompt appears is to be verified in the release test.
- If you chose **Block** earlier, the app reports `lna-denied`. To reset the choice:
  1. Open `chrome://settings`.
  2. Search for **local network access** (the exact menu location changes between Chrome
     versions; look under **Privacy and security → Site settings**).
  3. Find `vcruz305.github.io` in the list and set it to **Allow**, or remove the entry so the
     prompt appears again.
  4. Reload the Pages site and run the connection test again.

Other browsers do not necessarily show the same prompt. See
[browser-support.md](browser-support.md) for the current status (measured at release).

---

## Strategy 2: Trusted HTTPS endpoint

Use this when the model runs on another machine or behind a domain. Example endpoint:
`https://ming.example.com/v1`.

- Serve the endpoint over **HTTPS**. Browsers block a Pages page (HTTPS) from calling
  `http://` servers on the network. That is "mixed content" (see below).
- Require authentication. The app sends the API key you enter as a bearer token and keeps it
  in memory only.
- Allow only the Pages origin in CORS. Do not use `*` on an endpoint that receives keys.

### Example: nginx reverse proxy with CORS

This example forwards `/v1/` to a local server on `127.0.0.1:8091` and answers the preflight
request. It assumes TLS and authentication are configured elsewhere in the server block.
Adapt the names and paths to your setup:

```nginx
location /v1/ {
    # Preflight request from the browser
    if ($request_method = OPTIONS) {
        add_header Access-Control-Allow-Origin "https://vcruz305.github.io" always;
        add_header Access-Control-Allow-Methods "GET, POST, OPTIONS" always;
        add_header Access-Control-Allow-Headers "Authorization, Content-Type" always;
        add_header Access-Control-Max-Age 600 always;
        return 204;
    }

    add_header Access-Control-Allow-Origin "https://vcruz305.github.io" always;

    proxy_pass http://127.0.0.1:8091;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_read_timeout 900s;      # generation can take minutes on a single GPU
    client_max_body_size 64m;     # uploaded source images
}
```

Validate the configuration before reloading: `nginx -t`.

### Limits of a proxy

- The proxy does not protect the model by itself. Add authentication (for example HTTP basic
  auth or an API gateway with a key) before exposing it.
- Keep the upstream server bound to `127.0.0.1` so it is reachable only through the proxy.

---

## Strategy 3: Bridge, same-origin (`--static`)

The bridge (`bridge/ming_bridge.py`) can serve the built app itself. The browser then loads
the app and calls the API from the same origin, so there is no CORS to configure and no
cross-origin LNA prompt. It is the most reliable option on a single machine.

```bash
npm run build:local                     # builds with BASE=/ so asset paths resolve at the root
python3 bridge/ming_bridge.py --help    # see all flags for your checkout
python3 bridge/ming_bridge.py --model layer \
  --model-path /path/to/Ming-Image-0.2-Design-Layer \
  --ming-repo /path/to/Ming-Image \
  --static dist
```

`--model-path` takes a local checkpoint directory. The bridge does not accept a Hugging Face repo ID.

Then open the URL the bridge prints (for example `http://127.0.0.1:<port>/`) and set the
endpoint to the bridge's own `/v1` base URL. Full installation steps and the flag reference are in
[bridge.md](bridge.md).

---

## Mixed content

Symptom: the connection test reports `mixed-content`, or the browser console says a request
"was blocked because it is mixed content" or "loaded over HTTPS but requested an insecure
resource".

Cause: the app is loaded over `https://` (GitHub Pages) and the endpoint is `http://`.

Fix, in order of preference:

1. Use the bridge's same-origin mode (strategy 3) so the app and the API share one origin.
2. Put the endpoint behind HTTPS (strategy 2).
3. For a loopback address such as `http://127.0.0.1:8091/v1`, whether an HTTPS page may call it is
   **to be verified in the release test**. LNA and CORS still apply. Check the other sections here if it still fails.

Do not try to work around mixed content by disabling browser security settings.

---

## Status reference

The connection test reports one of these statuses (from `ConnStatus`):

| Status | Meaning | What to check |
| --- | --- | --- |
| `ok` | Endpoint reachable and responding as expected. | Nothing. |
| `cors` | The browser blocked the response: missing or wrong `Access-Control-Allow-Origin`. | CORS headers; run the `curl -sI -X OPTIONS` check above. |
| `lna-denied` | Local Network Access was denied or never granted. | Reset the site permission (see above). |
| `unreachable` | No connection: server not running, wrong port, firewall, or DNS failure. | `curl` the URL from the same machine; check the port. |
| `auth` | The endpoint answered 401 or 403. | API key, proxy authentication. |
| `timeout` | No response within the configured timeout. | Server load and model warm-up; raise the timeout in the Connection panel. |
| `mixed-content` | HTTPS page calling an HTTP endpoint. | See "Mixed content". |
| `http-error` | Endpoint returned an error status (for example 404 or 500). | Path (`/v1`), model name, server logs. |
| `bad-response` | Response did not match the expected protocol. | Protocol selection (`vllm-omni`, `openai-images`, `ming-bridge`); see [api.md](api.md). |

---

## vLLM-Omni serve flags

Serve flags depend on your vLLM-Omni version. The exact command, model names and CORS options
are in [api.md](api.md), not repeated here. Always check the flags your installed version accepts:

```bash
vllm serve --help
```

Set the allowed origin on the server side if it supports it, or use the reverse proxy above.

---

## Remote GPU box: use an SSH tunnel

Do not expose an unauthenticated inference server to the internet. If the GPU box is remote,
forward its port to your machine over SSH and point the app at the local end:

```bash
ssh -N -L 8091:127.0.0.1:8091 user@gpu-box.example
```

The tunnel leaves the server bound to `127.0.0.1` on the GPU box. Your browser then connects to
`http://127.0.0.1:8091/v1`, which is strategy 1 (LNA and CORS apply). Keep the SSH session open
while you work.

---

## Still stuck?

- Run the endpoint test in the Connection panel and note the status.
- Check the browser DevTools **Console** and **Network** tabs for the blocked request.
- Open an issue with the status, the browser and version, and the endpoint type (never include
  API keys or private addresses). For security problems, see [SECURITY.md](../SECURITY.md).
