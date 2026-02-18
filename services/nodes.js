function findBestNode(modelType, region, CLIENTS, NODE_JOB_MAP, REPUTATION_DB, NODE_METADATA, WebSocket, spec) {
  let bestNodeId = null;
  let bestScore = -1;
  for (const [id, ws] of CLIENTS) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (NODE_JOB_MAP.has(id)) continue;
    const rep = REPUTATION_DB[id] || 0;
    const meta = NODE_METADATA[id] || {};
    if (rep < 50) continue;
    if (spec && spec.capabilitiesRequired) {
      const caps = meta.capabilities || {};
      let ok = true;
      for (const k of Object.keys(spec.capabilitiesRequired)) {
        if (spec.capabilitiesRequired[k] && caps[k] !== true) { ok = false; break; }
      }
      if (!ok) continue;
    }
    let score = rep;
    if (meta.region === region) score += 20;
    if (meta.latency > 200) score -= 10;
    else if (meta.latency && meta.latency < 50) score += 5;
    const needRender = spec && (spec.profile === 'render' || spec.minVram);
    if (needRender) {
      const vram = (meta.gpu_vram_total_mb || meta.gpu_vram_mb || 0);
      const minVram = spec.minVram || 0;
      if (minVram && vram < minVram) continue;
      score += Math.min(Math.floor(vram / 100), 50);
    }
    if (meta.capabilities && meta.capabilities.region_priority && meta.capabilities.region_priority === region) {
      score += 5;
    }
    if (score > bestScore) { bestScore = score; bestNodeId = id; }
  }
  return bestNodeId;
}

function allocateJob(spec, CLIENTS, ACTIVE_JOBS, NODE_JOB_MAP, WebSocket, sendSigned, KernelLogger, findBestNodeFn) {
  const region = spec.region || 'EU';
  let nodeId;
  if (spec.image) nodeId = findBestNodeFn(spec.image, region, spec);
  else nodeId = findBestNodeFn(spec.dockerImage, region, spec);
  if (!nodeId) throw new Error('No suitable nodes available');
  const jobId = `JOB-${Date.now()}-${Math.floor(Math.random()*1000)}`;
  const ws = CLIENTS.get(nodeId);
  ACTIVE_JOBS.set(jobId, {
    spec, startTime: Date.now(), nodes: [nodeId],
    payment: { token: spec.paymentToken || 'USDT', price: spec.bidPrice || 0 }
  });
  NODE_JOB_MAP.set(nodeId, jobId);
  sendSigned(ws, { type: 'COMMAND', payload: { action: 'START_WORKLOAD', jobId, image: spec.image || spec.dockerImage, env: spec.env, ports: spec.ports } });
  KernelLogger.log('INFO', `[JOB] Allocated ${jobId} to ${nodeId} (${spec.paymentToken || 'USDT'})`);
  return { job_id: jobId, assigned_nodes: [nodeId], status: 'ALLOCATED' };
}

async function handleNodeDisconnect(nodeId, deps) {
  const { NODE_JOB_MAP, ACTIVE_JOBS, CLIENTS, findBestNodeFn, KernelLogger, sendSigned, saveJobsDB, DB } = deps;
  if (NODE_JOB_MAP.has(nodeId)) {
    const jobId = NODE_JOB_MAP.get(nodeId);
    KernelLogger.log('WARN', `[FAILOVER] Node ${nodeId} disconnected with active job ${jobId}!`);
    const job = ACTIVE_JOBS.get(jobId);
    if (job) {
      job.nodes = job.nodes.filter(n => n !== nodeId);
      NODE_JOB_MAP.delete(nodeId);
      if (typeof saveJobsDB === 'function') saveJobsDB();
      try {
        const newNodeId = findBestNodeFn(job.spec.docker_image || job.spec.dockerImage, job.spec.region || 'EU', job.spec);
        if (newNodeId) {
          KernelLogger.log('INFO', `[FAILOVER] Re-assigning ${jobId} to ${newNodeId}`);
          const ws = CLIENTS.get(newNodeId);
          sendSigned(ws, {
            type: 'COMMAND',
            payload: { action: 'START_WORKLOAD', jobId, image: job.spec.docker_image || job.spec.dockerImage }
          });
          job.nodes.push(newNodeId);
          NODE_JOB_MAP.set(newNodeId, jobId);
        } else {
          KernelLogger.log('ERROR', `[FAILOVER] No nodes available to take over ${jobId}`);
          if (DB && job.payment && typeof job.payment.price === 'number') {
            const credit = Math.max(0, Math.min(0.05, job.payment.price * 0.1));
            await DB.logTransaction({
              id: 'TX-' + Date.now() + '-' + Math.floor(Math.random()*100000),
              nodeId,
              amount: credit,
              type: 'SLA_CREDIT',
              status: 'ACCRUED',
              meta: { job_id: jobId, reason: 'failover_unavailable' }
            });
            await DB.adjustPlatformRevenue(-credit);
          }
        }
      } catch (e) {
        KernelLogger.log('ERROR', `[FAILOVER] Logic Error: ${e.message}`);
      }
    }
  }
}

export default { findBestNode, allocateJob, handleNodeDisconnect };
