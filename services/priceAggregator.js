import PriceAggregator from '../server/price_aggregator.js';
function createPriceAggregator() { return new PriceAggregator(); }
export default { createPriceAggregator, PriceAggregator };
