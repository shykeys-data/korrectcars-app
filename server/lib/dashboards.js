// The figures behind the three dashboards (Dec 2026): staff overview, seller dashboard and the buyer's account overview.
// Everything is read from data the site already keeps (cars, enquiries, car_views_daily, wa_taps_daily, search_daily,
// page_views_daily, car_events, saved_cars, price guides). Rows are fetched and summed here in JavaScript so the
// same code runs on MySQL (live) and SQLite (tests); the numbers involved are small.
const { q, one } = require('../db');
const { lagosDay, lastDays } = require('./views');
const { publicTitle } = require('./titles');

const ms = (v) => (v instanceof Date ? v.getTime() : v ? Date.parse(String(v).replace(' ', 'T') + (/[zZ+]/.test(String(v).slice(10)) ? '' : 'Z')) : NaN);
const dayOf = (v) => { const t = ms(v); return Number.isFinite(t) ? lagosDay(t) : ''; };
const sqlTime = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
const num = (x) => Number(x) || 0;
const DAY = 86400000;
const photosOf = (c) => (Array.isArray(c.photos) ? c.photos : (() => { try { return JSON.parse(c.photos || '[]') || []; } catch (_e) { return []; } })());
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? null : 0); // null = new (nothing before)
const kpi = (now, before) => ({ now, before, change: pct(now, before) });

// Price bands used on the dashboards
const BANDS = [[0, 10e6, 'Under ₦10m'], [10e6, 15e6, '₦10m–15m'], [15e6, 20e6, '₦15m–20m'], [20e6, 30e6, '₦20m–30m'], [30e6, 50e6, '₦30m–50m'], [50e6, Infinity, '₦50m and above']];
const bandOf = (p) => (BANDS.find(([a, b]) => p >= a && p < b) || BANDS[0])[2];

// What a listing is missing (buyers trust and Google ranks complete listings)
function gaps(c) {
  const out = [];
  if (photosOf(c).length < 6) out.push(`only ${photosOf(c).length} photo${photosOf(c).length === 1 ? '' : 's'}`);
  if (!c.mileage) out.push('no mileage');
  if (!c.year) out.push('no year');
  if (!c.vin) out.push('no VIN');
  if (!c.description || String(c.description).replace(/<[^>]+>/g, '').trim().length < 80) out.push('short description');
  return out;
}

// Where a car's price sits against our price guide for that make, model and year (lib/price-guides.js)
function guideCheck(c, guides) {
  const g = guides.find((x) => x.make === c.make && x.model === c.model && Number(x.year) === Number(c.year));
  if (!g) return null;
  const used = /nigerian/i.test(String(c.car_condition || ''));
  const r = (used ? g.used : g.tokunbo) || g.tokunbo || g.used;
  if (!r) return null;
  const p = num(c.price);
  return { slug: g.slug, low: r[0], high: r[1], where: p > r[1] ? 'above' : p < r[0] ? 'below' : 'within' };
}

async function guidesList() {
  const pg = require('./price-guides');
  return (await q("SELECT * FROM car_price_guides WHERE status = 'published'").catch(() => [])).map(pg.fromRow);
}

// Day-by-day counts for a list of rows, over the given days
/** @param {string[]} days @param {any[]} rows @param {(r: any) => string} dayKey @param {(r: any) => number} [val] */
function daily(days, rows, dayKey, val = (_r) => 1) {
  const m = {};
  for (const r of rows) { const d = dayKey(r); if (d) m[d] = (m[d] || 0) + val(r); }
  return days.map((d) => m[d] || 0);
}

// ---------- Staff overview ----------
async function staff(days = 30) {
  const now = Date.now();
  const all = lastDays(days * 2); const cur = all.slice(days); const from = cur[0]; const prevFrom = all[0];
  const fromT = sqlTime(ms(prevFrom + ' 00:00:00') - 3600000); // Lagos midnight in UTC
  const curT = ms(from + ' 00:00:00') - 3600000;

  const views = await q('SELECT car_id, day, views FROM car_views_daily WHERE day >= ?', [prevFrom]);
  const taps = await q('SELECT car_id, day, taps FROM wa_taps_daily WHERE day >= ?', [prevFrom]);
  const enq = await q('SELECT id, car_id, type, status, created_at, updated_at, name, dealer_id FROM enquiries WHERE created_at >= ?', [fromT]);
  const events = await q('SELECT car_id, kind, old_price, new_price, created_at FROM car_events WHERE created_at >= ?', [fromT]).catch(() => []);
  const cars = await q(`SELECT c.id, c.slug, c.title, c.make, c.model, c.body, c.year, c.price, c.old_price, c.mileage, c.vin, c.photos, c.description,
      c.car_condition, c.status, c.views, c.created_at, c.updated_at, c.dealer_id, c.boost_until, d.business_name, d.kind AS dealer_kind
    FROM cars c LEFT JOIN dealers d ON d.id = c.dealer_id WHERE c.status IN ('available','reserved','sold','pending')`);
  const users = await q('SELECT created_at FROM users WHERE created_at >= ?', [fromT]);
  const sellers = await q("SELECT id, kind, status, created_at FROM dealers WHERE created_at >= ? AND id <> 1", [fromT]).catch(() => []);

  const inCur = (d) => d >= from; const inPrev = (d) => d && d < from;
  const sumBy = (rows, key, pred) => rows.filter((r) => pred(r.day)).reduce((n, r) => n + num(r[key]), 0);
  const enqCur = enq.filter((e) => ms(e.created_at) >= curT); const enqPrev = enq.filter((e) => ms(e.created_at) < curT);
  const evCur = events.filter((e) => ms(e.created_at) >= curT); const evPrev = events.filter((e) => ms(e.created_at) < curT);
  const carsAdded = (pred) => cars.filter((c) => { const t = ms(c.created_at); return Number.isFinite(t) && pred(t); }).length;

  const kpis = {
    carViews: kpi(sumBy(views, 'views', inCur), sumBy(views, 'views', inPrev)),
    waTaps: kpi(sumBy(taps, 'taps', inCur), sumBy(taps, 'taps', inPrev)),
    leads: kpi(enqCur.length, enqPrev.length),
    pss: kpi(enqCur.filter((e) => e.type === 'bnpl').length, enqPrev.filter((e) => e.type === 'bnpl').length),
    viewings: kpi(enqCur.filter((e) => e.type === 'viewing').length, enqPrev.filter((e) => e.type === 'viewing').length),
    offers: kpi(enqCur.filter((e) => e.type === 'offer').length, enqPrev.filter((e) => e.type === 'offer').length),
    sold: kpi(evCur.filter((e) => e.kind === 'sold').length, evPrev.filter((e) => e.kind === 'sold').length),
    carsAdded: kpi(carsAdded((t) => t >= curT), carsAdded((t) => t < curT && t >= ms(fromT))),
    newUsers: kpi(users.filter((u) => ms(u.created_at) >= curT).length, users.filter((u) => ms(u.created_at) < curT).length),
    newSellers: kpi(sellers.filter((u) => ms(u.created_at) >= curT).length, sellers.filter((u) => ms(u.created_at) < curT).length)
  };
  const v = kpis.carViews.now;
  kpis.leadsPer100Views = v ? Math.round((kpis.leads.now / v) * 1000) / 10 : null;
  kpis.tapsPer100Views = v ? Math.round((kpis.waTaps.now / v) * 1000) / 10 : null;

  const series = {
    days: cur,
    views: daily(cur, views, (r) => r.day, (r) => num(r.views)),
    taps: daily(cur, taps, (r) => r.day, (r) => num(r.taps)),
    leads: daily(cur, enqCur, (e) => dayOf(e.created_at))
  };

  // Leads: by type and by stage, and how fast new ones were picked up
  const byType = {}; const byStage = {};
  for (const e of enqCur) { byType[e.type] = (byType[e.type] || 0) + 1; byStage[e.status] = (byStage[e.status] || 0) + 1; }
  const handled = enqCur.filter((e) => e.status !== 'new' && e.updated_at && ms(e.updated_at) > ms(e.created_at));
  const hours = handled.map((e) => (ms(e.updated_at) - ms(e.created_at)) / 3600000).sort((a, b) => a - b);
  const medianHours = hours.length ? Math.round(hours[Math.floor(hours.length / 2)] * 10) / 10 : null;
  const won = enqCur.filter((e) => e.status === 'won').length;

  // Stock health
  const live = cars.filter((c) => ['available', 'reserved'].includes(c.status));
  const viewsByCar = {}; for (const r of views) if (inCur(r.day)) viewsByCar[r.car_id] = (viewsByCar[r.car_id] || 0) + num(r.views);
  const tapsByCar = {}; for (const r of taps) if (inCur(r.day)) tapsByCar[r.car_id] = (tapsByCar[r.car_id] || 0) + num(r.taps);
  const leadsByCar = {}; for (const e of enqCur) if (e.car_id) leadsByCar[e.car_id] = (leadsByCar[e.car_id] || 0) + 1;
  const ageDays = (c) => Math.max(0, Math.floor((now - ms(c.created_at)) / DAY));
  const ages = live.map(ageDays).sort((a, b) => a - b);
  const seller = (c) => (num(c.dealer_id) === 1 ? 'Korrect Cars' : c.dealer_kind === 'personal' ? 'Private sellers' : 'Partner dealers');
  const count = (list, key) => { const m = {}; for (const c of list) { const k = key(c); m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })); };
  const guides = await guidesList();
  const card = (c) => ({ id: c.id, slug: c.slug, title: publicTitle(c.title), price: num(c.price), seller: c.business_name || 'Korrect Cars',
    days: ageDays(c), views: viewsByCar[c.id] || 0, taps: tapsByCar[c.id] || 0, leads: leadsByCar[c.id] || 0, allViews: num(c.views) });
  const withGaps = live.map((c) => ({ ...card(c), gaps: gaps(c) })).filter((c) => c.gaps.length);
  const priced = live.map((c) => ({ ...card(c), guide: guideCheck(c, guides) })).filter((c) => c.guide);
  const stock = {
    live: live.length, value: live.reduce((n, c) => n + num(c.price), 0),
    medianDays: ages.length ? ages[Math.floor(ages.length / 2)] : 0,
    over60: live.filter((c) => ageDays(c) > 60).length,
    bySeller: count(live, seller), byBody: count(live, (c) => c.body || 'Other'), byMake: count(live, (c) => c.make).slice(0, 8),
    byBand: BANDS.map(([, , name]) => ({ name, n: live.filter((c) => bandOf(num(c.price)) === name).length })),
    priceDrops: evCur.filter((e) => e.kind === 'price' && num(e.new_price) < num(e.old_price)).length,
    priceRises: evCur.filter((e) => e.kind === 'price' && num(e.new_price) > num(e.old_price)).length,
    topViewed: live.map(card).sort((a, b) => b.views - a.views).slice(0, 8),
    noInterest: live.map(card).filter((c) => c.days >= 14 && !c.views && !c.leads).slice(0, 10),
    slowest: live.map(card).sort((a, b) => b.days - a.days).slice(0, 8),
    gaps: withGaps.slice(0, 12), gapCount: withGaps.length,
    vsGuide: { above: priced.filter((c) => c.guide.where === 'above'), within: priced.filter((c) => c.guide.where === 'within').length, below: priced.filter((c) => c.guide.where === 'below').length, matched: priced.length }
  };

  // Staff to-do list: what is waiting for someone, with the tab that deals with it
  const c1 = async (sql, p = []) => num(((await one(sql, p).catch(() => null)) || {}).n);
  const dayAgo = sqlTime(now - DAY);
  const soon = sqlTime(now + 3 * DAY); const nowT = sqlTime(now);
  const staleGuide = sqlTime(now - 60 * DAY);
  const todo = [
    { key: 'leads', tab: 'leads', n: await c1("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new' AND created_at < ?", [dayAgo]), text: 'leads waiting more than a day for a first reply', urgent: true },
    { key: 'leadsNew', tab: 'leads', n: await c1("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new' AND created_at >= ?", [dayAgo]), text: 'new leads from the last 24 hours' },
    { key: 'pss', tab: 'leads', n: await c1("SELECT COUNT(*) AS n FROM enquiries WHERE type = 'bnpl' AND status IN ('new','contacted')"), text: 'Pay Small Small applications to send to the credit partner' },
    { key: 'dealers', tab: 'dealers', n: await c1("SELECT COUNT(*) AS n FROM dealers WHERE status = 'pending_review'"), text: 'sellers waiting for their papers to be checked', urgent: true },
    { key: 'checks', tab: 'checks', n: await c1("SELECT COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'pending' AND c.reviewed_at IS NULL AND d.kind = 'personal' AND d.status NOT IN ('approved','rejected','suspended')"), text: 'private sellers\' cars to check before they go live' },
    { key: 'reports', tab: 'reports', n: await c1("SELECT COUNT(*) AS n FROM listing_reports WHERE status = 'open'"), text: 'reported listings to look at', urgent: true },
    { key: 'swap', tab: 'listings', n: await c1("SELECT COUNT(*) AS n FROM swap_listings WHERE status = 'pending'"), text: 'swap listings to review' },
    { key: 'boosts', tab: 'boosts', n: await c1('SELECT COUNT(*) AS n FROM cars WHERE boost_until > ? AND boost_until <= ?', [nowT, soon]), text: 'boosts ending in the next 3 days (tell the seller)' },
    { key: 'gaps', tab: 'cars', n: withGaps.length, text: 'cars for sale with missing details (photos, mileage, VIN, description)' },
    { key: 'above', tab: 'cars', n: stock.vsGuide.above.length, text: 'cars priced above our price guide range' },
    { key: 'stale', tab: 'cars', n: stock.over60, text: 'cars listed more than 60 days: cut the price or refresh the photos' },
    { key: 'guides', tab: 'prices', n: await c1("SELECT COUNT(*) AS n FROM car_price_guides WHERE status = 'published' AND checked_on < ?", [staleGuide.slice(0, 10)]), text: 'price guides last checked over 60 days ago' }
  ].filter((t) => t.n > 0);

  // Content and search: what Google and AI assistants can find
  const posts = await q("SELECT published_at FROM posts WHERE status = 'published'").catch(() => []);
  const content = {
    posts: posts.length, postsRecent: posts.filter((p) => ms(p.published_at) >= now - 30 * DAY).length,
    guides: guides.length
  };
  let traffic = null; try { traffic = await require('./pageviews').report(days); } catch (_e) { traffic = null; }

  return { days, from, kpis, series, leads: { byType, byStage, medianHours, won, total: enqCur.length }, stock, todo, content, traffic };
}

// ---------- Seller dashboard ----------
// sc = the team member's scope (listers see only their own cars), as in routes/dealer.js
async function seller(dealerId, sc = { sql: '', p: [] }, days = 30) {
  const now = Date.now();
  const all = lastDays(days * 2); const cur = all.slice(days); const from = cur[0]; const prevFrom = all[0];
  const curT = ms(from + ' 00:00:00') - 3600000;
  const cars = await q(`SELECT id, slug, title, make, model, body, year, price, old_price, mileage, vin, photos, description, car_condition, status, views, created_at, boost_until
    FROM cars c WHERE c.dealer_id = ?${sc.sql}`, [dealerId, ...sc.p]);
  const ids = cars.map((c) => c.id);
  const inList = ids.length ? ` IN (${ids.map(() => '?').join(',')})` : ' IN (0)';
  const views = ids.length ? await q(`SELECT car_id, day, views FROM car_views_daily WHERE day >= ? AND car_id${inList}`, [prevFrom, ...ids]) : [];
  const taps = ids.length ? await q(`SELECT car_id, day, taps FROM wa_taps_daily WHERE day >= ? AND car_id${inList}`, [prevFrom, ...ids]) : [];
  const enq = ids.length ? await q(`SELECT id, car_id, type, seller_status, created_at FROM enquiries WHERE created_at >= ? AND car_id${inList}`, [sqlTime(ms(prevFrom + ' 00:00:00') - 3600000), ...ids]) : [];
  const inCur = (d) => d >= from;
  const sumBy = (rows, key, pred) => rows.filter((r) => pred(r.day)).reduce((n, r) => n + num(r[key]), 0);
  const enqCur = enq.filter((e) => ms(e.created_at) >= curT); const enqPrev = enq.filter((e) => ms(e.created_at) < curT);
  const kpis = {
    views: kpi(sumBy(views, 'views', inCur), sumBy(views, 'views', (d) => d < from)),
    taps: kpi(sumBy(taps, 'taps', inCur), sumBy(taps, 'taps', (d) => d < from)),
    requests: kpi(enqCur.length, enqPrev.length)
  };
  kpis.requestsPer100Views = kpis.views.now ? Math.round(((kpis.requests.now + kpis.taps.now) / kpis.views.now) * 1000) / 10 : null;
  const series = { days: cur, views: daily(cur, views, (r) => r.day, (r) => num(r.views)), taps: daily(cur, taps, (r) => r.day, (r) => num(r.taps)), requests: daily(cur, enqCur, (e) => dayOf(e.created_at)) };
  const byType = {}; for (const e of enqCur) byType[e.type] = (byType[e.type] || 0) + 1;
  const guides = await guidesList();
  const vBy = {}; for (const r of views) if (inCur(r.day)) vBy[r.car_id] = (vBy[r.car_id] || 0) + num(r.views);
  const tBy = {}; for (const r of taps) if (inCur(r.day)) tBy[r.car_id] = (tBy[r.car_id] || 0) + num(r.taps);
  const lBy = {}; for (const e of enqCur) lBy[e.car_id] = (lBy[e.car_id] || 0) + 1;
  const live = cars.filter((c) => ['available', 'reserved'].includes(c.status));
  const health = live.map((c) => {
    const days = Math.max(0, Math.floor((now - ms(c.created_at)) / DAY));
    const tips = gaps(c).map((g) => `Add ${g.replace(/^only \d+ photos?$/, 'more photos (6 or more)').replace(/^no /, 'the ').replace('short description', 'a longer description')}`);
    const guide = guideCheck(c, guides);
    if (guide && guide.where === 'above') tips.push(`Price is above our ${c.year} ${c.make} ${c.model} guide (₦${guide.low.toLocaleString('en-NG')} to ₦${guide.high.toLocaleString('en-NG')})`);
    if (days >= 14 && !vBy[c.id]) tips.push('No views in 30 days: try a boost, a price change or better first photo');
    else if (days >= 30 && (vBy[c.id] || 0) >= 20 && !lBy[c.id] && !tBy[c.id]) tips.push('Many views but no buyer contact: check the price and photos');
    if (days > 60) tips.push(`Listed ${days} days: refresh the photos or price`);
    const score = Math.max(0, 100 - gaps(c).length * 12 - (guide && guide.where === 'above' ? 15 : 0) - (days > 60 ? 10 : 0));
    return { id: c.id, slug: c.slug, title: publicTitle(c.title), price: num(c.price), days, views: vBy[c.id] || 0, taps: tBy[c.id] || 0, requests: lBy[c.id] || 0, score, tips, guide };
  }).sort((a, b) => a.score - b.score);
  const nowT = sqlTime(now); const soon = sqlTime(now + 3 * DAY);
  const c1 = async (sql, p) => num(((await one(sql, p).catch(() => null)) || {}).n);
  const todo = [
    { key: 'requests', n: ids.length ? await c1(`SELECT COUNT(*) AS n FROM enquiries WHERE seller_status = 'new' AND dealer_id = ? AND car_id${inList}`, [dealerId, ...ids]) : 0, text: 'buyer requests you have not answered yet', urgent: true, anchor: 'requests' },
    { key: 'fix', n: health.filter((h) => h.tips.length).length, text: 'cars with tips to sell faster', anchor: 'health' },
    { key: 'boost', n: cars.filter((c) => c.boost_until && ms(c.boost_until) > ms(nowT) && ms(c.boost_until) <= ms(soon)).length, text: 'boosts ending in the next 3 days', anchor: 'boosts' },
    { key: 'pending', n: cars.filter((c) => c.status === 'pending').length, text: 'cars waiting for our check before they go live' }
  ].filter((t) => t.n > 0);
  return {
    days, kpis, series, byType, health, todo,
    stock: { live: live.length, sold: cars.filter((c) => c.status === 'sold').length, value: live.reduce((n, c) => n + num(c.price), 0),
      medianDays: (() => { const a = live.map((c) => Math.floor((now - ms(c.created_at)) / DAY)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; })() },
    best: health.slice().sort((a, b) => b.views - a.views).slice(0, 5)
  };
}

// ---------- Buyer account overview ----------
async function buyer(user) {
  const saved = await q(`SELECT s.car_id, s.saved_price, s.created_at AS saved_at, c.slug, c.title, c.price, c.status, c.photos, c.make, c.model, c.body, c.year
    FROM saved_cars s JOIN cars c ON c.id = s.car_id WHERE s.user_id = ? AND c.status <> 'hidden' ORDER BY s.created_at DESC`, [user.id]);
  const cars = saved.map((c) => {
    const was = num(c.saved_price); const nowP = num(c.price);
    return { id: c.car_id, slug: c.slug, title: publicTitle(c.title), price: nowP, status: c.status, photo: photosOf(c)[0] || null,
      savedAt: c.saved_at, savedPrice: was || null, change: was && nowP ? nowP - was : 0 };
  });
  const drops = cars.filter((c) => c.change < 0 && ['available', 'reserved'].includes(c.status));
  const sold = cars.filter((c) => c.status === 'sold');
  // Cars like the ones saved: same make or body, within 25% of the average saved price, not already saved
  const live = cars.filter((c) => ['available', 'reserved'].includes(c.status));
  let similar = [];
  if (saved.length) {
    const avg = saved.reduce((n, c) => n + num(c.price), 0) / saved.length;
    const makes = [...new Set(saved.map((c) => c.make))]; const bodies = [...new Set(saved.map((c) => c.body))];
    const pool = await q("SELECT id, slug, title, make, model, body, year, price, old_price, mileage, car_condition, location, photos, status FROM cars WHERE status = 'available'");
    const have = new Set(saved.map((c) => num(c.car_id)));
    similar = pool.filter((c) => !have.has(num(c.id)) && (makes.includes(c.make) || bodies.includes(c.body)) && Math.abs(num(c.price) - avg) <= avg * 0.25)
      .sort((a, b) => Math.abs(num(a.price) - avg) - Math.abs(num(b.price) - avg)).slice(0, 3);
    similar.forEach(require('./titles').cleanCar);
  }
  const me = await one('SELECT email, email_verified, created_at FROM users WHERE id = ?', [user.id]);
  const byEmail = me && me.email_verified ? ' OR (user_id IS NULL AND LOWER(email) = ?)' : '';
  const p = [user.id]; if (byEmail) p.push(String(me.email).toLowerCase());
  const reqs = await q(`SELECT id, type, status, created_at FROM enquiries WHERE (user_id = ?${byEmail})`, p);
  const open = reqs.filter((r) => !['won', 'lost', 'closed'].includes(r.status));
  const pss = reqs.filter((r) => r.type === 'bnpl').sort((a, b) => num(b.id) - num(a.id))[0] || null;
  const searches = await q('SELECT id, name, filters, alerts FROM saved_searches WHERE user_id = ?', [user.id]);
  const srch = require('./searches');
  const stock = await q("SELECT make, model, body, car_condition, price, year, created_at FROM cars WHERE status = 'available'");
  const weekAgo = Date.now() - 7 * DAY;
  const searchRows = searches.map((s) => {
    let raw = s.filters; if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (_e) { raw = {}; } }
    const f = srch.clean(raw || {});
    const m = stock.filter((c) => srch.matches(c, f));
    return { id: s.id, name: s.name, url: srch.url(f), matches: m.length, newThisWeek: m.filter((c) => ms(c.created_at) >= weekAgo).length, alerts: !!s.alerts };
  });
  return {
    since: me && me.created_at,
    saved: { count: cars.length, live: live.length, sold: sold.length, drops: drops.length, dropTotal: drops.reduce((n, c) => n - c.change, 0), cars: cars.slice(0, 8) },
    requests: { total: reqs.length, open: open.length, byType: reqs.reduce((m, r) => { m[r.type] = (m[r.type] || 0) + 1; return m; }, {}) },
    pss: pss ? { id: pss.id, status: pss.status, created_at: pss.created_at } : null,
    searches: searchRows,
    similar
  };
}

module.exports = { staff, seller, buyer, gaps, guideCheck, bandOf, BANDS };
