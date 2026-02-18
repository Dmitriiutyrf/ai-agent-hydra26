/**
 * ENGLISH_IDENTIFIER: unit_test_hmac
 * WHEN_TO_CALL: pre_release_check
 */

const crypto = require('crypto');
const stringify = require('fast-json-stable-stringify');

const log = (msg) => process.stdout.write(`[UNIT] ${msg}\n`);
const error = (msg) => process.stderr.write(`[FAIL] ${msg}\n`);

// MOCK SHARED SECRET
const SHARED_SECRET = 'test_secret_123';

function signPayload(payload) {
    const data = stringify(payload);
    const signature = crypto.createHmac('sha256', SHARED_SECRET)
        .update(data)
        .digest('hex');
    return { ...payload, signature };
}

function verifySignature(message) {
    if (!message.signature) return false;
    const { signature, ...payload } = message;
    const data = stringify(payload);
    const expected = crypto.createHmac('sha256', SHARED_SECRET)
        .update(data)
        .digest('hex');
    return signature === expected;
}

// TEST CASES
function run() {
    log('Testing HMAC Signing & Verification...');

    const payload = { 
        id: 'NODE_1', 
        status: 'WORKING', 
        load: 99.9,
        nested: { a: 1, b: 2 } 
    };

    // 1. Valid Signature
    const signed = signPayload(payload);
    if (verifySignature(signed)) {
        log('[PASS] Valid signature verified.');
    } else {
        error('Valid signature rejected.');
        process.exit(1);
    }

    // 2. Tampered Payload
    const tampered = { ...signed, load: 100.0 }; // Change data
    if (!verifySignature(tampered)) {
        log('[PASS] Tampered payload rejected.');
    } else {
        error('Tampered payload accepted!');
        process.exit(1);
    }

    // 3. Key Order Stability (fast-json-stable-stringify)
    const shuffledPayload = {
        signature: signed.signature,
        status: 'WORKING', // Swapped order
        id: 'NODE_1',
        load: 99.9,
        nested: { b: 2, a: 1 } // Swapped nested
    };
    
    if (verifySignature(shuffledPayload)) {
        log('[PASS] Key order shuffling handled (Stable Stringify).');
    } else {
        error('Key order shuffling caused verification failure.');
        process.exit(1);
    }

    log('HMAC Tests Passed.');
}

run();
