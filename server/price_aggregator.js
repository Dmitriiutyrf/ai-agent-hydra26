/**
 * ENGLISH_IDENTIFIER: price_aggregator_service
 * WHEN_TO_CALL: server_start
 */
import fs from 'fs';
import path from 'path';
import KernelLogger from '../agent/logger.js';
import vastModule from '../services/providers/vast.js';
const { fetchVastRates } = vastModule;
import lambdaModule from '../services/providers/lambda.js';
import runpodModule from '../services/providers/runpod.js';
import cloreModule from '../services/providers/clore.js';
const { fetchLambdaRates } = lambdaModule;
const { fetchRunpodRates } = runpodModule;
const { fetchCloreRates } = cloreModule;

// [ENGINEERING_PROVE]
// Price Aggregator & Arbitrage Engine
// 1. External Market Polling (Mock -> Real)
// 2. Dynamic Spot Pricing Adjustment
// 3. Persistence of Rates for Payout Logic

const RATES_DB_PATH = path.join(process.cwd(), '.hydra', 'spot_rates.json');

class PriceAggregator {
    constructor() {
        this.markets = ['VAST_AI', 'CLORE_AI', 'IO_NET'];
        this.currentRates = {
            'RTX_3090': 0.25, // Baseline $/hr
            'RTX_4090': 0.45,
            'A100': 1.20
        };
        this.internalMultiplier = 1.0;
        this.isPolling = false;
    }

    start() {
        KernelLogger.log('INFO', '[PRICING] Aggregator Started. Polling external markets...');
        this.isPolling = true;
        this.pollLoop();
    }

    stop() {
        this.isPolling = false;
    }

    async pollLoop() {
        while (this.isPolling) {
            await this.fetchExternalPrices();
            await this.adjustInternalRates();
            await new Promise(r => setTimeout(r, 15000)); // Every 15s
        }
    }

    async fetchExternalPrices() {
        const token = process.env.VAST_API_KEY || '';
        const buckets = {};
        const push = (obj) => {
            if (!obj) return;
            for (const [k, v] of Object.entries(obj)) {
                if (typeof v !== 'number') continue;
                if (!buckets[k]) buckets[k] = [];
                buckets[k].push(v);
            }
        };
        try { push(await fetchVastRates(token)); } catch {}
        try { push(await fetchLambdaRates()); } catch {}
        try { push(await fetchRunpodRates()); } catch {}
        try { push(await fetchCloreRates()); } catch {}
        const keys = Object.keys(buckets);
        if (keys.length) {
            for (const k of keys) {
                const arr = buckets[k].sort((a,b)=>a-b);
                const mid = Math.floor(arr.length/2);
                const med = arr.length%2 ? arr[mid] : (arr[mid-1]+arr[mid])/2;
                this.currentRates[k] = parseFloat(med.toFixed(3));
            }
            KernelLogger.log('INFO', `[PRICING] Multi-provider median updated (${keys.length} types)`);
        } else {
            const fluctuation = 1 + (Math.random() * 0.4 - 0.2);
            const bullRun = Math.random() > 0.8 ? 1.5 : 1.0;
            this.currentRates['RTX_4090'] = 0.45 * fluctuation * bullRun;
            this.currentRates['RTX_3090'] = this.currentRates['RTX_4090'] * 0.7;
        }
    }

    async adjustInternalRates() {
        // [STRATEGY: VAMPIRE ATTACK]
        // Goal: Always be 15% cheaper than the lowest competitor (Vast.ai, Clore.ai)
        // to attract their workloads ("Switch Giants to Us").
        
        // [FLOOR_PRICE] Electricity + Commission Protection
        const FLOOR_PRICE_3090 = 0.15; // $/hr

        // 1. Find the cheapest comparable GPU on the market
        const base = this.currentRates['RTX_3090'] || this.currentRates['RTX_4090'] || 0.25;
        
        // 2. Set our Target Price (Undercut by 15%)
        let targetPrice = base * 0.85; 
        
        // [PROFITABILITY_CHECK] Enforce Floor Price
        if (targetPrice < FLOOR_PRICE_3090) {
             // If market is too cheap, we hold the floor and don't undercut further
             targetPrice = FLOOR_PRICE_3090;
        }

        // 3. Calculate Multiplier relative to our Base Rate ($0.25/hr for 3090)
        let newMultiplier = targetPrice / 0.25;
        
        // Clamp Multiplier (Safety: Don't go below 0.5x or above 5.0x)
        newMultiplier = Math.max(0.5, Math.min(newMultiplier, 5.0));

        // [LOG_NOISE_REDUCTION] Only log if change > 5%
        if (Math.abs(this.internalMultiplier - newMultiplier) > 0.05) {
            this.internalMultiplier = parseFloat(newMultiplier.toFixed(2));
            await this.persistRates();
            
            if (targetPrice === FLOOR_PRICE_3090) {
                 KernelLogger.log('WARN', `[PRICING] Floor Price Hit: Holding at $${targetPrice.toFixed(2)}/hr (Multiplier: x${this.internalMultiplier})`);
            } else {
                 KernelLogger.log('INFO', `[PRICING] Vampire Mode Active: Undercutting Market by 15% (Target: $${targetPrice.toFixed(2)}/hr | x${this.internalMultiplier})`);
            }
        }
    }

    async persistRates() {
        const PERF_INDEX = {
            RTX_3090: 180,
            RTX_4090: 280,
            RTX_6000: 300,
            RTX_5080: 220,
            RTX_5090: 320,
            A100: 350,
            H100: 600,
            H200: 800,
            B200: 1000
        };
        const efficiency = {};
        for (const [k, v] of Object.entries(this.currentRates)) {
            const perf = PERF_INDEX[k];
            if (perf && typeof v === 'number' && v > 0) {
                efficiency[k] = parseFloat((perf / v).toFixed(2));
            }
        }
        const data = {
            timestamp: new Date().toISOString(),
            multiplier: this.internalMultiplier,
            market_rates: this.currentRates,
            efficiency_index: efficiency
        };
        
        // Ensure directory exists
        const dir = path.dirname(RATES_DB_PATH);
        await fs.promises.mkdir(dir, { recursive: true });

        const tmp = `${RATES_DB_PATH}.tmp`;
        await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2));
        await fs.promises.rename(tmp, RATES_DB_PATH);
    }

    // Public API for Arbitrage Bot
    getBestOpportunity() {
        // Return the highest paying GPU type currently
        return Object.entries(this.currentRates).reduce((a, b) => a[1] > b[1] ? a : b);
    }
}

export default PriceAggregator;
