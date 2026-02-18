const DB = require('../../server/db');
const log = (m) => process.stdout.write(`[UNIT] ${m}\n`);
const fail = (m) => { process.stderr.write(`[FAIL] ${m}\n`); process.exit(1); };

(async () => {
  try {
    const nodeId = 'UNIT_NODE_IDEMPOTENT';
    await DB.upsertNode(nodeId, 1000);
    const payoutId = `unit_${Date.now()}`;
    await DB.createPayout(payoutId, nodeId, 1.0, 'TON', {});
    const first = await DB.claimPayout(payoutId);
    const second = await DB.claimPayout(payoutId);
    if (!first) fail('First claim should succeed');
    if (second) fail('Second claim should fail');
    log('PASS: Idempotent payout claim verified');
    process.exit(0);
  } catch (e) {
    fail(e.message);
  }
})();
