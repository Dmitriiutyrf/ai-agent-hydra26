/**
 * ENGLISH_IDENTIFIER: unit_test_payout_calculator
 * WHEN_TO_CALL: pre_release_check
 */
const assert = require('assert');
const proxyquire = require('proxyquire').noCallThru();
const KernelLogger = require('../../agent/logger');

KernelLogger.log = () => {};

// Mock DB
const calls = [];
const MockDB = {
  getAllNodes: async () => ({ NODE_OK: 4000, NODE_SKIP_NO_WALLET: 2000 }),
  getAllMetadata: async () => ({ NODE_OK: { ton_wallet_address: 'EQ_TEST_WALLET' } }),
  beginTransaction: async () => { calls.push('begin'); },
  commit: async () => { calls.push('commit'); },
  rollback: async () => { calls.push('rollback'); },
  deductPoints: async (id, pts) => { calls.push(`deduct:${id}:${pts}`); return true; },
  createPayout: async (id, nodeId, amount, currency, meta) => { calls.push(`payout:${nodeId}:${amount}:${currency}`); }
};

const calculatePayouts = proxyquire('../../scripts/payout_calculator', {
  '../server/db': MockDB
});

async function run() {
  await calculatePayouts();
  assert.ok(calls.includes('begin'), 'beginTransaction not called');
  assert.ok(calls.includes('commit'), 'commit not called');
  assert.ok(calls.find(c => c.startsWith('deduct:NODE_OK:')), 'deductPoints not called for NODE_OK');
  assert.ok(calls.find(c => c.startsWith('payout:NODE_OK:')), 'createPayout not called for NODE_OK');
  console.log('[UNIT] Payout Calculator Passed');
}

run();
