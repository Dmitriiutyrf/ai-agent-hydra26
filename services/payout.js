import https from 'https';
import crypto from 'crypto';
import { TonClient } from '@ton/ton';
import os from 'os';

function createPayoutService(DB, signing, KernelLogger, Address, getNodeMeta) {
  async function processPayoutRequest(tx) {
    if (!signing.getAddress()) return;
    KernelLogger.log('INFO', `[PAYOUT] Processing Request ${tx.id} for ${tx.amount} ${tx.currency || 'TON'}`);
    try {
      const meta = tx.meta || {};
      const walletAddress = meta.wallet;
      if (!walletAddress) throw new Error('No wallet address in transaction meta');
      const directAgent = new https.Agent({ keepAlive: true });
      const client = new TonClient({ endpoint: process.env.TON_ENDPOINT || 'https://toncenter.com/api/v2/jsonRPC', apiKey: process.env.TON_API_KEY, agent: directAgent });
      const seqnoRes = await client.runMethod(Address.parse(signing.getAddress()), 'seqno');
      const seqno = seqnoRes.stack.readNumber();
      const boc = await signing.signTransfer(walletAddress, tx.amount, seqno, `Hydra Payout ${tx.id}`);
      await client.sendFile(Buffer.from(boc, 'base64'));
      await DB.updatePayoutStatus(tx.id, 'COMPLETED', { seqno, broadcast_time: Date.now(), boc_hash: crypto.createHash('sha256').update(Buffer.from(boc, 'base64')).digest('hex') });
      KernelLogger.log('SUCCESS', `[PAYOUT] Request ${tx.id} Completed. Seqno: ${seqno}`);
    } catch (e) {
      KernelLogger.log('ERROR', `[PAYOUT] Request ${tx.id} Failed: ${e.message}`);
      await DB.updatePayoutStatus(tx.id, 'FAILED', { error: e.message, failed_at: Date.now() });
    }
  }

  async function processPayout(nodeId, amount) {
    KernelLogger.log('INFO', `[PAYOUT] API Request from ${nodeId}: ${amount} TON`);
    if (amount < 0.1 || amount > 5.0) throw new Error('Amount out of bounds (0.1 - 5.0 TON)');
    const meta = getNodeMeta(nodeId);
    if (!meta || !meta.ton_wallet_address) throw new Error('Node has no bound wallet');
    await DB.beginTransaction();
    try {
      const pointsNeeded = Math.round(amount * 1000);
      const success = await DB.deductPoints(nodeId, pointsNeeded);
      if (!success) throw new Error('Insufficient Points');
      const reqId = `req_api_${Date.now()}_${nodeId}`;
      await DB.createPayout(reqId, nodeId, amount, 'TON', { wallet: meta.ton_wallet_address, source: 'API' });
      await DB.commit();
      KernelLogger.log('SUCCESS', `[PAYOUT] API Request Queued: ${reqId}`);
      return true;
    } catch (e) {
      await DB.rollback();
      KernelLogger.log('ERROR', `[PAYOUT] API Request Failed: ${e.message}`);
      throw e;
    }
  }

  async function startPayoutProcessor() {
    KernelLogger.log('INFO', '[PAYOUT] Processor Started');
    setInterval(async () => {
      try {
        const owner = `${os.hostname()}:${process.pid}`;
        const gotLock = await DB.acquireLock('payout_global', 60000, owner);
        if (!gotLock) return;
        const pending = await DB.getPendingPayouts();
        if (pending.length === 0) return;
        KernelLogger.log('INFO', `[PAYOUT] Found ${pending.length} pending requests`);
        for (const tx of pending) {
          const claimed = await DB.claimPayout(tx.id);
          if (!claimed) continue;
          await processPayoutRequest(tx);
          await new Promise(r => setTimeout(r, 2000));
        }
        await DB.releaseLock('payout_global', owner);
      } catch (e) {
        KernelLogger.log('ERROR', `[PAYOUT] Loop Error: ${e.message}`);
      }
    }, 60000);
  }

  return { processPayoutRequest, processPayout, startPayoutProcessor };
}

export default { createPayoutService };
