/**
 * ENGLISH_IDENTIFIER: ton_signer_service
 * WHEN_TO_CALL: ipc_spawn
 */
import { WalletContractV4, internal } from '@ton/ton';
import { mnemonicToPrivateKey } from '@ton/crypto';

// [ENGINEERING_PROVE]
// Isolated Signer Process
// 1. Memory Isolation: Keys never leave this process
// 2. IPC Protocol: Accepts { type: 'SIGN', payload } -> Returns { signature/boc }
// 3. No Network Listeners: Only Parent Process can talk to it

let walletContract;
let keyPair;

async function initWithMnemonic(mnemonic) {
    try {
        keyPair = await mnemonicToPrivateKey(mnemonic.split(' '));
        walletContract = WalletContractV4.create({ workchain: 0, publicKey: keyPair.publicKey });
        process.send({ type: 'READY', address: walletContract.address.toString() });
    } catch (e) {
        process.send({ type: 'ERROR', error: `Init Failed: ${e.message}` });
        process.exit(1);
    }
}

process.on('message', async (msg) => {
    if (msg.type === 'INIT') {
        if (!msg.mnemonic || typeof msg.mnemonic !== 'string') {
            process.send({ type: 'ERROR', error: 'MNEMONIC_MISSING' });
            process.exit(1);
        }
        await initWithMnemonic(msg.mnemonic);
    }
    else if (msg.type === 'PING') {
        process.send({ type: 'PONG' });
    }
    else if (msg.type === 'SIGN_TRANSFER') {
        // Payload: { to, amount, seqno, body }
        try {
            const { to, amount, seqno, body } = msg.payload;
            
            // [SECURITY] Strict Validation
            if (typeof amount !== 'number' || amount <= 0 || !isFinite(amount)) {
                throw new Error('Invalid Amount');
            }
            if (!to || typeof to !== 'string' || to.length < 40) { // Basic TON address check
                 throw new Error('Invalid Destination Address');
            }

            // Create Transfer
            const transfer = walletContract.createTransfer({
                seqno: seqno,
                secretKey: keyPair.secretKey,
                messages: [internal({
                    to: to,
                    value: BigInt(Math.floor(amount * 1e9)), // Convert TON to NanoTON
                    body: body,
                    bounce: false
                })]
            });

            // Serialize to BOC (Bag of Cells)
            // transfer is a Cell/Message. createTransfer returns a Cell.
            // Wait, createTransfer returns a Signed Message (Cell).
            
            const boc = transfer.toBoc().toString('base64');
            
            process.send({
                type: 'SIGNED_TX',
                id: msg.id,
                boc: boc
            });

        } catch (e) {
            process.send({
                type: 'ERROR',
                id: msg.id,
                error: e.message
            });
        }
    }
});
