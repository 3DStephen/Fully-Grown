// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // The AI pass talks to ComfyUI on this computer (port 8188). Going through the dev server avoids the browser's
  // cross-site rules; ComfyUI also refuses requests that name another site as their origin, so that header is dropped.
  server: {
    proxy: {
      '/comfy': {
        target: 'http://127.0.0.1:8188', changeOrigin: true, rewrite: path => path.replace(/^\/comfy/, ''),
        configure: proxy => { proxy.on('proxyReq', req => { req.removeHeader('origin'); req.removeHeader('referer'); }); },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
