import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { initializeDatabasePool } from './src/db/index.ts';
import { requireAuth } from './src/middleware/auth.ts';
import adminRouter from './src/server/routes/admin.ts';
import authRouter from './src/server/routes/auth.ts';
import customersRouter from './src/server/routes/customers.ts';
import dashboardRouter from './src/server/routes/dashboard.ts';
import filesRouter from './src/server/routes/files.ts';
import financeRouter from './src/server/routes/finance.ts';
import inventoryRouter from './src/server/routes/inventory.ts';
import ordersRouter from './src/server/routes/orders.ts';
import productionRouter from './src/server/routes/production.ts';
import purchasesRouter from './src/server/routes/purchases.ts';
import quotationsRouter from './src/server/routes/quotations.ts';
import servicesRouter from './src/server/routes/services.ts';

async function startServer() {
  await initializeDatabasePool();
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Healthcheck e estado público de configuração inicial
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRouter);

  // Todas as rotas operacionais protegidas por sessão verificada + perfil interno activo
  app.use('/api/dashboard', requireAuth, dashboardRouter);
  app.use('/api/customers', requireAuth, customersRouter);
  app.use('/api/services', requireAuth, servicesRouter);
  app.use('/api/quotations', requireAuth, quotationsRouter);
  app.use('/api/orders', requireAuth, ordersRouter);
  app.use('/api/production', requireAuth, productionRouter);
  app.use('/api/inventory', requireAuth, inventoryRouter);
  app.use('/api/purchases', requireAuth, purchasesRouter);
  app.use('/api/finance', requireAuth, financeRouter);
  app.use('/api/files', requireAuth, filesRouter);
  app.use('/api', requireAuth, adminRouter);
  app.all('/api/{*splat}', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript; charset=utf-8').send(`
const sheetsMap = new Map();
function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
class ErrorOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
      });
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NELLP CHUZUAY ERP activo na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro fatal ao iniciar servidor:', err);
  process.exit(1);
});
