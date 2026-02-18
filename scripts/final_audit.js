
/**
 * ENGLISH_IDENTIFIER: final_system_audit
 * WHEN_TO_CALL: post_development_verification
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

async function listFiles(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const d = stack.pop();
    const entries = await fs.promises.readdir(d, { withFileTypes: true });
    for (const ent of entries) {
      const name = ent.name;
      const p = path.join(d, name);
      if (ent.isDirectory()) {
        if (name === 'node_modules' || name === '.git') continue;
        stack.push(p);
      } else {
        out.push(p);
      }
    }
  }
  return out;
}

async function runtimeModernAudit(root) {
  const files = await listFiles(root);
  const violations = [];
  const patterns = [
    { re: /http\.request\(/, msg: 'http.request used (prefer fetch)' },
    { re: /https\.request\(/, msg: 'https.request used (prefer fetch)' },
    { re: /fs\.readFileSync\(/, msg: 'Synchronous fs.readFileSync used' },
    { re: /fs\.writeFileSync\(/, msg: 'Synchronous fs.writeFileSync used' },
    { re: /child_process\.execSync\(/, msg: 'Synchronous execSync used' }
  ];
  for (const f of files) {
    if (!f.endsWith('.js') && !f.endsWith('.ts')) continue;
    const c = await fs.promises.readFile(f, 'utf8');
    for (const p of patterns) {
      if (p.re.test(c)) violations.push({ file: f, type: 'runtime', message: p.msg });
    }
  }
  return violations;
}

// Config
const ADMIN_SECRET = process.env.ADMIN_SECRET || '';
const AUTH_HEADER = ADMIN_SECRET ? ('Basic ' + Buffer.from('admin:' + ADMIN_SECRET).toString('base64')) : '';
const PORT = 3010;
const BASE_URL = `http://localhost:${PORT}`;

const METRICS_URL = `${BASE_URL}/metrics`;

// Helper: Sleep
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const httpGetWithStatus = async (url, { headers = {} } = {}) => {
  const res = await fetch(url, { headers, redirect: 'follow' });
  const text = await res.text();
  return { status: res.status, text };
};

async function waitForMetrics(maxAttempts = 40, delayMs = 500) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await httpGetWithStatus(METRICS_URL, { headers: AUTH_HEADER ? { Authorization: AUTH_HEADER } : {} });
      if (res.status === 200) {
        const json = JSON.parse(res.text);
        return json;
      }
    } catch {}
    await sleep(delayMs);
  }
  throw new Error('Server not ready: metrics endpoint unavailable');
}

function runInquisitor() {
  return new Promise((resolve) => {
    const args = ['scripts/inquisitor.js', '--mode=strict', '--out=artifacts/inquisitor-report.json'];
    const p = spawn('node', args, { cwd: process.cwd(), env: process.env, stdio: 'inherit' });
    p.on('close', async (code) => {
      let report = null;
      try {
        const reportPath = path.join(process.cwd(), 'artifacts', 'inquisitor-report.json');
        await fs.promises.access(reportPath, fs.constants.F_OK);
        report = JSON.parse(await fs.promises.readFile(reportPath, 'utf8'));
      } catch {}
      resolve({ code, report });
    });
    p.on('error', () => resolve({ code: 1, report: null }));
  });
}

async function runAudit() {
    console.log('[AUDIT] Pre-flight modern runtime check...');
    const rt = await runtimeModernAudit(process.cwd());
    if (rt.length > 0) {
        rt.forEach(v => console.log(`[RUNTIME_CHECK] ${v.message}: ${v.file}`));
        console.error('[AUDIT] FAILED: Runtime modern check violations detected');
        process.exit(1);
        return;
    }
    console.log('[AUDIT] Starting Server...');
    
    // 1. Start Server
  const serverProcess = spawn('node', ['main.js'], {
        cwd: process.cwd(),
        env: process.env,
        stdio: 'inherit' // Pipe output to see logs
    });

  await waitForMetrics();

    try {
    const m = await waitForMetrics();
        if (!m.platform_stats || m.platform_stats.gross_profit_usd === undefined) {
            throw new Error('Platform Stats missing or incomplete in metrics');
        }
        console.log('[AUDIT] SUCCESS: Platform Stats tracking verified via metrics.');

    const iq = await runInquisitor();
    if (iq.code !== 0) {
      throw new Error('Inquisitor reported violations');
    }
    if (!iq.report || typeof iq.report !== 'object') {
      throw new Error('Inquisitor report missing');
    }
    console.log('[AUDIT] SUCCESS: Inquisitor strict diagnostics passed.');

        console.log('[AUDIT] ALL SYSTEMS VERIFIED.');

    } catch (e) {
        console.error('[AUDIT] FAILED:', e.message);
    process.exit(1);
    } finally {
        console.log('[AUDIT] Killing Server...');
        serverProcess.kill();
        // Force kill if needed
        setTimeout(() => serverProcess.kill('SIGKILL'), 1000).unref();
    }
}

runAudit();
