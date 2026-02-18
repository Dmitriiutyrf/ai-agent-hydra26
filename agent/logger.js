/**
 * ENGLISH_IDENTIFIER: kernel_logger
 * WHEN_TO_CALL: system_event_logging
 */
import fs from 'fs';
import path from 'path';

const LOG_PATH = path.join(process.cwd(), '.hydra', 'audit.log');
const MAX_LOG_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_BACKUPS = 5;

const logDir = path.dirname(LOG_PATH);

class KernelLogger {
    static init() {
        if (this.stream || this.initPromise) return;
        this.currentSize = 0;
        this.rotating = false;
        this.initPromise = (async () => {
            try {
                await fs.promises.mkdir(logDir, { recursive: true });
            } catch (e) {
                process.stderr.write(`[LOGGER] Failed to create dir: ${e.message}\n`);
            }
            try {
                const st = await fs.promises.stat(LOG_PATH);
                this.currentSize = st.size || 0;
            } catch {}
            this.createStream();
            this.initPromise = null;
        })();
    }

    static createStream() {
        this.stream = fs.createWriteStream(LOG_PATH, { flags: 'a' });
        this.stream.on('error', (err) => process.stderr.write(`[LOGGER] Stream Error: ${err.message}\n`));
    }

    static async rotate() {
        if (this.rotating) return;
        this.rotating = true;
        try {
            if (this.stream) {
                await new Promise((resolve) => {
                    this.stream.once('finish', resolve);
                    this.stream.end();
                });
                this.stream = null;
            }
            for (let i = MAX_BACKUPS - 1; i >= 1; i--) {
                const oldPath = `${LOG_PATH}.${i}`;
                const newPath = `${LOG_PATH}.${i + 1}`;
                try {
                    await fs.promises.access(oldPath, fs.constants.F_OK);
                    await fs.promises.rename(oldPath, newPath);
                } catch {}
            }
            try {
                await fs.promises.access(LOG_PATH, fs.constants.F_OK);
                await fs.promises.rename(LOG_PATH, `${LOG_PATH}.1`);
            } catch {}
            this.currentSize = 0;
            this.createStream();
            process.stdout.write(`[LOGGER] Rotated logs.\n`);
        } catch (e) {
            process.stderr.write(`[LOGGER] Rotation Failed: ${e.message}\n`);
            this.createStream();
        } finally {
            this.rotating = false;
        }
    }

    static log(level, message, data = {}) {
        if (!this.stream) this.init();

        const entry = {
            timestamp: new Date().toISOString(),
            level,
            message,
            data
        };
        
        const line = JSON.stringify(entry) + '\n';
        const len = Buffer.byteLength(line, 'utf8');

        // Check Rotation
        if (this.currentSize + len > MAX_LOG_SIZE) {
            this.rotate();
        }
        
        // Write to Stream
        if (this.stream && this.stream.writable) {
            this.stream.write(line);
            this.currentSize += len;
        } else {
            // Fallback
            process.stderr.write(`[LOGGER] Stream not ready. ${level}: ${message}\n`);
        }

        // Also print to stdout/stderr for Docker logs
        if (level === 'ERROR' || level === 'WARN') {
             process.stderr.write(line);
        } else {
             process.stdout.write(line);
        }
    }
}

KernelLogger.init();
export default KernelLogger;
