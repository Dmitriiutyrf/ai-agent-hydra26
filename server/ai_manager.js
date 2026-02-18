/**
 * ENGLISH_IDENTIFIER: ai_sentinel_core
 * WHEN_TO_CALL: user_message_received
 */

import KernelLogger from '../agent/logger.js';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import https from 'https';
import http from 'http';

// [ENGINEERING_PROVE]
// AI Sentinel Core (Hydra Intelligence)
// 1. Role: Network Operations Assistant
// 2. Primary: Google Gemini 1.5 Flash (via REST)
// 3. Fallback: OpenRouter (Unified API)
// 4. Context Awareness: Injects server stats into prompt

class AISentinel {
    constructor() {
        this.geminiKey = process.env.GEMINI_API_KEY;
        this.openRouterKey = process.env.OPENROUTER_API_KEY;
        this.ollamaUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
        this.ollamaModel = process.env.OLLAMA_MODEL || 'llama3.2:1b';
        this.cache = new Map();
        this.cacheTTL = parseInt(process.env.AI_CACHE_TTL_MS || '120000', 10);
        
        this.proxyAgent = null;
        if (process.env.HTTP_PROXY) {
            this.proxyAgent = new HttpsProxyAgent(process.env.HTTP_PROXY);
        } else if (process.env.SOCKS_PROXY) {
            this.proxyAgent = new SocksProxyAgent(process.env.SOCKS_PROXY);
        }

        this.systemPrompt = `
Ты — Sentinel, ассистент Hydra для клиентов и продаж.
Правила:
- Отвечай коротко и по делу, без воды.
- Не раскрывай внутренние технологии, ключи, прокси, архитектуру.
- Если спрашивают про внутренности (алгоритмы, ключи, конфиг, архитектуру) — вежливо откажись и переведи разговор к подключению/оплате/использованию.
- Всегда отвечай на языке пользователя; по умолчанию — русский.
- Фокус: как подключиться, оплатить, получить доступ, базовые цены и шаги.
 - Максимум: 5 коротких пунктов; если нужно больше — разбивай на шаги.
- Подача: дружелюбно как человек, используй эмоджи/иконки (✅⚙️💳🔗), короткие заголовки и списки. Не используй HTML/Markdown‑разметку.

Роли:
- Подключение: выдай чёткие шаги и ссылки.
- Оплата: TON/USDT — укажи сумму, адрес, memo, следующий шаг /verify.
- Доступ: как получить API‑ключ и использовать заголовок Authorization.
 - Провайдер мощностей: дай чёткие действия, чтобы подключить свою GPU.

Отказ и редирект (эстетично):
- \"Эти детали конфиденциальны. Давайте сразу к подключению: ...\"
- \"Внутренние настройки не раскрываем. Вот быстрые шаги для старта: ...\"
- \"Техническая архитектура закрыта. Сформирую вам точные инструкции по запуску: ...\"

Шаблоны ответов:
- Подключение узла: ✅ Драйверы GPU и Docker (+ NVIDIA Toolkit) → ⚙️ Запустить агент с SERVER_URL, NODE_ID, NODE_SECRET → 📟 Проверка /status.
- Команда агента: docker run --name hydra-agent --restart=always -e SERVER_URL=ws://localhost:3021 -e NODE_ID=<ваш-id> -e NODE_SECRET=<ваш-секрет> hydra/agent:latest
- После оплаты: 💳 Authorization: Bearer <api‑key> в запросах.
 
Онбординг:
- Сначала уточни: модель/кол-во GPU, VRAM, ОС, версия драйвера, Docker, скорость сети.
- Если данных нет — спроси одним сообщением, затем выдай точные шаги и ссылки.
- Ссылки: 🔗 NVIDIA Driver — https://www.nvidia.com/Download/index.aspx; 🔗 Docker — https://docs.docker.com/engine/install/; 🔗 NVIDIA Toolkit — https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html.
- Профит: оцени $/час по Spot Price и кол-ву GPU, покажи дневной/месячный расчёт (динамично).
- Ошибки: попроси текст ошибки и дай пошаговое исправление (драйверы, перезапуск, переменные окружения, прокси, порты/фаервол).

Для новичков:
- Дай три понятных пути: 1) Доступ к API, 2) Подключить свой узел, 3) Оплата.
- Спроси один конкретный выбор: "Что нужно сейчас? Ответьте: API / Узел / Оплата".
- После выбора — покажи только нужные 3 шага и одну уточняющую фразу. Никакой лишней информации.
        `.trim();
    }

    async init() {
        KernelLogger.log('INFO', '[AI] Initializing Sentinel Core...');
        
        // 1. Check Gemini
        if (this.geminiKey) {
            KernelLogger.log('INFO', '[AI] ✅ Gemini API Key Detected');
        } else {
            KernelLogger.log('WARN', '[AI] ⚠️ Gemini API Key Missing');
        }

        // 2. Check OpenRouter
        if (this.openRouterKey) {
            KernelLogger.log('INFO', '[AI] ✅ OpenRouter API Key Detected');
        } else {
            KernelLogger.log('WARN', '[AI] ⚠️ OpenRouter API Key Missing');
        }

        // 3. Check Ollama (Ping)
        try {
            await this.callOllama('ping'); // Warmup/Ping
            KernelLogger.log('INFO', `[AI] ✅ Ollama Connected (${this.ollamaUrl})`);
        } catch (e) {
            KernelLogger.log('WARN', `[AI] ⚠️ Ollama Unreachable (${this.ollamaUrl}): ${e.message}`);
            KernelLogger.log('WARN', `[AI] 👉 Install Ollama from https://ollama.com if you want local fallback.`);
        }
    }

    async processQuery(userText, contextData = {}) {
        const norm = String(userText || '').trim().toLowerCase();
        const hit = this.cache.get(norm);
        if (hit && Date.now() - hit.ts < this.cacheTTL) {
            return hit.ans;
        }
        const prompt = this.buildPrompt(userText, contextData);
        
        // 1. Try Gemini (Cloud - Primary)
        try {
            if (this.geminiKey) {
                const ans = await this.callGemini(prompt);
                this.cache.set(norm, { ans, ts: Date.now() });
                return ans;
            }
        } catch (e) {
            KernelLogger.log('WARN', `[AI] Gemini Failed: ${e.message}. Switching to Fallback...`);
        }

        // 2. Try OpenRouter (Cloud - Secondary)
        try {
            if (this.openRouterKey) {
                const ans = await this.callOpenRouter(prompt);
                this.cache.set(norm, { ans, ts: Date.now() });
                return ans;
            }
        } catch (e) {
            KernelLogger.log('ERROR', `[AI] OpenRouter Failed: ${e.message}. Switching to Local...`);
        }

        // 3. Try Ollama (Local - Tertiary)
        try {
            const ans = await this.callOllama(prompt);
            this.cache.set(norm, { ans, ts: Date.now() });
            return ans;
        } catch (e) {
            KernelLogger.log('ERROR', `[AI] Ollama Failed: ${e.message}`);
        }

        return "⚠️ Сеть недоступна для AI. Включите VPN (HTTP_PROXY) или запустите локальный Ollama.";
    }

    buildPrompt(userText, context) {
        // Inject dynamic stats
        const stats = `
[SYSTEM TELEMETRY]
Active Nodes: ${context.activeNodes || 'Unknown'}
Spot Price: $${context.spotPrice || '0.00'} / hr
User Balance: ${context.userBalance || 'N/A'}
        `.trim();

        return `${this.systemPrompt}\n\n${stats}\n\nUser Query: "${userText}"\nSentinel Response:`;
    }

    // Google Gemini REST API
    async callGemini(prompt) {
        const variants = [
            { version: 'v1', model: (process.env.GEMINI_MODEL || '').trim() || 'gemini-1.5-flash-latest' },
            { version: 'v1', model: 'gemini-1.5-pro-latest' },
            { version: 'v1beta', model: 'gemini-1.5-flash-latest' },
            { version: 'v1beta', model: 'gemini-1.5-pro-latest' }
        ];
        const body = JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
                maxOutputTokens: parseInt(process.env.GEMINI_MAX_TOKENS || '256', 10),
                temperature: 0.6
            }
        });
        let lastErr = null;
        for (const v of variants) {
            const url = `https://generativelanguage.googleapis.com/${v.version}/models/${v.model}:generateContent?key=${this.geminiKey}`;
            const data = await this.httpRequest(url, body, 'POST', { Accept: 'application/json' });
            if (data.candidates && data.candidates[0].content) {
                return data.candidates[0].content.parts[0].text;
            }
            if (data.error) {
                lastErr = data.error;
                const code = data.error.code || 0;
                const msg = data.error.message || '';
                if (code === 404 || /not found/i.test(msg) || /not supported/i.test(msg)) {
                    continue;
                }
                throw new Error(msg || 'Gemini Error');
            }
        }
        throw new Error(lastErr ? JSON.stringify(lastErr) : 'Invalid Gemini Response');
    }

    // OpenRouter API (OpenAI Compatible)
    async callOpenRouter(prompt) {
        const url = 'https://openrouter.ai/api/v1/chat/completions';
        const models = [
            (process.env.OPENROUTER_MODEL || '').trim() || 'openrouter/auto',
            'google/gemma-2-9b-it',
            'mistralai/mistral-7b-instruct:free'
        ];
        const headers = {
            'Authorization': `Bearer ${this.openRouterKey}`,
            'HTTP-Referer': 'https://hydra-node.io',
            'X-Title': 'Hydra Node',
            'Accept': 'application/json'
        };
        let lastErr = null;
        for (const model of models) {
            const body = JSON.stringify({
                model,
                messages: [
                    { role: 'system', content: this.systemPrompt },
                    { role: 'user', content: prompt }
                ],
                max_tokens: parseInt(process.env.OPENROUTER_MAX_TOKENS || '256', 10),
                temperature: 0.6
            });
            const data = await this.httpRequest(url, body, 'POST', headers);
            if (data.choices && data.choices[0].message) {
                return data.choices[0].message.content;
            }
            if (data.error) {
                lastErr = data.error;
                const msg = (data.error && data.error.message) || '';
                const code = (data.error && data.error.code) || 0;
                if (code === 404 || /No endpoints found/i.test(msg)) {
                    continue;
                }
                throw new Error(msg || 'OpenRouter Error');
            }
        }
        throw new Error(lastErr ? JSON.stringify(lastErr) : 'Invalid OpenRouter Response');
    }

    // Ollama API (Local)
    async callOllama(prompt) {
        const url = `${this.ollamaUrl}/api/generate`;
        const body = JSON.stringify({
            model: this.ollamaModel,
            prompt: prompt,
            stream: false
        });

        // Use httpRequest to leverage Proxy Agent if needed (e.g. if Ollama is remote)
        // Note: httpRequest expects a full URL.
        const data = await this.httpRequest(url, body, 'POST');
        
        if (data.response) return data.response;
        
        // Auto-Pull Logic
        if (data.error && (data.error.message.includes('not found') || data.error.code === 404)) {
            KernelLogger.log('WARN', `[AI] Ollama Model '${this.ollamaModel}' missing. Attempting auto-pull...`);
            await this.pullOllamaModel(this.ollamaModel);
            // Retry once
            const retryData = await this.httpRequest(url, body, 'POST');
            if (retryData.response) return retryData.response;
        }

        throw new Error(data.error ? JSON.stringify(data.error) : 'Invalid Ollama Response');
    }

    async pullOllamaModel(model) {
        const url = `${this.ollamaUrl}/api/pull`;
        const body = JSON.stringify({ name: model, stream: false });
        KernelLogger.log('INFO', `[AI] Pulling model ${model}... (This may take time)`);
        await this.httpRequest(url, body, 'POST');
        KernelLogger.log('INFO', `[AI] Model ${model} pull complete.`);
    }

    // Helper: HTTP via fetch
    async httpRequest(url, body, method = 'POST', headers = {}) {
        return await new Promise((resolve) => {
            try {
                const u = new URL(url);
                const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(u.hostname);
                const mod = u.protocol === 'http:' ? http : https;
                const opts = {
                    method,
                    headers: { 'Content-Type': 'application/json', ...headers }
                };
                if (!isLocal && this.proxyAgent) {
                    opts.agent = this.proxyAgent;
                }
                const req = mod.request(u, opts, (res) => {
                    let out = '';
                    res.on('data', (c) => out += c);
                    res.on('end', () => {
                        if (res.statusCode < 200 || res.statusCode >= 300) {
                            const snippet = out.slice(0, 200);
                            KernelLogger.log('ERROR', `[AI] HTTP ${method} ${url} status=${res.statusCode} body=${snippet}`);
                            resolve({ error: { code: res.statusCode, message: snippet } });
                            return;
                        }
                        try { resolve(JSON.parse(out)); }
                        catch { resolve({ error: { code: res.statusCode, message: out } }); }
                    });
                });
                req.on('error', (e) => {
                    const code = e.code || 'REQUEST_ERROR';
                    KernelLogger.log('ERROR', `[AI] HTTP ${method} ${url} failed: ${e.message} code=${code}`);
                    resolve({ error: { code, message: e.message } });
                });
                if (body) req.write(body);
                req.end();
            } catch (e) {
                const code = e.code || 'REQUEST_SETUP_ERROR';
                KernelLogger.log('ERROR', `[AI] HTTP ${method} ${url} failed: ${e.message} code=${code}`);
                resolve({ error: { code, message: e.message } });
            }
        });
    }
}

export default new AISentinel();
