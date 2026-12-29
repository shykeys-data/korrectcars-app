// The Express app. Order matters, top to bottom: security headers -> static files -> /api (rate limit, user, CSRF)
// -> sitemap -> old WordPress redirects -> every other address is rendered by render.js -> error handler.
// Start-up at the bottom: connect to the database, load settings, import WordPress data if the database is empty.
// See docs/ARCHITECTURE.md for the full picture.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = /** @type {any} */ (require('helmet')); // CommonJS export of an ESM-typed package
const compression = require('compression');
const cookieParser = require('cookie-parser');
const config = require('./config');
const db = require('./db');
const { loadUser, csrfGuard, sanitizeInput, limiter } = require('./lib/security');
const settings = require('./lib/settings');
const { renderPage } = require('./render');

// Express 5 sends errors from async route handlers (rejected promises) to the error handler by itself.
process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e));

const app = express();
app.set('trust proxy', 1); // behind Apache/LiteSpeed on DirectAdmin
app.disable('x-powered-by');

// Per-request nonce for the strict Content-Security-Policy
app.use((_req, res, next) => { res.locals.nonce = crypto.randomBytes(16).toString('base64'); next(); });
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", (_req, res) => `'nonce-${res.locals.nonce}'`, "'strict-dynamic'", 'https:'],
      'style-src': ["'self'", "'unsafe-inline'"],
      'font-src': ["'self'", 'data:'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'connect-src': ["'self'", 'https://*.google.com', 'https://*.googlesyndication.com', 'https://*.doubleclick.net', 'https://*.adtrafficquality.google', 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com'],
      'frame-src': ["'self'", 'https://*.google.com', 'https://*.googlesyndication.com', 'https://*.doubleclick.net', 'https://*.adtrafficquality.google', 'https://www.google.com'],
      'frame-ancestors': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'upgrade-insecure-requests': config.isProd ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-site' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false
}));
app.use((_req, res, next) => { res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'); next(); });
app.use(compression());
app.use(cookieParser());
// Paystack payment webhook (boosts): needs the raw body to check Paystack's signature, so it sits before the JSON parser.
// Each event is checked again with Paystack before a plan starts, and an order is activated only once.
app.post('/api/payments/paystack/webhook', express.raw({ type: '*/*', limit: '100kb' }), async (req, res) => {
  const boosts = require('./lib/boosts');
  if (!boosts.signatureOk(req.body, req.get('x-paystack-signature'))) return res.status(401).end();
  res.status(200).end(); // answer at once; Paystack retries otherwise
  try {
    const ev = JSON.parse(req.body.toString('utf8'));
    if (ev.event === 'charge.success' && ev.data && /^KCB-/.test(ev.data.reference || '')) await boosts.confirm(ev.data.reference);
  } catch (e) { console.error('Paystack webhook failed:', e.message); }
});
app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use((req, _res, next) => { if (req.body === undefined) req.body = {}; next(); }); // Express 5 leaves it undefined when there is no body
app.use(sanitizeInput);

// ads.txt is answered on both korrectcars.com and www (no redirect): AdSense checks the root domain the site was added
// under, and ad crawlers do not always follow a redirect to www.
app.get('/ads.txt', (_req, res) => res.set('Cache-Control', 'public, max-age=3600').type('text/plain').send(process.env.ADS_TXT || 'google.com, pub-9741732903227479, DIRECT, f08c47fec0942fa0\n'));

// One canonical host (keeps the www address Google already knows). HTTPS is forced by the web server (DirectAdmin "Force SSL").
const canonicalHost = new URL(config.siteUrl).host;
app.use((req, res, next) => {
  const host = String(req.get('host') || '');
  if (config.isProd && host && host !== canonicalHost && host.replace(/^www\./, '') === canonicalHost.replace(/^www\./, '')) {
    return res.redirect(301, `${config.siteUrl}${req.originalUrl}`);
  }
  next();
});

// ---------- Static files ----------
app.use('/uploads', express.static(path.join(config.uploadsDir, 'public'), { maxAge: '30d', immutable: true, index: false, dotfiles: 'deny' }));
app.use('/assets', express.static(path.join(config.distDir, 'assets'), { maxAge: '1y', immutable: true, index: false }));
app.use('/fonts', express.static(path.join(config.distDir, 'fonts'), { maxAge: '1y', immutable: true, index: false }));
app.use('/img', express.static(path.join(config.distDir, 'img'), { maxAge: '30d', index: false }));
// Resized WebP photos (much lighter on phones)
require('./lib/images').route(app);
for (const f of ['favicon.ico', 'favicon.png']) app.get('/' + f, (_req, res) => res.sendFile(path.join(config.distDir, 'img', 'favicon.png')));

// Google Search Console site-verification files (e.g. /googlea3cf853783d752e5.html)
app.get(/^\/(google[0-9a-f]{8,32})\.html$/, (req, res) => res.type('text/html').send(`google-site-verification: ${req.params[0]}.html`));
// robots.txt, llms.txt (summary for AI assistants) and the IndexNow key file
require('./lib/seo').routes(app);
// Installable site: manifest, service worker and offline page
require('./lib/pwa').routes(app);

// ---------- Seller badge: a small picture sellers put on their own website, linking to their page here ----------
// Only approved sellers have one; other websites may show it (Cross-Origin-Resource-Policy), and it is cached for a day.
app.get('/badge/:slug.svg', async (req, res, next) => {
  try {
    if (!settings.current().marketplace) return res.status(404).end();
    const d = await db.one("SELECT business_name, kind FROM dealers WHERE slug = ? AND id <> 1 AND status = 'approved'", [String(req.params.slug)]);
    if (!d) return res.status(404).end();
    const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const name = String(d.business_name || '').length > 30 ? String(d.business_name).slice(0, 29) + '…' : String(d.business_name || '');
    const label = d.kind === 'personal' ? 'Verified Seller' : 'Verified Dealer';
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    res.send(`<svg xmlns="http://www.w3.org/2000/svg" width="260" height="72" viewBox="0 0 260 72" role="img" aria-label="${esc(name)}: ${label} on Korrect Cars. See our cars.">`
      + '<rect width="260" height="72" rx="12" fill="#0b0b0d"/><rect x="1" y="1" width="258" height="70" rx="11" fill="none" stroke="#d71920" stroke-width="2"/>'
      + '<circle cx="34" cy="36" r="16" fill="#16a34a"/><path d="M26 36.5l5.5 5.5L42.5 31" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>'
      + `<text x="60" y="27" font-family="Arial,Helvetica,sans-serif" font-size="13" font-weight="700" fill="#ffffff">${esc(name)}</text>`
      + `<text x="60" y="44" font-family="Arial,Helvetica,sans-serif" font-size="11" fill="#86efac">${label} on Korrect Cars</text>`
      + '<text x="60" y="59" font-family="Arial,Helvetica,sans-serif" font-size="11" font-weight="700" fill="#fca5a5">See our cars ›</text></svg>');
  } catch (e) { next(e); }
});

// Monthly seller reports go out on the 1st: checked at most once an hour while the site serves visitors (lib/dealer-report.js)
app.use((_req, _res, next) => { if (settings.current().marketplace) require('./lib/dealer-report').runDue(); next(); });

// ---------- Health check (for an uptime monitor): 200 when the app and the database answer, 503 when not ----------
app.get('/api/health', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await db.q('SELECT 1 AS ok'); res.json({ ok: true, db: 'ok', uptime: Math.round(process.uptime()) }); } catch (_e) { res.status(503).json({ ok: false, db: 'down' }); }
});

// ---------- API ----------
const api = express.Router();
api.use(limiter(15, 600));
// A change made through the API clears the in-memory copies of the stock (lib/memo.js) once it has gone through
api.use((req, res, next) => { if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', () => require('./lib/memo').clear()); next(); });
api.use(loadUser);
api.use(csrfGuard);
api.use('/', require('./routes/public'));
api.use('/swap', (_req, res, next) => (settings.current().swap ? next() : res.status(404).json({ error: 'Not found' })), require('./routes/swap'));
api.use('/dealer', (_req, res, next) => (settings.current().marketplace ? next() : res.status(404).json({ error: 'Not found' })), require('./routes/dealer'));
api.use('/me', require('./routes/me'));
api.use('/admin', require('./routes/admin'));
api.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

// ---------- Sitemap ----------
app.get('/sitemap.xml', async (_req, res, next) => {
  try {
    // Sold cars keep their pages for visitors but stay out of the sitemap (thin content, see render.js)
    const cars = await db.q("SELECT slug, title, photos, updated_at FROM cars WHERE status = 'available'");
    const posts = await db.q("SELECT slug, published_at FROM posts WHERE status = 'published'");
    const xml = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const d = (x) => (x ? new Date(String(x).replace(' ', 'T') + (String(x).includes('Z') ? '' : 'Z')).toISOString().slice(0, 10) : '');
    const { slugify } = require('./render');

    // Category pages (/cars/suv…) that have at least one car in stock
    const stock = await require('./routes/public').listCars({ limit: 'all' });
    const catLib = require('./lib/categories');
    // City pages of brands and models (/cars/toyota/lagos): only where the stock is spread over 2+ states, and only
    // cities that hold part of it (a city with all of a brand's cars would copy the brand page). See lib/hubs.js.
    const hubsLib = require('./lib/hubs'); const groups = {};
    for (const c of stock.filter((x) => x.status === 'available')) for (const h of ['/cars/' + slugify(c.make), `/cars/${slugify(c.make)}/${slugify(c.model)}`]) (groups[h] = groups[h] || []).push(c);
    const cityPages = Object.entries(groups).flatMap(([h, cs]) => { const sm = hubsLib.summary(cs); return hubsLib.showCities(sm) ? sm.cities.filter((x) => x.count < sm.count && x.count >= hubsLib.MIN_INDEX).map((x) => `${h}/${x.slug}`) : []; });
    // Brand and model pages with at least hubs.MIN_INDEX cars for sale (pages under hubs.MIN_ADS are listed but carry no ads)
    const makePages = Object.entries(groups).filter(([, cs]) => cs.length >= hubsLib.MIN_INDEX).map(([h]) => h);
    // Price guides (Dec 2026): the index and one page per published model + year
    const guides = await require('./routes/public').priceGuides();
    const guidePages = guides.length ? ['/car-prices', ...guides.map((g) => '/car-prices/' + g.slug)] : [];
    const catPages = catLib.pages().filter((c) => stock.filter((x) => x.status === 'available' && c.test(x)).length >= catLib.MIN_INDEX).map((c) => '/cars/' + c.slug);
    // Seller pages with at least 3 cars for sale, and the page on how sellers are checked (only while the marketplace is on)
    const mkt = settings.current().marketplace;
    const sellerPages = mkt ? (await db.q(`SELECT d.slug FROM dealers d JOIN cars c ON c.dealer_id = d.id AND c.status = 'available'
      WHERE d.id <> 1 AND d.status = 'approved' GROUP BY d.id, d.slug HAVING COUNT(c.id) >= 3`)).map((x) => '/dealers/' + x.slug).concat(['/dealers/join', '/how-we-check-sellers', '/boost-plans']) : [];
    const urls = ['/', '/cars', ...catPages, ...sellerPages, ...(settings.current().swap ? ['/swap'] : []), '/pay-small-small', '/vin-check', ...((await settings.market()).items.length >= settings.MARKET_MIN ? ['/car-market-today'] : []), '/blog', '/about-us', '/contact', '/faqs', '/privacy-policy', '/terms-and-conditions'].concat(makePages, cityPages, guidePages)
      .map((u) => `<url><loc>${config.siteUrl}${u}</loc></url>`)
      .concat(cars.map((c) => `<url><loc>${config.siteUrl}/cars/${c.slug}</loc><lastmod>${d(c.updated_at)}</lastmod>${(c.photos || []).slice(0, 5).map((ph) => `<image:image><image:loc>${config.siteUrl}${xml(ph)}</image:loc></image:image>`).join('')}</url>`))
      .concat(posts.map((p) => `<url><loc>${config.siteUrl}/blog/${p.slug}</loc><lastmod>${d(p.published_at)}</lastmod></url>`));
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls.join('')}</urlset>`);
  } catch (e) { next(e); }
});

// ---------- Old WordPress URLs -> new pages (keeps Google rankings) ----------
const LEGACY = {
  '/about-us/': '/about-us', '/contact-us/': '/contact', '/services/': '/', '/add-car-2/': '/cars', '/cars/': '/cars',
  '/privacy-policy/': '/privacy-policy', '/terms-and-conditions/': '/terms-and-conditions', '/blog/': '/blog', '/faqs/': '/faqs',
  '/privacy-policy-2/': '/privacy-policy', '/privacy-policy-2': '/privacy-policy'
};
if (config.adminPath) LEGACY[config.adminPath + '/'] = config.adminPath;
app.use(async (req, res, next) => {
  if (req.method !== 'GET') return next();
  const p = req.path;
  if (LEGACY[p]) return res.redirect(301, LEGACY[p]);
  // Short addresses people type or say for selling a car go to the sell page (only while the marketplace is on)
  if (/^\/(sell|sell-my-car|sell-your-car|sell-a-car)\/?$/.test(p) && require('./lib/settings').current().marketplace) return res.redirect(301, '/dealers/join');
  // Old WordPress archive pages (/category/maintenance/, /tag/…, /author/…, /page/2/) now live on the guides page
  if (/^\/(category|tag|author)\/[^/]+(\/page\/\d+)?\/?$/.test(p) || /^\/(blog\/)?page\/\d+\/?$/.test(p)) return res.redirect(301, '/blog');
  if (/^\/(feed|comments\/feed)\/?$/.test(p) || p.startsWith('/wp-content/') || p.startsWith('/wp-includes/') || p.startsWith('/wp-admin') || p === '/wp-login.php' || p === '/xmlrpc.php') return res.status(410).type('text/plain').send('Gone');
  // Addresses from the first rebuild: /pages/faqs -> /faqs (articles under /posts/ are handled with the blog below)
  const pg = p.match(/^\/pages\/(about-us|contact|faqs|privacy-policy|terms-and-conditions)\/?$/);
  if (pg) return res.redirect(301, `/${pg[1]}`);
  const m = p.match(/^\/cars\/([a-z0-9-]+)\/$/);
  if (m) return res.redirect(301, `/cars/${m[1]}`);
  const m2 = p.match(/^\/(?:blog\/|posts\/|\d{4}\/\d{2}\/(?:\d{2}\/)?)?([a-z0-9-]+)\/?$/);
  if (m2 && !p.startsWith('/blog/') && p !== '/') {
    try { if (await db.one("SELECT id FROM posts WHERE slug = ? AND status = 'published'", [m2[1]])) return res.redirect(301, `/blog/${m2[1]}`); } catch (_e) { /* fall through */ }
  }
  next();
});

// ---------- React app (with server-rendered meta + content for Google) ----------
app.get('/{*page}', loadUser, async (req, res, next) => {
  try {
    const { status, html, redirect } = await renderPage(req, res.locals.nonce);
    if (redirect) return res.redirect(301, redirect);
    // private: the page embeds the signed-in user's name, so shared caches must never store it
    if (config.adminPath && req.path.replace(/\/+$/, '') === config.adminPath) res.set('X-Robots-Tag', 'noindex, nofollow');
    res.status(status).set('Cache-Control', 'private, no-cache').type('html').send(html);
  } catch (e) { next(e); }
});

// ---------- Errors ----------
app.use((err, req, res, _next) => {
  // Upload limits get a clear message instead of "Something went wrong"
  const UPLOAD = { LIMIT_FILE_SIZE: 'Each photo or file must be under 8 MB.', LIMIT_FILE_COUNT: 'Too many photos at once. Add up to 20 per save; you can add more by editing the car afterwards.',
    LIMIT_UNEXPECTED_FILE: 'Too many photos at once. Add up to 20 per save; you can add more by editing the car afterwards.', LIMIT_FIELD_COUNT: 'Too many fields in the form.' };
  let upload = UPLOAD[err.code] || (err.name === 'MulterError' ? 'The upload could not be read. Try fewer or smaller photos.' : null);
  if (err.code === 'LIMIT_UNEXPECTED_FILE' && err.field && err.field !== 'photos') upload = `Unexpected file in the form (${String(err.field).slice(0, 40)}). Refresh the page and try again.`;
  if (/Unexpected end of form|Request aborted/i.test(err.message || '')) upload = 'The upload was cut off before it finished. Check your internet connection and try again.';
  const status = err.status || (upload ? 400 : 500);
  // Unexpected errors get a short reference code, shown to the user and written to the log next to the cause
  // expose: a planned 5xx with a message meant for the user (e.g. the SMS service is down)
  const ref = status >= 500 && !err.expose ? 'KC-' + require('crypto').randomBytes(3).toString('hex').toUpperCase() : null;
  const msg = upload || (status < 500 || err.expose ? err.message : `Something went wrong (ref ${ref}). Please try again, or send this code to the Korrect Cars team.`);
  if (ref) console.error(new Date().toISOString(), `[${ref}]`, req.method, req.originalUrl, req.user ? `user ${req.user.id}` : 'signed out', err);
  if (ref) require('./lib/alerts').serverError(ref, req, err); // email the team (lib/alerts.js), at most every 15 minutes
  else if (upload) console.warn(new Date().toISOString(), '[upload]', req.method, req.originalUrl, err.code || err.message);
  if (req.originalUrl.startsWith('/api/')) {
    if (ref) return res.status(status).json({ error: msg, ref });
    // Our own error codes (VIN_TAKEN, VIN_INVALID, LIMIT...) travel with the details the page needs
    const extra = /^[A-Z][A-Z_]+$/.test(String(err.code || '')) && !UPLOAD[err.code]
      ? Object.fromEntries(['code', 'canClaim', 'yours', 'carId', 'problems', 'warnings', 'limit'].filter((k) => err[k] !== undefined).map((k) => [k, err[k]])) : {};
    return res.status(status).json({ error: msg, ...extra });
  }
  res.status(status).type('text/plain').send(msg);
});

db.init()
  .then(async () => {
    await require('./lib/settings').load();
    try { const n = await require('./lib/totp').encryptExisting(db); if (n) console.log(`Encrypted ${n} two-step login secret(s)`); } catch (e) { console.warn('2FA secret encryption skipped:', e.message); }
    try { const r = require('./photos').restorePhotos(); if (r.copied || r.missing) console.log('Photos restored from WordPress uploads:', r); } catch (e) { console.warn('Photo restore skipped:', e.message); }
    const c = await db.one('SELECT COUNT(*) AS n FROM cars');
    if (!Number(c.n)) console.log('Seeded live data:', await require('./seed').seed());
    try { const n = await require('./lib/registry').backfill(); if (n) console.log(`VINs registered: ${n} car(s)`); } catch (e) { console.warn('VIN register check skipped:', e.message); }
    server = app.listen(config.port, () => console.log(`Korrect Cars running on port ${config.port}`));
  })
  .catch((e) => { console.error('Database connection failed:', e.message); process.exit(1); });

// Clean stop (Nov 2026). The web server (LiteSpeed) starts a new copy of the app on each deploy and may leave old copies
// running, each holding database connections; the host allows 8 per database user ("Too many connections").
// On SIGTERM/SIGINT a copy stops taking requests, lets the ones in progress finish (10 s at most), closes its
// database connections and exits. scripts/restart-app.sh sends SIGTERM to the old copies after each deploy.
let server = null; let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: finishing requests, closing database connections`);
  setTimeout(() => process.exit(0), 10000).unref();
  const closed = server ? new Promise((done) => { server.close(done); if (server.closeIdleConnections) server.closeIdleConnections(); }) : Promise.resolve();
  closed.then(() => db.close()).catch((e) => console.error('Shutdown:', e.message)).finally(() => { console.log('Stopped cleanly'); process.exit(0); });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = app;
