import crypto from 'crypto';
import stringify from 'fast-json-stable-stringify';

function verifySignature(message, secret) {
  if (!message || typeof message !== 'object' || !message.signature) return false;
  const { signature, ...payload } = message;
  if (payload.timestamp) {
    const now = Date.now();
    if (Math.abs(now - payload.timestamp) > 60000) return false;
  }
  const data = stringify(payload);
  const expected = crypto.createHmac('sha256', secret).update(data).digest('hex');
  return signature === expected;
}

function checkAuth(req, adminSecret) {
  const auth = req.headers.authorization;
  if (!auth) return false;
  const [scheme, credentials] = auth.split(' ');
  if (scheme !== 'Basic') return false;
  const decoded = Buffer.from(credentials, 'base64').toString();
  const [user, pass] = decoded.split(':');
  return user === 'admin' && pass === adminSecret;
}

export default { verifySignature, checkAuth };
