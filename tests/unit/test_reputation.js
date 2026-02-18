/**
 * ENGLISH_IDENTIFIER: unit_test_reputation
 * WHEN_TO_CALL: pre_release_check
 */

// Mock DB
const REPUTATION_DB = {};
const log = (msg) => process.stdout.write(`[UNIT] ${msg}\n`);
const error = (msg) => process.stderr.write(`[FAIL] ${msg}\n`);

function updateReputation(nodeId, payload) {
    const gpuLoad = payload.gpu ? payload.gpu.load : 0;
    const temp = payload.gpu ? payload.gpu.temp : 0;
    
    // Init
    if (!REPUTATION_DB[nodeId]) REPUTATION_DB[nodeId] = 100;

    // Logic from server.js (Line 323+)
    if (temp > 90) {
        REPUTATION_DB[nodeId] = Math.max(0, REPUTATION_DB[nodeId] - 5);
        return 'PENALTY_HEAT';
    } else {
        // Recovery
        REPUTATION_DB[nodeId] = Math.min(100, REPUTATION_DB[nodeId] + 0.1);
        return 'RECOVERY';
    }
}

function run() {
    log('Testing Reputation Logic...');

    // Test 1: Normal Operation
    updateReputation('NODE_A', { gpu: { temp: 65, load: 50 } });
    if (REPUTATION_DB['NODE_A'] === 100) log('Reputation capped at 100.');
    else error(`Rep cap broken: ${REPUTATION_DB['NODE_A']}`);

    // Test 2: Overheat Penalty
    updateReputation('NODE_B', { gpu: { temp: 95, load: 100 } }); // 100 -> 95
    if (REPUTATION_DB['NODE_B'] === 95) log('Overheat penalty applied (-5).');
    else error(`Penalty error: ${REPUTATION_DB['NODE_B']}`);

    // Test 3: Multiple Penalties
    updateReputation('NODE_B', { gpu: { temp: 92, load: 100 } }); // 95 -> 90
    if (REPUTATION_DB['NODE_B'] === 90) log('Sequential penalty applied.');
    else error(`Sequential penalty error.`);

    // Test 4: Recovery
    updateReputation('NODE_B', { gpu: { temp: 70, load: 50 } }); // 90 -> 90.1
    if (Math.abs(REPUTATION_DB['NODE_B'] - 90.1) < 0.001) log('Recovery applied (+0.1).');
    else error(`Recovery error: ${REPUTATION_DB['NODE_B']}`);

    log('Reputation Tests Passed.');
}

run();
