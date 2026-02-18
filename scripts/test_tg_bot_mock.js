/**
 * ENGLISH_IDENTIFIER: test_tg_bot_mock
 * WHEN_TO_CALL: manual_verification
 */
import TelegramBotController from '../server/tg_bot_logic.js';

// [ENGINEERING_PROVE]
// Mock Telegraf Context
// We simulate user interactions without connecting to Telegram servers.
// This ensures logic correctness (payment generation, key issuance) before deployment.

class MockContext {
    constructor(userId) {
        this.from = { id: userId, first_name: 'TestUser' };
        this.replyLog = [];
    }

    async reply(message) {
        console.log(`[BOT_REPLY] to ${this.from.id}: \n${message}\n`);
        this.replyLog.push(message);
        return { message_id: Math.floor(Math.random() * 10000) };
    }
}

async function runTest() {
    console.log('=== Starting Telegram Bot Logic Test ===');
    
    // Initialize Controller
    const bot = new TelegramBotController();
    const userId = 123456789;
    const ctx = new MockContext(userId);

    // 1. Test /start
    console.log('\n--- Test 1: /start ---');
    await bot.handleStart(ctx);

    // 2. Test /status
    console.log('\n--- Test 2: /status ---');
    const mockServerState = { activeNodes: 5, spotPrice: 0.35 };
    await bot.handleStatus(ctx, mockServerState);

    // 3. Test /buy_api
    console.log('\n--- Test 3: /buy_api ---');
    await bot.handleBuyApi(ctx);

    // Extract Payment ID from reply
    const lastReply = ctx.replyLog[ctx.replyLog.length - 1];
    const match = lastReply.match(/\/verify_(PAY-\d+-\d+)/);
    
    if (!match) {
        console.error('❌ FAILED: Could not extract Payment ID from response.');
        process.exit(1);
    }
    
    const paymentId = match[1];
    console.log(`[TEST] Extracted Payment ID: ${paymentId}`);

    // 4. Test /verify (Success Case)
    console.log(`\n--- Test 4: /verify ${paymentId} ---`);
    
    // Mock the handler call usually done by regex in main bot file
    await bot.handleVerify(ctx, paymentId);

    // Check if API Key was issued
    const verifyReply = ctx.replyLog[ctx.replyLog.length - 1];
    if (verifyReply.includes('sk_live_')) {
        console.log('✅ PASS: API Key successfully issued.');
    } else {
        console.error('❌ FAILED: API Key not found in response.');
        process.exit(1);
    }

    console.log('\n=== Telegram Bot Logic Verified ===');
}

runTest().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
});
