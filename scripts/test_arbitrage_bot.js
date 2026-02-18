/**
 * ENGLISH_IDENTIFIER: test_arbitrage_bot
 * WHEN_TO_CALL: test_phase
 */
const assert = require('assert');
const ArbitrageBot = require('../server/arbitrage_bot');
const KernelLogger = require('../agent/logger');

// Mock Logger to suppress output during tests
KernelLogger.log = () => {};

// Mock Controller
class MockController {
    constructor() {
        this.idleNodes = [];
        this.dispatched = [];
    }

    getIdleNodes() {
        return this.idleNodes;
    }

    dispatchJob(nodeId, spec, orderId) {
        this.dispatched.push({ nodeId, spec, orderId });
    }
}

async function runTests() {
    console.log('[TEST] Starting ArbitrageBot Tests...');

    // Test 1: Sorting Logic (Price Priority)
    {
        const controller = new MockController();
        const bot = new ArbitrageBot(controller);
        
        // Disable polling for unit test
        bot.isPolling = false; 
        bot.priceAggregator = { start: () => {}, stop: () => {} };

        bot.orderBook = [
            { id: '1', price: 0.10, timestamp: 100 },
            { id: '2', price: 0.50, timestamp: 100 },
            { id: '3', price: 0.20, timestamp: 100 }
        ];

        bot.sortBook();

        assert.strictEqual(bot.orderBook[0].id, '2', 'Highest price should be first');
        assert.strictEqual(bot.orderBook[1].id, '3', 'Second highest price should be second');
        assert.strictEqual(bot.orderBook[2].id, '1', 'Lowest price should be last');
        console.log('✅ Test 1 Passed: Price Sorting');
    }

    // Test 2: Sorting Logic (Time Priority for Same Price)
    {
        const controller = new MockController();
        const bot = new ArbitrageBot(controller);
        bot.isPolling = false;
        bot.priceAggregator = { start: () => {}, stop: () => {} };

        bot.orderBook = [
            { id: 'new', price: 0.50, timestamp: 200 },
            { id: 'old', price: 0.50, timestamp: 100 }
        ];

        bot.sortBook();

        assert.strictEqual(bot.orderBook[0].id, 'old', 'Older order should be first for same price');
        assert.strictEqual(bot.orderBook[1].id, 'new', 'Newer order should be second');
        console.log('✅ Test 2 Passed: Timestamp Sorting');
    }

    // Test 3: Matching Logic
    {
        const controller = new MockController();
        const bot = new ArbitrageBot(controller);
        bot.isPolling = false;
        bot.priceAggregator = { start: () => {}, stop: () => {} };

        // Setup
        controller.idleNodes = ['NODE_A', 'NODE_B'];
        bot.submitOrder('TEST', { image: 'test' }, 0.50); // Order 1
        
        // Assert Dispatch
        assert.strictEqual(controller.dispatched.length, 1, 'Should dispatch 1 job');
        assert.strictEqual(controller.dispatched[0].nodeId, 'NODE_A', 'Should pick first idle node');
        assert.strictEqual(bot.orderBook.length, 0, 'Order book should be empty');
        
        console.log('✅ Test 3 Passed: Basic Matching');
    }

     // Test 4: No Match if No Idle Nodes
     {
        const controller = new MockController();
        const bot = new ArbitrageBot(controller);
        bot.isPolling = false;
        bot.priceAggregator = { start: () => {}, stop: () => {} };

        controller.idleNodes = []; // No nodes
        bot.submitOrder('TEST', { image: 'test' }, 0.50);

        assert.strictEqual(controller.dispatched.length, 0, 'Should NOT dispatch');
        assert.strictEqual(bot.orderBook.length, 1, 'Order should remain in book');
        
        console.log('✅ Test 4 Passed: No Capacity');
    }

    console.log('[TEST] All ArbitrageBot Tests Passed.');
}

runTests().catch(e => {
    console.error('❌ Test Failed:', e);
    process.exit(1);
});
