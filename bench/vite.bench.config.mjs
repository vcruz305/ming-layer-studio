// Bench-only Vite config (B4). Builds bench/harness.html against the real app sources with the same plugins and
// worker format as the app, but leaves the app's vite.config.ts untouched. Output: bench/dist.
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: here,
  base: '/',
  publicDir: fileURLToPath(new URL('../public', import.meta.url)),
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: false,
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: { input: { harness: fileURLToPath(new URL('./harness.html', import.meta.url)) } },
  },
});
