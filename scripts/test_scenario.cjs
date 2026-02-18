/**
 * ENGLISH_IDENTIFIER: system_integration_test
 * WHEN_TO_CALL: on_demand_verification
 */
const { spawn } = require('child_process');
const http = require('http');

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Helper to make requests with Basic Auth
const TEST_PORT = process.env.TEST_PORT || '3021';
const BASE_URL = `http://localhost:${TEST_PORT}`;

async function fetchWithAuth(url, method = 'GET') {
    return new Promise((resolve, reject) => {
        const options = {
            headers: {
                'Authorization': 'Basic ' + Buffer.from('admin:admin_secret_change_me').toString('base64'),
                'Accept': 'application/json'
            }
        };
        
        http.get(url, options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    resolve(data);
                }
            });
        }).on('error', reject);
    });
}

async function waitForNode(nodeId, timeout = 15000) {
    console.log(`[TEST] Waiting for Node ${nodeId}...`);
    const start = Date.now();
    while (Date.now() - start < timeout) {
        try {
            const status = await fetchWithAuth(`${BASE_URL}/admin`);
            if (status.nodes && status.nodes.includes(nodeId)) {
                return status;
            }
        } catch (e) {}
        await sleep(1000);
    }
    throw new Error(`Node ${nodeId} did not appear within ${timeout}ms`);
}

async function waitForPoints(nodeId, minPoints = 0.001, timeout = 20000) {
    console.log(`[TEST] Waiting for Points > ${minPoints}...`);
    const start = Date.now();
    while (Date.now() - start < timeout) {
        try {
            const status = await fetchWithAuth(`${BASE_URL}/admin`);
            const pts = status.points[nodeId] || 0;
            if (pts > minPoints) {
                return pts;
            }
        } catch (e) {}
        await sleep(2000);
    }
    throw new Error(`Node ${nodeId} failed to accrue points within ${timeout}ms`);
}

async function sendCommand(id, action) {
    return new Promise((resolve, reject) => {
        const options = {
            headers: {
                'Authorization': 'Basic ' + Buffer.from('admin:admin_secret_change_me').toString('base64')
            }
        };
        http.get(`${BASE_URL}/cmd?id=${id}&action=${action}`, options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve(data));
        }).on('error', reject);
    });
}

async function run() {
    console.log('[TEST] === Starting Hydra Integration Test Suite ===');
    
    console.log('[TEST] Launching Mothership (server.js)...');
    const server = spawn('node', ['server.js'], { 
        env: { ...process.env, NODE_SECRET: 'test_secret', ADMIN_SECRET: 'admin_secret_change_me', PORT: TEST_PORT },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false 
    });
    
    server.stdout.on('data', (data) => console.log(`[SERVER] ${data.toString().trim()}`));
    server.stderr.on('data', (data) => console.error(`[SERVER ERR] ${data.toString().trim()}`));

    await sleep(2000);

    console.log('[TEST] Launching Agent (agent/main.js)...');
    const agent = spawn('node', ['agent/main.js'], { 
        env: { 
            ...process.env, 
            AGENT_ID: 'TEST_LINUX_NODE', 
            NODE_SECRET: 'test_secret',
            SERVER_URL: `ws://localhost:${TEST_PORT}`,
            MOCK_GPU: 'true',
            TON_WALLET: 'UQCXezG-iL1uclt-S3TvBoZAxB2egi614vBRw0jdK5F5vTLW'
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false 
    });

    agent.stdout.on('data', (data) => console.log(`[AGENT] ${data.toString().trim()}`));
    
    console.log('[TEST] Step 1: Waiting for Agent Connection via /admin...');
    try {
        const status1 = await waitForNode('TEST_LINUX_NODE');
        console.log('[TEST] PASS: Agent connected successfully.');

        console.log('[TEST] Step 2: Sending START_WORKLOAD...');
        const cmdResponse = await sendCommand('TEST_LINUX_NODE', 'START_WORKLOAD');
        console.log(`[TEST] Command Response: ${cmdResponse}`);
        
        if (!cmdResponse.includes('sent to')) {
            throw new Error('Failed to send command');
        }

        console.log('[TEST] Waiting for points accrual...');
        const points = await waitForPoints('TEST_LINUX_NODE');
        
        console.log(`[TEST] Step 3: Points Balance: ${points}`);
        console.log('[TEST] PASS: Points accrued (Workload Active).');
        
        const status2 = await fetchWithAuth(`${BASE_URL}/admin`);
        const rep = (status2 && status2.reputation) ? status2.reputation['TEST_LINUX_NODE'] : undefined;
        console.log(`[TEST] Step 4: Initial Reputation: ${rep}`);
        
        if (rep !== undefined) {
             console.log('[TEST] PASS: Reputation tracking active.');
        }

        console.log('[TEST] Step 5: Sending STOP_WORKLOAD...');
        await sendCommand('TEST_LINUX_NODE', 'STOP_WORKLOAD');
        await sleep(2000);
        console.log('[TEST] PASS: Stop command sent.');

        console.log('[TEST] === ALL SYSTEM TESTS PASSED ===');

    } catch (e) {
        console.error('[TEST] FAILURE:', e.message);
        process.exit(1);
    } finally {
        console.log('[TEST] Teardown...');
        server.kill();
        agent.kill();
        process.exit(0);
    }
}

run();
