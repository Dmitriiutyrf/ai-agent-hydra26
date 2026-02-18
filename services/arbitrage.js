import ArbitrageBot from '../server/arbitrage_bot.js';

function startArbitrage(controller, pricingService) {
  const bot = new ArbitrageBot(controller, pricingService ? pricingService.aggregator : undefined);
  bot.start();
  return bot;
}

function getSpotMultiplier(bot, pricingService) {
  if (pricingService) return pricingService.getMultiplier();
  return (bot && bot.priceAggregator) ? bot.priceAggregator.internalMultiplier : 1.0;
}

export default { startArbitrage, getSpotMultiplier };
