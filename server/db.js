/**
 * ENGLISH_IDENTIFIER: sqlite_persistence_layer
 * WHEN_TO_CALL: server_start
 */
import sqlite3Module from 'sqlite3';
const sqlite3 = sqlite3Module.verbose();
import path from 'path';

// Ensure .hydra directory exists
import fs from 'fs';
const hydraDir = path.join(process.cwd(), '.hydra');
if (!fs.existsSync(hydraDir)) {
    fs.mkdirSync(hydraDir, { recursive: true });
}

const dbPath = path.join(hydraDir, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// Init Tables
db.serialize(() => {
    // Pragmas
    try {
        db.exec("PRAGMA journal_mode=WAL;");
        db.exec("PRAGMA synchronous=NORMAL;");
        db.exec("PRAGMA busy_timeout=3000;");
    } catch (_e) {}
    // Nodes Table
    db.run(`CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        points REAL DEFAULT 0,
        metadata TEXT,
        wallet_address TEXT,
        created_at INTEGER
    )`);
    
    // Transactions Table (legacy general-purpose log)
    db.run(`CREATE TABLE IF NOT EXISTS transactions (
        tx_id TEXT PRIMARY KEY,
        node_id TEXT,
        amount REAL,
        type TEXT,
        status TEXT,
        timestamp INTEGER,
        meta TEXT
    )`);

    // Indexes
    db.run("CREATE INDEX IF NOT EXISTS idx_nodes_points ON nodes(points)");
    db.run("CREATE INDEX IF NOT EXISTS idx_tx_node_id ON transactions(node_id)");

    // API Keys Table
    db.run(`CREATE TABLE IF NOT EXISTS api_keys (
        key TEXT PRIMARY KEY,
        user_id TEXT,
        tier TEXT,
        status TEXT,
        created_at INTEGER,
        meta TEXT
    )`);

    // Balances Table (atomic financial ledger)
    db.run(`CREATE TABLE IF NOT EXISTS balances (
        node_id TEXT,
        currency TEXT,
        amount REAL DEFAULT 0,
        updated_at INTEGER,
        PRIMARY KEY (node_id, currency)
    )`);

    // Payouts Table (dedicated payout requests)
    db.run(`CREATE TABLE IF NOT EXISTS payouts (
        id TEXT PRIMARY KEY,
        node_id TEXT,
        amount REAL,
        currency TEXT,
        status TEXT,
        created_at INTEGER,
        meta TEXT
    )`);

    // Node Sequences (Replay Protection)
    db.run(`CREATE TABLE IF NOT EXISTS node_sequences (
        node_id TEXT PRIMARY KEY,
        last_sequence INTEGER DEFAULT 0,
        updated_at INTEGER
    )`);

    // Clients Table (Credits)
    db.run(`CREATE TABLE IF NOT EXISTS clients (
        id TEXT PRIMARY KEY,
        credits REAL DEFAULT 0,
        ton_memo TEXT,
        history TEXT,
        created_at INTEGER
    )`);

    // Locks Table (advisory locks)
    db.run(`CREATE TABLE IF NOT EXISTS locks (
        name TEXT PRIMARY KEY,
        owner TEXT,
        expires_at INTEGER
    )`);

    // Platform Stats
    db.run(`CREATE TABLE IF NOT EXISTS platform_stats (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        total_revenue_usd REAL DEFAULT 0,
        total_payout_liability_usd REAL DEFAULT 0,
        gross_profit_usd REAL DEFAULT 0,
        last_updated INTEGER
    )`);
    db.run(`INSERT OR IGNORE INTO platform_stats (id, total_revenue_usd, total_payout_liability_usd, gross_profit_usd, last_updated) VALUES (1, 0, 0, 0, ?)`, [Date.now()]);
    
    // HF Search Cache
    db.run(`CREATE TABLE IF NOT EXISTS hf_cache (
        key TEXT PRIMARY KEY,
        payload TEXT,
        expires_at INTEGER,
        hits INTEGER DEFAULT 0,
        created_at INTEGER
    )`);
    db.all("PRAGMA table_info(hf_cache)", (err, rows) => {
        if (err) return;
        const hasCol = Array.isArray(rows) && rows.some(r => String(r.name).toLowerCase() === 'last_access_at');
        if (!hasCol) {
            db.run("ALTER TABLE hf_cache ADD COLUMN last_access_at INTEGER");
        }
    });
    db.run(`CREATE TABLE IF NOT EXISTS hf_metrics (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        hit_count INTEGER DEFAULT 0,
        miss_count INTEGER DEFAULT 0,
        last_reset INTEGER
    )`);
    db.run(`INSERT OR IGNORE INTO hf_metrics (id, hit_count, miss_count, last_reset) VALUES (1, 0, 0, ?)`, [Date.now()]);
});

function withRetry(fn) {
    return (...args) => new Promise((resolve, reject) => {
        let attempts = 0;
        const exec = () => {
            fn(...args, function (err, result) {
                if (err && err.code === 'SQLITE_BUSY' && attempts < 5) {
                    attempts++;
                    setTimeout(exec, 100 * attempts);
                } else if (err) {
                    reject(err);
                } else {
                    resolve(this || result);
                }
            });
        };
        exec();
    });
}

const DB = {
    run: (sql, params = []) => withRetry(db.run.bind(db))(sql, params),

    get: (sql, params = []) => new Promise((resolve, reject) => {
        let attempts = 0;
        const exec = () => {
            db.get(sql, params, (err, row) => {
                if (err && err.code === 'SQLITE_BUSY' && attempts < 5) {
                    attempts++;
                    setTimeout(exec, 100 * attempts);
                } else if (err) reject(err);
                else resolve(row);
            });
        };
        exec();
    }),

    all: (sql, params = []) => new Promise((resolve, reject) => {
        let attempts = 0;
        const exec = () => {
            db.all(sql, params, (err, rows) => {
                if (err && err.code === 'SQLITE_BUSY' && attempts < 5) {
                    attempts++;
                    setTimeout(exec, 100 * attempts);
                } else if (err) reject(err);
                else resolve(rows);
            });
        };
        exec();
    }),

    // High Level Operations
    getNode: async (id) => {
        const row = await DB.get("SELECT * FROM nodes WHERE id = ?", [id]);
        if (!row) return null;
        return {
            ...row,
            metadata: row.metadata ? JSON.parse(row.metadata) : {}
        };
    },

    // HF Search Cache (SQLite + File Shard Logs)
    getHFCache: async (key) => {
        const row = await DB.get("SELECT payload, expires_at, hits FROM hf_cache WHERE key = ?", [key]);
        if (!row) return null;
        if (row.expires_at && row.expires_at < Date.now()) return null;
        return { payload: row.payload, hits: row.hits || 0 };
    },
    setHFCache: async (key, payload, ttlSeconds = 900) => {
        const expires = Date.now() + ttlSeconds * 1000;
        await DB.run(
            "INSERT OR REPLACE INTO hf_cache (key, payload, expires_at, hits, created_at) VALUES (?, ?, ?, COALESCE((SELECT hits FROM hf_cache WHERE key = ?), 0), ?)",
            [key, payload, expires, key, Date.now()]
        );
    },
    bumpHFHit: async (key) => {
        await DB.run("UPDATE hf_cache SET hits = hits + 1, last_access_at = ? WHERE key = ?", [Date.now(), key]);
    },
    logHFSearchFile: async (userId, query, meta = {}) => {
        try {
            const day = new Date().toISOString().slice(0,10).replace(/-/g,'');
            const file = path.join(hydraDir, `hf_search_${day}.log`);
            const entry = JSON.stringify({
                ts: Date.now(),
                userId,
                query,
                meta
            }) + "\n";
            await fs.promises.appendFile(file, entry, { encoding: 'utf8' });
        } catch (_e) {}
    },
    cleanupExpiredHFCache: async () => {
        await DB.run("DELETE FROM hf_cache WHERE expires_at IS NOT NULL AND expires_at < ?", [Date.now()]);
    },
    pruneHFCache: async (maxItems) => {
        const rows = await DB.all("SELECT key FROM hf_cache ORDER BY COALESCE(last_access_at, created_at) DESC, hits DESC");
        if (rows.length <= maxItems) return;
        const toDelete = rows.slice(maxItems).map(r => r.key);
        for (const k of toDelete) {
            await DB.run("DELETE FROM hf_cache WHERE key = ?", [k]);
        }
    },
    getHFMetrics: async () => {
        const row = await DB.get("SELECT hit_count, miss_count, last_reset FROM hf_metrics WHERE id = 1");
        return row || { hit_count: 0, miss_count: 0, last_reset: Date.now() };
    },
    incrementHFMetric: async (type) => {
        if (type === 'hit') {
            await DB.run("UPDATE hf_metrics SET hit_count = hit_count + 1 WHERE id = 1");
        } else if (type === 'miss') {
            await DB.run("UPDATE hf_metrics SET miss_count = miss_count + 1 WHERE id = 1");
        }
    },

    upsertNode: async (id, pointsDelta = 0, meta = null) => {
        // 1. Ensure exists
        await DB.run("INSERT OR IGNORE INTO nodes (id, points, created_at) VALUES (?, 0, ?)", [id, Date.now()]);
        
        // 2. Update Points
        if (pointsDelta !== 0) {
            await DB.run("UPDATE nodes SET points = points + ? WHERE id = ?", [pointsDelta, id]);
        }
        
        // 3. Update Metadata if provided
        if (meta) {
            await DB.run("UPDATE nodes SET metadata = ? WHERE id = ?", [JSON.stringify(meta), id]);
        }
    },

    // Transaction Helpers
    beginTransaction: async () => DB.run("BEGIN IMMEDIATE TRANSACTION"),
    commit: async () => DB.run("COMMIT"),
    rollback: async () => DB.run("ROLLBACK"),

    // Atomic Balance Check & Deduct
    deductPoints: async (id, amount) => {
        const result = await DB.run(`
            UPDATE nodes 
            SET points = points - ? 
            WHERE id = ? AND points >= ?
        `, [amount, id, amount]);
        return result.changes > 0;
    },

    getPoints: async (id) => {
        const row = await DB.get("SELECT points FROM nodes WHERE id = ?", [id]);
        return row ? row.points : 0;
    },

    // Financial Balances (atomic)
    ensureBalanceRow: async (nodeId, currency) => {
        await DB.run(
            "INSERT OR IGNORE INTO balances (node_id, currency, amount, updated_at) VALUES (?, ?, 0, ?)",
            [nodeId, currency, Date.now()]
        );
    },

    getBalance: async (nodeId, currency) => {
        const row = await DB.get(
            "SELECT amount FROM balances WHERE node_id = ? AND currency = ?",
            [nodeId, currency]
        );
        return row ? row.amount : 0;
    },

    adjustBalanceAtomic: async (nodeId, currency, delta) => {
        try {
            await DB.beginTransaction();
            await DB.ensureBalanceRow(nodeId, currency);
            const res = await DB.run(
                "UPDATE balances SET amount = amount + ?, updated_at = ? WHERE node_id = ? AND currency = ?",
                [delta, Date.now(), nodeId, currency]
            );
            await DB.commit();
            return res.changes > 0;
        } catch (_e) {
            await DB.rollback();
            throw _e;
        }
    },

    // Client Credits (Atomic)
    getClient: async (id) => {
        const row = await DB.get("SELECT * FROM clients WHERE id = ?", [id]);
        if (!row) return null;
        return {
            ...row,
            history: row.history ? JSON.parse(row.history) : []
        };
    },

    upsertClient: async (id, creditsDelta = 0, memo = null) => {
        await DB.run("INSERT OR IGNORE INTO clients (id, credits, created_at) VALUES (?, 0, ?)", [id, Date.now()]);
        
        if (creditsDelta !== 0) {
            await DB.run("UPDATE clients SET credits = credits + ? WHERE id = ?", [creditsDelta, id]);
        }
        
        if (memo) {
            await DB.run("UPDATE clients SET ton_memo = ? WHERE id = ?", [memo, id]);
        }
    },

    deductCredits: async (id, amount, _reason = 'SPEND') => {
        // Atomic Check-and-Update
        const result = await DB.run(`
            UPDATE clients 
            SET credits = credits - ? 
            WHERE id = ? AND credits >= ?
        `, [amount, id, amount]);
        
        if (result.changes > 0) {
            // Log History (Best effort, separate update or transaction)
            // Ideally we use a separate history table, but for now we append to JSON field?
            // JSON append in SQLite is tricky. Let's use a separate table or just ignore history detail in DB for MVP.
            // Or better: use a 'client_history' table.
            return true;
        }
        return false;
    },

    setWallet: async (id, wallet) => {
        await DB.run("INSERT OR IGNORE INTO nodes (id, created_at) VALUES (?, ?)", [id, Date.now()]);
        await DB.run("UPDATE nodes SET wallet_address = ? WHERE id = ?", [wallet, id]);
    },

    logTransaction: async (tx) => {
        // tx: { id, nodeId, amount, type, status, meta }
        await DB.run(
            "INSERT INTO transactions (tx_id, node_id, amount, type, status, timestamp, meta) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [tx.id, tx.nodeId, tx.amount, tx.type, tx.status, Date.now(), JSON.stringify(tx.meta || {})]
        );
    },
    
    getTransaction: async (txId) => {
        const row = await DB.get("SELECT * FROM transactions WHERE tx_id = ?", [txId]);
        if (!row) return null;
        return {
            ...row,
            meta: row.meta ? JSON.parse(row.meta) : {}
        };
    },
    
    updateTransactionStatus: async (txId, status, metaUpdates = {}) => {
        const row = await DB.get("SELECT meta FROM transactions WHERE tx_id = ?", [txId]);
        if (!row) return false;
        const currentMeta = row.meta ? JSON.parse(row.meta) : {};
        const newMeta = { ...currentMeta, ...metaUpdates };
        const res = await DB.run("UPDATE transactions SET status = ?, meta = ?, timestamp = ? WHERE tx_id = ?", [
            status,
            JSON.stringify(newMeta),
            Date.now(),
            txId
        ]);
        return res.changes > 0;
    },
    
    getLastPendingTransactionForUser: async (userId) => {
        const row = await DB.get(
            "SELECT * FROM transactions WHERE node_id = ? AND status = 'PENDING' ORDER BY timestamp DESC LIMIT 1",
            [userId]
        );
        if (!row) return null;
        return {
            ...row,
            meta: row.meta ? JSON.parse(row.meta) : {}
        };
    },
    
    getAllNodes: async () => {
        const rows = await DB.all("SELECT * FROM nodes");
        const map = {}; 
        rows.forEach(r => {
            map[r.id] = r.points;
        });
        return map;
    },

    getAllMetadata: async () => {
        const rows = await DB.all("SELECT id, metadata, wallet_address FROM nodes");
        const map = {};
        rows.forEach(r => {
            const meta = r.metadata ? JSON.parse(r.metadata) : {};
            if (r.wallet_address) meta.ton_wallet_address = r.wallet_address;
            map[r.id] = meta;
        });
        return map;
    },

    // Dedicated payout API
    createPayout: async (id, nodeId, amount, currency, meta = {}) => {
        await DB.run(
            "INSERT INTO payouts (id, node_id, amount, currency, status, created_at, meta) VALUES (?, ?, ?, ?, 'PENDING', ?, ?)",
            [id, nodeId, amount, currency, Date.now(), JSON.stringify(meta)]
        );
    },
    claimPayout: async (id) => {
        const res = await DB.run("UPDATE payouts SET status = 'PROCESSING' WHERE id = ? AND status = 'PENDING'", [id]);
        return res.changes > 0;
    },
    acquireLock: async (name, ttlMs, owner) => {
        try {
            await DB.beginTransaction();
            const row = await DB.get("SELECT owner, expires_at FROM locks WHERE name = ?", [name]);
            const now = Date.now();
            if (!row || (row.expires_at && row.expires_at < now)) {
                await DB.run("INSERT OR REPLACE INTO locks (name, owner, expires_at) VALUES (?, ?, ?)", [name, owner, now + ttlMs]);
                await DB.commit();
                return true;
            }
            await DB.rollback();
            return false;
        } catch (_e) {
            await DB.rollback();
            return false;
        }
    },
    releaseLock: async (name, owner) => {
        await DB.run("DELETE FROM locks WHERE name = ? AND owner = ?", [name, owner]);
    },
    getPlatformStats: async () => {
        const row = await DB.get("SELECT * FROM platform_stats WHERE id = 1");
        return row || { total_revenue_usd: 0, total_payout_liability_usd: 0, gross_profit_usd: 0, last_updated: Date.now() };
    },
    adjustPlatformRevenue: async (deltaUsd) => {
        await DB.run("UPDATE platform_stats SET total_revenue_usd = total_revenue_usd + ?, last_updated = ? WHERE id = 1", [deltaUsd, Date.now()]);
        await DB.run("UPDATE platform_stats SET gross_profit_usd = total_revenue_usd - total_payout_liability_usd WHERE id = 1");
    },
    adjustPlatformLiability: async (deltaUsd) => {
        await DB.run("UPDATE platform_stats SET total_payout_liability_usd = total_payout_liability_usd + ?, last_updated = ? WHERE id = 1", [deltaUsd, Date.now()]);
        await DB.run("UPDATE platform_stats SET gross_profit_usd = total_revenue_usd - total_payout_liability_usd WHERE id = 1");
    },
    
    getBillingSummary: async (fromTs, toTs) => {
        const rows = await DB.all(
            "SELECT type, COUNT(*) as count, COALESCE(SUM(amount),0) as total_usd FROM transactions WHERE timestamp BETWEEN ? AND ? GROUP BY type",
            [fromTs, toTs]
        );
        const byType = {};
        rows.forEach(r => {
            byType[r.type] = { count: r.count, total_usd: r.total_usd };
        });
        const platform = await DB.getPlatformStats();
        return { by_type: byType, platform_stats: platform, window: { from: fromTs, to: toTs } };
    },

    getPendingPayouts: async () => {
        const rows = await DB.all("SELECT * FROM payouts WHERE status = 'PENDING'");
        return rows.map(r => ({
            ...r,
            meta: r.meta ? JSON.parse(r.meta) : {}
        }));
    },

    updatePayoutStatus: async (id, status, metaUpdates = {}) => {
        const row = await DB.get("SELECT meta FROM payouts WHERE id = ?", [id]);
        if (!row) return;
        
        const currentMeta = row.meta ? JSON.parse(row.meta) : {};
        const newMeta = { ...currentMeta, ...metaUpdates };
        
        await DB.run("UPDATE payouts SET status = ?, meta = ? WHERE id = ?", [
            status, 
            JSON.stringify(newMeta), 
            id
        ]);
    },

    getPayout: async (id) => {
        const row = await DB.get("SELECT * FROM payouts WHERE id = ?", [id]);
        if (!row) return null;
        return { ...row, meta: row.meta ? JSON.parse(row.meta) : {} };
    },

    createApiKey: async (key, userId, tier, meta = {}) => {
        await DB.run(
            "INSERT INTO api_keys (key, user_id, tier, status, created_at, meta) VALUES (?, ?, ?, 'active', ?, ?)",
            [key, userId, tier, Date.now(), JSON.stringify(meta)]
        );
    },

    getApiKey: async (key) => {
        const row = await DB.get("SELECT * FROM api_keys WHERE key = ?", [key]);
        if (!row) return null;
        return { ...row, meta: row.meta ? JSON.parse(row.meta) : {} };
    },

    // [SECURITY] DB-based Replay Protection
    checkAndIncrementSequence: async (nodeId, sequence) => {
        try {
            await DB.beginTransaction();
            
            // Get current
            const row = await DB.get("SELECT last_sequence FROM node_sequences WHERE node_id = ?", [nodeId]);
            const lastSeq = row ? row.last_sequence : 0;
            
            if (sequence <= lastSeq) {
                await DB.rollback();
                return false; // Replay Detected
            }
            
            // Update
            await DB.run(
                "INSERT OR REPLACE INTO node_sequences (node_id, last_sequence, updated_at) VALUES (?, ?, ?)",
                [nodeId, sequence, Date.now()]
            );
            
            await DB.commit();
            return true;
        } catch (_e) {
            await DB.rollback();
            // If failed, assume unsafe
            return false; 
        }
    }
};
export { DB };
export default DB;
