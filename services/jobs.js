import fs from 'fs';
import path from 'path';

function createJobsPersistence(customPath) {
  const JOBS_DB_PATH = customPath || path.join(process.cwd(), '.hydra', 'active_jobs.json');
  async function save(ACTIVE_JOBS, NODE_JOB_MAP, KernelLogger) {
    try {
      const data = {
        active_jobs: Array.from(ACTIVE_JOBS.entries()),
        node_map: Array.from(NODE_JOB_MAP.entries())
      };
      const dir = path.dirname(JOBS_DB_PATH);
      await fs.promises.mkdir(dir, { recursive: true });
      const tempPath = `${JOBS_DB_PATH}.tmp`;
      await fs.promises.writeFile(tempPath, JSON.stringify(data, null, 2));
      await fs.promises.rename(tempPath, JOBS_DB_PATH);
    } catch (e) {
      KernelLogger.log('ERROR', `Jobs DB Save Failed: ${e.message}`);
    }
  }
  async function load(ACTIVE_JOBS, NODE_JOB_MAP, KernelLogger) {
    try {
      const exists = await fs.promises.access(JOBS_DB_PATH).then(() => true).catch(() => false);
      if (exists) {
        const content = await fs.promises.readFile(JOBS_DB_PATH, 'utf8');
        const data = JSON.parse(content);
        if (data.active_jobs) data.active_jobs.forEach(([key, val]) => ACTIVE_JOBS.set(key, val));
        if (data.node_map) data.node_map.forEach(([key, val]) => NODE_JOB_MAP.set(key, val));
        KernelLogger.log('INFO', `[RECOVERY] Restored ${ACTIVE_JOBS.size} active jobs.`);
      }
    } catch (e) {
      KernelLogger.log('WARN', `[RECOVERY] No active jobs restored: ${e.message}`);
    }
  }
  return { save, load, path: JOBS_DB_PATH };
}

export default { createJobsPersistence };
