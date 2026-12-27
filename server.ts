import path from 'path';
import express, { type Request, type Response } from 'express';
import { app, PORT } from './server/app.ts';
import { db } from './server/services/db.ts';

async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const stats = db.getDatasetStats();
    console.log(
      `Twiggy + Genie server listening on http://localhost:${PORT} (${stats.restaurants} restaurants, ${stats.dishes} dishes, MCP at /mcp)`
    );
  });
}

start().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
