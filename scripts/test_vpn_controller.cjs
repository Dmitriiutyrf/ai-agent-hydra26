/**
 * ENGLISH_IDENTIFIER: test_vpn_controller
 * WHEN_TO_CALL: test_phase
 */
const assert = require('assert');
const path = require('path');
const proxyquire = require('proxyquire');

async function runTests() {
    console.log('[TEST] Starting VPN Controller Tests...');

    const mockVlessLink = 'vless://uuid@example.com:443?security=tls&type=ws&path=/&host=example.com#TestNode';
    const mockSubscriptionBody = Buffer.from(mockVlessLink).toString('base64');
    
    const mocks = {
        'fs': {
            existsSync: (p) => true,
            mkdirSync: () => {},
            writeFileSync: (p, d) => {},
            unlinkSync: () => {},
            createWriteStream: () => ({ on: (e, cb) => e === 'finish' && cb(), close: () => {} })
        },
        'child_process': {
            spawn: (cmd, args) => {
                return {
                    on: (evt, cb) => {},
                    kill: () => {},
                    stderr: { on: () => {} },
                    stdout: { on: () => {} },
                    unref: () => {}
                };
            },
            execSync: () => {}
        },
        'https': {
            get: (url, cb) => {
                const res = {
                    statusCode: 200,
                    headers: {},
                    on: (evt, handler) => {
                        if (evt === 'data') handler(mockSubscriptionBody);
                        if (evt === 'end') handler();
                    }
                };
                cb(res);
                return { on: () => {} };
            }
        },
        '../agent/logger': {
            log: () => {}
        }
    };

    {
        delete process.env.VPN_SUBSCRIPTION_URL;
        const vpn = proxyquire('../server/vpn_controller', mocks);
        await vpn.init();
        assert.strictEqual(vpn.process, null, 'Process should be null if no URL');
        console.log('✅ Test 1 Passed: Init without URL');
    }

    {
        process.env.VPN_SUBSCRIPTION_URL = 'http://mock-subscription.com';
        
        let spawnCalled = false;
        mocks.child_process.spawn = (cmd, args) => {
            if (cmd.includes('xray')) spawnCalled = true;
            return {
                on: () => {},
                kill: () => {},
                stderr: { on: () => {} },
                stdout: { on: () => {} },
                unref: () => {}
            };
        };

        const vpn = proxyquire('../server/vpn_controller', mocks);
        await vpn.init();
        
        assert.strictEqual(spawnCalled, true, 'Should spawn Xray process');
        
        assert.strictEqual(process.env.HTTP_PROXY, undefined, 'HTTP_PROXY should NOT be set globally');
        assert.strictEqual(process.env.HTTPS_PROXY, undefined, 'HTTPS_PROXY should NOT be set globally');
        
        console.log('✅ Test 2 Passed: Init with URL & Isolation');
    }

    console.log('[TEST] All VPN Controller Tests Passed.');
}

runTests().catch(err => {
    console.error('❌ Test Failed:', err);
    process.exit(1);
});
