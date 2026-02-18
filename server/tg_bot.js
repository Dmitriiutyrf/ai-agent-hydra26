/**
 * ENGLISH_IDENTIFIER: telegram_bot_main
 * WHEN_TO_CALL: server_start
 */
import KernelLogger from '../agent/logger.js';
import ctrlModule from './tg_bot_logic.js';
const TelegramBotController = ctrlModule.TelegramBotController || ctrlModule.default || ctrlModule;
import AISentinel from './ai_manager.js'; // [AI]

let Telegraf;
try {
    const tmod = await import('telegraf');
    Telegraf = tmod.Telegraf;
} catch {
    KernelLogger.log('WARN', '[TG_BOT] "telegraf" not installed. Bot functionality limited/disabled.');
}

// [ENGINEERING_PROVE]
// Bot Main Loop:
// 1. Dependencies: Telegraf (v4)
// 2. Integration: Hooks into Server State (Active Jobs)
// 3. Fallback: If no token provided, logs warning and exits cleanly.

class TelegramBot {
    constructor(server) {
        this.server = server; // Reference to Server for real-time stats
        this.token = process.env.TG_BOT_TOKEN;
        this.bot = null;
        this.controller = new TelegramBotController();
        this.userRate = new Map();
    }

    start() {
        if (!this.token) {
            KernelLogger.log('WARN', '[TG_BOT] No TG_BOT_TOKEN provided. Bot disabled.');
            return;
        }

        try {
            this.bot = new Telegraf(this.token);

            // [INTEGRATION] Inject Bot Instance into Controller for Proactive Messaging
            this.controller.setBot(this.bot);
            this.controller.setServerContext(this.server);
            
            this.bot.use(async (ctx, next) => {
                try {
                    const uid = ctx.from && ctx.from.id ? ctx.from.id : 'unknown';
                    KernelLogger.log('INFO', `[TG_BOT] Update: ${ctx.updateType} from ${uid}`);
                    globalThis.__tg_status = globalThis.__tg_status || {};
                    globalThis.__tg_status.last_update_ts = Date.now();
                } catch {}
                return next();
            });

            // Register Commands
            this.bot.start((ctx) => this.controller.handleStart(ctx));
            this.bot.command('start', (ctx) => this.controller.handleStart(ctx));
            this.bot.hears(/^\/start(?:\s.*)?$/, (ctx) => this.controller.handleStart(ctx));
            
            // [UX] Set Menu Button (Async)
            this.bot.telegram.setMyCommands([
                { command: 'start', description: '🚀 Hydra Node Access' },
                { command: 'status', description: '📊 Network Status' },
                { command: 'buy_api', description: '💳 Buy API Key' },
                { command: 'power', description: '💰 Баланс и Мощность' }
            ]).then(() => {
                KernelLogger.log('INFO', '[TG_BOT] ✅ Menu Commands Updated via Telegram API');
            }).catch(e => {
                KernelLogger.log('WARN', `[TG_BOT] ⚠️ Failed to update menu: ${e.message}`);
            });

            this.bot.command('status', (ctx) => {
                // Fetch stats from server reference
                const stats = {
                    activeNodes: this.server.activeNodesCount || 0,
                    spotPrice: this.server.currentSpotPrice || 0.25
                };
                return this.controller.handleStatus(ctx, stats);
            });

            this.bot.command('buy_api', (ctx) => this.controller.handleBuyApi(ctx));
            this.bot.command('power', async (ctx) => {
                if (this.server && typeof this.server.powerStatus === 'function') {
                    const st = await this.server.powerStatus();
                    return this.controller.handlePower(ctx, st);
                }
                return this.controller.handleStatus(ctx, { activeNodes: this.server.activeNodesCount || 0, spotPrice: this.server.currentSpotPrice || 0.25 });
            });
            this.bot.command('market', (ctx) => this.controller.handleMarket(ctx));
            this.bot.command('ping', (ctx) => ctx.reply('pong'));
            this.bot.command('deploy_hf', (ctx) => {
                const text = ctx.message && ctx.message.text ? ctx.message.text : '';
                const parts = text.split(' ').filter(Boolean);
                const repo = parts.length >= 2 ? parts.slice(1).join(' ') : '';
                return this.controller.handleDeployHF(ctx, repo);
            });
            this.bot.command('hf', (ctx) => {
                const text = ctx.message && ctx.message.text ? ctx.message.text : '';
                const parts = text.split(' ').filter(Boolean);
                const query = parts.length >= 2 ? parts.slice(1).join(' ') : '';
                return this.controller.handleHFSearch(ctx, query);
            });

            // Dynamic Handler for /verify_PAY...
            this.bot.hears(/\/verify_(PAY-\d+-\d+)/, (ctx) => {
                const paymentId = ctx.match[1];
                return this.controller.handleVerify(ctx, paymentId);
            });
            this.bot.hears(/^\/verify_PAY$/, (ctx) => {
                return this.controller.handleVerifyLast(ctx);
            });
            
            // Fallback: /verify (checks last pending payment for user)
            this.bot.command('verify', (ctx) => {
                return this.controller.handleVerifyLast(ctx);
            });

            this.bot.command('job_status', (ctx) => {
                const text = ctx.message && ctx.message.text ? ctx.message.text : '';
                const parts = text.split(' ').filter(Boolean);
                const jobId = parts.length >= 2 ? parts[1] : '';
                return this.controller.handleJobStatus(ctx, jobId);
            });

            // [UX] Inline Button Callbacks
            this.bot.action('btn_buy', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleBuyApi(ctx);
            });
            this.bot.action(/qr_pay_ton:.+/, (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                const data = ctx.match && ctx.match[0] ? ctx.match[0] : '';
                const pid = data.replace(/^qr_pay_ton:/, '');
                return this.controller.handlePayTonQr(ctx, pid);
            });
            this.bot.action(/qr_pay_usdt:.+/, (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                const data = ctx.match && ctx.match[0] ? ctx.match[0] : '';
                const pid = data.replace(/^qr_pay_usdt:/, '');
                return this.controller.handlePayUsdtQr(ctx, pid);
            });

            this.bot.action('btn_hf', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleDeployHFMenu(ctx);
            });
            this.bot.action('btn_lang', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleLangMenu(ctx);
            });
            this.bot.action('set_lang_ru', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleSetLanguage(ctx, 'ru');
            });
            this.bot.action('set_lang_en', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleSetLanguage(ctx, 'en');
            });
            this.bot.action('btn_hf_search', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return ctx.reply('Введите запрос: /hf <ключевые слова>');
            });

            this.bot.action(/hf_page:.+/, (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                const data = ctx.match && ctx.match[0] ? ctx.match[0] : '';
                const payload = data.replace(/^hf_page:/, '');
                const parts = payload.split(':');
                const q = decodeURIComponent(parts[0] || '');
                const tag = decodeURIComponent(parts[1] || '');
                const sort = decodeURIComponent(parts[2] || '');
                const page = parseInt(parts[3] || '1', 10);
                return this.controller.handleHFPage(ctx, q, tag, sort, page);
            });

            this.bot.action(/hf_model_.+/, (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                const data = ctx.match && ctx.match[0] ? ctx.match[0] : '';
                const repo = decodeURIComponent(data.replace(/^hf_model_/, ''));
                return this.controller.handleDeployHF(ctx, repo);
            });
            this.bot.action('hf_preset_tag_text-generation', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleHFPreset(ctx, 'tag', 'text-generation');
            });
            this.bot.action('hf_preset_tag_vision', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleHFPreset(ctx, 'tag', 'image-classification');
            });
            this.bot.action('hf_preset_sort_stars', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleHFPreset(ctx, 'sort', 'stars');
            });
            this.bot.action('hf_preset_sort_downloads', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleHFPreset(ctx, 'sort', 'downloads');
            });

            this.bot.action('btn_earn', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleEarn(ctx);
            });
            this.bot.action('btn_market', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleMarket(ctx);
            });

            this.bot.action('btn_status', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                const stats = {
                    activeNodes: this.server.activeNodesCount || 0,
                    spotPrice: this.server.currentSpotPrice || 0.25
                };
                return this.controller.handleStatus(ctx, stats);
            });
            this.bot.action('btn_power', async (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                const st = this.server && typeof this.server.powerStatus === 'function' ? await this.server.powerStatus() : { balance: 0, priority: false, active: { total: this.server.activeNodesCount || 0, runpod: 0, vast: 0 }, ton_today: null };
                return this.controller.handlePower(ctx, st);
            });
            
            this.bot.action('btn_rent', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentMenu(ctx);
            });
            this.bot.action('rent_3090', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentSelect(ctx, 'RTX_3090');
            });
            this.bot.action('rent_4090', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentSelect(ctx, 'RTX_4090');
            });
            this.bot.action('rent_H100', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentSelect(ctx, 'H100');
            });
            this.bot.action('rent_launch_3090', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentLaunch(ctx, 'RTX_3090');
            });
            this.bot.action('rent_launch_4090', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentLaunch(ctx, 'RTX_4090');
            });
            this.bot.action('rent_launch_H100', (ctx) => {
                ctx.answerCbQuery().catch(() => {});
                return this.controller.handleRentLaunch(ctx, 'H100');
            });

            // [AI] Catch-All for Text Messages
            this.bot.on('text', async (ctx) => {
                const text = ctx.message.text;
                try {
                    const uid = ctx.from && ctx.from.id ? ctx.from.id : 'unknown';
                    KernelLogger.log('INFO', `[TG_BOT] Incoming text from ${uid}: ${text}`);
                } catch {}
                if (text.startsWith('/')) return; // Ignore commands
                try {
                    const uid = ctx.from && ctx.from.id ? String(ctx.from.id) : 'unknown';
                    const now = Date.now();
                    const norm = String(text || '').trim().toLowerCase();
                    const rec = this.userRate.get(uid) || { ts: 0, count: 0, lastText: '', lastAns: '' };
                    if (now - rec.ts < 10000) {
                        if (rec.count >= 2) {
                            await ctx.reply('⏳ Подождите немного, обработка идёт.');
                            return;
                        }
                        rec.count += 1;
                    } else {
                        rec.ts = now;
                        rec.count = 1;
                    }
                    if (rec.lastText === norm && rec.lastAns) {
                        await ctx.reply(rec.lastAns);
                        this.userRate.set(uid, rec);
                        return;
                    }
                    this.userRate.set(uid, rec);
                } catch {}

                // Show typing status
                ctx.sendChatAction('typing');

                // Prepare Context
                const context = {
                    activeNodes: this.server.activeNodesCount || 0,
                    spotPrice: this.server.currentSpotPrice || 0.25,
                    userBalance: 'Auth Required' // Placeholder
                };

                try {
                    const response = await AISentinel.processQuery(text, context);
                    try {
                        const uid = ctx.from && ctx.from.id ? String(ctx.from.id) : 'unknown';
                        const norm = String(text || '').trim().toLowerCase();
                        const rec = this.userRate.get(uid) || { ts: 0, count: 0, lastText: '', lastAns: '' };
                        rec.lastText = norm;
                        rec.lastAns = response;
                        this.userRate.set(uid, rec);
                    } catch {}
                    try {
                        await ctx.reply(response);
                    } catch (e) {
                        KernelLogger.log('ERROR', `[TG_BOT] Reply failed: ${e.message}`);
                    }
                } catch (e) {
                    try {
                        await ctx.reply('Sentinel Error: AI core is offline.');
                    } catch (err) {
                        KernelLogger.log('ERROR', `[TG_BOT] Fallback reply failed: ${err.message}`);
                    }
                }
            });

            this.bot.launch().then(() => {
                KernelLogger.log('INFO', '[TG_BOT] Bot Started successfully.');
                try {
                    this.bot.telegram.getMe().then((me) => {
                        KernelLogger.log('INFO', `[TG_BOT] me: @${me.username} (${me.id})`);
                        globalThis.__tg_status = {
                            enabled: true,
                            username: me.username,
                            id: me.id,
                            last_update_ts: globalThis.__tg_status && globalThis.__tg_status.last_update_ts ? globalThis.__tg_status.last_update_ts : null
                        };
                    }).catch((e) => {
                        KernelLogger.log('WARN', `[TG_BOT] getMe failed: ${e.message}`);
                        globalThis.__tg_status = { enabled: false, error: e.message };
                    });
                } catch {}
            }).catch((err) => {
                KernelLogger.log('ERROR', `[TG_BOT] Failed to launch: ${err.message}`);
                globalThis.__tg_status = { enabled: false, error: err.message };
            });
            
            this.bot.catch((err, ctx) => {
                try {
                    const uid = ctx.from && ctx.from.id ? ctx.from.id : 'unknown';
                    KernelLogger.log('ERROR', `[TG_BOT] Handler Error for ${uid}: ${err.message}`);
                    try {
                        if (ctx && typeof ctx.reply === 'function') {
                            ctx.reply('⚠️ Ошибка форматирования сообщения. Переключаюсь на обычный текст.');
                        }
                    } catch {}
                } catch {}
            });

            // Graceful Stop
            process.once('SIGINT', () => this.bot.stop('SIGINT'));
            process.once('SIGTERM', () => this.bot.stop('SIGTERM'));

        } catch (e) {
            KernelLogger.log('ERROR', `[TG_BOT] Initialization Error: ${e.message}`);
        }
    }
}

export default TelegramBot;
