// Car categories, shared by the website (homepage rows, category pages) and the server
// (search-engine HTML, sitemap, llms.txt). Plain CommonJS with no Node-only code, so the
// React build can import this same file. To add a category, add one entry below.
//
//   slug   web address: /cars/<slug>
//   name   short label for rows, links and chips
//   h1     page heading (also used for the page title)
//   faq    the price question answered on the page (people ask search engines and AI assistants this)
//   intro  one-sentence description shown under the heading and used by search engines
//   test   which cars belong (gets one car object from /api/cars)
//   sort   default order on the category page: 'recommended' (shuffled per visitor), 'newest' or 'price-desc'
//   page   false = homepage row only, no /cars/<slug> page
//   home   false = page only, no homepage row (budget pages show as "Shop by budget" links instead)
//   budget true = a price band, listed under "Shop by budget"
const M = 1000000;
const text = (c, k) => String((c && c[k]) || '');
const isElectric = (c) => /\b(electric|hybrid|plug-in|phev|ev)\b/i.test(`${text(c, 'fuel')} ${text(c, 'engine')}`);
const DAY = 24 * 3600 * 1000;
const ageDays = (c) => { const t = Date.parse(text(c, 'created_at')); return Number.isFinite(t) ? (Date.now() - t) / DAY : Infinity; };

const CATEGORIES = [
  { slug: 'new-arrivals', faq: 'What new cars just arrived at Korrect Cars?', name: 'New arrivals', h1: 'New arrivals', intro: 'The newest cars on Korrect Cars, just listed by us and by sellers across Nigeria.', test: () => true, sort: 'newest' },
  { slug: 'featured', faq: 'Which cars does Korrect Cars recommend?', name: 'Featured cars', h1: 'Featured cars', intro: 'Cars our team recommends this week.', test: (c) => Number(c.featured) === 1, sort: 'recommended', page: false },
  { slug: 'under-15-million', faq: 'What cars can I buy for under ₦15 million in Nigeria?', name: 'Under ₦15m', h1: 'Cars under ₦15 million in Nigeria', intro: 'Tokunbo and foreign-used cars for ₦15 million or less across Nigeria, with Pay Small Small through our credit partners.', test: (c) => Number(c.price) > 0 && Number(c.price) <= 15 * M, sort: 'recommended', home: false, budget: true },
  { slug: 'under-20-million', faq: 'What cars can I buy for under ₦20 million in Nigeria?', name: 'Under ₦20m', h1: 'Cars under ₦20 million in Nigeria', intro: 'Tokunbo and foreign-used cars for ₦20 million or less across Nigeria, with Pay Small Small through our credit partners.', test: (c) => Number(c.price) > 0 && Number(c.price) <= 20 * M, sort: 'recommended', budget: true },
  { slug: 'under-25-million', faq: 'What cars can I buy for under ₦25 million in Nigeria?', name: 'Under ₦25m', h1: 'Cars under ₦25 million in Nigeria', intro: 'Tokunbo and foreign-used cars for ₦25 million or less across Nigeria, with Pay Small Small through our credit partners.', test: (c) => Number(c.price) > 0 && Number(c.price) <= 25 * M, sort: 'recommended', home: false, budget: true },
  { slug: 'under-30-million', faq: 'What cars can I buy for under ₦30 million in Nigeria?', name: 'Under ₦30m', h1: 'Cars under ₦30 million in Nigeria', intro: 'Tokunbo and foreign-used cars for ₦30 million or less across Nigeria, with Pay Small Small through our credit partners.', test: (c) => Number(c.price) > 0 && Number(c.price) <= 30 * M, sort: 'recommended', home: false, budget: true },
  { slug: 'suv', faq: 'How much is an SUV in Nigeria?', name: 'SUVs', h1: 'SUVs for sale in Nigeria', intro: 'Tokunbo and foreign-used SUVs and crossovers for Nigerian roads, each listing showing who sells it.', test: (c) => /suv|crossover/i.test(text(c, 'body')), sort: 'recommended' },
  { slug: 'sedan', faq: 'How much is a sedan in Nigeria?', name: 'Sedans', h1: 'Sedans for sale in Nigeria', intro: 'Tokunbo and foreign-used saloon cars across Nigeria, from everyday Camrys to sporty Lexus models.', test: (c) => /sedan|saloon/i.test(text(c, 'body')), sort: 'recommended' },
  { slug: 'luxury', faq: 'How much are luxury cars in Nigeria?', name: 'Premium (₦30m and above)', h1: 'Luxury and premium cars in Nigeria', intro: 'Premium and luxury cars from ₦30 million and above, from Korrect Cars and checked sellers across Nigeria.', test: (c) => Number(c.price) >= 30 * M, sort: 'price-desc' },
  { slug: 'electric-hybrid', faq: 'How much is an electric or hybrid car in Nigeria?', name: 'Electric & hybrid', h1: 'Electric and hybrid cars for sale in Nigeria', intro: 'Electric and hybrid cars that save fuel, for sale across Nigeria.', test: isElectric, sort: 'recommended' }
];
const MIN_HOME = 3; // a homepage row shows only when this many cars are available in it
const MIN_INDEX = 10; // a category or budget page is offered to Google (and listed in the sitemap) only with this many cars in stock; thinner pages still open
// for buyers but are noindex, so a small stock doesn't produce many near-identical lists (raised from 3, Dec 2026). They return to search by themselves once they fill up.

const bySlug = (slug) => CATEGORIES.find((c) => c.slug === slug && c.page !== false) || null;
const pages = () => CATEGORIES.filter((c) => c.page !== false);
const budgets = () => CATEGORIES.filter((c) => c.budget && c.page !== false);
const isNew = (c) => ageDays(c) <= 21;

module.exports = { CATEGORIES, MIN_HOME, MIN_INDEX, bySlug, pages, budgets, isNew, ageDays };
