import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, serve the same /api/* handlers that Vercel runs in production.
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const url = new URL(req.url, 'http://localhost');
        const name = url.pathname.replace(/^\/api\//, '');
        if (!/^[a-z]+$/.test(name)) { res.statusCode = 404; return res.end('{}'); }
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.ts`);
          const shim: any = {
            setHeader: (k: string, v: string) => res.setHeader(k, v),
            status(code: number) { res.statusCode = code; return shim; },
            send(body: string) { res.end(body); },
          };
          await mod.default(req, shim);
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (e as Error).message }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return { plugins: [react(), localApi()] };
});
