import https from 'https';

async function fetchVastRates(token) {
  if (!token) return null;
  try {
    const payload = {
      limit: 200,
      type: 'on-demand',
      verified: { eq: true },
      rentable: { eq: true },
      rented: { eq: false }
    };
    const res = await fetch('https://console.vast.ai/api/v0/bundles/', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      agent: new https.Agent({ keepAlive: true })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const list = Array.isArray(data) ? data : (data?.offers || data?.bundles || []);
    if (!Array.isArray(list) || list.length === 0) return null;
    const byGpu = {};
    for (const o of list) {
      const name = o.gpu_name || o.gpu || o.gpu_type || '';
      const price = o.dph_total || o.price || o.cost || null;
      if (!name || typeof price !== 'number') continue;
      const key = normalizeName(name);
      if (!key) continue;
      if (!byGpu[key]) byGpu[key] = [];
      byGpu[key].push(price);
    }
    const marketRates = {};
    for (const [key, arr] of Object.entries(byGpu)) {
      if (arr.length === 0) continue;
      arr.sort((a, b) => a - b);
      const mid = Math.floor(arr.length / 2);
      const median = arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
      marketRates[key] = parseFloat(median.toFixed(3));
    }
    return marketRates;
  } catch {
    return null;
  }
}

function normalizeName(name) {
  const n = String(name).toUpperCase();
  if (n.includes('RTX 5090')) return 'RTX_5090';
  if (n.includes('RTX 5080')) return 'RTX_5080';
  if (n.includes('RTX 4090')) return 'RTX_4090';
  if (n.includes('RTX 6000') || n.includes('PRO 6000')) return 'RTX_6000';
  if (n.includes('A100')) return 'A100';
  if (n.includes('H100')) return 'H100';
  if (n.includes('H200')) return 'H200';
  if (n.includes('B200')) return 'B200';
  return null;
}

export default { fetchVastRates };
