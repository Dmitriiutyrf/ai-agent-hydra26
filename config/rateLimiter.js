const RATE_LIMITS = new Map();
function checkRateLimit(req, limit = 10, windowMs = 60000) {
  const xff = req.headers['x-forwarded-for'];
  const cfip = req.headers['cf-connecting-ip'];
  const ip = (xff ? xff.split(',')[0].trim() : (cfip || req.socket.remoteAddress));
  const pathKey = (req.url || '/').split('?')[0];
  const key = `${ip}:${pathKey}`;
  const now = Date.now();
  let record = RATE_LIMITS.get(key);
  if (!record || now - record.startTime > windowMs) {
    record = { count: 0, startTime: now };
  }
  if (record.count >= limit) return false;
  record.count++;
  RATE_LIMITS.set(key, record);
  if (RATE_LIMITS.size > 10000) {
    RATE_LIMITS.clear();
  }
  return true;
}
export default { checkRateLimit };
