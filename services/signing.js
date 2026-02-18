import { fork } from 'child_process';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let signer;
let signerAddress = null;
let signerLastPong = Date.now();
let signerBackoffMs = 1000;
let SIGNER_RESTARTS = 0;
const signerRequests = new Map();
let MNEMONIC = null;

function start(mnemonic) {
  MNEMONIC = mnemonic || null;
  startSigner();
}

function startSigner() {
  signer = fork(path.join(__dirname, '../server/signer_service.js'), {
    env: {},
    stdio: ['pipe', 'pipe', 'pipe', 'ipc']
  });
  signer.on('message', (msg) => {
    if (msg.type === 'SIGNED_TX' || msg.type === 'ERROR') {
      const req = signerRequests.get(msg.id);
      if (req) {
        if (msg.type === 'ERROR') req.reject(new Error(msg.error));
        else req.resolve(msg.boc);
        signerRequests.delete(msg.id);
      }
    } else if (msg.type === 'READY') {
      signerAddress = msg.address;
      signerBackoffMs = 1000;
    } else if (msg.type === 'PONG') {
      signerLastPong = Date.now();
    }
  });
  if (MNEMONIC) {
    signer.send({ type: 'INIT', mnemonic: MNEMONIC });
  }
  signer.on('exit', (_code) => {
    SIGNER_RESTARTS++;
    setTimeout(() => {
      signerAddress = null;
      startSigner();
    }, signerBackoffMs);
    signerBackoffMs = Math.min(signerBackoffMs * 2, 30000);
  });
}

setInterval(() => {
  try {
    if (signer) signer.send({ type: 'PING' });
    if (Date.now() - signerLastPong > 30000) {
      SIGNER_RESTARTS++;
      try { signer.kill(); } catch {}
    }
  } catch {}
}, 10000);

function signTransfer(to, amount, seqno, body) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    signerRequests.set(id, { resolve, reject });
    signer.send({
      type: 'SIGN_TRANSFER',
      id,
      payload: { to, amount, seqno, body }
    });
    setTimeout(() => {
      if (signerRequests.has(id)) {
        signerRequests.get(id).reject(new Error('Signer Timeout'));
        signerRequests.delete(id);
      }
    }, 15000);
  });
}

function getAddress() {
  return signerAddress;
}

function getMetrics() {
  return {
    signer_ready: !!signerAddress,
    signer_last_pong: signerLastPong,
    signer_restarts: SIGNER_RESTARTS
  };
}

export default { start, signTransfer, getAddress, getMetrics };
