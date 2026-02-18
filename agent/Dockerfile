# Используем легкий образ Node.js
FROM node:20-slim

# Устанавливаем рабочую директорию
WORKDIR /app

# Копируем конфиги и зависимости
COPY package*.json ./
RUN npm install --production

# Копируем код агента и необходимые сервисы
COPY agent/ ./agent/
COPY services/signing.js ./services/
COPY services/utils.js ./services/

# Переменные окружения по умолчанию
ENV NODE_ENV=production

# Команда запуска (параметры прилетят из RunPod API, который мы уже настроили)
CMD ["node", "agent/main.js"]
