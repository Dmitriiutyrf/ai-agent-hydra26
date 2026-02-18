import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { fork } from 'child_process';
import crypto from 'crypto';

function startTelegram(deps) {
  const {
    KernelLogger,
    ENV,
    TelegramBot,
    CLIENTS,
    NODE_METADATA,
    saveMetadata,
    DB,
    WebSocket,
    stringify,
    SHARED_SECRET,
    arbitrageBot
  } = deps;

  const serverContext = {
    get activeNodesCount() { return CLIENTS.size; },
    get currentSpotPrice() {
      if (deps.pricing) {
        const rates = deps.pricing.getRates();
        return (rates['RTX_3090'] || 0.25).toFixed(2);
      }
      if (arbitrageBot && arbitrageBot.priceAggregator) {
        return arbitrageBot.priceAggregator.currentRates['RTX_3090'].toFixed(2);
      }
      return '0.25';
    },
    async powerStatus() {
      const balance = deps.runpodProvider ? await deps.runpodProvider.getAccountBalance() : 0;
      const ext = typeof deps.getExternalStats === 'function' ? deps.getExternalStats() : { runpod: 0, vast: 0 };
      const total = CLIENTS.size || 0;
      const threshold = deps.ENV && typeof deps.ENV.RUNPOD_FREE_THRESHOLD_USD === 'number' ? deps.ENV.RUNPOD_FREE_THRESHOLD_USD : 0.5;
      const priority = balance > threshold;
      let today = null;
      try {
        const p = await DB.getPlatformStats();
        today = p && (p.ton_today || p.revenue_today_ton || null);
      } catch {}
      return { balance, priority, active: { total, runpod: ext.runpod, vast: ext.vast }, ton_today: today };
    },
    async rentCompute(spec) {
      if (typeof deps.allocateJob === 'function') {
        return deps.allocateJob(spec);
      }
      throw new Error('allocateJob not available');
    }
  };
  const tgBot = new TelegramBot(serverContext);
  if (ENV.TG_BOT_TOKEN) {
    tgBot.start();
    globalThis.__notifyJobCompleted = (jobId) => {
      if (tgBot.controller && typeof tgBot.controller.notifyJobCompleted === 'function') {
        tgBot.controller.notifyJobCompleted(jobId);
      }
    };
    if (ENV.TON_WALLET_ADDRESS) {
      const listenerPath = path.join(__dirname, '../scripts/crypto_listener.js');
      KernelLogger.log('INFO', '[SERVER] Spawning Crypto Listener Process...');
      const cryptoProcess = fork(listenerPath, [], {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
      });
      cryptoProcess.stdout.on('data', (data) => {
        const lines = data.toString().trim().split('\n');
        lines.forEach(line => KernelLogger.log('INFO', `[CRYPTO] ${line}`));
      });
      cryptoProcess.stderr.on('data', (data) => {
        const lines = data.toString().trim().split('\n');
        lines.forEach(line => KernelLogger.log('ERROR', `[CRYPTO] ${line}`));
      });
      cryptoProcess.on('message', async (msg) => {
        if (msg.type === 'PAYMENT_CONFIRMED') {
          KernelLogger.log('SUCCESS', `[SERVER] IPC Payment Confirmed: ${msg.paymentId}`);
          if (tgBot.controller) {
            tgBot.controller.confirmPayment(msg.paymentId, msg.amount, msg.currency);
          }
        } else if (msg.type === 'DEPOSIT_CONFIRMED') {
          const { clientId, amount, currency } = msg;
          KernelLogger.log('SUCCESS', `[BILLING] Deposit ${amount} ${currency} for Client ${clientId}`);
          const rate = currency === 'TON' ? 5.0 : 1.0;
          const usdAmount = amount * rate;
          await DB.upsertClient(clientId, usdAmount);
          await DB.adjustPlatformRevenue(usdAmount);
          KernelLogger.log('INFO', `[BILLING] Client ${clientId} credited with $${usdAmount}`);
        } else if (msg.type === 'NODE_VERIFIED') {
          const { nodeId, sender } = msg;
          KernelLogger.log('SUCCESS', `[SERVER] Node Verified via TON: ${nodeId} (Sender: ${sender})`);
          const meta = NODE_METADATA[nodeId];
          if (meta) {
            meta.verification_status = 'VERIFIED';
            meta.ton_wallet_address = sender;
            meta.verification_memo = null;
            saveMetadata();
            const clientWs = CLIENTS.get(nodeId);
            if (clientWs && clientWs.readyState === WebSocket.OPEN) {
              const verifyCmd = { type: 'COMMAND', action: 'VERIFIED', address: sender };
              const data = stringify(verifyCmd);
              const signature = crypto.createHmac('sha256', SHARED_SECRET).update(data).digest('hex');
              clientWs.send(JSON.stringify({ ...verifyCmd, signature }));
            }
          } else {
            KernelLogger.log('WARN', `[SERVER] Received verification for unknown node: ${nodeId}`);
          }
        }
      });
      cryptoProcess.on('exit', (code) => {
        KernelLogger.log('WARN', `[CRYPTO] Listener exited with code ${code}`);
      });
    }
  } else {
    KernelLogger.log('WARN', '[TG_BOT] Skipped (TG_BOT_TOKEN missing)');
  }
}

export default { startTelegram };
