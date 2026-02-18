# Гайд для клиента API

## Эндпоинты
- GET /v1/api/pricing — текущие цены и стоимость балла
- GET /v1/api/onboarding — сервер, кошелёк, шаги онбординга
- POST /v1/chat/completions — выполнение запроса модели

## Пример запроса (Node.js)
```js
const res = await fetch('http://localhost:3010/v1/chat/completions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Basic ' + Buffer.from('admin:' + process.env.ADMIN_SECRET).toString('base64'),
    'x-client-id': 'client_123'
  },
  body: JSON.stringify({ model: 'llama-3-8b', messages: [{ role: 'user', content: 'Привет' }] })
});
console.log(await res.json());
```

## Оплата
- Стоимость списывается с клиента по SPOT_PRICES[model]
- При недостатке средств — 402 Payment Required

## SLA и приоритет
- Бизнес-планы дают приоритет очереди и QoS
- Доступна эскалация и резерв мощностей
