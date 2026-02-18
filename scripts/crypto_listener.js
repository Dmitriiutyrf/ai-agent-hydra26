/**
 * ENGLISH_IDENTIFIER: ton_crypto_listener
 * WHEN_TO_CALL: server_start
 */

import { TonClient, Address } from '@ton/ton';
import KernelLogger from '../agent/logger.js';

// [ENGINEERING_PROVE]
// TON Blockchain Monitor (USDT & TON Support)
// 1. Polls for "Transfer Notification" (Jetton) or Simple Transfers (TON)
// 2. Decodes 'forward_payload' to find Memo (Payment ID)
// 3. Triggers Callback to Mothership

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);

const CURSOR_PATH = path.join(process.cwd(), '.hydra', 'ton_cursor.json');

class CryptoListener {
    constructor(walletAddress, onPayment) {
        this.walletAddress = walletAddress;
        this.onPayment = onPayment; // Callback(paymentId, amount, currency)
        this.lastLt = null;
        this.isPolling = false;
        
        // Config
        this.endpoint = process.env.TON_ENDPOINT || 'https://toncenter.com/api/v2/jsonRPC';
        this.apiKey = process.env.TON_API_KEY; // Optional
        this.pollInterval = 10000;
    }

    async loadCursor() {
        try {
            await fs.promises.access(CURSOR_PATH, fs.constants.F_OK);
            const data = JSON.parse(await fs.promises.readFile(CURSOR_PATH, 'utf8'));
            KernelLogger.log('INFO', `[CRYPTO] Loaded Cursor LT: ${data.lastLt}`);
            return data.lastLt;
        } catch (e) {
            KernelLogger.log('WARN', `[CRYPTO] Failed to load cursor: ${e.message}`);
            return null;
        }
    }

    async saveCursor() {
        try {
            const tmp = `${CURSOR_PATH}.tmp`;
            await fs.promises.writeFile(tmp, JSON.stringify({ lastLt: this.lastLt }));
            await fs.promises.rename(tmp, CURSOR_PATH);
        } catch (e) {
            KernelLogger.log('ERROR', `[CRYPTO] Failed to save cursor: ${e.message}`);
        }
    }

    async start() {
        KernelLogger.log('INFO', '[CRYPTO] Starting Listener...');
        
        if (!this.walletAddress || this.walletAddress.includes('YOUR_WALLET')) {
            KernelLogger.log('WARN', '[CRYPTO] ⚠️ Wallet Address not set. Listener Paused.');
            return;
        }

        this.client = new TonClient({
            endpoint: this.endpoint,
            apiKey: this.apiKey
        });

        this.lastLt = await this.loadCursor();
        this.isPolling = true;
        this.pollLoop();
    }

    stop() {
        this.isPolling = false;
    }

    async pollLoop() {
        while (this.isPolling) {
            await this.checkTransactions();
            await new Promise(r => setTimeout(r, this.pollInterval));
        }
    }

    async checkTransactions() {
        try {
            const address = Address.parse(this.walletAddress);
            
            // Get last 20 transactions
            const txs = await this.client.getTransactions(address, {
                limit: 20,
                lt: this.lastLt ? this.lastLt : undefined,
                archival: false
            });

            if (txs.length === 0) return;

            // Sync LT on first run without processing (avoid reprocessing old history)
            if (!this.lastLt) {
                this.lastLt = txs[0].lt; // Newest LT
                KernelLogger.log('INFO', `[CRYPTO] Synced to LT: ${this.lastLt}`);
                return;
            }

            // Process New -> Old, but we want Old -> New for order
            // Filter txs newer than lastLt
            const newTxs = txs.filter(tx => Number(tx.lt) > Number(this.lastLt));
            
            if (newTxs.length > 0) {
                // Update High Water Mark
                this.lastLt = newTxs[0].lt; 
                
                // Process each
                for (const tx of newTxs) {
                    await this.processTransaction(tx);
                }
            }

        } catch (e) {
            KernelLogger.log('ERROR', `[CRYPTO] Poll Error: ${e.message}`);
        }
    }

    async processTransaction(tx) {
        const inMsg = tx.inMessage;
        if (!inMsg || inMsg.info.type !== 'internal') return;

        const sender = inMsg.info.src.toString();
        const valueTon = Number(inMsg.info.value.coins) / 1e9;
        const body = inMsg.body;

        // 1. Try Parse as Text (TON Transfer)
        let memo = '';
        let amount = valueTon;
        let currency = 'TON';

        try {
            const slice = body.beginParse();
            
            // Check for OpCode
            if (slice.remainingBits >= 32) {
                const op = slice.loadUint(32);
                
                // Op: 0 (Text Comment)
                if (op === 0) {
                    memo = slice.loadStringTail();
                } 
                // Op: 0x7362d09c (Jetton Transfer Notification)
                else if (op === 0x7362d09c) {
                    // Layout: query_id(64) amount(coins) sender(addr) forward_payload(...)
                    const _queryId = slice.loadUintBig(64);
                    const amountJetton = slice.loadCoins();
                    const _fromAddr = slice.loadAddress();
                    
                    amount = Number(amountJetton) / 1e6; // USDT is 6 decimals
                    currency = 'USDT';
                    
                    // Parse Forward Payload for Memo
                    // It can be in a ref or inline
                    if (slice.remainingRefs > 0) {
                         // Usually forward payload is in a ref cell
                         const fwdSlice = slice.loadRef().beginParse();
                         const fwdOp = fwdSlice.loadUint(32);
                         if (fwdOp === 0) {
                             memo = fwdSlice.loadStringTail();
                         }
                    } else {
                        // Or inline if small?
                        // Usually 1 bit for Either (0 = left/inline, 1 = right/ref)
                        // This part is tricky without exact schema, but standard is Op 0 usually.
                        // Let's assume standard wallet behavior:
                        // The forward payload is a comment.
                    }
                }
            } else {
                memo = slice.loadStringTail();
            }
        } catch (_e) {
            // Parsing failed, ignore
        }

        if (memo && memo.includes('buy_api_')) {
            KernelLogger.log('INFO', `[CRYPTO] 💰 Payment Detected: ${amount} ${currency} from ${sender}. Memo: ${memo}`);
            
            if (this.onPayment) {
                const paymentId = memo.replace('buy_api_', '').trim();
                this.onPayment({
                    type: 'PAYMENT_CONFIRMED',
                    paymentId,
                    amount,
                    currency,
                    sender
                });
            }
        }
        else if (memo && memo.startsWith('verify_')) {
            // [VERIFICATION] Handle Node Verification Transaction
            KernelLogger.log('INFO', `[CRYPTO] Node Verification Detected: ${amount} TON from ${sender}. Memo: ${memo}`);
            
            if (this.onPayment) {
                const parts = memo.split('_');
                const nodeId = parts[1];
                const timestamp = parts[2];
                
                this.onPayment({
                    type: 'NODE_VERIFIED',
                    nodeId,
                    timestamp,
                    amount,
                    currency,
                    sender
                });
            }
        }
        else if (memo && !memo.includes(' ')) {
            // Assume simple string is Client ID (for Deposits)
            // e.g. "client_123"
            KernelLogger.log('INFO', `[CRYPTO] 💰 Deposit Detected: ${amount} ${currency} for Client ${memo}`);
            
            if (this.onPayment) {
                this.onPayment({
                    type: 'DEPOSIT_CONFIRMED',
                    clientId: memo.trim(),
                    amount,
                    currency,
                    sender
                });
            }
        }
    }
}

// [IPC] Standalone Execution Support
const isMain = (() => {
  try { return path.resolve(process.argv[1] || '') === __filename; } catch { return true; }
})();
if (isMain) {
    const wallet = process.env.TON_WALLET_ADDRESS;
    if (!wallet) {
        KernelLogger.log('ERROR', '[CRYPTO] TON_WALLET_ADDRESS not set in .env');
        process.exit(1);
    }

    const listener = new CryptoListener(wallet, (data) => {
        // Send to Parent (Server) via IPC
        if (process.send) {
            process.send(data);
        } else {
            KernelLogger.log('WARN', '[CRYPTO] No Parent Process. Payment detected but cannot notify server.');
        }
    });

    listener.start();
    
    // Keep alive
    setInterval(() => {}, 1000 * 60 * 60);
}

export { CryptoListener };
