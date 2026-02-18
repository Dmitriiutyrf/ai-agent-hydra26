const { spawnSync } = require('child_process');
function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  return r.status === 0;
}
try {
  const ok = run('git', ['config', 'core.hooksPath', '.husky']);
  if (!ok) {
    console.warn('setup_hooks: git config failed or git not available');
  }
} catch (e) {
  console.warn('setup_hooks error:', e.message);
}
