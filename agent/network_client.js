/**
 * ENGLISH_IDENTIFIER: network_binary_uplink
 * WHEN_TO_CALL: agent_startup
 */
import WebSocket from 'ws';
import KernelLogger from './logger.js';
import crypto from 'crypto';
import stringify from 'fast-json-stable-stringify';
import { createRequire } from 'module';

// [ENGINEERING_PROVE]
// 1. JSON Protocol
// 2. HMAC Packet Signing (Security)
// 3. Stable Stringify for HMAC consistency

const SHARED_SECRET = process.env.NODE_SECRET; // [SECURITY] Strict Environment

class NetworkClient {
    constructor(agentId, serverUrl) {
        if (!SHARED_SECRET) {
             KernelLogger.log('ERROR', '[FATAL] NODE_SECRET is missing. Agent requires secure environment.');
             process.exit(1);
        }
        this.agentId = agentId;
        this.serverUrl = serverUrl;
        this.ws = null;
        this.reconnectInterval = 1000;
        this.onCommand = null;
        this.lastLatency = 0;
        this.pingStart = 0;
        this.sequence = 0; // [SECURITY] Anti-Replay
    }

    signPayload(payload) {
        // Use fast-json-stable-stringify for consistent hash
        const data = stringify(payload);
        const signature = crypto.createHmac('sha256', SHARED_SECRET)
            .update(data)
            .digest('hex');
        return { ...payload, signature };
    }

    verifyServerSignature(message) {
        const { signature, ...payload } = message;
        if (!signature) return false;
        
        // [SECURITY] Replay Protection
        // 1. Timestamp Check (Allow 60s skew)
        if (payload.timestamp) {
            const now = Date.now();
            if (Math.abs(now - payload.timestamp) > 60000) {
                KernelLogger.log('WARN', `[SECURITY] Stale Packet: ${now - payload.timestamp}ms skew`);
                return false;
            }
        }

        // 2. Sequence Check (If provided)
        if (payload.sequence) {
            if (payload.sequence <= this.serverSequence) {
                KernelLogger.log('WARN', `[SECURITY] Replay Packet: Seq ${payload.sequence} <= ${this.serverSequence}`);
                return false;
            }
            this.serverSequence = payload.sequence;
        }

        // Verify payload matches signature
        const data = stringify(payload);
        const expected = crypto.createHmac('sha256', SHARED_SECRET).update(data).digest('hex');
        return signature === expected;
    }

    connect(authPayload = null) {
        if (authPayload) this.authPayload = authPayload;

        KernelLogger.log('INFO', `Connecting to ${this.serverUrl}...`);
        this.ws = new WebSocket(this.serverUrl);
        this.serverSequence = 0; // Reset on new connection

        this.ws.on('open', () => {
            KernelLogger.log('INFO', 'Connected to Mothership.');
            this.reconnectInterval = 1000;
            
            // Auth Handshake
            const payload = this.authPayload || {
                type: 'AUTH',
                id: this.agentId,
                version: (() => { const r = createRequire(import.meta.url); try { return r('../package.json').version; } catch { return '0.0.0'; } })()
            };
            this.send(payload);
        });

        this.ws.on('message', (data) => {
            try {
                const cmd = JSON.parse(data);
                
                // [SECURITY] Verify Server Signature
                if (!this.verifyServerSignature(cmd)) {
                    KernelLogger.log('ERROR', '[SECURITY] Invalid Server Signature. Dropping packet.');
                    return;
                }

                if (cmd.type === 'PONG') {
                    if (this.pingStart > 0) {
                        this.lastLatency = Date.now() - this.pingStart;
                        this.pingStart = 0;
                    }
                    return;
                }

                if (cmd.type === 'COMMAND' && this.onCommand) {
                    const action = (cmd.payload && cmd.payload.action) ? cmd.payload.action : cmd.action;
                    KernelLogger.log('INFO', `Received Command: ${action}`);
                    const normalized = { ...cmd, action };
                    this.onCommand(normalized);
                }
            } catch (e) {
                KernelLogger.log('ERROR', 'Network Parse Error', { error: e.message });
            }
        });

        this.ws.on('close', () => {
            KernelLogger.log('WARN', 'Disconnected. Reconnecting...');
            this.scheduleReconnect();
        });

        this.ws.on('error', (err) => {
            KernelLogger.log('ERROR', `Socket Error: ${err.message}`);
        });
    }

    scheduleReconnect() {
        setTimeout(() => {
            this.connect();
            this.reconnectInterval = Math.min(this.reconnectInterval * 2, 30000);
        }, this.reconnectInterval);
    }

    send(payload) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            // [SECURITY] Enforce Timestamp & Sequence on ALL packets
            const securePayload = {
                ...payload,
                timestamp: Date.now(),
                sequence: this.sequence++ 
            };
            const signed = this.signPayload(securePayload);
            this.ws.send(JSON.stringify(signed));
        }
    }

    sendReport(gpuData, status, latency) {
        // Payload only, send() adds security headers
        const report = {
            type: 'REPORT',
            id: this.agentId,
            gpu: gpuData,
            status: status,
            latency: latency
        };
        this.send(report);
    }
}

export default NetworkClient;
