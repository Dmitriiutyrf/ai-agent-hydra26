import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import metricsModule from '../services/metrics.js';
const { createMetricsService } = metricsModule;
import staticServerModule from './staticServer.js';
const { serveStatic } = staticServerModule;
import apiRouterModule from './routers/v1/api.js';
const { createApiRouter } = apiRouterModule;
import cmdRouterModule from './routers/cmd.js';
const { createCmdRouter } = cmdRouterModule;
import chatRouterModule from './routers/v1/chat.js';
const { createChatRouter } = chatRouterModule;
import middlewareModule from './middleware/http.js';
const { setCommonHeaders, handlePreflight } = middlewareModule;

function createHttpServer(deps) {
  const {
    CLIENTS,
    REPUTATION_DB,
    NODE_METADATA,
    ACTIVE_JOBS,
    DB,
    SHARED_SECRET,
    checkRateLimit,
    checkAuth,
    sendSigned,
    findBestNode,
    processPayout,
    signing,
    SPOT_PRICES,
  } = deps;

  const metricsService = createMetricsService(DB, signing);
  const apiRouter = createApiRouter({ DB, SHARED_SECRET, CLIENTS, REPUTATION_DB, NODE_METADATA, ACTIVE_JOBS, processPayout, checkAuth, allocate: deps.allocate, vastListOffers: deps.vastListOffers });
  const cmdRouter = createCmdRouter({ CLIENTS, REPUTATION_DB, DB, sendSigned, checkAuth, processPayout });
  const chatRouter = createChatRouter({ checkAuth, DB, findBestNode, REPUTATION_DB, SPOT_PRICES });
  const server = http.createServer(async (req, res) => {
    setCommonHeaders(res);
    if (handlePreflight(req, res)) return;
    if (req.url === '/' || req.url === '/index.html') {
      serveStatic(res, path.join(__dirname, '../public', 'index.html'), 'text/html');
      return;
    }
    if (req.url === '/style.css') {
      serveStatic(res, path.join(__dirname, '../public', 'style.css'), 'text/css');
      return;
    }
    if (req.url === '/app.js') {
      serveStatic(res, path.join(__dirname, '../public', 'app.js'), 'application/javascript');
      return;
    }

    

    if (!checkRateLimit(req)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Rate Limit Exceeded' }));
      return;
    }

    if (await apiRouter.handle(req, res)) return;

    if (req.url === '/metrics' && req.method === 'GET') {
      const data = await metricsService.get();
      const isAdmin = typeof checkAuth === 'function' ? checkAuth(req) : false;
      if (!isAdmin && data && data.platform_stats) {
        delete data.platform_stats;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
      return;
    }

    if (await cmdRouter.handle(req, res)) return;
    if (await chatRouter.handle(req, res)) return;

    return;
  });

  return server;
}

export default { createHttpServer };
