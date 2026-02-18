async function fetchLambdaRates() {
  try {
    const res = await fetch('https://lambda.ai/pricing', { redirect: 'follow' });
    if (!res.ok) return null;
    const html = await res.text();
    const rates = {};
    function grab(label, key) {
      const re = new RegExp(label + '[\\s\\S]*?\\$([0-9]+\\.[0-9]+)\\s*/?GPU?-?hr', 'i');
      const m = html.match(re);
      if (m) rates[key] = parseFloat(m[1]);
    }
    grab('NVIDIA\\s+H100\\s+SXM', 'H100');
    grab('NVIDIA\\s+A100\\s+SXM80', 'A100');
    grab('NVIDIA\\s+A100\\s+SXM40', 'A100');
    grab('NVIDIA\\s+B200', 'B200');
    grab('Tesla\\s+V100', 'V100');
    return Object.keys(rates).length ? rates : null;
  } catch { return null; }
}

export default { fetchLambdaRates };
