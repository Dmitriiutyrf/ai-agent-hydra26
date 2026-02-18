import https from 'https';

function createRunpodProvider(ENV) {
  const API_URL = `https://api.runpod.io/graphql?api_key=${ENV.RUNPOD_API_KEY || ''}`;
  function gql(query) {
    return new Promise((resolve, reject) => {
      const dataStr = JSON.stringify({ query });
      const headers = {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(dataStr)
      };
      const req = https.request(API_URL, { method: 'POST', headers }, (res) => {
        let out = '';
        res.on('data', (chunk) => out += chunk);
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              const parsed = out ? JSON.parse(out) : {};
              resolve(parsed);
            } catch (_e) {
              resolve({});
            }
          } else {
            reject(new Error(`RUNPOD_${res.statusCode} ${out}`));
          }
        });
      });
      req.on('error', reject);
      req.write(dataStr);
      req.end();
    });
  }
  async function getCheapestGpu(displayName) {
    if (!ENV.RUNPOD_API_KEY) return null;
    const q = `query { gpuTypes { id displayName memoryInGb communityPrice } }`;
    const res = await gql(q);
    const list = Array.isArray(res?.data?.gpuTypes) ? res.data.gpuTypes : [];
    if (displayName) {
      const exact = list.find(g => g.displayName === displayName);
      return exact || null;
    }
    let cheapest = null;
    for (const g of list) {
      if (typeof g.communityPrice === 'number') {
        if (!cheapest || g.communityPrice < cheapest.communityPrice) cheapest = g;
      }
    }
    return cheapest;
  }
  async function deployAgent(gpuTypeId, opts = {}) {
    if (!ENV.RUNPOD_API_KEY) throw new Error('RUNPOD_API_KEY not configured');
    const imageName = opts.imageName || ENV.RUNPOD_AGENT_IMAGE || 'hydra/agent:latest';
    const envPairs = Array.isArray(opts.env) ? opts.env : [];
    const envStr = envPairs.map(({ key, value }) => `{ key: "${key}", value: "${String(value)}" }`).join(', ');
    const m = `
      mutation {
        podFindAndDeployOnDemand(
          input: {
            cloudType: COMMUNITY,
            gpuTypeId: "${gpuTypeId}",
            gpuCount: 1,
            imageName: "${imageName}",
            containerDiskInGb: 20,
            env: [ ${envStr} ]
          }
        ) { id imageName machineId }
      }
    `;
    const res = await gql(m);
    const pod = res?.data?.podFindAndDeployOnDemand || null;
    if (!pod) throw new Error('RUNPOD_DEPLOY_FAILED');
    return pod;
  }
  async function terminatePod(podId) {
    if (!ENV.RUNPOD_API_KEY) throw new Error('RUNPOD_API_KEY not configured');
    const m = `
      mutation {
        podTerminate(input: { podId: "${podId}" }) { id terminatedAt }
      }
    `;
    const res = await gql(m);
    return res?.data?.podTerminate || null;
  }
  async function getAccountBalance() {
    if (!ENV.RUNPOD_API_KEY) return 0;
    const q = `query { user { creditBalanceUsd } }`;
    try {
      const res = await gql(q);
      const v = res?.data?.user?.creditBalanceUsd;
      return typeof v === 'number' ? v : 0;
    } catch { return 0; }
  }
  async function getCheapestPrice(displayName) {
    const gpu = await getCheapestGpu(displayName);
    if (!gpu) return Infinity;
    return typeof gpu.communityPrice === 'number' ? gpu.communityPrice : Infinity;
  }
  return { getCheapestGpu, deployAgent, terminatePod, getAccountBalance, getCheapestPrice };
}

export default { createRunpodProvider };
