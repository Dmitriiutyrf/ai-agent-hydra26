/**
 * ENGLISH_IDENTIFIER: server_payout_calculator
 * WHEN_TO_CALL: run_via_cron_daily
 */
import 'dotenv/config';
import path from 'path';
import KernelLogger from '../agent/logger.js';
import DB from '../server/db.js';

// [ENGINEERING_PROVE]
// Payout System V3 (Request Only)
// 1. Separation of Concerns: Calculator only creates requests.
// 2. Security: No keys in this process.
// 3. Atomicity: DB Transaction for deduction + request creation.

// Deprecated: direct WAL logging replaced by DB payouts table

// SAFETY LIMITS
const MAX_PAYOUT_TON = 5.0; 
const MAX_TOTAL_PAYOUT_TON = 20.0; 
const BATCH_LIMIT = 10; 
const MIN_PAYOUT_TON = 0.1; 
const CONVERSION_RATE = 0.001; 

async function calculatePayouts(_options = {}) {
    KernelLogger.log('INFO', '[PAYOUT] Starting Payout Calculation Cycle...');

    // 1. Load Data
    const pointsDB = await DB.getAllNodes();
    const metadata = await DB.getAllMetadata();
    
    // 2. Filter & Sort Eligible Nodes
    const candidates = Object.entries(pointsDB)
        .map(([id, points]) => ({ id, points }))
        .filter(c => c.points * CONVERSION_RATE >= MIN_PAYOUT_TON)
        .sort((a, b) => b.points - a.points)
        .slice(0, BATCH_LIMIT);

    if (candidates.length === 0) {
        KernelLogger.log('INFO', '[PAYOUT] No eligible miners found.');
        return;
    }

    let totalRequested = 0;

    // 3. Process Batch
    for (const cand of candidates) {
        const amountTon = cand.points * CONVERSION_RATE;

        // Safety Checks
        if (amountTon > MAX_PAYOUT_TON) {
            KernelLogger.log('WARN', `[PAYOUT] Node ${cand.id} exceeds limit. Skipping.`);
            continue;
        }
        if (totalRequested + amountTon > MAX_TOTAL_PAYOUT_TON) {
            KernelLogger.log('WARN', `[PAYOUT] Circuit Breaker reached.`);
            break;
        }

        const meta = metadata[cand.id];
        if (!meta || !meta.ton_wallet_address) {
            KernelLogger.log('WARN', `[PAYOUT] Node ${cand.id} has no wallet. Skipping.`);
            continue;
        }

        KernelLogger.log('INFO', `[PAYOUT] Requesting ${amountTon.toFixed(4)} TON for ${cand.id}...`);

        // ATOMIC OPERATION
        await DB.beginTransaction();
        try {
            // 1. Deduct Points
            const success = await DB.deductPoints(cand.id, cand.points);
            if (!success) throw new Error('Deduction failed');

            // 2. Create Payout Request (dedicated payouts table)
            const reqId = `req_${Date.now()}_${cand.id}`;
            await DB.createPayout(reqId, cand.id, amountTon, 'TON', { wallet: meta.ton_wallet_address, points_deducted: cand.points });

            await DB.commit();
            totalRequested += amountTon;
            KernelLogger.log('SUCCESS', `[PAYOUT] Request created for ${cand.id}`);

        } catch (e) {
            await DB.rollback();
            KernelLogger.log('ERROR', `[PAYOUT] Failed to create request: ${e.message}`);
        }
    }
    
    KernelLogger.log('INFO', `[PAYOUT] Cycle Complete. Total Requested: ${totalRequested.toFixed(4)} TON`);
}


// Execute
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const isMain = (() => {
  try { return path.resolve(process.argv[1] || '') === __filename; } catch { return false; }
})();
if (isMain) {
  calculatePayouts();
}

export default calculatePayouts;
