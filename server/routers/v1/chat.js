import crypto from 'crypto';

function createChatRouter(deps) {
  const { checkAuth, DB, findBestNode, REPUTATION_DB, SPOT_PRICES } = deps;

  async function handle(req, res) {
    if (!(req.url === '/v1/chat/completions' && req.method === 'POST')) return false;
    if (!checkAuth(req)) {
      res.writeHead(401);
      res.end('{"error": "Unauthorized"}');
      return true;
    }
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const requestData = JSON.parse(body);
        const model = requestData.model || 'llama-3-8b';
        const region = req.headers['x-region'] || 'EU';
        const nodeId = findBestNode(model, region);
        if (!nodeId) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No capacity available', model }));
          return;
        }
        const clientId = req.headers['x-client-id'] || 'anonymous';
        const apiKey = req.headers['x-api-key'] || null;
        const baseCost = SPOT_PRICES[model] || 0.005;
        const commissionRate = 0.10;
        let margin = 0;
        if (apiKey) {
          const k = await DB.getApiKey(apiKey);
          const tier = k ? (k.tier || 'basic') : 'basic';
          if (tier.toLowerCase() === 'pro') margin = 0.002;
          else if (tier.toLowerCase() === 'enterprise') margin = 0.005;
        }
        const commission = parseFloat((baseCost * commissionRate).toFixed(6));
        const totalCharge = parseFloat((baseCost + margin + commission).toFixed(6));
        if (clientId !== 'anonymous') {
          const success = await DB.deductCredits(clientId, totalCharge, `API Request: ${model}`);
          if (!success) {
            res.writeHead(402, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Payment Required', message: 'Insufficient credits', balance_needed: totalCharge }));
            return;
          }
          await DB.logTransaction({
            id: 'TX-' + Date.now() + '-' + Math.floor(Math.random()*100000),
            nodeId: clientId,
            amount: commission,
            type: 'FEE_COMMISSION',
            status: 'SETTLED',
            meta: { model }
          });
          if (margin > 0) {
            await DB.logTransaction({
              id: 'TX-' + Date.now() + '-' + Math.floor(Math.random()*100000),
              nodeId: clientId,
              amount: margin,
              type: 'API_MARGIN',
              status: 'SETTLED',
              meta: { model }
            });
          }
          await DB.adjustPlatformRevenue(commission + margin);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-' + (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString()),
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{
            index: 0,
            message: { role: 'assistant', content: `[Hydra Node ${nodeId}] Processed your request on ${model}. Reputation: ${REPUTATION_DB[nodeId]}` },
            finish_reason: 'stop'
          }],
          usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 }
        }));
      } catch (_e) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return true;
  }

  return { handle };
}

export default { createChatRouter };
