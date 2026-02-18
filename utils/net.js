import crypto from 'crypto';
import stringify from 'fast-json-stable-stringify';
import WebSocket from 'ws';

function sendSigned(ws, data, secret) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    const timestamp = Date.now();
    const payload = { ...data, timestamp, sequence: (ws.outSequence || 0) + 1 };
    ws.outSequence = payload.sequence;
    const signature = crypto.createHmac('sha256', secret)
      .update(stringify(payload))
      .digest('hex');
    const signed = { ...payload, signature };
    ws.send(JSON.stringify(signed));
  }
}

export default { sendSigned };
