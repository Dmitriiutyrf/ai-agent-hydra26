
/**
 * ENGLISH_IDENTIFIER: test_crypto_logic
 * WHEN_TO_CALL: manual_verification
 */
const { CryptoListener } = require('../scripts/crypto_listener');
const assert = require('assert');
const KernelLogger = require('../agent/logger');

// Mock Environment
process.env.TON_WALLET_ADDRESS = 'EQD__________________________________________'; // Mock
process.env.TON_ENDPOINT = 'https://testnet.toncenter.com/api/v2/jsonRPC';

// Mock Logger
KernelLogger.log = (level, msg) => console.log(`[${level}] ${msg}`);

async function testCryptoListener() {
    console.log('[TEST] Starting Crypto Listener Unit Test...');

    let paymentDetected = false;
    let depositDetected = false;

    const listener = new CryptoListener(process.env.TON_WALLET_ADDRESS, (data) => {
        console.log('[TEST] Callback Received:', data);
        
        if (data.type === 'PAYMENT_CONFIRMED') {
            if (data.paymentId === 'test_payment_123' && data.amount === 10) {
                paymentDetected = true;
            }
        }
        
        if (data.type === 'DEPOSIT_CONFIRMED') {
            if (data.clientId === 'client_test_user' && data.amount === 50) {
                depositDetected = true;
            }
        }
    });

    // Mock Internal Processing
    // Simulate Payment
    await listener.processTransaction({
        inMessage: {
            info: {
                type: 'internal',
                src: 'EQSender...',
                value: { coins: '10000000000' } // 10 TON
            },
            body: {
                beginParse: () => ({
                    remainingBits: 32,
                    loadUint: (bits) => 0, // OpCode 0 (Text)
                    loadStringTail: () => 'buy_api_test_payment_123'
                })
            }
        },
        lt: '100'
    });

    // Simulate Deposit
    await listener.processTransaction({
        inMessage: {
            info: {
                type: 'internal',
                src: 'EQSender...',
                value: { coins: '50000000000' } // 50 TON
            },
            body: {
                beginParse: () => ({
                    remainingBits: 32,
                    loadUint: (bits) => 0, // OpCode 0 (Text)
                    loadStringTail: () => 'client_test_user'
                })
            }
        },
        lt: '101'
    });

    if (paymentDetected && depositDetected) {
        console.log('[TEST] SUCCESS: Both Payment and Deposit logic verified.');
        process.exit(0);
    } else {
        console.error('[TEST] FAILED: Logic did not trigger expected callbacks.');
        process.exit(1);
    }
}

testCryptoListener();
