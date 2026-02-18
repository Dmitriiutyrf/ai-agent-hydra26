const { execSync } = require('child_process');
require('dotenv').config();
const IMAGE_NAME = process.env.RUNPOD_AGENT_IMAGE || 'hydra-agent:latest';
try {
  console.log('🚀 Сборка Docker-образа агента...');
  execSync(`docker build -t ${IMAGE_NAME} -f agent/Dockerfile .`, { stdio: 'inherit' });
  console.log('📦 Пушим образ в реестр...');
  execSync(`docker push ${IMAGE_NAME}`, { stdio: 'inherit' });
  console.log('✅ Готово! Теперь все новые поды RunPod/Vast будут использовать свежий код.');
} catch (error) {
  console.error('❌ Ошибка деплоя:', error.message);
  process.exit(1);
}
