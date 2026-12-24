// Price guides: "2015 Toyota Camry price in Nigeria" (/car-prices/2015-toyota-camry), Dec 2026.
// Staff-checked price ranges (tokunbo and Nigerian used) with sources and the date checked, the model's verified
// specs (lib/model-facts.js), a Pay Small Small estimate and the matching cars for sale on Korrect Cars.
// Nothing on these pages is guessed: a range without a source is refused by the validator.
const { generation } = require('./model-facts');
const content = require('./price-guide-content');

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const slugFor = (g) => `${Number(g.year)}-${slugify(g.make)}-${slugify(g.model)}`;
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (d) => { const m = /^(\d{4})-(\d{2})/.exec(String(d || '')); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };

function fromRow(r) {
  let sources = Array.isArray(r.sources) ? r.sources : []; // the db layer may already have read the JSON
  if (typeof r.sources === 'string') { try { sources = JSON.parse(r.sources || '[]'); } catch { sources = []; } }
  const range = (lo, hi) => (lo && hi ? [Number(lo), Number(hi)] : null);
  return {
    id: r.id, slug: r.slug, make: r.make, model: r.model, year: Number(r.year), title: `${r.year} ${r.make} ${r.model}`,
    tokunbo: range(r.tokunbo_low, r.tokunbo_high), used: range(r.used_low, r.used_high),
    notes: r.notes || '', sources: Array.isArray(sources) ? sources : [], checked: r.checked_on, month: monthOf(r.checked_on), status: r.status,
    updated_at: r.updated_at
  };
}

// The one-sentence answer used as the page lead, the FAQ answer and the search description
function answer(g) {
  const parts = [];
  if (g.tokunbo) parts.push(`${naira(g.tokunbo[0])} to ${naira(g.tokunbo[1])} tokunbo (foreign used)`);
  if (g.used) parts.push(`${naira(g.used[0])} to ${naira(g.used[1])} Nigerian used`);
  return `A ${g.title} costs about ${parts.join(' and ')} in Nigeria, as of ${g.month}. Mileage, trim, condition and papers move the price within these ranges.`;
}

// Specs every car of this model year shares (only what lib/model-facts.js knows for sure)
function specs(g) {
  const gen = generation(g.make, g.model, g.year);
  if (!gen) return null;
  return { body: gen.body || '', seats: gen.seats || null, drives: gen.drives || [], engines: (gen.engines || []).map((e) => ({ engine: e.engine, fuel: e.fuel, gearbox: e.gearbox || '' })) };
}

// Cars for sale of this model, the exact year first, then one year either side
function stockFor(g, cars) {
  const near = cars.filter((c) => c.status === 'available' && c.make === g.make && c.model === g.model && Math.abs(Number(c.year) - g.year) <= 1);
  return near.sort((a, b) => Math.abs(a.year - g.year) - Math.abs(b.year - g.year) || Number(a.price || 0) - Number(b.price || 0));
}

// Full public page data. plan(price) is the Pay Small Small estimate (minimum deposit, longest used-car plan).
function detail(g, { cars = [], all = [], plan = null, minPrice = 0 } = {}) {
  const mid = g.tokunbo ? Math.round((g.tokunbo[0] + g.tokunbo[1]) / 2 / 50000) * 50000 : g.used ? Math.round((g.used[0] + g.used[1]) / 2 / 50000) * 50000 : 0;
  const pss = plan && mid && mid >= minPrice ? { price: mid, ...plan(mid) } : null;
  const otherYears = all.filter((x) => x.make === g.make && x.model === g.model && x.year !== g.year && x.status === 'published').sort((a, b) => a.year - b.year)
    .map((x) => ({ slug: x.slug, year: x.year, title: x.title }));
  return { guide: g, answer: answer(g), specs: specs(g), stock: stockFor(g, cars), pss, minPrice, otherYears, more: content.sections(g, all) };
}

module.exports = { slugFor, slugify, fromRow, answer, specs, stockFor, detail, monthOf, naira };
