# FAQ

## Как запустить узел?
- Заполните .env (SERVER_URL, NODE_SECRET, TON_WALLET_ADDRESS)
- npm run start
- Следуйте команде верификации (0.01 TON с memo)

## Как получить цены?
- GET /v1/api/pricing

## Как проверить статус сети?
- GET /v1/api/stats
- GET /metrics
- /status в Telegram (при TG_BOT_TOKEN)

## Почему 402 Payment Required?
- Недостаточно средств на балансе клиента
- Пополните счёт или снизьте модель/приоритет

## Как начисляются выплаты?
- Баллы → TON по PointValueUSD
- Атомарные заявки, регулярная обработка
