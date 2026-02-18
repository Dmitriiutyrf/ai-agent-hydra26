/**
 * ENGLISH_IDENTIFIER: financial_e2e_test
 * WHEN_TO_CALL: pre_release_check
 */
const DB = require('../server/db');

async function run() {
    try {
        console.log('[TEST] Starting Financial Integrity Test (SQLite Edition)...');

        const nodeId = 'TEST_NODE_EARNER';
        const initialPoints = await DB.getPoints(nodeId);
        console.log(`[TEST] Initial Points: ${initialPoints}`);

        await DB.upsertNode(nodeId, 15000);
        const newPoints = await DB.getPoints(nodeId);
        
        if (newPoints !== initialPoints + 15000) {
            throw new Error(`Points mismatch. Expected ${initialPoints + 15000}, got ${newPoints}`);
        }
        console.log('[TEST] PASS: Points accumulation verified.');

        const payoutId = `po_${Date.now()}`;
        await DB.createPayout(payoutId, nodeId, 15.0, 'TON', { wallet: 'EQ_TEST_WALLET' });

        const po = await DB.getPayout(payoutId);
        if (!po) throw new Error('Payout record not found in DB.');
        if (po.amount !== 15.0) throw new Error(`Incorrect amount: ${po.amount}`);
        if (po.status !== 'PENDING') throw new Error(`Incorrect status: ${po.status}`);
        
        console.log('[TEST] PASS: Payout logged correctly in SQLite.');
        console.log(`[TEST] Logged Payload: ${JSON.stringify(po)}`);

        console.log('[TEST] === FINANCIAL INTEGRITY VERIFIED ===');

    } catch (e) {
        console.error('[TEST] FAILURE:', e.message);
        process.exit(1);
    }
}

run();
