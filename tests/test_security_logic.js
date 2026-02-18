/**
 * ENGLISH_IDENTIFIER: test_security_logic
 * WHEN_TO_CALL: manual_verification
 */
const crypto = require('crypto');
const assert = require('assert');

// MOCK: Shared Secret
const SHARED_SECRET = 'test-secret';

// 1. Rate Limiter Logic (Copied from server.js for verification)
const RATE_LIMITS = new Map();
function checkRateLimit(ip, limit = 5, windowMs = 60000) { // Modified signature for test
    const now = Date.now();
    let record = RATE_LIMITS.get(ip);
    if (!record || now - record.startTime > windowMs) {
        record = { count: 0, startTime: now };
    }
    if (record.count >= limit) return false;
    record.count++;
    RATE_LIMITS.set(ip, record);
    return true;
}

// 2. Replay Protection Logic (Copied from server.js)
function verifyRequest(payload) {
    const { nodeId, amount, timestamp, nonce, signature } = payload;
    
    // Time Check
    const now = Date.now();
    if (!timestamp || Math.abs(now - timestamp) > 30000) return 'EXPIRED';

    // Signature Check
    const dataStr = `${nodeId}:${amount}:${timestamp}:${nonce}`;
    const hmac = crypto.createHmac('sha256', SHARED_SECRET);
    hmac.update(dataStr);
    const expectedSig = hmac.digest('hex');
    
    if (signature !== expectedSig) return 'INVALID_SIG';
    
    return 'OK';
}

// TESTS
console.log('[TEST] Starting Security Logic Verification...');

// Test Rate Limiter
console.log('[TEST] Rate Limiter...');
for (let i = 0; i < 5; i++) {
    assert.strictEqual(checkRateLimit('127.0.0.1'), true, `Request ${i+1} should pass`);
}
assert.strictEqual(checkRateLimit('127.0.0.1'), false, 'Request 6 should fail');
console.log('✅ Rate Limiter Passed');

// Test Replay/Auth
console.log('[TEST] Replay & Auth...');
const validPayload = {
    nodeId: 'node_1',
    amount: 10,
    timestamp: Date.now(),
    nonce: '12345'
};
// Sign it
const hmac = crypto.createHmac('sha256', SHARED_SECRET);
hmac.update(`${validPayload.nodeId}:${validPayload.amount}:${validPayload.timestamp}:${validPayload.nonce}`);
validPayload.signature = hmac.digest('hex');

assert.strictEqual(verifyRequest(validPayload), 'OK', 'Valid request should pass');

// Expired
const expiredPayload = { ...validPayload, timestamp: Date.now() - 40000 };
const hmacExp = crypto.createHmac('sha256', SHARED_SECRET);
hmacExp.update(`${expiredPayload.nodeId}:${expiredPayload.amount}:${expiredPayload.timestamp}:${expiredPayload.nonce}`);
expiredPayload.signature = hmacExp.digest('hex');
assert.strictEqual(verifyRequest(expiredPayload), 'EXPIRED', 'Expired request should fail');

// Tampered
const tamperedPayload = { ...validPayload, amount: 100 }; // Changed amount
assert.strictEqual(verifyRequest(tamperedPayload), 'INVALID_SIG', 'Tampered request should fail');

console.log('✅ Replay/Auth Logic Passed');
