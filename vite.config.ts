import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Runs the real API inside the dev server, over HTTPS so phones can use their camera.
 * DEV_HTTP=1 turns HTTPS off (fine on localhost, where the camera works without it).
 */
function apiPlugin(): Plugin {
  const dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
  const useHttps = !process.env.DEV_HTTP;
  return {
    name: 'coloring-city-api',
    apply: (_config, env) => env.command === 'serve' && !env.isPreview && !process.env.VITEST,
    async config() {
      if (!useHttps) return;
      const { getCertificate } = await import('./server/cert.mjs' as string);
      return { server: { https: await getCertificate(dataDir) } };
    },
    async configureServer(server) {
      const { createApi } = await import('./server/api.mjs' as string);
      const { scanUrl } = await import('./server/net.mjs' as string);
      const port = () => {
        const a = server.httpServer?.address();
        return a && typeof a === 'object' ? a.port : (server.config.server.port ?? 5173);
      };
      const api = await createApi({ dataDir, getScanUrl: () => (useHttps ? scanUrl(port()) : (process.env.SCAN_URL ?? null)), getDriveUrl: () => { const u = useHttps ? scanUrl(port()) : (process.env.SCAN_URL ?? null); return u && new URL('drive.html', u).href; } });
      server.httpServer?.once('close', () => api.close());
      server.middlewares.use((req, res, next) => {
        api.handle(req, res).then((done: boolean) => { if (!done) next(); }, next);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [apiPlugin()],
  server: { host: true, port: 5173, watch: { ignored: ['**/data/**', '**/tools/**', '**/test-results/**'] } },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 8000,
    rolldownOptions: { input: ['index.html', 'scan.html', 'print.html', 'drive.html', 'ar.html'] },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
