import crypto from 'crypto';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { SPOT_PRICES, POINT_VALUE_USD } from '../../../config/constants.js';

function createApiRouter(deps) {
  const { DB, SHARED_SECRET, CLIENTS, REPUTATION_DB, NODE_METADATA, ACTIVE_JOBS, checkAuth, allocate, vastListOffers } = deps;

  async function handle(req, res) {
    if (req.method === 'POST' && req.url === '/v1/api/request_payout') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body);
          const { nodeId, amount, signature, sequence, timestamp } = payload;
          if (!sequence || !timestamp) throw new Error('Missing sequence or timestamp');
          const now = Date.now();
          if (Math.abs(now - timestamp) > 60000) throw new Error('Stale request');
          const isNew = await DB.checkAndIncrementSequence(nodeId, sequence);
          if (!isNew) throw new Error('Replay Detected (Invalid Sequence)');
          const dataStr = `${nodeId}:${amount}:${sequence}:${timestamp}`;
          const hmac = crypto.createHmac('sha256', SHARED_SECRET);
          hmac.update(dataStr);
          const expectedSig = hmac.digest('hex');
          if (signature !== expectedSig) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid Signature' }));
            return;
          }
          const result = await deps.processPayout(nodeId, parseFloat(amount));
          res.writeHead(result ? 200 : 400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: result }));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return true;
    }

    if (req.url === '/admin' && req.method === 'GET') {
      if (!checkAuth || !checkAuth(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return true;
      }
      const cpus = os.cpus();
      const load = os.loadavg();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const points = await DB.getAllNodes();
      const safeMetadata = {};
      for (const [id, meta] of Object.entries(NODE_METADATA)) {
        const { ip_address: _ip_address, ton_wallet_address: _ton_wallet_address, ...safe } = meta;
        safeMetadata[id] = safe;
      }
      const platform = await DB.getPlatformStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        nodes: Array.from(CLIENTS.keys()),
        points,
        reputation: REPUTATION_DB,
        metadata: safeMetadata,
        system: {
          cpu_model: cpus[0].model,
          cpu_cores: cpus.length,
          load_avg: load,
          memory_total: totalMem,
          memory_free: freeMem,
          uptime: os.uptime(),
          platform: os.platform()
        },
        platform_stats: platform,
        jobs: {
          active_count: ACTIVE_JOBS.size,
          list: Array.from(ACTIVE_JOBS.entries()).map(([id, job]) => ({
            id,
            type: job.spec.dockerImage || job.spec.image,
            nodes: job.nodes.length,
            price: job.payment.price
          }))
        }
      }));
      return true;
    }

    if (req.url === '/v1/api/get_my_wallet_link' && req.method === 'GET') {
      const wallet = process.env.TON_WALLET_ADDRESS || 'UQ_MOCK_WALLET_ADDRESS';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ wallet, instruction: 'Deposit 1 USDT to verify node ownership.' }));
      return true;
    }

    if (req.url === '/v1/api/templates' && req.method === 'GET') {
      let templates = null;
      const raw = process.env.TEMPLATES_JSON;
      if (raw && typeof raw === 'string' && raw.trim().length > 0) {
        try { templates = JSON.parse(raw); } catch { templates = null; }
      }
      if (!templates && process.env.TEMPLATES_PATH) {
        try {
          const p = process.env.TEMPLATES_PATH;
          const content = await fs.promises.readFile(p, 'utf8');
          templates = JSON.parse(content);
        } catch {}
      }
      if (!templates) {
        templates = {
          inference_models: [
            { name: 'mistral-7b-int8', image: 'ghcr.io/ai-mistral/mistral-7b-int8:latest', min_vram_mb: 16000, quant: 'int8' },
            { name: 'deepseek-r1-distill-int8', image: 'ghcr.io/deepseek-ai/r1-distill-int8:latest', min_vram_mb: 20000, quant: 'int8' }
          ],
          bots: [
            { name: 'telegram-bot-starter', image: 'ghcr.io/hydra-network/telegram-bot:latest', description: 'Node farming helper' },
            { name: 'airdrop-runner', image: 'ghcr.io/hydra-network/airdrop-runner:latest', description: 'Automation toolkit' }
          ],
          render_profiles: [
            { name: 'video-gen', min_vram_mb: 20000, bandwidth_index: 0.8 },
            { name: '3d-render', min_vram_mb: 24000, bandwidth_index: 1.0 }
          ]
        };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(templates));
      return true;
    }

    if (req.url === '/v1/api/stats' && req.method === 'GET') {
      const isAdmin = typeof checkAuth === 'function' ? checkAuth(req) : false;
      const cpus = os.cpus();
      const load = os.loadavg();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const points = isAdmin ? await DB.getAllNodes() : {};
      const safeMetadata = {};
      for (const [id, meta] of Object.entries(NODE_METADATA)) {
        const { ip_address: _ip_address, ton_wallet_address: _ton_wallet_address, ...safe } = meta;
        safeMetadata[id] = safe;
      }
      const platform = isAdmin ? await DB.getPlatformStats() : undefined;
      const nodes = isAdmin ? Array.from(CLIENTS.keys()) : undefined;
      const metadata = isAdmin ? safeMetadata : undefined;
      const jobsList = isAdmin ? Array.from(ACTIVE_JOBS.entries()).map(([id, job]) => ({
        id,
        type: job.spec.dockerImage || job.spec.image,
        nodes: job.nodes.length,
        price: job.payment.price
      })) : undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        nodes_count: CLIENTS.size,
        nodes,
        points,
        reputation: isAdmin ? REPUTATION_DB : {},
        metadata,
        system: {
          cpu_model: cpus[0].model,
          cpu_cores: cpus.length,
          load_avg: load,
          memory_total: totalMem,
          memory_free: freeMem,
          uptime: os.uptime(),
          platform: os.platform()
        },
        platform_stats: platform,
        jobs: {
          active_count: ACTIVE_JOBS.size,
          list: jobsList
        }
      }));
      return true;
    }
    
    if (req.url === '/v1/api/admin/stats' && req.method === 'GET') {
      if (!checkAuth || !checkAuth(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return true;
      }
      const cpus = os.cpus();
      const load = os.loadavg();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const points = await DB.getAllNodes();
      const safeMetadata = {};
      for (const [id, meta] of Object.entries(NODE_METADATA)) {
        const { ip_address: _ip_address, ton_wallet_address: _ton_wallet_address, ...safe } = meta;
        safeMetadata[id] = safe;
      }
      const platform = await DB.getPlatformStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        nodes: Array.from(CLIENTS.keys()),
        points,
        reputation: REPUTATION_DB,
        metadata: safeMetadata,
        system: {
          cpu_model: cpus[0].model,
          cpu_cores: cpus.length,
          load_avg: load,
          memory_total: totalMem,
          memory_free: freeMem,
          uptime: os.uptime(),
          platform: os.platform()
        },
        platform_stats: platform,
        jobs: {
          active_count: ACTIVE_JOBS.size,
          list: Array.from(ACTIVE_JOBS.entries()).map(([id, job]) => ({
            id,
            type: job.spec.dockerImage || job.spec.image,
            nodes: job.nodes.length,
            price: job.payment.price
          }))
        }
      }));
      return true;
    }

    if (req.url === '/v1/api/pricing' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ spot_prices: SPOT_PRICES, point_value_usd: POINT_VALUE_USD }));
      return true;
    }
    
    if (req.url === '/v1/api/tg_status' && req.method === 'GET') {
      const status = globalThis.__tg_status || {};
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        enabled: !!status.enabled,
        username: status.username || null,
        id: status.id || null,
        last_update_ts: status.last_update_ts || null
      }));
      return true;
    }

    if (req.url.startsWith('/v1/api/vast/offers') && req.method === 'GET') {
      if (!checkAuth || !checkAuth(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return true;
      }
      try {
        const urlObj = new URL(req.url, 'http://localhost');
        const rawQuery = urlObj.search ? urlObj.search : '';
        const offers = typeof vastListOffers === 'function' ? await vastListOffers(rawQuery) : [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ offers }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return true;
    }

    if (req.url === '/v1/api/allocate' && req.method === 'POST') {
      if (!checkAuth || !checkAuth(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return true;
      }
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const spec = JSON.parse(body);
          const result = await allocate(spec);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return true;
    }

    if (req.url === '/v1/api/market_prices' && req.method === 'GET') {
      try {
        const ratesPath = path.join(process.cwd(), '.hydra', 'spot_rates.json');
        const exists = await fs.promises.access(ratesPath).then(() => true).catch(() => false);
        if (!exists) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'no_data', message: 'aggregator has not persisted rates yet' }));
          return true;
        }
        const content = await fs.promises.readFile(ratesPath, 'utf8');
        const data = JSON.parse(content);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return true;
    }

    if (req.url === '/v1/api/onboarding' && req.method === 'GET') {
      const host = req.headers.host || (`localhost:${process.env.PORT || 3010}`);
      const server_url = `ws://${host}`;
      const wallet = process.env.TON_WALLET_ADDRESS || 'UQ_MOCK_WALLET_ADDRESS';
      const memo_example = `verify_node_<NODE_ID>_${Date.now()}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        server_url,
        wallet,
        memo_example,
        steps: [
          'Установить агент и задать SERVER_URL',
          'Запустить агент для AUTH',
          'Отправить 0.01 TON с memo для верификации'
        ]
      }));
      return true;
    }
    
    if (req.url === '/v1/api/price_guarantee' && req.method === 'GET') {
      try {
        const ratesPath = path.join(process.cwd(), '.hydra', 'spot_rates.json');
        const exists = await fs.promises.access(ratesPath).then(() => true).catch(() => false);
        if (!exists) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'no_data', message: 'aggregator has not persisted rates yet' }));
          return true;
        }
        const content = await fs.promises.readFile(ratesPath, 'utf8');
        const data = JSON.parse(content);
        const market = data.market_rates || {};
        const result = Object.entries(market).map(([type, median]) => {
          const target = parseFloat((median * 0.85).toFixed(3));
          const floor = 0.15;
          return { type, external_median: median, guarantee_target: Math.max(target, floor), floor_price_used: floor };
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ timestamp: data.timestamp, guarantee: result }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return true;
    }
    
    if (req.url.startsWith('/v1/api/billing/summary') && req.method === 'GET') {
      if (!checkAuth || !checkAuth(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return true;
      }
      try {
        const now = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        const last24h = await DB.getBillingSummary(now - dayMs, now);
        const lifetime = await DB.getBillingSummary(0, now);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ last24h, lifetime }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return true;
    }
    
    if (req.url.startsWith('/v1/api/job_status') && req.method === 'GET') {
      try {
        const url = new URL(req.url, 'http://localhost');
        const id = url.searchParams.get('id');
        if (!id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing id' }));
          return true;
        }
        const job = ACTIVE_JOBS.get(id);
        if (!job) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ found: false, id }));
          return true;
        }
        const info = {
          id,
          type: job.spec.dockerImage || job.spec.image,
          nodes: job.nodes,
          start_time: job.startTime,
          payment: job.payment
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ found: true, job: info }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return true;
    }

    if (req.url === '/v1/api/hf_cache_stats' && req.method === 'GET') {
      try {
        if (!checkAuth || !checkAuth(req)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return true;
        }
        const metricsRows = await DB.all("SELECT hit_count, miss_count, last_reset FROM hf_metrics WHERE id = 1");
        const metrics = metricsRows && metricsRows[0] ? metricsRows[0] : { hit_count: 0, miss_count: 0, last_reset: Date.now() };
        const sizeRows = await DB.all("SELECT COUNT(*) AS c FROM hf_cache");
        const size = sizeRows && sizeRows[0] ? sizeRows[0].c : 0;
        const top = await DB.all("SELECT key, hits FROM hf_cache ORDER BY hits DESC LIMIT 5");
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ metrics, size, top }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return true;
    }

    return false;
  }

  return { handle };
}

export default { createApiRouter };
