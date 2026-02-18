function createCmdRouter(deps) {
  const { CLIENTS, REPUTATION_DB, DB, sendSigned, checkAuth } = deps;

  async function handle(req, res) {
    if (!req.url.startsWith('/cmd')) return false;
    if (!checkAuth(req)) {
      res.writeHead(401);
      res.end('Unauthorized');
      return true;
    }
    const url = new URL(req.url, `http://localhost`);
    const action = url.searchParams.get('action') || 'PING';
    const id = url.searchParams.get('id');
    const clientId = url.searchParams.get('client_id');
    if (action === 'ADJUST_BALANCE' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const { entityId, amount, _reason } = JSON.parse(body);
          const ok = await deps.processPayout(entityId, parseFloat(amount));
          if (ok) { res.writeHead(200); res.end('Balance Adjusted'); }
          else { res.writeHead(500); res.end('Error: Balance Adjustment Failed (Check Logs)'); }
        } catch {
          res.writeHead(400); res.end('Invalid JSON');
        }
      });
      return true;
    }
    if (id && CLIENTS.has(id)) {
      const rep = REPUTATION_DB[id] || 0;
      if (rep < 50 && action === 'START_WORKLOAD') {
        res.writeHead(403);
        res.end(`Action Denied: Node Reputation too low (${rep}).`);
        return true;
      }
      if (action === 'START_WORKLOAD' && clientId) {
        const cost = 0.50;
        const ok = await DB.deductCredits(clientId, cost, 'Manual Job Start');
        if (!ok) {
          res.writeHead(402);
          res.end(`Payment Required: Insufficient Credits (Need $${cost})`);
          return true;
        }
      }
      const ws = CLIENTS.get(id);
      sendSigned(ws, { type: 'COMMAND', payload: { action } });
      res.end(`Command ${action} sent to ${id}`);
    } else {
      res.end('Node not found');
    }
    return true;
  }

  return { handle };
}

export default { createCmdRouter };
