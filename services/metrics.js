function createMetricsService(DB, signing) {
  async function get() {
    const platform = await DB.getPlatformStats();
    const sm = signing.getMetrics();
    return {
      signer_ready: sm.signer_ready,
      signer_last_pong: sm.signer_last_pong,
      signer_restarts: sm.signer_restarts,
      platform_stats: platform
    };
  }
  return { get };
}

export default { createMetricsService };
