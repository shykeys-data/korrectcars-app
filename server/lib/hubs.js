// Brand and model hub pages (/cars/toyota, /cars/toyota/camry) and their city pages (/cars/toyota/lagos,
// /cars/toyota/camry/abuja-fct), Dec 2026. The client (Cars.jsx) shows the same figures from the same rules.
//
// Rules, so Google never sees an empty or copied page:
// - a city link is shown only when the hub's cars for sale are in 2 or more states, and only for states with a car;
// - a city page with no car for sale redirects to its hub;
// - a city page that holds every car of its hub names the hub as its canonical (same list) and stays out of the sitemap.
const { STATES } = require('./ng-lgas');

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stateBySlug = (s) => STATES.find((x) => slugify(x) === s) || null;
// "Abuja (FCT)" reads as "Abuja" in headings and links
const placeName = (state) => String(state || '').replace(/\s*\(FCT\)\s*$/i, '');

const avail = (cars) => cars.filter((c) => c.status === 'available');
const priceOf = (c) => Number(c.price) || 0;

// Cities (states) with cars for sale, most cars first
function cities(cars) {
  const n = {};
  for (const c of avail(cars)) if (c.state) n[c.state] = (n[c.state] || 0) + 1;
  return Object.entries(n).map(([state, count]) => ({ state, count, slug: slugify(state), name: placeName(state) })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// Count, price range and the lowest Pay Small Small monthly figure. The monthly estimate uses the cheapest car at or
// above the calculator minimum (₦7m by default), with the minimum deposit over 24 months, as the car cards do.
/** @param {any[]} cars @param {{ minPrice?: number, plan?: (price: number) => { monthly: number, months: number } }} [opts] */
function summary(cars, { minPrice = 0, plan = undefined } = {}) {
  const a = avail(cars);
  const prices = a.map(priceOf).filter((x) => x > 0);
  const lo = prices.length ? Math.min(...prices) : 0;
  const hi = prices.length ? Math.max(...prices) : 0;
  const eligible = prices.filter((x) => x >= minPrice);
  const from = eligible.length && plan ? plan(Math.min(...eligible)) : null;
  return { count: a.length, lo, hi, monthly: from ? from.monthly : 0, monthlyCarPrice: from ? Math.min(...eligible) : 0, months: from ? from.months : 0, cities: cities(cars) };
}

// City links appear only when the stock is spread over 2+ states
const showCities = (s) => s.cities.length >= 2;

// A brand, model or city page goes to Google (and into the sitemap) only with MIN_INDEX or more cars for sale,
// and carries ads only with MIN_ADS or more. Fewer is thin or doorway content for AdSense (audit, Jan 2027).
const MIN_INDEX = 3;
const MIN_ADS = 3;

module.exports = { slugify, stateBySlug, placeName, cities, summary, showCities, MIN_INDEX, MIN_ADS };
