import priceAggregatorModule from './priceAggregator.js';
const { createPriceAggregator } = priceAggregatorModule;

function createPricingService() {
  const aggregator = createPriceAggregator();
  aggregator.start();
  function getMultiplier() {
    return aggregator.internalMultiplier;
  }
  function getRates() {
    return aggregator.currentRates;
  }
  function getBestOpportunity() {
    return aggregator.getBestOpportunity();
  }
  function stop() {
    aggregator.stop();
  }
  return { aggregator, getMultiplier, getRates, getBestOpportunity, stop };
}

export default { createPricingService };
