/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import apiRouter from './api/router.ts';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArgValue(flag: string): string | undefined {
  const eqPrefix = `${flag}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg.startsWith(eqPrefix)) return arg.slice(eqPrefix.length);
    if (arg === flag && i + 1 < process.argv.length) return process.argv[i + 1];
  }
  return undefined;
}

const cliPort = Number(getArgValue('--port'));
const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
const HOST = getArgValue('--host') || '0.0.0.0';
const FACE_SERVER_PORT = Number(process.env.FACE_SERVER_PORT || 8787);

function proxyToFaceServer(req: express.Request, res: express.Response) {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: FACE_SERVER_PORT,
      path: req.originalUrl,
      method: req.method,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${FACE_SERVER_PORT}`,
      },
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      for (const [key, val] of Object.entries(proxyRes.headers)) {
        if (val !== undefined) {
          res.setHeader(key, val);
        }
      }
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.status(502).json({
        ok: false,
        detail: 'Không kết nối được tới Face Server (cổng 8787).',
      });
    }
  });

  req.pipe(proxyReq);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // API eHPUni (đăng nhập, dữ liệu, mật khẩu) - dùng chung file với Vercel (api/router.ts)
  app.all(/^\/api\/(auth|data|admin|faces|health)(\/|$)/, express.json({ limit: '5mb' }), (req, res) => {
    void apiRouter(req, res);
  });

  // Forward remaining Face Server API & upload routes to Python FastAPI backend
  app.use('/api', proxyToFaceServer);
  app.use('/uploads', proxyToFaceServer);

  const httpServer = http.createServer(app);
  let viteInstance: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled ? { server: httpServer } : false,
        ws: hmrEnabled ? undefined : false,
      },
      appType: 'spa',
    }).then((vite) => {
      viteInstance = vite;
      return vite;
    });

    app.use(async (req, res, next) => {
      try {
        const vite = viteInstance ?? (await vitePromise);
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, HOST, () => {
      console.log(`Server listening on http://${HOST}:${PORT}`);
      resolve();
    });
  });

  const shutdown = async () => {
    try {
      if (viteInstance) {
        await viteInstance.close();
      }
    } catch {
      // ignore close errors during shutdown
    }
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
