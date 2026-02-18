/**
 * ENGLISH_IDENTIFIER: agent_orchestrator_main
 * WHEN_TO_CALL: service_start
 */
import dotenv from 'dotenv';
dotenv.config();
import KernelLogger from './logger.js';
import GpuInterface from './gpu_interface.js';
import PayloadManager from './payload_manager.js';
import NetworkClient from './network_client.js';
import AntiCheat from './anti_cheat.js';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);

// [ENGINEERING_PROVE]
// Agent Architecture 2.0 (GPU Arbitrage):
// 1. Loop: Monitor GPU -> Report -> Listen for Commands
// 2. State Machine: IDLE <-> WORK
// 3. Points: Calculated on Server based on REPORT

const CONFIG = {
    SERVER_URL: process.env.SERVER_URL || 'ws://localhost:3010',
    AGENT_ID: process.env.AGENT_ID || `gpu-node-${Math.floor(Math.random() * 10000)}`
};

class Orchestrator {
    constructor() {
        this.agentId = CONFIG.AGENT_ID;
        // Initialize with default URL
        this.network = new NetworkClient(this.agentId, CONFIG.SERVER_URL);
        this.pointsAccumulated = 0; // Local counter for debug
        this.isThrottled = false; // Hysteresis State
    }

    async start() {
        KernelLogger.log('INFO', 'Initializing GPU Arbitrage Agent...');
        
        // 0. Anti-Cheat Verification
        const securityCheck = AntiCheat.verifyEnvironment();
        if (!securityCheck.trusted) {
            KernelLogger.log('ERROR', `Security Violation: ${securityCheck.reason}`);
            // Proceeding with caution for now, but in strict prod we would exit
        } else {
            KernelLogger.log('INFO', 'Environment Verified: Trusted Hardware Access');
        }

        // 0.5. Initial Hardware Check
        const gpus = await GpuInterface.scan();
        if (gpus.length === 0) {
            KernelLogger.log('ERROR', 'CRITICAL: No NVIDIA GPU detected. Agent hibernating.');
            // In a real app we might exit, but here we keep the process alive for the test runner to see the log
            // We just won't connect to network
            return; 
        }

        // 1. Connect Network
        // (Network initialized in constructor)
        this.network.onCommand = (cmd) => this.handleCommand(cmd);

        // Register Payload Metrics (from clore-sim or other workers)
        PayloadManager.onMetric = (metric) => {
            const gpuData = {
                name: 'NVIDIA GeForce RTX 4090 (SIMULATED)',
                load: metric.load,
                temp: metric.temp,
                power: metric.power,
                memory: { used: 12000, total: 24000 }
            };
            this.network.sendReport(gpuData, 'WORKING', this.network.lastLatency);
        };
        PayloadManager.onComplete = (result) => {
            try {
                this.network.send({ type: 'TASK_COMPLETE', payload: { result, agentId: this.agentId } });
            } catch {}
        };

        // Auth Handshake with Geo-IP (Mocked for now)
        // In production, agent pings a geo-service or server determines IP
        const authPayload = {
            type: 'AUTH',
            id: this.agentId,
            version: (() => { const r = createRequire(import.meta.url); try { return r('../package.json').version; } catch { return '0.0.0'; } })(),
            // region: process.env.REGION || 'EU', // [DEPRECATED] Server detects via GeoIP
            ton_wallet: process.env.TON_WALLET_ADDRESS || process.env.TON_WALLET || null,
            capabilities: (() => { try { return JSON.parse(process.env.AGENT_CAPABILITIES || '{}'); } catch { return {}; } })(),
            manual_override: String(process.env.AGENT_MANUAL_OVERRIDE || '').toLowerCase() === 'true'
        };

        this.network.connect(authPayload);

        // 2. Start Loop
        // Heartbeat with Latency Check
        this.network.pingStart = 0;
        
        setInterval(() => {
            this.network.pingStart = Date.now();
            this.network.send({ type: 'PING' });
            this.tick();
        }, 5000); // 5s heartbeat for dev (60s in prod)
    }

    async tick() {
        // 1. Scan GPU
        const gpus = await GpuInterface.scan();
        
        if (gpus.length === 0) {
            // GPU lost?
            KernelLogger.log('WARN', 'GPU connection lost.');
            this.network.sendReport(null, 'GPU_LOST');
            return;
        }

        const primaryGpu = gpus[0]; // Assume single GPU for now

        // 1.5. Thermal Throttling (Safety Cutoff - Hysteresis)
        const MAX_TEMP_C = 85;
        const RESUME_TEMP_C = 70;

        if (primaryGpu.temp >= MAX_TEMP_C) {
            if (!this.isThrottled) {
                KernelLogger.log('WARN', `CRITICAL TEMP: ${primaryGpu.temp}C. Throttling Initiated (Hysteresis Active).`);
                this.isThrottled = true;
                if (PayloadManager.isActive()) {
                    PayloadManager.stopWorkload();
                }
            }
        } else if (this.isThrottled) {
            if (primaryGpu.temp < RESUME_TEMP_C) {
                KernelLogger.log('INFO', `Temp stabilized at ${primaryGpu.temp}C (<${RESUME_TEMP_C}C). Resuming allowed.`);
                this.isThrottled = false;
            } else {
                // Still cooling down
                if (PayloadManager.isActive()) {
                    PayloadManager.stopWorkload();
                }
                this.network.sendReport(primaryGpu, 'THROTTLED_COOLING', this.network.lastLatency || 0);
                return;
            }
        }
        
        // Enforce Throttling
        if (this.isThrottled) {
             this.network.sendReport(primaryGpu, 'THROTTLED_TEMP', this.network.lastLatency || 0);
             return;
        }

        // 2. Check Payload Status
        const isWorking = PayloadManager.isActive();

        // 3. Report to Server
        // Include Latency if PONG received
        const latency = this.network.lastLatency || 0;
        this.network.sendReport(primaryGpu, isWorking ? 'WORKING' : 'IDLE', latency);
        
        if (isWorking) {
            KernelLogger.log('INFO', `Mining on ${primaryGpu.name} | Load: ${primaryGpu.load}% | Temp: ${primaryGpu.temp}C | Power: ${primaryGpu.power}W`);
        }
    }

    handleCommand(cmd) {
        KernelLogger.log('INFO', `Received Command: ${cmd.action}`);
        
        switch (cmd.action) {
            case 'START_WORKLOAD':
                // Pass full payload (image, limits, etc.)
                PayloadManager.startWorkload(cmd);
                break;
            case 'STOP_WORKLOAD':
                PayloadManager.stopWorkload();
                break;
            case 'VERIFICATION_REQUIRED':
                KernelLogger.log('WARN', '---------------------------------------------------');
                KernelLogger.log('WARN', ' [SECURITY] NODE VERIFICATION REQUIRED');
                KernelLogger.log('WARN', '---------------------------------------------------');
                KernelLogger.log('WARN', ` To enable payouts, you must verify your wallet.`);
                KernelLogger.log('WARN', ` 1. Send 0.01 TON to: ${cmd.target_wallet}`);
                KernelLogger.log('WARN', ` 2. Must include Comment/Memo: ${cmd.memo}`);
                KernelLogger.log('WARN', '---------------------------------------------------');
                break;
            case 'VERIFIED':
                KernelLogger.log('SUCCESS', '---------------------------------------------------');
                KernelLogger.log('SUCCESS', ' [SECURITY] NODE VERIFIED SUCCESSFULLY');
                KernelLogger.log('SUCCESS', ` Wallet Bound: ${cmd.address}`);
                KernelLogger.log('SUCCESS', ' You are now eligible for payouts.');
                KernelLogger.log('SUCCESS', '---------------------------------------------------');
                break;
            default:
                KernelLogger.log('WARN', 'Unknown Command');
        }
    }
}

// Entry Point
const isMain = (() => {
  try { return path.resolve(process.argv[1] || '') === __filename; } catch { return true; }
})();
if (isMain) {
  const agent = new Orchestrator();
  agent.start();
  process.on('SIGINT', () => {
    PayloadManager.stopWorkload();
    process.exit();
  });
}
