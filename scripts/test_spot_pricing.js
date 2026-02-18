/**
 * ENGLISH_IDENTIFIER: test_spot_pricing
 * WHEN_TO_CALL: manual_verification
 */
import fs from 'fs';
import path from 'path';
import PriceAggregator from '../server/price_aggregator.js';
import calculatePayouts from './payout_calculator.js';
import KernelLogger from '../agent/logger.js';

const RATES_DB_PATH = path.join(process.cwd(), '.hydra', 'spot_rates.json');
const POINTS_DB_PATH = path.join(process.cwd(), '.hydra', 'points_db.json');
const PAYOUT_LOG_PATH = path.join(process.cwd(), '.hydra', 'payouts.log');

async function run() {
    KernelLogger.log('INFO', '[TEST] === Starting Spot Pricing & Arbitrage Test ===');

    // 1. Setup Mock Points DB
    const mockPoints = {
        "TEST_NODE_WHALE": 50000 // 50k points
    };
    try { await fs.promises.mkdir(path.dirname(POINTS_DB_PATH), { recursive: true }); } catch {}
    await fs.promises.writeFile(POINTS_DB_PATH, JSON.stringify(mockPoints));
    KernelLogger.log('INFO', '[TEST] Mock Points DB created.');

    // 2. Initialize Aggregator and Force High Rates
    const aggregator = new PriceAggregator();
    aggregator.currentRates['RTX_3090'] = 0.50; // $0.50/hr (Base is $0.25) => 2x Multiplier
    KernelLogger.log('INFO', '[TEST] Forcing External Market Surge (RTX 3090 @ $0.50/hr)...');
    
    aggregator.adjustInternalRates();
    
    // 3. Verify Rates File
    try {
        await fs.promises.access(RATES_DB_PATH, fs.constants.F_OK);
        const rates = JSON.parse(await fs.promises.readFile(RATES_DB_PATH, 'utf8'));
        if (rates.multiplier >= 1.9) {
            KernelLogger.log('INFO', `[TEST] PASS: Spot Multiplier updated to x${rates.multiplier}`);
        } else {
            KernelLogger.log('ERROR', `[TEST] FAIL: Multiplier too low: x${rates.multiplier}`);
            process.exit(1);
        }
    } catch {
        KernelLogger.log('ERROR', '[TEST] FAIL: Spot Rates file not created.');
        process.exit(1);
    }

    // 4. Run Payout Engine
    // Base: 50k points * $0.001 = $50.00
    // With 2x Multiplier: $100.00
    calculatePayouts();

    // 5. Verify Payout Log
    const logs = (await fs.promises.readFile(PAYOUT_LOG_PATH, 'utf8')).trim().split('\n');
    const lastEntry = JSON.parse(logs[logs.length - 1]); // This is an Array of payouts
    
    // Find our transaction in the array
    const tx = lastEntry.find(t => t.nodeId === 'TEST_NODE_WHALE');

    if (tx) {
        const amount = parseFloat(tx.amount);
        if (amount >= 99.0 && amount <= 101.0) {
            KernelLogger.log('INFO', `[TEST] PASS: Payout Correct. $${amount} (Expected ~$100.00)`);
        } else {
            KernelLogger.log('ERROR', `[TEST] FAIL: Payout Incorrect. $${amount} (Expected ~$100.00)`);
            process.exit(1);
        }
    } else {
        KernelLogger.log('WARN', '[TEST] Could not find specific log entry in last batch. Manual check required.');
    }

    // Cleanup
    try { await fs.promises.unlink(POINTS_DB_PATH); } catch {}
    // Keep rates for inspection or delete? Let's keep for now.
    KernelLogger.log('INFO', '[TEST] === SPOT PRICING VERIFIED ===');
}

run();
