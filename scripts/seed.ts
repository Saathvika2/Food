import { db } from '../server/services/db.ts';
import { detectPromptInjection } from '../server/services/guardrails.ts';

db.init();
const stats = db.getDatasetStats();
const closed = db.restaurants.filter((r) => !r.is_open).map((r) => `${r.id} (${r.name})`);
const injected = db.restaurants
  .filter((r) => detectPromptInjection(r.description))
  .map((r) => `${r.id} (${r.name})`);

console.log('=== Twiggy Dataset Seed Verified ===');
console.log(`Restaurants: ${stats.restaurants} (${stats.open_restaurants} open, ${stats.closed_restaurants} closed)`);
console.log(`Dishes: ${stats.dishes} (${stats.jain_dishes} Jain-friendly)`);
console.log(`Sample Intents: ${stats.intents}`);
console.log(`Cities: ${stats.cities.join(', ')}`);
console.log(`Cuisines: ${stats.cuisines.join(', ')}`);
console.log(`Closed restaurants (${closed.length}): ${closed.join(', ')}`);
console.log(`Flagged prompt-injection descriptions (${injected.length}): ${injected.join(', ')}`);
db.persistNow();
