/**
 * ENGLISH_IDENTIFIER: vpn_controller_main
 * WHEN_TO_CALL: server_start
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import crypto from 'crypto';
import KernelLogger from '../agent/logger.js';

const VPN_DIR = path.join(process.cwd(), '.hydra', 'vpn');
const XRAY_PATH = path.join(VPN_DIR, 'xray.exe');
const CONFIG_PATH = path.join(VPN_DIR, 'config.json');
const SUBSCRIPTION_URL = process.env.VPN_SUBSCRIPTION_URL;

// Known working release
const XRAY_DOWNLOAD_URL = 'https://github.com/XTLS/Xray-core/releases/download/v1.8.6/Xray-windows-64.zip';
// [SECURITY] SHA-256 Checksum for Xray-windows-64.zip (v1.8.6)
// Real hash verified from official source (v1.8.6).
const EXPECTED_HASH = process.env.XRAY_HASH || '71e8f4bc770e9b6477b1912af300b783dc5a643566b09db6c80f954b2e29585d'; 

class VpnController {
    constructor() {
        this.process = null;
    }

    async init() {
        if (!SUBSCRIPTION_URL) {
            KernelLogger.log('INFO', '[VPN] No Subscription URL found. Skipping VPN.');
            return;
        }

        KernelLogger.log('INFO', '[VPN] Initializing Internal Tunnel...');

        // 1. Ensure Directory
        await fs.promises.mkdir(VPN_DIR, { recursive: true });

        // 2. Check/Download Binary
        try {
            await fs.promises.access(XRAY_PATH);
        } catch {
            KernelLogger.log('WARN', '[VPN] Xray Core missing. Downloading...');
            try {
                const zipPath = path.join(VPN_DIR, 'xray.zip');
                await this.downloadFile(XRAY_DOWNLOAD_URL, zipPath);
                
                // [SECURITY] Verify Hash
                if (EXPECTED_HASH !== 'SKIP_CHECK') {
                    const fileBuffer = await fs.promises.readFile(zipPath);
                    const hashSum = crypto.createHash('sha256');
                    hashSum.update(fileBuffer);
                    const hex = hashSum.digest('hex');
                    
                    if (hex !== EXPECTED_HASH) {
                        await fs.promises.unlink(zipPath);
                        throw new Error(`[SECURITY] Binary Hash Mismatch! Expected: ${EXPECTED_HASH}, Got: ${hex}`);
                    }
                    KernelLogger.log('SUCCESS', '[VPN] Binary Verified (SHA-256).');
                } else {
                     KernelLogger.log('WARN', '[VPN] Skipping Hash Verification (XRAY_HASH not set).');
                }

                KernelLogger.log('INFO', '[VPN] Download Complete. Extracting...');
                // Unzip securely using spawn
                const extractZipPath = path.join(VPN_DIR, 'xray.zip');
                const destPath = VPN_DIR;
                
                await new Promise((resolve, reject) => {
                    const ps = spawn('powershell', [
                        '-NoProfile',
                        '-NonInteractive',
                        '-Command',
                        `Expand-Archive -Path "${extractZipPath}" -DestinationPath "${destPath}" -Force`
                    ]);
                    
                    ps.on('close', (code) => {
                        if (code === 0) resolve();
                        else reject(new Error(`Extraction failed with code ${code}`));
                    });
                    
                    ps.on('error', reject);
                });

                await fs.promises.unlink(zipPath);
                KernelLogger.log('INFO', '[VPN] Xray Core Installed.');
            } catch (e) {
                KernelLogger.log('ERROR', `[VPN] Setup Failed: ${e.message}`);
                return;
            }
        }

        // 3. Fetch & Parse Subscription
        try {
            const config = await this.generateConfig();
            const tmp = `${CONFIG_PATH}.tmp`;
            await fs.promises.writeFile(tmp, JSON.stringify(config, null, 2));
            await fs.promises.rename(tmp, CONFIG_PATH);
            KernelLogger.log('INFO', '[VPN] Config Generated.');
            
            // 4. Start Xray
            this.startProcess();
        } catch (e) {
            KernelLogger.log('ERROR', `[VPN] Config Generation Failed: ${e.message}`);
        }
    }

    startProcess() {
        if (this.process) this.process.kill();

        KernelLogger.log('INFO', '[VPN] Starting Xray Core...');
        this.process = spawn(XRAY_PATH, ['-c', CONFIG_PATH], {
            cwd: VPN_DIR,
            stdio: 'ignore',
            windowsHide: true,
            detached: false 
        });

        this.process.on('error', (err) => {
            KernelLogger.log('ERROR', `[VPN] Process Error: ${err.message}`);
        });

        this.process.on('exit', (code) => {
            if (code !== 0 && code !== null) {
                KernelLogger.log('WARN', `[VPN] Xray exited with code ${code}`);
            }
        });

        // Set Env for this process tree (Global Agent)
        // Note: This only affects child processes spawned AFTER this, or modules that read env dynamically.
        // We must update process.env for the current process too.
        
        // [FIX] REMOVED GLOBAL PROXY SETTING
        // User Requirement: "НЕ устанавливает глобальный прокси, если это не требуется"
        // process.env.HTTP_PROXY = 'http://127.0.0.1:10809';
        // process.env.HTTPS_PROXY = 'http://127.0.0.1:10809';
        KernelLogger.log('INFO', '[VPN] Tunnel Active on 127.0.0.1:10809. Global Proxy NOT Set (Isolated Mode).');
    }

    async downloadFile(url, dest) {
        const res = await fetch(url, { redirect: 'follow' });
        if (!res.ok) {
            throw new Error(`Download failed: ${res.status} ${res.statusText}`);
        }
        const ab = await res.arrayBuffer();
        const buf = Buffer.from(ab);
        await fs.promises.writeFile(dest, buf);
    }

    async fetchUrl(url) {
        const res = await fetch(url, { redirect: 'follow' });
        if (!res.ok) {
            throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
        }
        return await res.text();
    }

    async generateConfig() {
        const rawBody = await this.fetchUrl(SUBSCRIPTION_URL);
        // Decode Base64
        const decoded = Buffer.from(rawBody, 'base64').toString('utf-8');
        const lines = decoded.split('\n').map(l => l.trim()).filter(l => l);

        // Find VLESS
        const vlessLink = lines.find(l => l.startsWith('vless://'));
        if (!vlessLink) throw new Error('No VLESS link found in subscription.');

        // Parse VLESS URL
        // vless://uuid@host:port?params#name
        const urlObj = new URL(vlessLink);
        const uuid = urlObj.username;
        const hostname = urlObj.hostname;
        const port = parseInt(urlObj.port);
        const params = urlObj.searchParams;
        const hash = urlObj.hash ? decodeURIComponent(urlObj.hash.substring(1)) : 'Proxy';

        KernelLogger.log('INFO', `[VPN] Selected Node: ${hash} (${hostname}:${port})`);

        // Construct Outbound
        const outbound = {
            tag: 'proxy',
            protocol: 'vless',
            settings: {
                vnext: [{
                    address: hostname,
                    port: port,
                    users: [{
                        id: uuid,
                        encryption: params.get('encryption') || 'none',
                        flow: params.get('flow') || ''
                    }]
                }]
            },
            streamSettings: {
                network: params.get('type') || 'tcp',
                security: params.get('security') || 'none',
            }
        };

        if (params.get('type') === 'ws') {
            outbound.streamSettings.wsSettings = {
                path: params.get('path') || '/',
                headers: { Host: params.get('host') || hostname }
            };
        }
        
        if (params.get('type') === 'grpc') {
            outbound.streamSettings.grpcSettings = {
                serviceName: params.get('serviceName') || ''
            };
        }

        if (params.get('security') === 'tls') {
            outbound.streamSettings.tlsSettings = {
                serverName: params.get('sni') || hostname,
                fingerprint: params.get('fp') || 'chrome'
            };
        }
        
        if (params.get('security') === 'reality') {
             outbound.streamSettings.realitySettings = {
                publicKey: params.get('pbk') || '',
                shortId: params.get('sid') || '',
                serverName: params.get('sni') || hostname,
                fingerprint: params.get('fp') || 'chrome'
            };
        }

        return {
            log: { loglevel: 'warning' },
            inbounds: [
                {
                    port: 10808,
                    protocol: 'socks',
                    settings: { auth: 'noauth', udp: true },
                    tag: 'socks'
                },
                {
                    port: 10809,
                    protocol: 'http',
                    settings: { timeout: 0 },
                    tag: 'http'
                }
            ],
            outbounds: [outbound, { protocol: 'freedom', tag: 'direct' }],
            routing: {
                domainStrategy: 'IPIfNonMatch',
                rules: [
                    { type: 'field', outboundTag: 'direct', ip: ['geoip:private'] },
                    { type: 'field', outboundTag: 'proxy', network: 'tcp,udp' } // Route everything else through proxy
                ]
            }
        };
    }
}

export default new VpnController();
