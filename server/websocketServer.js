import { WebSocketServer } from 'ws';
import { POINT_VALUE_USD } from '../config/constants.js';

function createWebSocketServer(server, deps) {
  const {
    CLIENTS,
    NODE_METADATA,
    REPUTATION_DB,
    ACTIVE_JOBS,
    NODE_JOB_MAP,
    DB,
    verifySignature,
    sendSigned,
    geoip,
    KernelLogger,
    saveMetadata,
    handleNodeDisconnect,
    onNodeAuthorized,
    getSpotMultiplier
  } = deps;

  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws, req) => {
    let nodeId = null;

    ws.on('message', async (data) => {
      if (Buffer.isBuffer(data) ? data.length > 1_000_000 : (typeof data === 'string' && data.length > 1_000_000)) {
        KernelLogger.log('WARN', '[WS] Payload too large. Dropping.');
        return;
      }
      try {
        const message = JSON.parse(data);
        if (!verifySignature(message)) {
          KernelLogger.log('WARN', `Invalid Signature from ${nodeId || 'Unknown'}. Dropping packet.`);
          return;
        }
        const { signature: _signature, ...signedPayload } = message;
        const { type, ...payload } = signedPayload;

        if (payload.sequence) {
          const lastSeq = ws.lastSequence || 0;
          if (payload.sequence <= lastSeq) {
            KernelLogger.log('WARN', `[SECURITY] Replay from ${nodeId || 'Unknown'} (Seq: ${payload.sequence} <= ${lastSeq})`);
            return;
          }
          ws.lastSequence = payload.sequence;
        } else if (type === 'REPORT') {
          KernelLogger.log('WARN', `[SECURITY] Report missing sequence from ${nodeId}. Dropping.`);
          return;
        }

        if (type === 'PING') {
          const pong = { type: 'PONG' };
          sendSigned(ws, pong);
        } else if (type === 'AUTH') {
          nodeId = payload.id;
          CLIENTS.set(nodeId, ws);

          const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
          let detectedRegion = 'EU';
          if (ip && ip !== '127.0.0.1' && ip !== '::1') {
            const geo = geoip.lookup(ip);
            if (geo && geo.country) detectedRegion = geo.country;
          }

          const existingMeta = NODE_METADATA[nodeId] || {};
          let verificationStatus = existingMeta.verification_status || 'PENDING';
          let tonWallet = existingMeta.ton_wallet_address || null;
          let verificationMemo = existingMeta.verification_memo;
          if (verificationStatus !== 'VERIFIED') {
            verificationStatus = 'PENDING';
            if (!verificationMemo) verificationMemo = `verify_${nodeId}_${Date.now()}`;
            tonWallet = null;
          }

          NODE_METADATA[nodeId] = {
            ...existingMeta,
            region: payload.region || detectedRegion,
            ton_wallet_address: tonWallet,
            verification_status: verificationStatus,
            verification_memo: verificationMemo,
            ip_address: ip,
            lastSeen: Date.now(),
            capabilities: payload.capabilities || existingMeta.capabilities || {},
            manual_override: payload.manual_override || existingMeta.manual_override || false
          };

          if (!REPUTATION_DB[nodeId]) REPUTATION_DB[nodeId] = 100;
          KernelLogger.log('INFO', `Node Authorized: ${nodeId} (${payload.version}) [Region: ${NODE_METADATA[nodeId].region}] [Status: ${verificationStatus}]`);

          if (verificationStatus === 'PENDING') {
            const verifyCmd = {
              type: 'COMMAND',
              action: 'VERIFICATION_REQUIRED',
              target_wallet: process.env.TON_WALLET_ADDRESS || 'UQ..._PLEASE_SET_WALLET_IN_ENV',
              memo: verificationMemo,
              amount: '0.01',
              instruction: `Please send 0.01 TON to ${process.env.TON_WALLET_ADDRESS} with comment "${verificationMemo}" to verify your node.`
            };
            sendSigned(ws, verifyCmd);
          }

          await DB.upsertNode(nodeId, 0);
          if (typeof onNodeAuthorized === 'function') onNodeAuthorized(nodeId, verificationStatus);
          saveMetadata();
        } else if (type === 'REPORT') {
          if (!nodeId) return;
          const meta = NODE_METADATA[nodeId];
          if (meta) {
            meta.lastSeen = Date.now();
            meta.uptime = (meta.uptime || 0) + 60;
            if (payload.latency) meta.latency = payload.latency;
            if (payload.gpu) {
              const mem = typeof payload.gpu.memory === 'number' ? payload.gpu.memory : ((payload.gpu.memory && payload.gpu.memory.total) ? payload.gpu.memory.total : 0);
              meta.gpu_vram_mb = mem;
              if (payload.gpu.load !== undefined) meta.gpu_load = payload.gpu.load;
              if (payload.gpu.name) meta.gpu_name = payload.gpu.name;
            }
          }
          const gpuLoad = payload.gpu ? payload.gpu.load : 0;
          const temp = payload.gpu ? payload.gpu.temp : 0;
          const isWorking = payload.status === 'WORKING';
          if (isWorking && gpuLoad > 80 && temp < 35) {
            KernelLogger.log('WARN', `[ANTI-CHEAT] Node ${nodeId} flagged: Fake Load! (Load: ${gpuLoad}%, Temp: ${temp}C)`);
            REPUTATION_DB[nodeId] = Math.max(0, REPUTATION_DB[nodeId] - 20);
            return;
          }
          if (temp > 90) {
            REPUTATION_DB[nodeId] = Math.max(0, REPUTATION_DB[nodeId] - 5);
          } else {
            REPUTATION_DB[nodeId] = Math.min(100, REPUTATION_DB[nodeId] + 0.1);
          }
          if (isWorking && gpuLoad > 0) {
            let reward = 1;
            const spotMultiplier = typeof getSpotMultiplier === 'function' ? getSpotMultiplier() : 1.0;
            if (gpuLoad > 90) reward += 1;
            const repFactor = REPUTATION_DB[nodeId] / 100;
            const pointsEarned = reward * spotMultiplier * repFactor;
            await DB.upsertNode(nodeId, pointsEarned);
            const liability = pointsEarned * POINT_VALUE_USD;
            await DB.adjustPlatformLiability(liability);
            await DB.logTransaction({
              id: 'TX-' + Date.now() + '-' + Math.floor(Math.random()*100000),
              nodeId,
              amount: liability,
              type: 'UPTIME_REWARD',
              status: 'ACCRUED',
              meta: { points: pointsEarned }
            });
          } else {
            if (NODE_JOB_MAP && ACTIVE_JOBS && NODE_JOB_MAP.has(nodeId)) {
              const jobId = NODE_JOB_MAP.get(nodeId);
              const job = ACTIVE_JOBS.get(jobId);
              if (job) {
                job.endTime = Date.now();
                ACTIVE_JOBS.delete(jobId);
                NODE_JOB_MAP.delete(nodeId);
                await DB.logTransaction({
                  id: 'TX-' + Date.now() + '-' + Math.floor(Math.random()*100000),
                  nodeId,
                  amount: job.payment && job.payment.price ? job.payment.price : 0,
                  type: 'JOB_COMPLETED',
                  status: 'SETTLED',
                  meta: { job_id: jobId }
                });
                try {
                  if (globalThis.__notifyJobCompleted) {
                    globalThis.__notifyJobCompleted(jobId);
                  }
                } catch {}
              }
            }
          }
        } else if (type === 'TASK_COMPLETE') {
          const aid = payload && payload.payload && payload.payload.agentId ? payload.payload.agentId : (payload.agentId || nodeId);
          if (aid && typeof deps.terminateExternalNode === 'function') {
            try { await deps.terminateExternalNode(aid); } catch {}
          }
        }
      } catch (e) {
        KernelLogger.log('ERROR', 'Packet Decode Error', { error: e.message });
      }
    });

    ws.on('close', () => {
      if (nodeId) {
        CLIENTS.delete(nodeId);
        KernelLogger.log('INFO', `Node Disconnected: ${nodeId}`);
        handleNodeDisconnect(nodeId);
      }
    });
  });

  return wss;
}

export default { createWebSocketServer };
