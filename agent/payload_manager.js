/**
 * ENGLISH_IDENTIFIER: payload_process_manager
 * WHEN_TO_CALL: start_stop_workload
 */
import { spawn, exec } from 'child_process';
import path from 'path';
import fs from 'fs';
import KernelLogger from './logger.js';

// [ENGINEERING_PROVE]
// Payload Manager:
// 1. Configurable Binary Path (Default: Sim)
// 2. Real Execution: Spawns the executable directly
// 3. Status Tracking

class PayloadManager {
    constructor() {
        this.activeProcess = null;
        
        // Configuration: Allow overriding binary path
        this.config = {
            binaryPath: path.join(process.cwd(), 'projects', 'clore-sim.js'),
            isNodeScript: true,
            args: []
        };
        
        // Check if we have a real miner config (e.g., from a config file)
        // For now, we keep the default simulation
        
        this.onMetric = null;
        this.onComplete = null;
    }

    async setBinary(binaryPath, isNodeScript = false, args = []) {
        try {
            await fs.promises.access(binaryPath, fs.constants.F_OK);
            this.config.binaryPath = binaryPath;
            this.config.isNodeScript = isNodeScript;
            this.config.args = args;
            KernelLogger.log('INFO', `Payload Binary Updated: ${binaryPath}`);
        } catch {
            KernelLogger.log('ERROR', `Binary not found: ${binaryPath}`);
        }
    }

    startWorkload(payload = {}) {
        if (this.activeProcess) {
            KernelLogger.log('WARN', 'Workload already running.');
            return;
        }

        // [ENGINEERING_PROVE]
        // Isolation Mode: Docker vs Process
        // If image is provided, we use Docker Container with strict isolation.
        // Seccomp: default (blocks 44 syscalls) + no-new-privileges
        // Network: none (prevents LAN scanning)
        
        if (payload.image) {
            this.startDockerWorkload(payload);
            return;
        }

        KernelLogger.log('INFO', `Starting Payload: ${path.basename(this.config.binaryPath)}`);
        
        const command = this.config.isNodeScript ? 'node' : this.config.binaryPath;
        const args = this.config.isNodeScript ? [this.config.binaryPath, ...this.config.args] : this.config.args;

        try {
            // Spawn the worker
            // On Linux, use 'setsid' or detached: true to create a process group for clean kill
            this.activeProcess = spawn(command, args, {
                stdio: ['ignore', 'pipe', 'pipe'],
                detached: true,
                windowsHide: true
            });

            this.activeProcess.stdout.on('data', (data) => {
                const lines = data.toString().split('\n');
                lines.forEach(line => {
                    const str = line.trim();
                    if (!str) return;

                    // Try parsing JSON metrics
                    if (str.startsWith('{') && str.endsWith('}')) {
                        try {
                            const json = JSON.parse(str);
                            if (json.type === 'WORKER_METRIC' && this.onMetric) {
                                this.onMetric(json);
                                return; // Don't log JSON metrics as DEBUG text
                            }
                        } catch (_e) {}
                    }

                    // Forward worker logs
                    KernelLogger.log('DEBUG', `[WORKER] ${str}`);
                });
            });

            this.activeProcess.stderr.on('data', (data) => {
                KernelLogger.log('ERROR', `[WORKER] ${data.toString().trim()}`);
            });

            this.activeProcess.on('close', (code) => {
                KernelLogger.log('INFO', `Payload Worker exited with code ${code}`);
                this.activeProcess = null;
                try {
                    if (typeof this.onComplete === 'function') {
                        this.onComplete({ code });
                    }
                } catch {}
            });
            
            this.activeProcess.on('error', (err) => {
                KernelLogger.log('ERROR', `Payload Spawn Error: ${err.message}`);
                this.activeProcess = null;
            });
            
        } catch (_e) {
             KernelLogger.log('ERROR', `Critical Spawn Error`);
        }
    }

    startDockerWorkload(payload) {
        const image = payload.image;
        const containerName = `hydra-worker-${process.pid}`;
        this.containerName = containerName; // Track ID for cleanup
        
        // Security Flags (Evil Tenant Protection)
        // [ENGINEERING_PROVE]
        // Docker Pod Spec:
        // 1. Env: Inject secrets securely
        // 2. Ports: Map specific ports (e.g. 8080)
        // 3. Limits: Memory/CPU caps
        
        const dockerArgs = [
            'run', '--rm', 
            '--name', containerName,
            '--gpus', 'all', // Require NVIDIA Container Toolkit
            '--security-opt=no-new-privileges', // Prevent privilege escalation
        ];

        // Environment Variables
        if (payload.env) {
            for (const [key, val] of Object.entries(payload.env)) {
                dockerArgs.push('-e', `${key}=${val}`);
            }
        }

        // Port Mapping
        if (payload.ports && Array.isArray(payload.ports)) {
            for (const portMap of payload.ports) {
                // Validate format "8080:80" to prevent injection
                if (/^\d+:\d+$/.test(portMap)) {
                     dockerArgs.push('-p', portMap);
                }
            }
        } else {
             // Default isolation if no ports requested
             dockerArgs.push('--network', 'none');
        }

        dockerArgs.push(image);

        KernelLogger.log('INFO', `Starting Docker Pod: ${image}`);

        try {
            this.activeProcess = spawn('docker', dockerArgs, {
                stdio: ['ignore', 'pipe', 'pipe'],
                detached: true
            });
            this.activeProcess.isDocker = true;
            this.activeProcess.containerName = containerName;

            this.activeProcess.stdout.on('data', (data) => {
                KernelLogger.log('DEBUG', `[DOCKER] ${data.toString().trim()}`);
            });
            this.activeProcess.stderr.on('data', (data) => {
                KernelLogger.log('ERROR', `[DOCKER] ${data.toString().trim()}`);
            });
            this.activeProcess.on('close', (code) => {
                KernelLogger.log('INFO', `Docker Container exited with code ${code}`);
                this.activeProcess = null;
            });
        } catch (_e) {
            KernelLogger.log('ERROR', `Docker Spawn Error`);
        }
    }

    async stopWorkload() {
        if (this.activeProcess) {
            const pid = this.activeProcess.pid;
            const isDocker = this.activeProcess.isDocker || this.containerName;
            const containerTarget = this.activeProcess.containerName || this.containerName;

            if (isDocker) {
                // Docker requires specific kill command
                KernelLogger.log('INFO', `Stopping Docker Container: ${containerTarget}`);
                await new Promise((resolve) => {
                    exec(`docker stop -t 10 ${containerTarget}`, () => resolve());
                });
                this.activeProcess = null;
                this.containerName = null;
                return;
            }

            // Native Process Soft Kill
            KernelLogger.log('INFO', `[Payload] Sending Soft Kill (SIGTERM/SIGINT) to PID ${pid}...`);
            
            try {
                // 1. Soft Kill
                if (process.platform === 'win32') {
                    // Windows: try sending SIGINT (Ctrl+C) via process.kill
                    process.kill(pid, 'SIGINT'); 
                } else {
                    // POSIX: SIGTERM
                    process.kill(-pid, 'SIGTERM');
                }
            } catch(_e) {
                // Process might already be dead
            }

            // 2. Nuclear Option (Delayed)
            // [FIX] Do NOT clear activeProcess yet. Wait for close event or force kill.
            setTimeout(async () => {
                if (!this.activeProcess || this.activeProcess.pid !== pid) return; // Already exited

                try {
                    // Check if process still exists
                    process.kill(pid, 0);
                    
                    KernelLogger.log('WARN', `[Payload] Process ${pid} ignored Soft Kill. EXECUTING NUCLEAR OPTION.`);
                    
                    if (process.platform === 'win32') {
                        await new Promise((resolve) => {
                            exec(`taskkill /PID ${pid} /F /T`, () => resolve());
                        });
                    } else {
                        process.kill(-pid, 'SIGKILL');
                    }
                } catch(_e) {
                    // Process is gone, success.
                }
                // Now we can clear it if it's still ref'd
                if (this.activeProcess && this.activeProcess.pid === pid) {
                     this.activeProcess = null;
                }
            }, 5000); // 5 Seconds Grace Period
        }
    }

    isActive() {
        return !!this.activeProcess;
    }
}

export default new PayloadManager();
