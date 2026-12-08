// Fake-bridge launcher for e2e specs (owner A6). Spawns `python3 bridge/ming_bridge.py --model layer --fake`
// on a fixed loopback port and kills it by the ChildProcess handle we own.
// CLI matches bridge/ming_bridge.py (A1): --model {design,layer} (required), --fake, --port, --allow-origin
// (exact origins, repeatable; the default list does NOT include the local preview origin), --api-key-file
// (bearer key, >=16 chars, read once).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');
export const BRIDGE_SCRIPT = path.join(REPO_ROOT, 'bridge', 'ming_bridge.py');
/** Default 8799; override with MLS_BRIDGE_PORT when another bridge already owns that port (startBridge refuses busy ports). */
export const BRIDGE_PORT = Number(process.env.MLS_BRIDGE_PORT ?? 8799);
export const BRIDGE_BASE = `http://127.0.0.1:${BRIDGE_PORT}`;
export const BRIDGE_URL = `${BRIDGE_BASE}/v1`;
/** Synthetic key used only in tests (>= 16 chars). Must never appear in storage, URLs or console output. */
export const FAKE_API_KEY = 'mls-test-key-7c1e9a';
const KEY_DIR = path.join(REPO_ROOT, 'test-results');

export function bridgeAvailable(): boolean {
  return existsSync(BRIDGE_SCRIPT);
}

export const BRIDGE_MISSING_MESSAGE = 'bridge/ming_bridge.py not present — skipping bridge-dependent test';

function waitForPort(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const s = createConnection({ host: '127.0.0.1', port }, () => {
        s.end();
        resolve();
      });
      s.on('error', () => {
        s.destroy();
        if (Date.now() > deadline) reject(new Error(`bridge did not listen on ${port} within ${timeoutMs}ms`));
        else setTimeout(attempt, 150);
      });
    };
    attempt();
  });
}

export interface BridgeOptions {
  /** Exact origins to allow in addition to the bridge defaults. */
  allowOrigins?: string[];
  /** Bearer key the bridge should require (written to a file under test-results/). Omit for no auth. */
  apiKey?: string;
  port?: number;
  model?: 'design' | 'layer';
}

export interface RunningBridge {
  proc: ChildProcess;
  stdout: () => string;
  stop: () => Promise<void>;
}

/** True if something already accepts TCP connections on 127.0.0.1:port. */
export function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createConnection({ host: '127.0.0.1', port }, () => {
      s.end();
      resolve(true);
    });
    s.on('error', () => {
      s.destroy();
      resolve(false);
    });
  });
}

export async function startBridge(opts: BridgeOptions = {}): Promise<RunningBridge> {
  const port = opts.port ?? BRIDGE_PORT;
  // Never adopt a listener we did not start: a foreign bridge would answer our probes with the wrong auth config.
  if (await portInUse(port)) {
    throw new Error(
      `127.0.0.1:${port} is already in use by another process (not started by this test run). ` +
        `Stop it or set MLS_BRIDGE_PORT to a free port.`,
    );
  }
  const args = [BRIDGE_SCRIPT, '--model', opts.model ?? 'layer', '--fake', '--host', '127.0.0.1', '--port', String(port)];
  for (const o of opts.allowOrigins ?? []) args.push('--allow-origin', o);
  if (opts.apiKey !== undefined) {
    mkdirSync(KEY_DIR, { recursive: true });
    const keyFile = path.join(KEY_DIR, `fake-bridge-key-${port}.txt`);
    writeFileSync(keyFile, opts.apiKey, { mode: 0o600 });
    args.push('--api-key-file', keyFile);
  }
  let out = '';
  const proc = spawn('python3', args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout?.on('data', (d) => (out += String(d)));
  proc.stderr?.on('data', (d) => (out += String(d)));
  const exited = new Promise<void>((r) => proc.once('exit', () => r()));
  try {
    await Promise.race([
      waitForPort(port, 15_000),
      exited.then(() => {
        throw new Error(`bridge exited early:\n${out}`);
      }),
    ]);
  } catch (e) {
    proc.kill('SIGTERM');
    throw e;
  }
  return {
    proc,
    stdout: () => out,
    stop: async () => {
      if (proc.exitCode !== null) return;
      proc.kill('SIGTERM');
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3_000))]);
      if (proc.exitCode === null) proc.kill('SIGKILL');
    },
  };
}
