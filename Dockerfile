# Node.js Server Dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY . .
EXPOSE 3010
ENV NODE_ENV=production
CMD ["npm", "run", "server"]
