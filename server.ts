import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initDatabase } from './server/db';
import { apiRouter } from './server/routes/api';
import { startPythonEngineIfAvailable, stopPythonEngine } from './server/services/pythonProcessManager';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const logLevel = (process.env.LOG_LEVEL || 'info').toLowerCase();

async function startServer(): Promise<void> {
  initDatabase();
  await startPythonEngineIfAvailable();

  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self)');
    next();
  });

  // Structured API access logging without logging request bodies or base64 image frames
  app.use('/api', (req, res, next) => {
    const startedAt = performance.now();
    res.on('finish', () => {
      const durationMs = (performance.now() - startedAt).toFixed(1);
      const isError = res.statusCode >= 500;
      const isWarn = res.statusCode >= 400 && res.statusCode < 500;
      if (logLevel === 'silent') return;
      if (logLevel === 'error' && !isError) return;
      if (logLevel === 'warn' && !isError && !isWarn) return;
      const tag = isError ? 'ERROR' : isWarn ? 'WARN' : 'INFO';
      console.log(
        `[${new Date().toISOString()}] [${tag}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs}ms)`
      );
    });
    next();
  });

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.use('/api', apiRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' });
      return;
    }
    if (err) {
      console.error(`[${new Date().toISOString()}] [ERROR] Unhandled API/Server error:`, err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
      }
      return;
    }
    next();
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build artifacts not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `HE AI VISION INSPECTION PRO listening on http://0.0.0.0:${PORT} (mode=${isProduction ? 'production' : 'development'})`
    );
  });
}

process.on('SIGINT', () => {
  stopPythonEngine();
  process.exit(0);
});

process.on('SIGTERM', () => {
  stopPythonEngine();
  process.exit(0);
});

startServer().catch((err) => {
  stopPythonEngine();
  console.error('Failed to start server:', err);
  process.exit(1);
});
