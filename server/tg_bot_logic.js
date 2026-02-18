/**
 * ENGLISH_IDENTIFIER: tg_bot_controller
 * WHEN_TO_CALL: telegram_webhook
 */
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import KernelLogger from '../agent/logger.js';
import * as dbModule from './db.js';
const DB = dbModule.DB || dbModule.default || dbModule;

// [ENGINEERING_PROVE]
// Telegram Bot Logic (The Salesman):
// 1. API Key Generation: Secure random keys via SQLite.
// 2. Payment Flow: Mock TON payment link -> Verification -> Key Issuance.
// 3. Persistence: SQLite (ACID).

class TelegramBotController {
    constructor() {
        this.jobChatMap = {};
    }

    async handleDeployHF(ctx, repoId) {
        const model = typeof repoId === 'string' ? repoId.trim() : '';
        if (!model) {
            return ctx.reply('Укажите модель: /deploy_hf <repo-id>, например: meta-llama/Llama-3.1-8B-Instruct');
        }
        if (!this.server || typeof this.server.rentCompute !== 'function') {
            return ctx.reply('⚠️ Запуск недоступен. Обратитесь к администратору.');
        }
        const spot = parseFloat(this.server.currentSpotPrice || '0.35');
        const env = {};
        env.HF_MODEL = model;
        if (process.env.HF_TOKEN) {
            env.HF_TOKEN = process.env.HF_TOKEN;
        }
        const spec = {
            dockerImage: 'ghcr.io/huggingface/text-generation-inference:1.4',
            region: 'EU',
            paymentToken: 'USDT',
            bidPrice: spot,
            env,
            ports: ['8080:8080']
        };
        try {
            const result = await this.server.rentCompute(spec);
            if (result && result.job_id && ctx && ctx.chat && ctx.chat.id) {
                this.setJobChat(result.job_id, ctx.chat.id);
            }
            return ctx.replyWithHTML(`✅ <b>HF модель запущена</b>\nModel: <code>${model}</code>\nJob: <code>${result.job_id}</code>\nNodes: <code>${(result.assigned_nodes || []).join(',')}</code>\nAPI: <code>http://NODE_IP:8080</code>\nПроверить статус: <code>/job_status ${result.job_id}</code>`);
        } catch (e) {
            const offline = /ENOTFOUND|EAI_AGAIN|VAST_/i.test(e.message || '');
            if (offline) {
                return ctx.reply('⚠️ Внешний провайдер недоступен, запуск временно невозможен. Вы можете оплатить и зарезервировать ресурсы — запуск произойдёт автоматически после восстановления доступности.');
            }
            return ctx.reply(`❌ Ошибка запуска: ${e.message}`);
        }
    }

    // Command: /start
    async handleStart(ctx) {
        const payload = (ctx.startPayload) || ((ctx.message && typeof ctx.message.text === 'string') ? ctx.message.text.split(' ').slice(1).join(' ') : '');
        if (payload && payload.startsWith('reg_')) {
            const raw = payload.replace(/^reg_/, '');
            const parts = raw.split('.');
            const core = parts[0] || '';
            const segs = core.split('_');
            if (segs.length >= 2) {
                const nodeId = segs[0];
                const secret = segs.slice(1).join('_');
                const userId = ctx.from.id.toString();
                const existing = await DB.getNode(nodeId);
                const prevMeta = existing && existing.metadata ? existing.metadata : {};
                const meta = { ...prevMeta, telegram_user_id: userId, registration_secret: secret };
                await DB.upsertNode(nodeId, 0, meta);
                const port = process.env.PORT || '3010';
                const serverUrl = `ws://localhost:${port}`;
                const installCmd = `docker run --name hydra-agent --restart=always -e SERVER_URL=${serverUrl} -e NODE_ID=${nodeId} -e NODE_SECRET=${secret} hydra/agent:latest`;
                await ctx.replyWithHTML(`✅ <b>Node Linked</b>\n\nNode: <code>${nodeId}</code>\nSecret: <code>${secret}</code>\n\nStart Command:\n<code>${installCmd}</code>`);
                return;
            }
        }
        const html = '👋 Добро пожаловать в Hydra.\nВыберите действие:';
        return ctx.replyWithHTML(html, {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '💳 Купить API', callback_data: 'btn_buy' }],
                    [{ text: '🔧 Подключить узел (заработать)', callback_data: 'btn_earn' }],
                    [{ text: '📊 Статус сети', callback_data: 'btn_status' }],
                    [{ text: '💰 Баланс и Мощность', callback_data: 'btn_power' }],
                    [{ text: '⚙️ Дополнительно', callback_data: 'btn_market' }]
                ]
            }
        });
    }

    // Callback: btn_earn
    async handleEarn(ctx) {
        const userId = ctx.from.id;
        const wallet = process.env.TON_WALLET_ADDRESS;
        
        if (!wallet) {
            return ctx.reply('⚠️ System Error: Wallet not configured. Contact admin.');
        }

        const memo = `miner_${userId}`;
        
        const minerPath = path.join(process.cwd(), 'dist', 'gpu-node.exe');
        
        await ctx.replyWithHTML(`
💰 **Become a GPU Provider**

To link your node and receive payouts:
1. Download the miner below.
2. Run it with your config.
3. Or deposit <b>1 USDT</b> to verify ownership:

Address: <code>${wallet}</code>
Comment (Memo): <code>${memo}</code>

<i>Your node will automatically appear in the dashboard after first heartbeat.</i>
        `);

        try {
            await fs.promises.access(minerPath, fs.constants.F_OK);
            await ctx.replyWithDocument({ source: minerPath, filename: 'hydra-miner-v3.3.exe' });
        } catch {
        }
        const port = process.env.PORT || '3010';
        const serverUrl = `ws://localhost:${port}`;
        const installCmd = `docker run --name hydra-agent --restart=always -e SERVER_URL=${serverUrl} -e NODE_SECRET=<your-secret> hydra/agent:latest`;
        const safeCmd = installCmd.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        await ctx.replyWithHTML(`One-click setup:\n<code>${safeCmd}</code>`);
        return;
    }

    async handleMarket(ctx) {
        const text = `
🛍️ <b>Marketplace</b>

Покупатель API:
- Нажмите «КУПИТЬ API» — получите адрес и Memo.
- Отправьте платёж и выполните /verify или /verify_PAY.

Арендаторы GPU:
- Нажмите «АРЕНДА GPU» — выберите профиль и «Launch Now».
- Получите Job ID и проверяйте /job_status <id>.

Провайдеры GPU:
- Нажмите «EARN» — скачайте майнер и команду запуска.
`;
        return ctx.replyWithHTML(text, {
            reply_markup: {
                inline_keyboard: [
                    [
                        { text: '💳 КУПИТЬ API', callback_data: 'btn_buy' },
                        { text: '⚙️ АРЕНДА GPU', callback_data: 'btn_rent' }
                    ],
                    [{ text: '💰 СТАТЬ ПРОВАЙДЕРОМ', callback_data: 'btn_earn' }]
                ]
            }
        });
    }
    async handlePower(ctx, stats) {
        const balance = stats && typeof stats.balance === 'number' ? stats.balance : 0;
        const priority = stats && typeof stats.priority === 'boolean' ? stats.priority : false;
        const runpod = stats && stats.active ? (stats.active.runpod || 0) : 0;
        const vast = stats && stats.active ? (stats.active.vast || 0) : 0;
        const total = stats && stats.active ? (stats.active.total || (runpod + vast)) : (runpod + vast);
        const today = stats && stats.ton_today ? stats.ton_today : '—';
        const html = [
            '🤖 Статус Hydra:',
            '',
            `🎫 RunPod Кредиты: $${balance.toFixed ? balance.toFixed(2) : balance} (Приоритет: ${priority ? 'ВКЛ' : 'ВЫКЛ'})`,
            `🏎 Активных нод: ${total} (RunPod: ${runpod}, Vast: ${vast})`,
            `📈 Намолочено за сегодня: ${today} TON`
        ].join('\n');
        return ctx.replyWithHTML(html);
    }
    // Command: /status
    async handleStatus(ctx, serverState) {
        // Mocking server state if not provided
        const activeNodes = serverState ? serverState.activeNodes : 'Unknown';
        const price = serverState ? serverState.spotPrice : '0.25';
        
        return ctx.reply(`
📊 **Network Status**:
- Active GPUs: ${activeNodes}
- Spot Price (RTX 3090): $${price}/hr
- System Health: NOMINAL
        `);
    }

    // Command: /buy_api
    async handleBuyApi(ctx) {
        const paymentId = `PAY-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const userId = ctx.from ? ctx.from.id.toString() : 'anonymous';
        
        const amount = 10; // $10 for Basic Tier
        const wallet = process.env.TON_WALLET_ADDRESS;

        if (!wallet) {
            return ctx.reply('⚠️ System Error: Wallet not configured. Contact admin.');
        }

        const memo = `buy_api_${paymentId}`;

        await DB.logTransaction({
            id: paymentId,
            nodeId: userId, // Use nodeId field for userId
            amount: amount,
            type: 'INCOMING_PAYMENT_REQUEST',
            status: 'PENDING',
            meta: { 
                tier: 'BASIC', 
                memo,
                created_at: new Date().toISOString()
            }
        });

        KernelLogger.log('INFO', `[TG_BOT] Created Payment ${paymentId} for User ${userId}`);

        const tonLink = `ton://transfer/${wallet}?amount=${amount}&text=${encodeURIComponent(memo)}`;
        const jettonMaster = process.env.USDT_JETTON_MASTER || '';
        const usdtLink = jettonMaster ? `ton://transfer/${wallet}?amount=${amount}&text=${encodeURIComponent(memo)}&jetton=${jettonMaster}` : '';
        return ctx.reply(`💳 Оплата API (BASIC)\nСумма: ${amount} TON\nАдрес: ${wallet}\nMemo: ${memo}\nПосле отправки: /verify_${paymentId}\n\nСовет: используйте Tonkeeper/Telegram Wallet. MetaMask TON не поддерживает.`, {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '🔗 Оплатить в TON', url: tonLink }],
                    [{ text: '🧾 TON QR', callback_data: 'qr_pay_ton:' + paymentId }],
                    ...(usdtLink ? [[{ text: '💵 Оплатить USDT (Jetton)', url: usdtLink }]] : []),
                    ...(usdtLink ? [[{ text: '🧾 USDT QR', callback_data: 'qr_pay_usdt:' + paymentId }]] : [])
                ]
            }
        });
    }

    // Command: /verify_PAY-...
    async handleVerify(ctx, paymentId) {
        const raw = typeof paymentId === 'string' ? paymentId.trim() : '';
        const isValid = /^PAY-\d+-\d+$/.test(raw);
        const effectiveId = isValid ? raw : null;
        const payment = effectiveId ? await DB.getTransaction(effectiveId) : await DB.getLastPendingTransactionForUser(ctx.from?.id?.toString() || 'anonymous');
        
        if (!payment || payment.status !== 'PENDING') {
            return ctx.reply('❌ Payment session expired, invalid, or already completed.');
        }

        return ctx.reply('⏳ Checking blockchain... Please wait up to 30 seconds for confirmation.');
    }

    async handleRentMenu(ctx) {
        return ctx.reply('Select GPU type:', {
            reply_markup: {
                inline_keyboard: [
                    [
                        { text: 'RTX 3090', callback_data: 'rent_3090' },
                        { text: 'RTX 4090', callback_data: 'rent_4090' }
                    ],
                    [
                        { text: 'NVIDIA H100', callback_data: 'rent_H100' }
                    ]
                ]
            }
        });
    }

    async handleDeployHFMenu(ctx) {
        const models = [
            { label: 'Llama-3.1-8B-Instruct', repo: 'meta-llama/Llama-3.1-8B-Instruct' },
            { label: 'Mistral-7B-Instruct', repo: 'mistralai/Mistral-7B-Instruct-v0.3' },
            { label: 'Qwen2-7B-Instruct', repo: 'Qwen/Qwen2-7B-Instruct' },
            { label: 'Phi-3.5-mini-instruct', repo: 'microsoft/Phi-3.5-mini-instruct' }
        ];
        return ctx.reply('Выберите модель или выполните поиск:', {
            reply_markup: {
                inline_keyboard: [
                    ...models.map(m => [{ text: m.label, callback_data: `hf_model_${encodeURIComponent(m.repo)}` }]),
                    [
                        { text: 'Только text-gen', callback_data: 'hf_preset_tag_text-generation' },
                        { text: 'Только vision', callback_data: 'hf_preset_tag_vision' }
                    ],
                    [
                        { text: 'Сорт.: звёзды', callback_data: 'hf_preset_sort_stars' },
                        { text: 'Сорт.: загрузки', callback_data: 'hf_preset_sort_downloads' }
                    ],
                    [{ text: '🔎 Найти модель', callback_data: 'btn_hf_search' }]
                ]
            }
        });
    }

    async handleHFSearch(ctx, query) {
        const raw = typeof query === 'string' ? query.trim() : '';
        if (!raw) {
            return ctx.reply('Введите запрос: /hf <ключевые слова> tag:<pipeline_tag> sort:<downloads|stars> page:<N>');
        }
        const parts = raw.split(/\s+/);
        let tag = null;
        let sort = null;
        let page = 1;
        const rest = [];
        for (const t of parts) {
            if (t.startsWith('tag:')) tag = t.slice(4);
            else if (t.startsWith('sort:')) sort = t.slice(5);
            else if (t.startsWith('page:')) { const p = parseInt(t.slice(5), 10); if (!isNaN(p) && p > 0) page = p; }
            else rest.push(t);
        }
        const q = rest.join(' ').trim();
        if (!q) {
            return ctx.reply('Введите запрос: /hf <ключевые слова> tag:<pipeline_tag> sort:<downloads|stars> page:<N>');
        }
        try {
            const uid = ctx.from ? ctx.from.id.toString() : 'anonymous';
            const cacheKey = `q=${q}|tag=${tag||''}|sort=${sort||''}`;
            let items;
            const cached = await DB.getHFCache(cacheKey);
            if (cached) {
                await DB.incrementHFMetric('hit');
                await DB.bumpHFHit(cacheKey);
                try { items = JSON.parse(cached.payload); } catch { items = []; }
            } else {
                const url = `https://huggingface.co/api/models?search=${encodeURIComponent(q)}&limit=50`;
                const res = await fetch(url, { redirect: 'follow' });
                if (!res.ok) {
                    return ctx.reply('⚠️ Ошибка запроса к Hugging Face. Попробуйте позже.');
                }
                items = await res.json();
                await DB.setHFCache(cacheKey, JSON.stringify(items), 900);
                await DB.incrementHFMetric('miss');
            }
            if (!Array.isArray(items)) items = [];
            if (!this.lastQueryMap) this.lastQueryMap = {};
            this.lastQueryMap[uid] = { q, tag, sort };
            if (tag) {
                items = items.filter(m => {
                    const pt = m.pipeline_tag || '';
                    const tags = Array.isArray(m.tags) ? m.tags : [];
                    return (pt && pt.toLowerCase() === tag.toLowerCase()) || tags.some(x => String(x).toLowerCase() === tag.toLowerCase());
                });
            }
            if (sort === 'downloads') {
                items.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
            } else if (sort === 'stars') {
                items.sort((a, b) => (b.likes || 0) - (a.likes || 0));
            }
            const perPage = 8;
            const totalPages = Math.max(1, Math.ceil(items.length / perPage));
            if (page > totalPages) page = totalPages;
            const start = (page - 1) * perPage;
            const slice = items.slice(start, start + perPage);
            if (!slice.length) {
                return ctx.reply('Ничего не найдено. Измените запрос или фильтры.');
            }
            const rows = slice.map(m => {
                const repo = m.modelId || m.id || '';
                const title = (m.cardData && m.cardData.title) ? m.cardData.title : repo;
                const label = title && title.length > 28 ? `${title.slice(0,25)}...` : title;
                return [{ text: label || repo, callback_data: `hf_model_${encodeURIComponent(repo)}` }];
            });
            const nav = [];
            if (page > 1) {
                nav.push({ text: '⬅️ Назад', callback_data: `hf_page:${encodeURIComponent(q)}:${encodeURIComponent(tag || '')}:${encodeURIComponent(sort || '')}:${page - 1}` });
            }
            if (page < totalPages) {
                nav.push({ text: 'Вперёд ➡️', callback_data: `hf_page:${encodeURIComponent(q)}:${encodeURIComponent(tag || '')}:${encodeURIComponent(sort || '')}:${page + 1}` });
            }
            const keyboard = nav.length ? [...rows, nav] : rows;
            return ctx.reply(`Результаты: стр. ${page}/${totalPages}`, { reply_markup: { inline_keyboard: keyboard } });
        } catch {
            return ctx.reply('⚠️ Сервис недоступен. Попробуйте позже.');
        } finally {
            const uid = ctx.from ? ctx.from.id.toString() : 'anonymous';
            await DB.logHFSearchFile(uid, raw, { tag, sort, page });
        }
    }

    async handleHFPage(ctx, q, tag, sort, page) {
        const query = `${q} ${tag ? `tag:${tag}` : ''} ${sort ? `sort:${sort}` : ''} ${page ? `page:${page}` : ''}`.trim();
        return this.handleHFSearch(ctx, query);
    }

    async handleLangMenu(ctx) {
        return ctx.reply('Выберите язык:', {
            reply_markup: {
                inline_keyboard: [
                    [
                        { text: 'Русский', callback_data: 'set_lang_ru' },
                        { text: 'English', callback_data: 'set_lang_en' }
                    ]
                ]
            }
        });
    }

    async handlePayTonQr(ctx, paymentId) {
        const tx = await DB.getTransaction(paymentId);
        const wallet = process.env.TON_WALLET_ADDRESS;
        if (!tx || !wallet) {
            return ctx.reply('⚠️ Сессия не найдена. Используйте /buy_api.');
        }
        const memo = (tx.meta && tx.meta.memo) ? tx.meta.memo : '';
        const amount = tx.amount || 10;
        const tonLink = `ton://transfer/${wallet}?amount=${amount}&text=${encodeURIComponent(memo)}`;
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=256x256&data=${encodeURIComponent(tonLink)}`;
        try {
            await ctx.replyWithPhoto({ url: qrUrl }, { caption: 'TON QR для оплаты' });
        } catch {
            await ctx.reply('QR ссылка: ' + qrUrl);
        }
    }

    async handlePayUsdtQr(ctx, paymentId) {
        const tx = await DB.getTransaction(paymentId);
        const wallet = process.env.TON_WALLET_ADDRESS;
        const jettonMaster = process.env.USDT_JETTON_MASTER || '';
        if (!tx || !wallet || !jettonMaster) {
            return ctx.reply('⚠️ Сессия не найдена или USDT Jetton не настроен.');
        }
        const memo = (tx.meta && tx.meta.memo) ? tx.meta.memo : '';
        const amount = tx.amount || 10;
        const usdtLink = `ton://transfer/${wallet}?amount=${amount}&text=${encodeURIComponent(memo)}&jetton=${jettonMaster}`;
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=256x256&data=${encodeURIComponent(usdtLink)}`;
        try {
            await ctx.replyWithPhoto({ url: qrUrl }, { caption: 'USDT (Jetton) QR для оплаты' });
        } catch {
            await ctx.reply('QR ссылка: ' + qrUrl);
        }
    }

    async handleSetLanguage(ctx, lang) {
        const userId = ctx.from ? ctx.from.id.toString() : 'anonymous';
        if (!this.userLangMap) this.userLangMap = {};
        this.userLangMap[userId] = lang;
        const msg = lang === 'en' ? 'Language set to English.' : 'Язык установлен: русский.';
        return ctx.reply(msg);
    }

    async handleHFPreset(ctx, presetType, value) {
        const userId = ctx.from ? ctx.from.id.toString() : 'anonymous';
        const last = this.lastQueryMap ? this.lastQueryMap[userId] : null;
        if (!last || !last.q) {
            return ctx.reply('Сначала введите запрос: /hf <ключевые слова>');
        }
        const q = last.q;
        const tag = presetType === 'tag' ? value : (last.tag || '');
        const sort = presetType === 'sort' ? value : (last.sort || '');
        const query = `${q} ${tag ? `tag:${tag}` : ''} ${sort ? `sort:${sort}` : ''}`.trim();
        return this.handleHFSearch(ctx, query);
    }

    async handleRentSelect(ctx, type) {
        const wallet = process.env.TON_WALLET_ADDRESS;
        if (!wallet) {
            return ctx.reply('⚠️ System Error: Wallet not configured. Contact admin.');
        }
        const userId = ctx.from.id.toString();
        const memo = `rent_${type}_${userId}`;
        const rentId = `RENT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const amount = type === 'RTX_4090' ? 5 : (type === 'H100' ? 20 : 3);
        const tonLink = `ton://transfer/${wallet}?amount=${amount}&text=${encodeURIComponent(memo)}`;
        const port = process.env.PORT || '3010';
        const serverUrl = `ws://localhost:${port}`;
        const installCmd = `docker run --name hydra-agent --restart=always -e SERVER_URL=${serverUrl} hydra/agent:latest`;
        await DB.logTransaction({
            id: rentId,
            nodeId: userId,
            amount: amount,
            type: 'RENT_RESERVATION',
            status: 'PENDING',
            meta: { memo, gpu_type: type }
        });
        return ctx.replyWithHTML(`Ready to launch <b>${type}</b>.\nDeposit <b>${amount} TON</b> and press the button to pay.\nOr launch now to reserve capacity.`, {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '🔗 Pay via TON', url: tonLink }],
                    [{ text: '📋 Copy Start Command', copy_text: { text: installCmd } }],
                    [{ text: '🎬 Launch Now', callback_data: `rent_launch_${type.split('_')[1] || type}` }]
                ]
            }
        });
    }

    // [INTERNAL] Called by CryptoListener when payment is found
    async confirmPayment(paymentId, amount, currency) {
        const payment = await DB.getTransaction(paymentId);
        
        if (!payment) {
            KernelLogger.log('WARN', `[TG_BOT] Orphan Payment ${paymentId} received (${amount} ${currency}). No session found.`);
            return;
        }

        if (payment.status === 'COMPLETED') {
            KernelLogger.log('INFO', `[TG_BOT] Payment ${paymentId} already confirmed.`);
            return;
        }

        // Validate Amount (Allow small slippage or fee deduction)
        // Expected: 10 USDT/TON. Received: amount.
        const expected = payment.amount;
        if (amount < expected * 0.95) {
            KernelLogger.log('WARN', `[TG_BOT] Underpayment ${paymentId}: Expected ${expected}, got ${amount}`);
            this.notifyUser(payment.node_id, `⚠️ **Payment Error**: Received ${amount} ${currency}, expected ${expected}. Please contact support.`);
            return;
        }

        KernelLogger.log('SUCCESS', `[TG_BOT] Payment ${paymentId} CONFIRMED! Issuing Key...`);

        // Generate Key
        const tier = payment.meta ? payment.meta.tier : 'BASIC';
        const apiKey = await this.generateApiKey(payment.node_id, tier);
        
        // [PERSISTENCE] Mark Complete
        await DB.updateTransactionStatus(paymentId, 'COMPLETED', {
            apiKey,
            confirmed_at: new Date().toISOString()
        });

        // Notify User
        await this.notifyUser(payment.node_id, `
✅ **Payment Confirmed!**

Your API Key has been generated:
<code>${apiKey}</code>

🔹 **How to use:**
Include header: <code>Authorization: Bearer ${apiKey}</code>

<i>Thank you for supporting Hydra Network.</i>
        `);
    }

    setBot(botInstance) {
        this.bot = botInstance;
    }
    setServerContext(server) {
        this.server = server;
    }
    
    // Helper: Send Proactive Message
    async notifyUser(userId, message) {
        if (this.bot) {
            try {
                const html = message
                    .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
                    .replace(/`([^`]+)`/g, '<code>$1</code>');
                await this.bot.telegram.sendMessage(userId, html, { parse_mode: 'HTML' });
            } catch (e) {
                KernelLogger.log('ERROR', `[TG_BOT] Failed to notify user ${userId}: ${e.message}`);
            }
        } else {
            KernelLogger.log('WARN', `[TG_BOT] Cannot notify ${userId}: Bot instance not set.`);
        }
    }

    async generateApiKey(userId, tier) {
        const key = `hydra_${tier.toLowerCase()}_${crypto.randomBytes(8).toString('hex')}`;
        
        // Save to DB (Atomic)
        await DB.createApiKey(key, userId, tier);

        return key;
    }

    async handleRentLaunch(ctx, _type) {
        try {
            if (!this.server || typeof this.server.rentCompute !== 'function') {
                return ctx.reply('⚠️ Launch unavailable. Please contact admin.');
            }
            const spot = parseFloat(this.server.currentSpotPrice || '0.35');
            const spec = {
                dockerImage: 'hydra/workload:gpu',
                region: 'EU',
                paymentToken: 'TON',
                bidPrice: spot
            };
            const result = await this.server.rentCompute(spec);
            if (result && result.job_id && ctx && ctx.chat && ctx.chat.id) {
                this.setJobChat(result.job_id, ctx.chat.id);
            }
            return ctx.replyWithHTML(`✅ <b>Allocated</b>\nJob: <code>${result.job_id}</code>\nNodes: <code>${(result.assigned_nodes || []).join(',')}</code>\nStatus: ${result.status}\n\nПроверить статус: <code>/job_status ${result.job_id}</code>`);
        } catch (e) {
            const offline = /ENOTFOUND|EAI_AGAIN|VAST_/i.test(e.message || '');
            if (offline) {
                const amount = _type === 'H100' ? 20 : (_type === 'RTX_4090' ? 5 : 3);
                const wallet = process.env.TON_WALLET_ADDRESS || 'N/A';
                const memo = `rent_${_type}_${ctx.from?.id || 'user'}`;
                return ctx.replyWithHTML(`⚠️ <b>Capacity temporarily unavailable</b>\nExternal provider offline.\n\nYou can <b>reserve</b> capacity:\nAmount: <code>${amount} TON</code>\nAddress: <code>${wallet}</code>\nMemo: <code>${memo}</code>\n\nLaunch will proceed automatically once capacity restores.`);
            }
            return ctx.reply(`❌ Allocation failed: ${e.message}`);
        }
    }
    
    async handleJobStatus(ctx, jobId) {
        const id = (jobId || '').trim();
        if (!id) {
            return ctx.reply('❌ Укажите ID: /job_status JOB-...');
        }
        try {
            const port = process.env.PORT || '3010';
            const url = `http://localhost:${port}/v1/api/job_status?id=${encodeURIComponent(id)}`;
            const res = await fetch(url);
            const data = await res.json();
            if (!data.found) {
                return ctx.replyWithHTML(`ℹ️ Задание не найдено\nID: <code>${id}</code>`);
            }
            const job = data.job;
            return ctx.replyWithHTML(`📊 <b>Job Status</b>\nID: <code>${job.id}</code>\nType: <code>${job.type}</code>\nNodes: <code>${(job.nodes || []).join(',')}</code>\nStart: <code>${new Date(job.start_time).toLocaleString()}</code>`);
        } catch (e) {
            return ctx.reply(`⚠️ Status error: ${e.message}`);
        }
    }
    
    async handleVerifyLast(ctx) {
        const userId = ctx.from && ctx.from.id ? ctx.from.id.toString() : 'anonymous';
        const last = await DB.getLastPendingTransactionForUser(userId);
        if (!last) {
            return ctx.reply('❌ Нет активной платежной сессии. Используйте /buy_api для создания новой.');
        }
        return this.handleVerify(ctx, last.tx_id);
    }
    
    async confirmPayment(paymentId, amount, currency) {
        const payment = await DB.getTransaction(paymentId);
        
        if (!payment) {
            KernelLogger.log('WARN', `[TG_BOT] Orphan Payment ${paymentId} received (${amount} ${currency}). No session found.`);
            return;
        }
        if (payment.status === 'COMPLETED') {
            KernelLogger.log('INFO', `[TG_BOT] Payment ${paymentId} already confirmed.`);
            return;
        }
        const expected = payment.amount;
        if (amount < expected * 0.95) {
            KernelLogger.log('WARN', `[TG_BOT] Underpayment ${paymentId}: Expected ${expected}, got ${amount}`);
            this.notifyUser(payment.node_id, `⚠️ **Payment Error**: Received ${amount} ${currency}, expected ${expected}. Please contact support.`);
            return;
        }
        const isRent = payment.type === 'RENT_RESERVATION' || (payment.meta && typeof payment.meta.memo === 'string' && payment.meta.memo.startsWith('rent_'));
        if (isRent) {
            const gpuType = payment.meta && payment.meta.gpu_type ? payment.meta.gpu_type : 'RTX_3090';
            const spot = parseFloat(this.server?.currentSpotPrice || '0.35');
            const spec = {
                dockerImage: 'hydra/workload:gpu',
                region: 'EU',
                paymentToken: 'TON',
                bidPrice: spot
            };
            let allocation;
            try {
                allocation = await this.server.rentCompute(spec);
            } catch (e) {
                KernelLogger.log('ERROR', `[TG_BOT] Rent allocation failed: ${e.message}`);
            }
            await DB.updateTransactionStatus(paymentId, 'COMPLETED', {
                confirmed_at: new Date().toISOString(),
                job_id: allocation ? allocation.job_id : undefined,
                gpu_type: gpuType
            });
            await this.notifyUser(payment.node_id, allocation ? `
✅ **Payment Confirmed & Job Launched!**

GPU: <b>${gpuType}</b>
Job: <code>${allocation.job_id}</code>
Nodes: <code>${(allocation.assigned_nodes || []).join(',')}</code>

Use bot to monitor status: /job_status ${allocation.job_id}
            ` : `
✅ **Payment Confirmed!**

We could not launch immediately due to capacity. Your payment is recorded and capacity will be reserved. Please try "Launch Now" again shortly.
            `);
            return;
        }
        const tier = payment.meta ? payment.meta.tier : 'BASIC';
        const apiKey = await this.generateApiKey(payment.node_id, tier);
        await DB.updateTransactionStatus(paymentId, 'COMPLETED', {
            apiKey,
            confirmed_at: new Date().toISOString()
        });
        await this.notifyUser(payment.node_id, `
✅ **Payment Confirmed!**

Your API Key has been generated:
<code>${apiKey}</code>

🔹 **How to use:**
Include header: <code>Authorization: Bearer ${apiKey}</code>

<i>Thank you for supporting Hydra Network.</i>
        `);
    }

    setJobChat(jobId, chatId) {
        this.jobChatMap[jobId] = chatId;
    }

    async notifyJobCompleted(jobId) {
        const chatId = this.jobChatMap[jobId];
        if (!chatId || !this.bot) return;
        try {
            await this.bot.telegram.sendMessage(chatId, `✅ Job Completed\nID: ${jobId}`);
        } catch {}
    }
}

export default TelegramBotController;
