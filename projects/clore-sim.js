const start = Date.now();
let running = true;
function emitMetric() {
  const now = Date.now();
  const phase = (now - start) / 1000;
  const load = Math.max(1, Math.min(99, Math.round(60 + 30 * Math.sin(phase))));
  const temp = Math.max(30, Math.min(85, Math.round(55 + 10 * Math.sin(phase / 3))));
  const power = Math.max(50, Math.min(300, Math.round(190 + 25 * Math.cos(phase / 2))));
  const metric = { type: 'WORKER_METRIC', load, temp, power };
  try {
    process.stdout.write(JSON.stringify(metric) + '\n');
  } catch {}
}
const interval = setInterval(() => {
  if (!running) {
    clearInterval(interval);
    process.exit(0);
  }
  emitMetric();
}, 1000);
process.on('SIGINT', () => { running = false; });
process.on('SIGTERM', () => { running = false; });
