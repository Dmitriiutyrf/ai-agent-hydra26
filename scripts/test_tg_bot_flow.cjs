/**
 * ENGLISH_IDENTIFIER: test_tg_bot_flow
 * WHEN_TO_CALL: manual_verification
 */
const fs = require('fs');
const path = require('path');
const modCtrl = require('../server/tg_bot_logic');
const TelegramBotController = modCtrl.TelegramBotController || modCtrl.default || modCtrl;
const KernelLogger = require('../agent/logger');

const API_KEYS_PATH = path.join(process.cwd(), '.hydra', 'api_keys.json');

class MockContext {
    constructor(userId) {
        this.userId = userId;
        this.replies = [];
        this.from = { id: userId };
    }

    reply(msg) {
        this.replies.push(msg);
        return Promise.resolve();
    }
}

async function run() {
    KernelLogger.log('INFO', '[TEST] === Starting TG Bot Flow Test ===');

    const controller = new TelegramBotController();
    const userId = 'USER_TEST_123';
    const ctx = new MockContext(userId);

    await controller.handleStart(ctx);
    if (ctx.replies[0].includes('Welcome to the Future')) {
        KernelLogger.log('INFO', '[TEST] PASS: /start handled correctly.');
    } else {
        KernelLogger.log('ERROR', '[TEST] FAIL: /start response invalid.');
        process.exit(1);
    }

    await controller.handleBuyApi(ctx);
    const paymentMsg = ctx.replies[1];
    
    const match = paymentMsg.match(/buy_api_(PAY-[\w-]+)/);
    if (!match) {
        KernelLogger.log('ERROR', '[TEST] FAIL: Payment ID not found in response.');
        process.exit(1);
    }
    const paymentId = match[1];
    KernelLogger.log('INFO', `[TEST] PASS: Payment Created: ${paymentId}`);

    const verifyCtx = new MockContext(userId);
    await controller.handleVerify(verifyCtx, paymentId);
    
    const verifyMsg = verifyCtx.replies[0];
    if (verifyMsg.includes('API Key:')) {
        KernelLogger.log('INFO', '[TEST] PASS: API Key Issued.');
    } else {
        KernelLogger.log('ERROR', `[TEST] FAIL: API Key not issued. Msg: ${verifyMsg}`);
        process.exit(1);
    }

    if (fs.existsSync(API_KEYS_PATH)) {
        const db = JSON.parse(fs.readFileSync(API_KEYS_PATH, 'utf8'));
        const entry = Object.values(db).find(k => k.userId === userId);
        if (entry && entry.status === 'ACTIVE') {
            KernelLogger.log('INFO', `[TEST] PASS: Key persisted in DB for ${userId}`);
        } else {
            KernelLogger.log('ERROR', '[TEST] FAIL: Key not found in DB.');
            process.exit(1);
        }
    } else {
        KernelLogger.log('ERROR', '[TEST] FAIL: DB file missing.');
        process.exit(1);
    }

    KernelLogger.log('INFO', '[TEST] === TG BOT FLOW VERIFIED ===');
}

run();
