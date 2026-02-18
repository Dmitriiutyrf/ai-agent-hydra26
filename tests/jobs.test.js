import path from 'path';
import fs from 'fs';
import assert from 'assert';
const importJobs = async () => {
  const mod = await import('../services/jobs.js');
  return mod.default ? mod.default.createJobsPersistence : mod.createJobsPersistence;
};

function makeTempPath() {
  const dir = path.join(process.cwd(), '.hydra_test');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'active_jobs.json');
}

(async function run() {
  const tempPath = makeTempPath();
  const createJobsPersistence = await importJobs();
  const persistence = createJobsPersistence(tempPath);
  const ACTIVE_JOBS = new Map();
  const NODE_JOB_MAP = new Map();
  const Logger = { log: () => {} };
  ACTIVE_JOBS.set('JOB-1', { spec: { image: 'busybox' }, startTime: Date.now(), nodes: ['node-1'], payment: { token: 'USDT', price: 0.1 } });
  NODE_JOB_MAP.set('node-1', 'JOB-1');
  await persistence.save(ACTIVE_JOBS, NODE_JOB_MAP, Logger);
  const AJ = new Map(); const NM = new Map();
  await persistence.load(AJ, NM, Logger);
  assert.strictEqual(AJ.size, 1);
  assert.strictEqual(NM.size, 1);
  console.log('jobs.test.js: OK');
})();
