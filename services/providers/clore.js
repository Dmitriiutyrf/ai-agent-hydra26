async function fetchCloreRates() {
  try {
    const res = await fetch('https://clore.ai/marketplace', { redirect: 'follow' });
    if (!res.ok) return null;
    const html = await res.text();
    const rates = {};
    function collect(gpuKey, labelPattern) {
      const re = new RegExp(labelPattern + '[\\s\\S]*?\\$([0-9]+\\.[0-9]+)\\s*\\/hr', 'ig');
      const arr = [];
      let m;
      while ((m = re.exec(html))) {
        arr.push(parseFloat(m[1]));
      }
      if (arr.length) {
        arr.sort((a,b)=>a-b);
        const mid = Math.floor(arr.length/2);
        const med = arr.length%2 ? arr[mid] : (arr[mid-1]+arr[mid])/2;
        rates[gpuKey] = parseFloat(med.toFixed(3));
      }
    }
    collect('RTX_4090', 'RTX\\s*4090');
    collect('RTX_3090', 'RTX\\s*3090');
    collect('RTX_6000', '(RTX\\s*(PRO\\s*)?6000|6000\\s*Ada)');
    return Object.keys(rates).length ? rates : null;
  } catch { return null; }
}

export default { fetchCloreRates };
