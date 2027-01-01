// Site settings the owner can change in the admin (phones, hours, credit partners, estimate figures).
// Stored in the settings table; anything not set falls back to config / environment values.
const config = require('../config');
const db = require('../db');

const FIELDS = {
  phones: { type: 'list', label: 'Phone numbers' },
  whatsapp: { type: 'text', label: 'WhatsApp number (international, digits only)' },
  email: { type: 'text', label: 'Contact email' },
  hours: { type: 'text', label: 'Opening hours' },
  instagram: { type: 'text', label: 'Instagram handle' },
  bankPartner: { type: 'text', label: 'Credit partner names (optional, comma separated; banks or finance companies)' },
  bnplMinDeposit: { type: 'number', label: 'Estimate: minimum deposit %', min: 0, max: 90 },
  bnplMarkup: { type: 'number', label: 'Estimate: charge on balance %', min: 0, max: 100 },
  bnplMaxMonths: { type: 'number', label: 'Estimate: longest plan for brand-new cars (months)', min: 6, max: 96 },
  bnplUsedMaxMonths: { type: 'number', label: 'Estimate: longest plan for used cars, tokunbo and Nigerian used (months)', min: 6, max: 96 },
  bnplMinPrice: { type: 'number', label: 'Pay Small Small: lowest car price (₦)', min: 0, max: 1000000000 },
  swapFeePct: { type: 'number', label: 'Swap fee %', min: 0, max: 20 },
  // Trust details buyers look for. Each shows on the site only once filled in (nothing is made up when empty).
  legalName: { type: 'text', label: 'Registered business name (as on the CAC certificate)' },
  cacNumber: { type: 'text', label: 'CAC registration number (RC/BN), shown in the footer and FAQs' },
  businessAddress: { type: 'text', label: 'Business address (optional; leave empty to keep it off the site)' },
  runBy: { type: 'text', label: 'Who runs Korrect Cars (names or websites, shown on About and Contact)' },
  returnsPolicy: { type: 'longtext', label: 'Returns and after-sale policy (FAQs: "Can I return a car?")', max: 600 },
  inspectionPromise: { type: 'longtext', label: 'What the inspection covers and what you promise if it missed something (FAQs)', max: 600 },
  internalCodes: { type: 'list', label: 'Staff-only codes at the end of car titles, hidden from customers (comma separated, e.g. BF)' },
  swap: { type: 'choice', label: 'Swap your car (Korrect Swap)', options: [['off', 'Hidden: not shown anywhere on the site'], ['on', 'Shown: menu, home page, swap pages and account tabs']] },
  marketplace: { type: 'choice', label: 'Partner dealers (marketplace)', options: [['off', 'Off: only Korrect Cars lists cars; seller sign-up is closed'], ['on', 'On: dealers and private sellers can sign up and list cars']] },
  aiTraining: { type: 'choice', label: 'AI training bots (GPTBot, ClaudeBot, Google-Extended, CCBot)', options: [['allow', 'Allow: the site can be used to train AI models'], ['block', 'Block: AI search assistants can still read and cite the site']] }
};
let cache = {};

async function load() {
  try { const rows = await db.q('SELECT k, v FROM settings'); cache = Object.fromEntries(rows.map((r) => [r.k, r.v])); } catch (_e) { cache = {}; }
  return cache;
}
function current() {
  const g = (k, d) => (cache[k] !== undefined && cache[k] !== null && cache[k] !== '' ? cache[k] : d);
  const num = (k, d) => { const n = Number(g(k, d)); return Number.isFinite(n) ? n : d; };
  return {
    phones: String(g('phones', config.phones.join(','))).split(',').map((x) => x.trim()).filter(Boolean),
    whatsapp: String(g('whatsapp', config.whatsapp)).replace(/\D/g, ''),
    email: g('email', config.email), hours: g('hours', config.hours), instagram: String(g('instagram', config.instagram)).replace(/^@/, ''),
    bankPartner: g('bankPartner', config.bankPartner),
    bnpl: { ...config.bnpl, minDeposit: num('bnplMinDeposit', config.bnpl.minDeposit), markup: num('bnplMarkup', config.bnpl.markup), maxMonths: num('bnplMaxMonths', config.bnpl.maxMonths), usedMaxMonths: num('bnplUsedMaxMonths', config.bnpl.usedMaxMonths), minPrice: num('bnplMinPrice', config.bnpl.minPrice) },
    swapFeePct: num('swapFeePct', config.swapFeePct),
    legalName: String(g('legalName', '')).trim(), cacNumber: String(g('cacNumber', '')).trim(), businessAddress: String(g('businessAddress', '')).trim(), runBy: String(g('runBy', '')).trim(), returnsPolicy: String(g('returnsPolicy', '')).trim(), inspectionPromise: String(g('inspectionPromise', '')).trim(),
    aiTraining: g('aiTraining', 'allow') === 'block' ? 'block' : 'allow',
    // Swap is being tested on staging first: shown there by default, hidden on the live site until switched on
    internalCodes: String(g('internalCodes', 'BF')).split(',').map((x) => x.trim()).filter(Boolean),
    swap: g('swap', /staging/.test(config.siteUrl) ? 'on' : 'off') === 'on',
    // Partner dealers: on for testing on staging, off on the live site until the owner switches it on
    marketplace: g('marketplace', /staging/.test(config.siteUrl) ? 'on' : 'off') === 'on'
  };
}
async function save(values) {
  const clean = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    if (!(k in values)) continue;
    let v = values[k];
    if (f.type === 'list') v = (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 4).join(',');
    else if (f.type === 'choice') { v = String(v); if (!f.options.some(([o]) => o === v)) throw Object.assign(new Error(`Choose an option for ${f.label}.`), { status: 400 }); }
    else if (f.type === 'number') { v = Number(String(v).replace(/[,\s₦]/g, '')); if (!Number.isFinite(v) || v < f.min || v > f.max) throw Object.assign(new Error(`${f.label} must be between ${f.min} and ${f.max}.`), { status: 400 }); v = String(v); }
    else if (f.type === 'longtext') v = String(v || '').replace(/\s+/g, ' ').trim().slice(0, f.max || 600);
    else v = String(v || '').trim().slice(0, 120);
    clean[k] = v;
  }
  for (const [k, v] of Object.entries(clean)) {
    const ex = await db.one('SELECT k FROM settings WHERE k = ?', [k]);
    if (ex) await db.q('UPDATE settings SET v = ? WHERE k = ?', [v, k]); else await db.q('INSERT INTO settings (k, v) VALUES (?, ?)', [k, v]);
  }
  await load();
  return clean;
}
// Internal values (not shown in the settings form)
async function internal(k, make) {
  if (cache[k]) return cache[k];
  const v = make();
  await db.q('INSERT INTO settings (k, v) VALUES (?, ?)', [k, v]).catch(() => {});
  await load();
  return cache[k] || v;
}
// "Nigeria car market today" figures, stored as JSON under one settings key (not in the settings form)
async function market() {
  try { const m = JSON.parse(cache.market || '{}'); return { note: m.note || '', items: Array.isArray(m.items) ? m.items : [], updated: m.updated || null }; } catch (_e) { return { note: '', items: [], updated: null }; }
}
async function saveMarket(m) {
  const v = JSON.stringify(m);
  const ex = await db.one('SELECT k FROM settings WHERE k = ?', ['market']);
  if (ex) await db.q('UPDATE settings SET v = ? WHERE k = ?', [v, 'market']); else await db.q('INSERT INTO settings (k, v) VALUES (?, ?)', ['market', v]);
  await load();
}
module.exports = { FIELDS, load, current, save, internal, market, saveMarket, MARKET_MIN: 3 };
