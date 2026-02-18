import dotenv from 'dotenv';
dotenv.config();
const ENV = {
  TON_MNEMONIC: process.env.TON_MNEMONIC,
  TON_ENDPOINT: process.env.TON_ENDPOINT,
  TON_API_KEY: process.env.TON_API_KEY,
  TON_WALLET_ADDRESS: process.env.TON_WALLET_ADDRESS,
  TG_BOT_TOKEN: process.env.TG_BOT_TOKEN,
  SHARED_SECRET: process.env.NODE_SECRET || process.env.SHARED_SECRET || 'change-me',
  ADMIN_SECRET: process.env.ADMIN_SECRET || 'admin-secret',
  PORT: parseInt(process.env.PORT || process.env.SERVER_PORT || '3010', 10),
  VAST_API_KEY: process.env.VAST_API_KEY,
  VAST_API_URL: process.env.VAST_API_URL || 'https://api.vast.ai/api/v0'
  ,
  VAST_MARKUP_PCT: parseFloat(process.env.VAST_MARKUP_PCT || '0.25'),
  VAST_FIXED_FEE_USD: parseFloat(process.env.VAST_FIXED_FEE_USD || '0'),
  VAST_MAX_PRICE_USD: process.env.VAST_MAX_PRICE_USD ? parseFloat(process.env.VAST_MAX_PRICE_USD) : undefined,
  RUNPOD_API_KEY: process.env.RUNPOD_API_KEY,
  RUNPOD_AGENT_IMAGE: process.env.RUNPOD_AGENT_IMAGE || 'hydra/agent:latest',
  HYDRA_REPORT_URL: process.env.HYDRA_REPORT_URL || `ws://localhost:${parseInt(process.env.PORT || process.env.SERVER_PORT || '3010', 10)}`
  ,
  RUNPOD_FREE_THRESHOLD_USD: parseFloat(process.env.RUNPOD_FREE_THRESHOLD_USD || '0.5')
};
export default { ENV };
