import AISentinel from '../server/ai_manager.js';
function startAI(KernelLogger) {
  AISentinel.init().catch(e => KernelLogger.log('ERROR', `AI Init Failed: ${e.message}`));
}

export default { startAI };
