import https from 'https';

function createVastProvider(ENV) {
  function request(path, method = 'GET', body) {
    return new Promise((resolve, reject) => {
      const url = `${ENV.VAST_API_URL}${path}`;
      const dataStr = body ? JSON.stringify(body) : undefined;
      const headers = {
        'Authorization': `Bearer ${ENV.VAST_API_KEY}`,
        'Content-Type': 'application/json'
      };
      if (dataStr) headers['Content-Length'] = Buffer.byteLength(dataStr);
      const req = https.request(url, { method, headers }, (res) => {
        let out = '';
        res.on('data', (chunk) => out += chunk);
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(out ? JSON.parse(out) : {}); } catch(_e) { resolve({}); }
          } else {
            reject(new Error(`VAST_${method}_FAILED ${res.statusCode} ${out}`));
          }
        });
      });
      req.on('error', reject);
      if (dataStr) req.write(dataStr);
      req.end();
    });
  }

  async function listOffers(rawQuery) {
    if (!ENV.VAST_API_KEY) throw new Error('VAST_API_KEY not configured');
    const q = rawQuery ? (rawQuery.startsWith('?') ? rawQuery : `?${rawQuery}`) : '';
    const data = await request(`/bundles${q}`, 'GET');
    const list = Array.isArray(data?.offers) ? data.offers : (Array.isArray(data?.data) ? data.data : []);
    return list.map(o => ({
      id: o.id || o.offer_id || o.uid,
      gpu_name: o.gpu_name || o.gpu_type || null,
      num_gpus: o.num_gpus || o.gpu_count || 1,
      price_usd_per_hour: typeof o.price === 'number' ? o.price : null,
      reliability: o.reliability || o.host_reliability || null,
      region: o.region || o.location || null,
      specs: o.specs || undefined
    }));
  }

  async function findOffer(gpuType, region, maxPriceUsdPerHour) {
    const query = `?q=gpu:${encodeURIComponent(gpuType)}&region=${encodeURIComponent(region || 'EU')}`;
    const data = await request(`/bundles${query}`, 'GET');
    const list = Array.isArray(data?.offers) ? data.offers : (Array.isArray(data?.data) ? data.data : []);
    const sorted = list.filter(o => typeof o.price === 'number' && (maxPriceUsdPerHour ? o.price <= maxPriceUsdPerHour : true)).sort((a, b) => a.price - b.price);
    return sorted[0] || null;
  }
  async function getCheapestPrice(gpuType, region, maxPriceUsdPerHour) {
    const offer = await findOffer(gpuType, region, maxPriceUsdPerHour);
    return offer && typeof offer.price === 'number' ? offer.price : Infinity;
  }

  async function provisionAgent({ gpuType, region, serverUrl, sharedSecret, agentId }) {
    if (!ENV.VAST_API_KEY) throw new Error('VAST_API_KEY not configured');
    const offer = await findOffer(gpuType, region, undefined);
    if (!offer) throw new Error('No Vast offer available');
    const userData = [
      '#!/bin/bash',
      `docker run --name hydra-agent --restart=always -e SERVER_URL=${serverUrl} -e SHARED_SECRET=${sharedSecret} -e AGENT_ID=${agentId} hydra/agent:latest`
    ].join('\n');
    const body = { offer_id: offer.id || offer.offer_id || offer.uid, user_data: userData };
    const resp = await request('/instances/create', 'POST', body);
    return { instance_id: resp.id || resp.instance_id || resp.uid, agent_id: agentId };
  }

  return { provisionAgent, findOffer, getCheapestPrice };
}

export default { createVastProvider };
