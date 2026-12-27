// Public page views for the staff dashboard (Dec 2026, migration 019): which guides, price guides, brand pages and
// other public pages people read, and where they came from. Car pages are counted separately (lib/views.js).
// Same rules as car views: no bots, no staff, one count per visitor per page per day. Nothing personal is stored:
// only the day, the page address and a source group (search, ai, social, direct, internal, other).
const crypto = require('crypto');
const { q } = require('../db');
const { BOT, lagosDay, lastDays } = require('./views');

// Public pages we count; account, staff and seller pages are never counted
const PUBLIC = /^\/(|cars(\/[a-z0-9-]+){1,3}|cars|car-prices(\/[a-z0-9-]+)?|blog(\/[a-z0-9-]+)?|dealers(\/[a-z0-9-]+)?|pay-small-small|swap|vin-check|boost-plans|how-we-check-sellers|about-us|contact|faqs|privacy-policy|terms-and-conditions)$/;
const SKIP = /-kc\d+$|^\/dealers\/(join|invite)$/;

/** @type {[string, RegExp][]} */
const SOURCES = [
  ['ai', /(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|claude\.ai|you\.com|phind\.com|meta\.ai)$/],
  ['search', /(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.com|duckduckgo\.com|yandex\.[a-z.]+|ecosia\.org|baidu\.com|brave\.com)$/],
  ['social', /(^|\.)(facebook\.com|fb\.com|instagram\.com|whatsapp\.com|wa\.me|t\.co|x\.com|twitter\.com|tiktok\.com|linkedin\.com|lnkd\.in|youtube\.com|threads\.net|snapchat\.com|telegram\.org|t\.me|pinterest\.com|reddit\.com)$/]
];
function sourceOf(ref, ownHost) {
  if (ref === 'internal') return 'internal';
  if (!ref) return 'direct';
  let host = '';
  try { host = new URL(String(ref)).hostname.toLowerCase(); } catch (_e) { return 'other'; }
  if (!host) return 'direct';
  if (ownHost && host.replace(/^www\./, '') === String(ownHost).replace(/^www\./, '')) return 'internal';
  for (const [name, re] of SOURCES) if (re.test(host)) return name;
  return 'other';
}

function cleanPath(p) {
  const s = String(p || '').split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '') || '/';
  return s.length <= 160 && PUBLIC.test(s) && !SKIP.test(s) ? s : null;
}

const seen = new Map();
function repeat(req, path, day) {
  const h = crypto.createHash('sha256').update(`${req.ip}|${req.get('user-agent') || ''}|p:${path}|${day}`).digest('base64').slice(0, 16);
  if (seen.get(h) === day) return true;
  if (seen.size > 50000) seen.clear();
  seen.set(h, day);
  return false;
}

async function record(req, path, ref) {
  if (BOT.test(req.get('user-agent') || '')) return 'bot';
  if (req.user && req.user.role && req.user.role !== 'user') return 'staff';
  const p = cleanPath(path);
  if (!p) return 'skipped';
  const day = lagosDay();
  if (repeat(req, p, day)) return 'repeat';
  const src = sourceOf(ref, req.get('host'));
  const r = await q('UPDATE page_views_daily SET views = views + 1 WHERE day = ? AND path = ? AND source = ?', [day, p, src]);
  if (!r.affectedRows) {
    try { await q('INSERT INTO page_views_daily (day, path, source, views) VALUES (?, ?, ?, 1)', [day, p, src]); } catch (_e) { await q('UPDATE page_views_daily SET views = views + 1 WHERE day = ? AND path = ? AND source = ?', [day, p, src]); }
  }
  return 'counted';
}

// The section a page belongs to, for the dashboard
function section(p) {
  if (p === '/') return 'Home page';
  if (p.startsWith('/car-prices')) return 'Price guides';
  if (p.startsWith('/blog')) return 'Guides (blog)';
  if (p === '/cars' || /^\/cars\/(new-arrivals|under-|suv|sedan|electric|luxury|hatchback|bus|pickup)/.test(p)) return 'Car lists';
  if (p.startsWith('/cars/')) return 'Brand, model and city pages';
  if (p.startsWith('/dealers')) return 'Seller pages';
  if (['/pay-small-small', '/swap', '/vin-check', '/boost-plans'].includes(p)) return 'Services';
  return 'About and help';
}

async function report(days = 30) {
  const all = lastDays(days * 2);
  const from = all[days]; const prevFrom = all[0];
  const rows = await q('SELECT day, path, source, views FROM page_views_daily WHERE day >= ?', [prevFrom]);
  const cur = rows.filter((r) => r.day >= from); const prev = rows.filter((r) => r.day < from);
  const sum = (list) => list.reduce((n, r) => n + (Number(r.views) || 0), 0);
  const group = (list, key) => { const m = {}; for (const r of list) m[key(r)] = (m[key(r)] || 0) + (Number(r.views) || 0); return m; };
  const bySource = group(cur, (r) => r.source);
  const bySection = group(cur, (r) => section(r.path));
  const prevSection = group(prev, (r) => section(r.path));
  const byPath = group(cur, (r) => r.path);
  const landing = group(cur.filter((r) => ['search', 'ai'].includes(r.source)), (r) => r.path);
  const daily = lastDays(days).map((day) => ({ day, views: sum(cur.filter((r) => r.day === day)) }));
  const top = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(([path, views]) => ({ path, views }));
  return {
    days, total: sum(cur), previous: sum(prev), daily,
    sources: bySource,
    sections: Object.entries(bySection).sort((a, b) => b[1] - a[1]).map(([name, views]) => ({ name, views, previous: prevSection[name] || 0 })),
    topPages: top(byPath, 15),
    fromSearch: top(landing, 10)
  };
}

module.exports = { record, report, cleanPath, sourceOf, section };
