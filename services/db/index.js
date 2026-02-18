function createDb(raw) {
  return {
    async all(sql, params = []) { return raw.all(sql, params); },
    // Nodes
    async upsertNode(id, points) { return raw.upsertNode(id, points); },
    async getAllNodes() { return raw.getAllNodes(); },
    async getPoints(id) { return raw.getPoints(id); },
    // Clients
    async getClient(id) { return raw.getClient(id); },
    async upsertClient(id, amountOrMemo, memo) { return raw.upsertClient(id, amountOrMemo, memo); },
    async deductCredits(id, cost, reason) { return raw.deductCredits(id, cost, reason); },
    // Platform
    async getPlatformStats() { return raw.getPlatformStats(); },
    async adjustPlatformRevenue(amount) { return raw.adjustPlatformRevenue(amount); },
    async adjustPlatformLiability(amount) { return raw.adjustPlatformLiability(amount); },
    // Sequence/Replays
    async checkAndIncrementSequence(nodeId, sequence) { return raw.checkAndIncrementSequence(nodeId, sequence); },
    // Metadata
    async getAllMetadata() { return raw.getAllMetadata(); },
    // Transactions/Logs
    async logTransaction(tx) { return raw.logTransaction(tx); },
    // Payouts
    async beginTransaction() { return raw.beginTransaction(); },
    async commit() { return raw.commit(); },
    async rollback() { return raw.rollback(); },
    async deductPoints(id, amount) { return raw.deductPoints(id, amount); },
    async createPayout(id, nodeId, amount, currency, meta = {}) { return raw.createPayout(id, nodeId, amount, currency, meta); },
    async claimPayout(id) { return raw.claimPayout(id); },
    async acquireLock(name, ttlMs, owner) { return raw.acquireLock(name, ttlMs, owner); },
    async releaseLock(name, owner) { return raw.releaseLock(name, owner); },
    async getPendingPayouts() { return raw.getPendingPayouts(); },
    async updatePayoutStatus(id, status, metaUpdates = {}) { return raw.updatePayoutStatus(id, status, metaUpdates); },
    async getPayout(id) { return raw.getPayout(id); },
    // Balances
    async ensureBalanceRow(nodeId, currency) { return raw.ensureBalanceRow(nodeId, currency); },
    async getBalance(nodeId, currency) { return raw.getBalance(nodeId, currency); },
    async adjustBalanceAtomic(nodeId, currency, delta) { return raw.adjustBalanceAtomic(nodeId, currency, delta); },
    // API Keys
    async createApiKey(key, userId, tier, meta = {}) { return raw.createApiKey(key, userId, tier, meta); },
    async getApiKey(key) { return raw.getApiKey(key); }
  };
}

export { createDb };
