/**
 * ENGLISH_IDENTIFIER: arbitrage_engine_core
 * WHEN_TO_CALL: server_start
 */
import KernelLogger from '../agent/logger.js';
import PriceAggregator from './price_aggregator.js';

// [ENGINEERING_PROVE]
// Arbitrage Bot Logic (The Auctioneer):
// 1. Order Book: Central registry of all available compute tasks.
// 2. Pricing Engine: Normalizes prices to USD/hour.
// 3. Matchmaker: Greedy algorithm to assign highest value task to available node.
// 4. External Polling: Fetches LIVE data from PriceAggregator.

class ArbitrageBot {
    constructor(controller, aggregator) {
        this.controller = controller; // Reference to Server for dispatch
        this.orderBook = []; // [ { id, source, price, spec, timestamp } ]
        this.priceAggregator = aggregator || new PriceAggregator(); // Inject or default
        this.isPolling = false;
    }

    start() {
        KernelLogger.log('INFO', '[ARBITRAGE] Bot Started. Monitoring markets...');
        this.priceAggregator.start(); // Start external polling
        this.isPolling = true;
        this.pollLoop();
    }

    stop() {
        this.isPolling = false;
        this.priceAggregator.stop();
    }

    // Ingest orders from gRPC or External APIs
    submitOrder(source, spec, bidPrice) {
        const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        // [SECURITY] Negative Price Check
            if (bidPrice < 0) {
                 KernelLogger.log('WARN', `[ARBITRAGE] Rejected Order: Negative Price ($${bidPrice}) from ${source}`);
                 return null;
            }

            const order = {
                id: orderId,
                source, // e.g., 'GRPC_CLIENT', 'VAST_AI_MARKET'
                price: parseFloat(bidPrice) || 0, // USD/hr
                spec, // { dockerImage, env, ports, requiredGpus }
                timestamp: Date.now()
            };

        this.orderBook.push(order);
        this.sortBook();
        
        KernelLogger.log('INFO', `[ARBITRAGE] New Order: ${source} @ $${order.price}/hr. (Total: ${this.orderBook.length})`);
        
        // Try to fill immediately
        this.tryMatch();
        
        return orderId;
    }

    // Sort by Price (Desc) -> Timestamp (Asc)
    sortBook() {
        this.orderBook.sort((a, b) => {
            if (b.price !== a.price) return b.price - a.price;
            return a.timestamp - b.timestamp;
        });
    }

    // Triggered when a node becomes IDLE or new order arrives
    tryMatch(specificNodeId = null) {
        if (this.orderBook.length === 0) return;

        // Get IDLE nodes from Controller
        const idleNodes = this.controller.getIdleNodes(); // Need to implement in server.js

        for (const order of [...this.orderBook]) {
            // Find best node for this order
            // If specificNodeId is provided, only check that one
            const candidates = specificNodeId 
                ? (idleNodes.includes(specificNodeId) ? [specificNodeId] : [])
                : idleNodes;

            if (candidates.length === 0) break; // No capacity

            // Simple greedy match: First suitable node takes the best order
            // In prod, check VRAM/GPU constraints here
            const bestNode = candidates[0]; // Simplification

            if (bestNode) {
                KernelLogger.log('INFO', `[ARBITRAGE] WINNER: Node ${bestNode} won Order ${order.id} ($${order.price}/hr)`);
                
                try {
                    // Dispatch
                    this.controller.dispatchJob(bestNode, order.spec, order.id);
                    
                    // Remove from Book and Idle list
                    this.orderBook = this.orderBook.filter(o => o.id !== order.id);
                    // We don't remove from idleNodes local var, but the controller state updates
                    return; // Process one match per cycle to be safe, or continue? Let's return to avoid race conditions.
                } catch (e) {
                    KernelLogger.log('ERROR', `[ARBITRAGE] Dispatch Failed: ${e.message}`);
                }
            }
        }
    }

    // Poll External Markets for Orders
    async pollLoop() {
        while (this.isPolling) {
            await new Promise(r => setTimeout(r, 10000)); // Every 10s

            // 1. Get Best Opportunity from Aggregator
            const [bestGpu, bestPrice] = this.priceAggregator.getBestOpportunity();
            
            // [PROFITABILITY_CHECK] Double-check Floor Price (Safety Net)
            if (bestPrice < 0.15) {
                 // Too cheap to bother
                 continue;
            }

            // 2. Simulate finding a matching job on external market if price is attractive
            // In real world: We'd check if we have IDLE nodes of type 'bestGpu' first
            
            if (bestPrice > 0.30) { // Arbitrary threshold for "High Value"
                
                // [ORDER_FLOODING_PROTECTION] Check for existing similar orders
                const duplicate = this.orderBook.find(o => 
                    o.source === 'EXTERNAL_MARKET' && 
                    o.spec.env.TARGET_GPU === bestGpu &&
                    Math.abs(o.price - bestPrice) < 0.05 // Price hasn't changed much
                );

                if (!duplicate) {
                    KernelLogger.log('INFO', `[ARBITRAGE] 💎 Found High-Value Opportunity: ${bestGpu} @ $${bestPrice.toFixed(2)}/hr`);
                    
                    this.submitOrder('EXTERNAL_MARKET', {
                        dockerImage: 'pytorch/pytorch:latest', 
                        env: { JOB_TYPE: 'arbitrage_fill', TARGET_GPU: bestGpu },
                        // In real implementation, we would target specific node capabilities
                    }, bestPrice);
                }
            }
        }
    }
}

export default ArbitrageBot;
