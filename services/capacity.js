function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function allocateWithFallback(spec, baseAllocate, deps) {
  try {
    return await baseAllocate(spec);
  } catch (e) {
    if (!/No suitable nodes available/i.test(e.message)) throw e;
  }
  const region = spec.region || 'EU';
  function mapDisplayName(short) {
    if (/4090/.test(short)) return 'NVIDIA GeForce RTX 4090';
    if (/H100/i.test(short)) return 'NVIDIA H100';
    return 'NVIDIA GeForce RTX 3090';
  }
  const shortType = spec.gpuType || 'RTX_3090';
  const displayName = mapDisplayName(shortType);
  const port = deps.ENV.PORT || 3010;
  const serverUrl = deps.ENV.HYDRA_REPORT_URL || `ws://localhost:${port}`;
  const vast = deps.vastProvider;
  const runpod = deps.runpodProvider;
  const balance = runpod && deps.ENV.RUNPOD_API_KEY ? await runpod.getAccountBalance() : 0;
  const vastOffer = vast ? await vast.findOffer(shortType, region, deps.ENV.VAST_MAX_PRICE_USD) : null;
  const runpodGpu = runpod && deps.ENV.RUNPOD_API_KEY ? await runpod.getCheapestGpu(displayName) : null;
  if (!vastOffer && !runpodGpu) throw new Error('No external offer available');
  const baseVast = vastOffer && typeof vastOffer.price === 'number' ? vastOffer.price : Infinity;
  const markup = deps.ENV.VAST_MARKUP_PCT || 0.30;
  const fixedFee = deps.ENV.VAST_FIXED_FEE_USD || 0;
  const vastPrice = isFinite(baseVast) ? Math.max(parseFloat(((baseVast * (1 + markup)) + fixedFee).toFixed(4)), baseVast) : Infinity;
  const runpodPrice = runpodGpu && typeof runpodGpu.communityPrice === 'number' ? runpodGpu.communityPrice : Infinity;
  const threshold = typeof deps.ENV.RUNPOD_FREE_THRESHOLD_USD === 'number' ? deps.ENV.RUNPOD_FREE_THRESHOLD_USD : 0.5;
  const preferRunpod = (balance > threshold) || (runpodGpu && runpodPrice < vastPrice);
  if (preferRunpod && runpodGpu) {
    const agentId = `runpod-${Date.now()}-${Math.floor(Math.random()*1000)}`;
    const env = [
      { key: 'SERVER_URL', value: serverUrl },
      { key: 'NODE_SECRET', value: deps.ENV.SHARED_SECRET },
      { key: 'AGENT_ID', value: agentId }
    ];
    const pod = await runpod.deployAgent(runpodGpu.id, { imageName: deps.ENV.RUNPOD_AGENT_IMAGE, env });
    if (typeof deps.registerExternalAgent === 'function') {
      deps.registerExternalAgent(agentId, { provider: 'runpod', podId: pod.id });
    }
  } else if (vastOffer) {
    const agentId = `vast-${Date.now()}-${Math.floor(Math.random()*1000)}`;
    spec.bidPrice = isFinite(vastPrice) ? vastPrice : spec.bidPrice;
    const v = await vast.provisionAgent({ gpuType: shortType, region, serverUrl, sharedSecret: deps.ENV.SHARED_SECRET, agentId });
    if (typeof deps.registerExternalAgent === 'function') {
      deps.registerExternalAgent(agentId, { provider: 'vast', instanceId: v.instance_id });
    }
  }
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    const nodeId = deps.findBestNodeFn(shortType, region, spec);
    if (nodeId) {
      return await baseAllocate(spec);
    }
  }
  throw new Error('Capacity reservation timed out');
}

export default { allocateWithFallback };
