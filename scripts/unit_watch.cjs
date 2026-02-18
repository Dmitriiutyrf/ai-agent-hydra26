const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const watchDirs = [
  path.join(process.cwd(), 'tests'),
  path.join(process.cwd(), 'services'),
  path.join(process.cwd(), 'server')
];

let running = null;
let debounce = null;

function runTests() {
  if (running) { running.kill(); running = null; }
  const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  running = spawn(cmd, ['run', 'unit'], { stdio: 'inherit' });
}

function onChange() {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(runTests, 300);
}

for (const dir of watchDirs) {
  if (fs.existsSync(dir)) {
    fs.watch(dir, { recursive: true }, onChange);
  }
}

runTests();
