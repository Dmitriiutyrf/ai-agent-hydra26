import assert from 'assert';
const importChat = async () => {
  const mod = await import('../server/routers/v1/chat.js');
  return mod.default ? mod.default.createChatRouter : mod.createChatRouter;
};

function makeReq(url, method, headers = {}) {
  return { url, method, headers, on(ev, cb) { if (ev === 'data') {} if (ev === 'end') cb(); } };
}
function makeRes() {
  return { statusCode: 0, headers: {}, body: '', setHeader(k,v){ this.headers[k]=v;}, writeHead(c){ this.statusCode=c; }, end(b=''){ this.body=b; } };
}

(async function run() {
  const createChatRouter = await importChat();
  const router = createChatRouter({
    checkAuth: () => false,
    DB: { deductCredits: async () => true },
    findBestNode: () => 'node-1',
    REPUTATION_DB: { 'node-1': 80 },
    SPOT_PRICES: { 'llama-3-8b': 0.005 }
  });
  const req = makeReq('/v1/chat/completions', 'POST');
  const res = makeRes();
  const handled = await router.handle(req, res);
  assert.strictEqual(handled, true);
  assert.strictEqual(res.statusCode, 401);
  console.log('chat_router.test.js: OK');
})();
