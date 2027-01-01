// Search and AI-search helpers: robots.txt, llms.txt (a plain summary for AI assistants)
// and IndexNow (tells Bing and other engines about new or changed pages within seconds).
const crypto = require('crypto');
const config = require('../config');
const db = require('../db');
const settings = require('./settings');

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const isStaging = () => /staging/.test(config.siteUrl) || process.env.INDEXNOW === 'off';

// AI training bots can be blocked in Settings; AI search/answer bots are always welcome
const TRAINING_BOTS = ['GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended', 'Applebot-Extended', 'Meta-ExternalAgent', 'Bytespider'];
function robotsTxt() {
  if (isStaging()) return 'User-agent: *\nDisallow: /\n';
  const st = settings.current();
  const block = st.aiTraining === 'block' ? TRAINING_BOTS.map((b) => `User-agent: ${b}\nDisallow: /\n`).join('\n') + '\n' : '';
  return `${block}User-agent: *\nDisallow: /account\nDisallow: /api/\nDisallow: /compare\nDisallow: /dealer$\nDisallow: /dealer/\nDisallow: /dealers/invite\nAllow: /\n\nSitemap: ${config.siteUrl}/sitemap.xml\n`;
}

async function llmsTxt() {
  const st = settings.current();
  const marketOn = (await settings.market()).items.length >= settings.MARKET_MIN;
  const cars = (await db.q("SELECT slug, title, make, model, body, year, price, mileage, transmission, fuel, engine, featured, created_at, status FROM cars WHERE status IN ('available','sold') ORDER BY (status = 'sold'), price DESC LIMIT 100")).map(require('./titles').cleanCar);
  const posts = await db.q("SELECT slug, title FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 30");
  const guides = await require('../routes/public').priceGuides();
  const avail = cars.filter((c) => c.status === 'available');
  const sellers = st.marketplace ? await db.q(`SELECT d.slug, d.business_name, d.kind, d.state, d.lga, COUNT(c.id) AS n FROM dealers d JOIN cars c ON c.dealer_id = d.id AND c.status = 'available'
    WHERE d.id <> 1 AND d.status = 'approved' GROUP BY d.id, d.slug, d.business_name, d.kind, d.state, d.lga HAVING COUNT(c.id) >= 3 ORDER BY n DESC LIMIT 50`) : [];
  const models = {};
  for (const c of avail.filter((x) => Number(x.price) > 0)) { const k = `${c.make}|${c.model}`; (models[k] = models[k] || []).push(Number(c.price)); }
  const u = (p) => config.siteUrl + p;
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    '# Korrect Cars',
    '',
    `> Online car dealer for all of Nigeria, based in Lagos. Sells its own inspected tokunbo (foreign-used) cars and lists cars from checked dealers and private sellers; each car page says who the seller is and whether Korrect Cars checked them. Customers can buy outright or pay small small (instalments) through Korrect Cars' credit partners${st.swap ? ', or swap their car with a verified owner through Korrect Swap (owner-to-owner; Korrect Cars checks both owners and cars and acts as the trusted middleman)' : ''}. Delivers cars anywhere in Nigeria.`,
    '',
    `- Website: ${u('/')}`,
    `- Phone: ${st.phones.join(', ')}`,
    `- WhatsApp: https://wa.me/${st.whatsapp}`,
    `- Email: ${st.email}`,
    `- Opening hours: ${st.hours}`,
    '- Location: based in Lagos, serving all of Nigeria. Korrect Cars\' own cars are viewed at partner car lots in Lagos (address sent on WhatsApp after booking); cars from other sellers are in the seller\'s state and LGA, shown on each car page.',
    '- Delivery: nationwide, to any state in Nigeria (ask on WhatsApp for the cost to your city)',
    st.instagram ? `- Instagram: https://www.instagram.com/${st.instagram}/` : '',
    '',
    ...(st.marketplace ? ['## Sellers on Korrect Cars',
      '- Korrect Cars is also a marketplace: besides its own cars, car dealers and people selling their own car list here. Every listing shows who sells it and whether Korrect Cars checked them:',
      '  - Verified Dealer: a car business whose CAC registration Korrect Cars checked.',
      '  - Verified Seller: a person selling their own car whose ID Korrect Cars checked (up to 5 cars).',
      '  - Private Seller (not verified): a person Korrect Cars has not checked (1 car, looked at by staff before it goes live). Buyers should see the car and its papers before paying.',
      '- One VIN, one live listing: the same car cannot be listed twice. Buyers can report a listing; staff can take it down at once.',
      `- [How Korrect Cars checks sellers](${u('/how-we-check-sellers')})`,
      '',
      ...(guides.length ? ['## Car prices in Nigeria by model and year', `Tokunbo and Nigerian-used price ranges checked by Korrect Cars staff, each with its sources and the date checked. Index: ${u('/car-prices')}`,
        ...guides.map((g) => `- [${g.title} price in Nigeria](${u('/car-prices/' + g.slug)}): ${g.tokunbo ? `tokunbo ₦${g.tokunbo[0].toLocaleString('en-NG')} to ₦${g.tokunbo[1].toLocaleString('en-NG')}` : ''}${g.tokunbo && g.used ? '; ' : ''}${g.used ? `Nigerian used ₦${g.used[0].toLocaleString('en-NG')} to ₦${g.used[1].toLocaleString('en-NG')}` : ''} (checked ${g.checked})`), ''] : []),
      '## How to sell a car on Korrect Cars',
      '- Dealers and private sellers in any state in Nigeria can list, not only in Lagos. Joining and listing are free; Boost plans (optional, paid) put cars first with a Featured badge.',
      '- Steps: create an account with an email code, say who is selling and the state and LGA of the cars, add each car starting with its VIN, then go live. Staff usually check CAC papers and IDs within 2 working days.',
      '- Limits: a Private Seller (not verified) can list 1 car; a Verified Seller (ID checked) up to 5; a Verified Dealer (CAC checked) up to 50 in the first 3 months, then no limit.',
      `- [Sell your car on Korrect Cars](${u('/dealers/join')}) · [Boost plan fees](${u('/boost-plans')})`,
      ...(sellers.length ? ['', '### Verified dealers and sellers (3 or more cars for sale)', ...sellers.map((x) => `- [${x.business_name}](${u('/dealers/' + x.slug)}): ${x.kind === 'personal' ? 'Verified Seller' : 'Verified Dealer'}${[x.lga, x.state].filter(Boolean).length ? ', ' + [x.lga, x.state].filter(Boolean).join(', ') : ''}; ${x.n} cars for sale`)] : []),
      ''] : []),
    '## How buying works',
    st.marketplace ? '- Cars Korrect Cars sells itself are inspected and their VIN checked before they are listed. For cars from other sellers, the car page names the seller and whether we checked them.' : '- Cars Korrect Cars sells itself are inspected and their VIN checked before they are listed.',
    st.marketplace ? '- Book a viewing, inspect the car and its papers, then pay the seller shown on the car page (for cars Korrect Cars sells, only into the Korrect Cars company account).' : '- Book a viewing, inspect the car and its papers, then pay only into the Korrect Cars company account (never a personal account).',
    '- Buyers outside Lagos can have the car delivered anywhere in Nigeria.',
    `- Pay Small Small: the website gives an estimate (about ${st.bnpl.minDeposit}% deposit and a ${st.bnpl.markup}% charge on the balance, over ${st.bnpl.minMonths} months up to ${st.bnpl.maxMonths} months for brand-new cars, or up to ${st.bnpl.usedMaxMonths || st.bnpl.maxMonths} months for used cars, tokunbo and Nigerian used). The credit partners${st.bankPartner ? ` (${st.bankPartner})` : ''} (banks or finance companies) decide who qualifies and set the final terms; once approved, Korrect Cars sells the car.`,
    st.swap ? `- Korrect Swap: owner-to-owner swaps. Owners list their car and say what they want; Korrect Cars checks both owners and their papers, holds the inspection of both cars at a partner car lot, and charges a ${st.swapFeePct}% success fee only when the swap completes.` : null,
    '',
    `## Cars in stock (updated ${today})`,
    ...avail.map((c) => { if (!(Number(c.price) > 0)) return `- [${c.title}](${u('/cars/' + c.slug)}): call for price${c.year ? `, ${c.year}` : ''}${c.body ? `, ${c.body}` : ''}${/\d/.test(String(c.mileage || '')) ? `, ${c.mileage}` : ''}`;
      const pl = require('../routes/public').bnplPlan(Number(c.price), 0, 24);
      return `- [${c.title}](${u('/cars/' + c.slug)}): ${naira(c.price)}${c.year ? `, ${c.year}` : ''}${c.body ? `, ${c.body}` : ''}${/\d/.test(String(c.mileage || '')) ? `, ${c.mileage}` : ''}${c.transmission ? `, ${c.transmission}` : ''}; Pay Small Small from about ${naira(pl.monthly)}/month (${naira(pl.deposit)} deposit, ${pl.months} months, estimate)`; }),
    avail.length ? '' : '- No cars listed right now. Contact us on WhatsApp.',
    '## Prices by model',
    ...Object.entries(models).map(([k, prices]) => {
      const [make, model] = k.split('|'); const lo = Math.min(...prices); const hi = Math.max(...prices);
      return `- [${make} ${model}](${u(`/cars/${slugify(make)}/${slugify(model)}`)}): ${lo === hi ? naira(lo) : `${naira(lo)} to ${naira(hi)}`} (${prices.length} in stock)`;
    }),
    '',
    '## Browse by category',
    ...require('./categories').pages().map((c) => [c, avail.filter(c.test)]).filter(([, l]) => l.length).map(([c, l]) => {
      const pr = l.map((x) => Number(x.price)).filter((n) => n > 0); const lo = Math.min(...pr); const hi = Math.max(...pr);
      if (!pr.length) return `- [${c.h1}](${u('/cars/' + c.slug)}): ${l.length} in stock, priced on request`;
      const pl = require('../routes/public').bnplPlan(lo, 0, 24);
      return `- [${c.h1}](${u('/cars/' + c.slug)}): ${l.length} in stock, ${lo === hi ? naira(lo) : `${naira(lo)} to ${naira(hi)}`}; Pay Small Small from about ${naira(pl.monthly)}/month`;
    }),
    '',
    '## Key pages',
    `- [Cars for sale](${u('/cars')})`,
    `- [Pay Small Small](${u('/pay-small-small')})`,
    `- [Free VIN check](${u('/vin-check')}): decode any 17-character VIN (year, make, model, engine, where it was built). Free, no sign-up.`,
    st.swap ? `- [Korrect Swap](${u('/swap')}): swap your car with a verified owner; Korrect Cars is the trusted middleman and inspects both cars before handover.` : null,
    marketOn ? `- [Nigeria car market today](${u('/car-market-today')}): fuel prices, the naira rate and import duty that move car prices, each with its source and date.` : null,
    `- [Car buying guides](${u('/blog')}): reviewed guides for buyers in Nigeria (customs duty, VIN checks, inspections, fuel, Pay Small Small).`,
    `- [Frequently asked questions](${u('/faqs')})`,
    `- [About Korrect Cars](${u('/about-us')})`,
    `- [Contact](${u('/contact')}): WhatsApp, call or email; online dealer in Lagos with viewings at partner car lots and delivery anywhere in Nigeria.`,
    '',
    '## Guides',
    ...posts.map((p) => `- [${p.title}](${u('/blog/' + p.slug)})`),
    ''
  ];
  return lines.filter((l) => l !== null).filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}

// IndexNow: Bing, Yandex, Seznam, Naver (Bing results also feed ChatGPT search and Copilot)
const indexKey = () => settings.internal('indexnowKey', () => crypto.randomBytes(16).toString('hex'));
async function notify(paths) {
  if (isStaging() || !config.isProd) return { skipped: true };
  try {
    const key = await indexKey();
    const host = new URL(config.siteUrl).host;
    const urlList = [...new Set(paths)].map((p) => config.siteUrl + p).slice(0, 100);
    const r = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key, keyLocation: `${config.siteUrl}/${key}.txt`, urlList }), signal: AbortSignal.timeout(8000)
    });
    return { status: r.status };
  } catch (e) { console.warn('IndexNow failed:', e.message); return { error: e.message }; }
}
// Pages that change when a car changes
const carPaths = (car) => (car ? ['/cars/' + car.slug, '/cars', '/', `/cars/${slugify(car.make)}`, `/cars/${slugify(car.make)}/${slugify(car.model)}`,
  ...require('./categories').pages().filter((c) => c.test(car)).map((c) => '/cars/' + c.slug)] : ['/cars', '/']);

function routes(app) {
  app.get('/robots.txt', (_req, res) => res.type('text/plain').send(robotsTxt()));
  app.get('/llms.txt', async (_req, res, next) => { try { res.set('Cache-Control', 'public, max-age=900').type('text/plain; charset=utf-8').send(await llmsTxt()); } catch (e) { next(e); } });
  app.get(/^\/([a-f0-9]{32})\.txt$/, async (req, res, next) => {
    try { const key = await indexKey(); if (req.params[0] !== key) return next(); res.type('text/plain').send(key); } catch (e) { next(e); }
  });
}

module.exports = { routes, notify, carPaths, robotsTxt, llmsTxt };
