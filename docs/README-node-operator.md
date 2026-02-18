# Гайд для оператора узла

## Что нужно
- Windows/Linux с GPU (при наличии) или CPU
- Node.js 18+
- Переменные окружения из .env (см. .env.example)

## Шаги запуска
- Скопировать .env.example в .env и заполнить значения
- Указать SERVER_URL (например, ws://localhost:3010)
- Установить NODE_SECRET (общий секрет для HMAC)
- Запустить агент: npm run start
- Пройти верификацию: отправить 0.01 TON на указанный TON_WALLET_ADDRESS с memo из команды

## Проверка статуса
- Панель: GET /v1/api/stats
- Метрики: GET /metrics
- Telegram-бот (опционально): TG_BOT_TOKEN, команда /status

## Выплаты
- Баллы начисляются по отчётам агента
- Конвертация в TON по PointValueUSD
- Автозаявки и батчевые выплаты

## Безопасность
- NODE_SECRET и ADMIN_SECRET только из ENV
- Все WS-пакеты подписаны HMAC
- Анти-replay: timestamp и sequence
