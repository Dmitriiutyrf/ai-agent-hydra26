import assert from 'assert';

const importCapacity = async () => {
  const mod = await import('../services/capacity.js');
  return mod.default ? mod.default.allocateWithFallback : mod.allocateWithFallback;
};

(async function run() {
  const allocateWithFallback = await importCapacity();
  let attempts = 0;
  const baseAllocate = async (spec) => {
    if (attempts === 0) {
      attempts++;
      throw new Error('No suitable nodes available');
    }
    return { job_id: 'JOB-TEST', assigned_nodes: ['MOCK_NODE'], status: 'ALLOCATED' };
  };
  const ENV = {
    PORT: 3010,
    VAST_API_URL: 'https://api.vast.ai',
    VAST_API_KEY: 'TEST_KEY',
    VAST_MARKUP_PCT: 0.30,
    VAST_FIXED_FEE_USD: 0,
    SHARED_SECRET: 'secret'
  };
  const deps = {
    ENV,
    vastProvider: {
      findOffer: async () => ({ price: 1.0 }),
      provisionAgent: async () => ({ instance_id: 'INST-1', agent_id: 'AGENT-1' })
    },
    findBestNodeFn: () => 'MOCK_NODE'
  };
  const spec = { dockerImage: 'pytorch/pytorch:latest', region: 'EU', env: {} };
  const res = await allocateWithFallback(spec, baseAllocate, deps);
  assert.strictEqual(res.status, 'ALLOCATED');
  assert.ok(spec.bidPrice >= 1.3, 'bidPrice must apply 30% markup over base');
  console.log('capacity.test.js: OK');
})(); 
