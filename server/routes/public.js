// API for everyone (mounted at /api): site config, car list and detail, search facets, enquiries (leads),
// Pay Small Small estimate (bnplPlan), blog and pages, and accounts: register, verify email, sign in, reset, two-step codes.
const express = require('express');
const { memo } = require('../lib/memo');
const stepup = require('../lib/stepup');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const config = require('../config');
const catalog = require('../lib/catalog');
const { q, one } = require('../db');
const { validate } = require('../lib/validate');
const { issueSession, clearSession, requireAuth, limiter, isStaff, audit } = require('../lib/security');
const totp = require('../lib/totp');
const settings = require('../lib/settings');

const r = express.Router();
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12); // same work for unknown emails
const PUBLIC_STATUSES = "('available','sold')";

// ---------- Site settings for the client ----------
// Staff-only settings stay off the public config
const publicConfig = () => { const { internalCodes, ...pub } = settings.current(); return pub; }; // eslint-disable-line no-unused-vars
const { cleanCar } = require('../lib/titles');
r.get('/config', (_req, res) => res.json(publicConfig()));
r.get('/catalog', (_req, res) => res.json(catalog));

// ---------- Auth ----------
const crypto = require('crypto');
const mail = require('../lib/mail');
const authLimit = limiter(15, 30, 'Too many attempts. Please wait 15 minutes.');
const mailLimit = limiter(60, 5, 'Too many emails requested. Please wait an hour.');
const sqlTime = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 19).replace('T', ' ');
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

async function makeToken(userId, purpose, ttlMs) {
  const token = crypto.randomBytes(32).toString('hex');
  await q('UPDATE email_tokens SET used_at = NOW() WHERE user_id = ? AND purpose = ? AND used_at IS NULL', [userId, purpose]);
  await q('INSERT INTO email_tokens (user_id, token_hash, purpose, expires_at) VALUES (?, ?, ?, ?)', [userId, sha(token), purpose, sqlTime(ttlMs)]);
  return token;
}
async function useToken(token, purpose) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return null;
  const row = await one('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?', [sha(token), purpose, sqlTime(0)]);
  if (!row) return null;
  await q('UPDATE email_tokens SET used_at = NOW() WHERE id = ?', [row.id]);
  return row;
}
async function sendVerify(user) {
  const token = await makeToken(user.id, 'verify', 24 * 3600 * 1000);
  const t = mail.templates.verify(user.name.split(' ')[0], `${config.siteUrl}/verify-email?token=${token}`);
  await mail.send({ to: user.email, ...t }).catch((e) => console.error('Verify email failed:', e.message));
}

// Register: the account stays inactive until the email link is clicked
r.post('/auth/register', authLimit, validate('register'), async (req, res) => {
  const { name, email, phone, password } = req.valid;
  const existing = await one('SELECT id, name, email, email_verified FROM users WHERE email = ?', [email]);
  if (existing) {
    if (!existing.email_verified) { await sendVerify(existing); return res.status(202).json({ pending: true, email }); }
    return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
  }
  const hash = await bcrypt.hash(password, 12);
  const ins = await q('INSERT INTO users (name, email, phone, password_hash, role, email_verified) VALUES (?, ?, ?, ?, ?, 0)', [name, email, phone, hash, 'user']);
  await sendVerify({ id: ins.insertId, name, email });
  res.status(201).json({ pending: true, email });
});

r.post('/auth/verify', authLimit, async (req, res) => {
  const row = await useToken(req.body && req.body.token, 'verify');
  if (!row) return res.status(400).json({ error: 'This link has expired or was already used. Sign in to get a new one.' });
  await q('UPDATE users SET email_verified = 1 WHERE id = ?', [row.user_id]);
  const user = await one('SELECT * FROM users WHERE id = ?', [row.user_id]);
  if (!user || user.disabled) return res.status(400).json({ error: 'This account is not available.' });
  mail.send({ to: user.email, ...mail.templates.verified(user.name.split(' ')[0]) }).catch((e) => console.error('Welcome email failed:', e.message));
  issueSession(res, user);
  res.json({ user: publicUser(user) });
});

r.post('/auth/resend', mailLimit, async (req, res) => {
  const email = String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 120);
  const user = email && await one('SELECT id, name, email, email_verified, disabled FROM users WHERE email = ?', [email]);
  if (user && !user.email_verified && !user.disabled) await sendVerify(user);
  res.json({ ok: true }); // same answer either way, so emails cannot be probed
});

r.post('/auth/login', authLimit, validate('login'), async (req, res) => {
  const { email, password } = req.valid;
  const user = await one('SELECT * FROM users WHERE email = ?', [email]);
  const fail = () => res.status(400).json({ error: 'Email or password is incorrect.' });
  if (!user || user.disabled) { await bcrypt.compare(password, DUMMY_HASH); return fail(); }
  if (user.lock_until && new Date(String(user.lock_until).replace(' ', 'T') + (String(user.lock_until).endsWith('Z') ? '' : 'Z')) > new Date()) {
    return res.status(423).json({ error: 'Account locked after too many attempts. Try again in 15 minutes, or reset your password.' });
  }
  if (!(await bcrypt.compare(password, user.password_hash))) {
    const n = (user.failed_logins || 0) + 1;
    if (n >= 5) await q('UPDATE users SET failed_logins = 0, lock_until = ? WHERE id = ?', [sqlTime(15 * 60 * 1000), user.id]);
    else await q('UPDATE users SET failed_logins = ? WHERE id = ?', [n, user.id]);
    return fail();
  }
  await q('UPDATE users SET failed_logins = 0, lock_until = NULL WHERE id = ?', [user.id]);
  if (!user.email_verified) return res.status(403).json({ error: 'Please confirm your email first. Check your inbox (and spam folder) for the link.', unverified: true });
  // Sellers: an emailed code first when the sign-in looks unusual (new device, wrong passwords, outside Nigeria)
  const reason = isStaff(user) ? null : await stepup.riskReason(req, user, user.failed_logins || 0);
  if (reason) {
    await stepup.sendCode(user, reason);
    const ticket = jwt.sign({ sub: user.id, p: 'stepup' }, config.jwtSecret, { expiresIn: 600 });
    return res.status(202).json({ code: 'STEP_UP', ticket, email: user.email.replace(/^(.).*(@.*)$/, '$1•••$2'), reason });
  }
  issueSession(res, user);
  res.json({ user: await withDealer(publicUser(user)) });
});
// Second half of an unusual sign-in: the emailed code. The browser is then trusted for 90 days.
r.post('/auth/login/code', authLimit, async (req, res) => {
  let t; try { t = /** @type {any} */ (jwt.verify(String((req.body && req.body.ticket) || ''), config.jwtSecret)); } catch (_e) { t = null; }
  if (!t || t.p !== 'stepup') return res.status(400).json({ error: 'This sign-in has expired. Please sign in again.', restart: true });
  const user = await one('SELECT * FROM users WHERE id = ?', [t.sub]);
  if (!user || user.disabled) return res.status(400).json({ error: 'This sign-in has expired. Please sign in again.', restart: true });
  if (!(await stepup.checkCode(user.id, String((req.body && req.body.code) || '').replace(/\D/g, '')))) return res.status(400).json({ error: 'That code is wrong or has expired.' });
  await stepup.trust(req, res, user);
  issueSession(res, user);
  res.json({ user: await withDealer(publicUser(user)) });
});

// Forgot / reset password
r.post('/auth/forgot', mailLimit, async (req, res) => {
  const email = String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 120);
  const user = email && await one('SELECT id, name, email, disabled FROM users WHERE email = ?', [email]);
  if (user && !user.disabled) {
    const token = await makeToken(user.id, 'reset', 3600 * 1000);
    mail.send({ to: user.email, ...mail.templates.reset(user.name.split(' ')[0], `${config.siteUrl}/reset-password?token=${token}`) }).catch((e) => console.error('Reset email failed:', e.message));
  }
  res.json({ ok: true });
});
r.post('/auth/reset', authLimit, async (req, res) => {
  const pw = String((req.body && req.body.password) || '');
  if (pw.length < 8 || pw.length > 128 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return res.status(400).json({ error: 'Use at least 8 characters, with a letter and a number.' });
  const row = await useToken(req.body.token, 'reset');
  if (!row) return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });
  // Clicking the emailed link also proves the email address
  await q('UPDATE users SET password_hash = ?, token_version = token_version + 1, failed_logins = 0, lock_until = NULL, email_verified = 1 WHERE id = ?', [await bcrypt.hash(pw, 12), row.user_id]);
  const user = await one('SELECT * FROM users WHERE id = ?', [row.user_id]);
  // A reset logs every other device out of the seller check: only this browser (which just used the emailed link) is trusted
  await stepup.forgetDevices(user.id);
  await stepup.trust(req, res, user, { quiet: true });
  mail.send({ to: user.email, ...mail.templates.passwordChanged(user.name.split(' ')[0]) }).catch(() => {});
  issueSession(res, user);
  res.json({ user: publicUser(user) });
});

r.post('/auth/logout', (_req, res) => { clearSession(res); res.json({ ok: true }); });
r.post('/auth/logout-all', requireAuth, async (req, res) => {
  await q('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [req.user.id]);
  clearSession(res); res.json({ ok: true });
});
r.get('/auth/me', async (req, res) => res.json({ user: req.user ? await withDealer(publicUser(req.user, req.mfa)) : null }));

// ---------- Two-step login for staff ----------
const codeLimit = limiter(15, 10, 'Too many codes tried. Please wait 15 minutes.');
const staffOnly = (req, res, next) => (isStaff(req.user) ? next() : res.status(403).json({ error: 'Only staff accounts use two-step login.' }));
r.post('/auth/2fa/setup', requireAuth, staffOnly, async (req, res) => {
  if (req.user.totp_enabled) return res.status(400).json({ error: 'Two-step login is already on. Ask the owner to reset it if you changed phones.' });
  const secret = totp.newSecret();
  await q('UPDATE users SET totp_secret = ? WHERE id = ?', [totp.seal(secret), req.user.id]);
  res.json({ secret, url: totp.otpauthUrl(secret, req.user.email) });
});
r.post('/auth/2fa/enable', codeLimit, requireAuth, staffOnly, async (req, res) => {
  const u = await one('SELECT id, totp_secret, totp_enabled FROM users WHERE id = ?', [req.user.id]);
  if (u.totp_enabled) return res.status(400).json({ error: 'Two-step login is already on.' });
  if (!totp.verify(totp.open(u.totp_secret), req.body && req.body.code)) return res.status(400).json({ error: 'That code is not right. Check the time on your phone and try the newest code.' });
  const codes = totp.newRecoveryCodes();
  await q('UPDATE users SET totp_enabled = 1, recovery_codes = ? WHERE id = ?', [JSON.stringify(codes.map(totp.hashCode)), u.id]);
  await audit(req, 'Turned on two-step login', req.user.email);
  const user = await one('SELECT * FROM users WHERE id = ?', [u.id]);
  issueSession(res, user, { mfa: true });
  res.json({ user: publicUser(user, true), recoveryCodes: codes });
});
r.post('/auth/2fa/verify', codeLimit, requireAuth, staffOnly, async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!u.totp_enabled) return res.status(400).json({ error: 'Set up two-step login first.' });
  const code = String((req.body && req.body.code) || '').trim();
  let ok = totp.verify(totp.open(u.totp_secret), code);
  if (!ok && /^[a-z0-9]{5}-?[a-z0-9]{5}$/i.test(code)) { // a one-time backup code
    const hashes = Array.isArray(u.recovery_codes) ? u.recovery_codes : [];
    const h = totp.hashCode(code);
    if (hashes.includes(h)) { ok = true; await q('UPDATE users SET recovery_codes = ? WHERE id = ?', [JSON.stringify(hashes.filter((x) => x !== h)), u.id]); await audit(req, 'Used a backup code', `${u.email}, ${hashes.length - 1} left`); }
  }
  if (!ok) { await audit(req, 'Wrong two-step code', u.email); return res.status(400).json({ error: 'That code is not right. Try the newest code in your authenticator app.' }); }
  issueSession(res, u, { mfa: true });
  res.json({ user: publicUser(u, true) });
});

// Partner dealers: the header shows "My dealer page" instead of "For dealers" (Korrect Cars itself is dealer 1, run from the staff area)
async function withDealer(out) {
  if (!out || isStaff(out)) return out;
  const d = await one('SELECT d.status, d.slug, d.kind FROM dealer_members m JOIN dealers d ON d.id = m.dealer_id WHERE m.user_id = ? AND d.id <> 1 ORDER BY m.id LIMIT 1', [out.id]).catch(() => null);
  if (d) out.dealer = { status: d.status, slug: d.slug, kind: d.kind || 'business' };
  return out;
}
function publicUser(u, mfa = false) {
  const out = { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, verified: !!u.verified };
  if (isStaff(u)) out.twofa = { enabled: !!u.totp_enabled, ok: !!(u.totp_enabled && mfa) };
  return out;
}

// ---------- Cars ----------
function facets() { return memo('cars:facets', facetsFromDb); }
async function facetsFromDb() {
  const rows = await q(`SELECT DISTINCT make, model, body FROM cars WHERE status IN ${PUBLIC_STATUSES} ORDER BY make, model, body`);
  const makes = {};
  for (const x of rows) { ((makes[x.make] = makes[x.make] || {})[x.model] = makes[x.make][x.model] || []).push(x.body); }
  const p = await one(`SELECT MIN(CASE WHEN price > 0 THEN price END) AS min, MAX(price) AS max, MIN(year) AS ymin, MAX(year) AS ymax FROM cars WHERE status IN ${PUBLIC_STATUSES}`);
  return { makes, price: { min: Number(p && p.min) || 0, max: Number(p && p.max) || 0 }, year: { min: Number(p && p.ymin) || 0, max: Number(p && p.ymax) || 0 } };
}
r.get('/cars/facets', async (_req, res) => res.json(await facets()));

// Lists carry only Korrect Cars' number. A partner seller's own number is shown on their car's page alone; from a
// list, "WhatsApp" goes through /api/wa/:slug, which looks the number up when tapped (so it is not in the page).
const SELLER = ', (SELECT d.business_name FROM dealers d WHERE d.id = cars.dealer_id) AS seller'
  + ", (SELECT CASE WHEN d.id <> 1 AND COALESCE(NULLIF(d.whatsapp, ''), d.phone, '') <> '' THEN 1 ELSE 0 END FROM dealers d WHERE d.id = cars.dealer_id) AS seller_contact"
  // What kind of seller (badge): dealer = Verified Dealer (CAC checked), verified = Verified Seller (ID checked),
  // private = Private Seller, not verified by Korrect Cars. Cars with no dealer are Korrect Cars' own stock (a dealer).
  + ", (SELECT CASE WHEN d.kind = 'personal' THEN CASE WHEN d.status = 'approved' THEN 'verified' ELSE 'private' END ELSE 'dealer' END FROM dealers d WHERE d.id = cars.dealer_id) AS seller_type"
  // The seller's public page (dealers and Verified Sellers only; Korrect Cars' own stock and private sellers have none)
  + ", (SELECT CASE WHEN d.id <> 1 AND d.status = 'approved' THEN d.slug END FROM dealers d WHERE d.id = cars.dealer_id) AS seller_slug";
// The car's own place (staff-set) or else its dealer's. Used for the car's town, the state and LGA filters and alerts.
const CAR_STATE = "COALESCE(NULLIF(cars.state, ''), (SELECT d.state FROM dealers d WHERE d.id = cars.dealer_id))";
const CAR_LGA = "CASE WHEN NULLIF(cars.state, '') IS NOT NULL THEN cars.lga ELSE (SELECT d.lga FROM dealers d WHERE d.id = cars.dealer_id) END";
const CAR_COLS = 'id, slug, title, make, model, body, trim_level, year, price, old_price, mileage, engine, transmission, drivetrain, fuel, color, interior, car_condition, location, photos, status, featured, created_at, boost_until, boost_rank'
  // A car is where its dealer is, unless staff gave the car its own place (cars.state/lga: e.g. a supplier's cars in Abuja on Korrect Cars' account)
  + ', ' + CAR_STATE + ' AS state, ' + CAR_LGA + ' AS lga'
  // Who sells it, and how buyers reach them (their WhatsApp and phone from sign-up)
  + SELLER;
const STOCK_MAX = 2000;
// Boosted cars (a paid plan): "Featured" on the card and first in the recommended order, while boost_until is ahead
const boostNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const toDate = (v) => (v instanceof Date ? v : new Date(String(v).replace(' ', 'T') + (/Z$|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')));
function boostFlag(c) {
  if (!c) return c;
  c.boosted = !!(c.boost_until && c.status === 'available' && toDate(c.boost_until) > new Date()) ? Number(c.boost_rank) || 1 : 0;
  delete c.boost_until; delete c.boost_rank;
  return c;
}
// The whole public stock (limit=all and no filters) is kept in memory briefly: see lib/memo.js
function listCars(query = {}) {
  const keys = Object.keys(query || {}).filter((k) => query[k] !== undefined && query[k] !== '');
  if (keys.length === 1 && keys[0] === 'limit' && query.limit === 'all') return memo('cars:all', () => listCarsFromDb({ limit: 'all' }));
  return listCarsFromDb(query);
}
async function listCarsFromDb(query = {}) {
  const where = [`status IN ${PUBLIC_STATUSES}`]; const p = [];
  const add = (sql, v) => { where.push(sql); p.push(v); };
  const { make, model, body, condition, minPrice, maxPrice, yearMin, yearMax, sort, featured, search, limit, state, lga, verified, dealer } = query;
  if (dealer) add("dealer_id IN (SELECT id FROM dealers WHERE slug = ? AND status = 'approved' AND id <> 1)", String(dealer).slice(0, 120));
  if (verified === '1') where.push("(dealer_id IS NULL OR dealer_id NOT IN (SELECT id FROM dealers WHERE kind = 'personal' AND status <> 'approved'))");
  if (make) add('make = ?', String(make));
  if (model) add('model = ?', String(model));
  if (body) add('body = ?', String(body));
  if (condition) add('car_condition = ?', String(condition));
  if (state) add(`${CAR_STATE} = ?`, String(state));
  if (lga) add(`${CAR_LGA} = ?`, String(lga));
  if (featured === '1') { where.push("(featured = 1 OR boost_until > ?) AND status = 'available'"); p.push(boostNow()); }
  if (minPrice) add('price >= ?', Math.max(1, Number(minPrice) || 0));
  if (maxPrice) add('price > 0 AND price <= ?', Number(maxPrice) || 1e12);
  if (yearMin) add('year >= ?', Number(yearMin) || 0);
  if (yearMax) add('year <= ?', Number(yearMax) || 9999);
  if (search) add('title LIKE ?', '%' + String(search).slice(0, 60).replace(/[%_\\]/g, '\\$&') + '%');
  const sorts = { 'price-asc': '(price = 0) ASC, price ASC', 'price-desc': 'price DESC', 'year-desc': 'year DESC, price DESC', newest: 'created_at DESC' };
  // limit=all: the whole public stock for the cars pages, which filter it in the browser and show 24 at a time
  // ("Show more"). Card fields only, so it stays small; past about 1,000 cars, move the filters to the server.
  const lim = limit === 'all' ? STOCK_MAX : Math.min(Math.max(Number(limit) || 60, 1), 100);
  return (await q(`SELECT ${CAR_COLS} FROM cars WHERE ${where.join(' AND ')} ORDER BY (status = 'sold') ASC, ${sorts[sort] || 'price DESC'} LIMIT ${lim}`, p)).map((c) => { const x = boostFlag(cleanCar(c)); if (Array.isArray(x.photos) && x.photos.length > 8) x.photos = x.photos.slice(0, 8); return x; });
}
r.get('/cars', async (req, res) => res.json({ cars: await listCars(req.query) }));

async function carDetail(slug) {
  // Customers see cars for sale, reserved and sold; hidden cars and partner cars waiting for approval stay private
  let car = await one("SELECT * FROM cars WHERE slug = ? AND status IN ('available','reserved','sold')", [String(slug)]);
  let moved = false;
  if (!car) { car = await one("SELECT * FROM cars WHERE old_slug = ? AND status IN ('available','reserved','sold')", [String(slug)]); moved = !!car; } // old web address
  if (!car) { // any earlier address (car_slug_history, Dec 2026: addresses now end with the stock number, e.g. -kc104)
    const h = await one('SELECT car_id FROM car_slug_history WHERE slug = ?', [String(slug)]).catch(() => null);
    if (h) { car = await one("SELECT * FROM cars WHERE id = ? AND status IN ('available','reserved','sold')", [h.car_id]); moved = !!car; }
  }
  if (!car) return null;
  const similar = await q(`SELECT id, slug, title, make, model, body, year, price, old_price, mileage, photos, status${SELLER} FROM cars
    WHERE id <> ? AND status = 'available' AND (body = ? OR make = ?) ORDER BY ABS(price - ?) LIMIT 3`, [car.id, car.body, car.make, car.price]);
  // Who sells it: buyers pay this business, so the car page names it (the "Stay safe" note)
  const seller = car.dealer_id ? await one('SELECT id, slug, business_name, whatsapp, phone, state, lga, kind, status FROM dealers WHERE id = ?', [car.dealer_id]) : null;
  car.seller_type = !seller || seller.kind !== 'personal' ? 'dealer' : seller.status === 'approved' ? 'verified' : 'private';
  car.seller_slug = seller && seller.id !== 1 && seller.status === 'approved' ? seller.slug : null;
  car.seller = (seller && seller.business_name) || 'Korrect Cars';
  // The car lot it is at (migration 020): its name and address, and its own number when it has one
  const lot = car.lot_id ? await one("SELECT id, name, state, lga, address, phone, whatsapp, status FROM dealer_lots WHERE id = ? AND status = 'active'", [car.lot_id]).catch(() => null) : null;
  const reach = require('../lib/lots').contactFor(seller, seller && seller.id !== 1 ? lot : null);
  car.seller_whatsapp = reach.whatsapp; car.seller_phone = reach.phone;
  car.lot = lot && seller && seller.id !== 1 ? { name: lot.name, address: lot.address, state: lot.state, lga: lot.lga } : null;
  // The car's own place if staff set one, else its seller's
  if (car.state) car.lga = car.lga || null; else { car.state = (seller && seller.state) || null; car.lga = (seller && seller.lga) || null; }
  for (const k of ['vin', 'old_slug', 'vin_photo', 'vehicle_id_ref', 'live_key', 'created_by', 'reviewed_by', 'reviewed_at', 'lot_id']) delete car[k]; // staff only
  boostFlag(cleanCar(car)); similar.forEach(cleanCar);
  return moved ? { car, similar, movedTo: car.slug } : { car, similar };
}
// WhatsApp from a car card: opens a chat with the car's seller (their own number, or Korrect Cars' for our stock)
r.get('/wa/:slug', async (req, res) => {
  let car = await one("SELECT id, dealer_id, lot_id FROM cars WHERE slug = ? AND status IN ('available','reserved')", [String(req.params.slug)]);
  if (!car) { const h = await one('SELECT car_id FROM car_slug_history WHERE slug = ?', [String(req.params.slug)]).catch(() => null); if (h) car = await one("SELECT id, dealer_id, lot_id FROM cars WHERE id = ? AND status IN ('available','reserved')", [h.car_id]); }
  const d = car && car.dealer_id ? await one('SELECT id, whatsapp, phone FROM dealers WHERE id = ?', [car.dealer_id]) : null;
  const lot = d && d.id !== 1 && car.lot_id ? await one("SELECT whatsapp, phone, status FROM dealer_lots WHERE id = ? AND status = 'active'", [car.lot_id]).catch(() => null) : null;
  const st = require('../lib/settings').current();
  const num = String((d && d.id !== 1 && require('../lib/lots').contactFor(d, lot).whatsapp) || st.whatsapp || config.whatsapp).replace(/\D/g, '').replace(/^0/, '234');
  res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex');
  res.redirect(302, `https://wa.me/${num}?text=${encodeURIComponent(String(req.query.text || 'Hello').slice(0, 500))}`);
});
r.get('/cars/:slug', async (req, res) => {
  const d = await carDetail(req.params.slug);
  if (!d) return res.status(404).json({ error: 'Car not found' });
  res.json(d); // views are counted by the page itself (POST /cars/:id/view), so visits from Google and WhatsApp count too
});
// Buyer insights (lib/insights.js): a WhatsApp tap on a car, and a filter search on the car lists
r.post('/cars/:id/wa', limiter(10, 120), async (req, res) => {
  if (!/^\d{1,10}$/.test(String(req.params.id))) return res.status(400).json({ error: 'Bad car' });
  res.json({ ok: true, result: await require('../lib/insights').recordWaTap(req, Number(req.params.id), String((req.body && req.body.place) || '')) });
});
r.post('/searches', limiter(10, 60), async (req, res) => {
  const b = req.body || {};
  res.json({ ok: true, result: await require('../lib/insights').recordSearch(req, b.filters, b.results) });
});
// Public page views for the staff dashboard (lib/pageviews.js); ref = where the visitor came from, or 'internal'
r.post('/pv', limiter(10, 300), async (req, res) => {
  const b = req.body || {};
  res.json({ ok: true, result: await require('../lib/pageviews').record(req, b.path, b.ref) });
});
r.post('/cars/:id/view', limiter(10, 120), async (req, res) => {
  if (!/^\d{1,10}$/.test(String(req.params.id))) return res.status(400).json({ error: 'Bad car' });
  res.json({ ok: true, result: await require('../lib/views').count(req, Number(req.params.id)) });
});

// ---------- Enquiries (viewing, offer, Pay Small Small, contact) ----------

// ---------- Public seller pages (/dealers/:slug): approved dealers and Verified Sellers ----------
// Not Korrect Cars itself (the whole site is its page) and not private sellers (we have not checked who they are).
// Search engines index a page only once the seller has 3 cars for sale (thin pages stay out).
const SELLER_INDEX_MIN = 3;
async function sellerPage(slug) {
  const d = await one(`SELECT id, slug, kind, business_name, state, lga, address, about, whatsapp, phone, verified_at, created_at, logo_key
    FROM dealers WHERE slug = ? AND status = 'approved' AND id <> 1`, [String(slug).slice(0, 120)]);
  if (!d) return null;
  const cars = await listCars({ dealer: d.slug, limit: 'all' });
  const sold = Number((await one("SELECT COUNT(*) AS n FROM cars WHERE dealer_id = ? AND status = 'sold'", [d.id])).n) || 0;
  const live = cars.filter((c) => c.status === 'available').length;
  // Car lots (migration 020): where the dealer's cars are, with how many are for sale at each
  const lotRows = d.kind === 'personal' ? [] : await q("SELECT id, name, state, lga, address, phone, whatsapp FROM dealer_lots WHERE dealer_id = ? AND status = 'active' ORDER BY id", [d.id]).catch(() => []);
  const atLot = await q("SELECT lot_id, COUNT(*) AS n FROM cars WHERE dealer_id = ? AND status = 'available' GROUP BY lot_id", [d.id]).catch(() => []);
  const nAt = Object.fromEntries(atLot.map((r) => [r.lot_id == null ? 0 : Number(r.lot_id), Number(r.n) || 0]));
  const lotsOut = lotRows.length ? [{ id: 0, name: 'Main address', state: d.state, lga: d.lga, address: d.address, whatsapp: d.whatsapp, phone: d.phone, cars: nAt[0] || 0 },
    ...lotRows.map((l) => ({ id: Number(l.id), name: l.name, state: l.state, lga: l.lga, address: l.address, whatsapp: l.whatsapp || d.whatsapp, phone: l.phone || d.phone, cars: nAt[Number(l.id)] || 0 }))].filter((l) => l.id !== 0 || l.cars > 0) : [];
  const lotOf = Object.fromEntries((await q('SELECT id, lot_id FROM cars WHERE dealer_id = ?', [d.id])).map((r) => [Number(r.id), r.lot_id == null ? 0 : Number(r.lot_id)]));
  for (const c of cars) c.lot = lotOf[Number(c.id)] || 0;
  return {
    seller: { slug: d.slug, kind: d.kind || 'business', type: d.kind === 'personal' ? 'verified' : 'dealer', name: d.business_name, state: d.state, lga: d.lga,
      address: d.kind === 'personal' ? null : d.address, about: d.about, whatsapp: d.whatsapp, phone: d.phone,
      logo: d.kind === 'personal' ? null : d.logo_key || null, verifiedAt: d.verified_at, joinedAt: d.created_at, carsForSale: live, carsSold: sold, indexable: live >= SELLER_INDEX_MIN, lots: lotsOut },
    cars
  };
}
r.get('/dealers/:slug', async (req, res) => {
  const d = settings.current().marketplace ? await sellerPage(req.params.slug) : null;
  if (!d) return res.status(404).json({ error: 'Seller not found' });
  res.json(d);
});

// "Report this listing": anyone may report (signed in or not); staff see it in "Reported listings"
r.post('/cars/:id/report', limiter(60, 10, 'Too many reports from this connection. Please call us instead.'), async (req, res) => {
  if (!/^\d{1,10}$/.test(String(req.params.id))) return res.status(404).json({ error: 'Car not found' });
  const car = await one("SELECT id FROM cars WHERE id = ? AND status IN ('available','reserved','sold')", [req.params.id]);
  if (!car) return res.status(404).json({ error: 'Car not found' });
  const reports = require('../lib/reports');
  const reason = String((req.body && req.body.reason) || '');
  if (!reports.REASONS[reason]) return res.status(400).json({ error: 'Choose what is wrong with this listing.', field: 'reason' });
  const details = String((req.body && req.body.details) || '').trim().slice(0, 600);
  if (reason === 'other' && details.length < 5) return res.status(400).json({ error: 'Tell us briefly what is wrong.', field: 'details' });
  await reports.report({ carId: car.id, reason, details, userId: req.user && req.user.id, ip: String(req.ip || '').slice(0, 60) });
  res.json({ ok: true }); // the same answer for a repeat report, so it cannot be used to probe
});

r.post('/enquiries', limiter(60, 8, 'Too many messages sent. Please call or WhatsApp us instead.'), validate('enquiry'), async (req, res) => {
  const v = req.valid;
  if (v.website) return res.json({ ok: true }); // honeypot
  let carId = null; let bnpl = [null, null, null]; let seller = null;
  if (v.car) {
    const car = await one('SELECT id, price, title, slug, dealer_id, car_condition FROM cars WHERE id = ?', [v.car]);
    if (!car) return res.status(400).json({ error: 'Car not found' });
    carId = car.id;
    // Viewings, offers and questions on another seller's car go to that seller; Pay Small Small stays with
    // Korrect Cars (we work with the credit partners). Staff always keep a copy in Leads.
    if (car.dealer_id && Number(car.dealer_id) !== 1 && v.type !== 'bnpl') seller = car;
    if (v.type === 'bnpl' && Number(car.price) > 0) {
      const plan = bnplPlan(Number(car.price), v.deposit, v.months, car.car_condition);
      bnpl = [plan.deposit, plan.months, plan.monthly];
    }
  }
  // Signed-in customers can follow the request in My account
  const userId = req.user ? req.user.id : null;
  await q(`INSERT INTO enquiries (car_id, type, name, phone, email, message, offer_amount, preferred_date, bnpl_deposit, bnpl_months, bnpl_monthly, user_id, dealer_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [carId, v.type, v.name, v.phone, v.email || null, v.message || null, v.offerAmount || null, v.preferredDate || null, ...bnpl, userId, seller ? seller.dealer_id : null]);
  if (seller) require('../lib/leads').tellSeller(seller, v).catch((e) => console.error('Seller lead email failed:', e.message));
  res.status(201).json({ ok: true, tracked: !!userId, seller: seller ? true : undefined });
});

// Pay Small Small: minimum deposit, then a flat markup on the balance spread over the months.
// The longest plan depends on the car: brand-new cars up to bnpl.maxMonths (4 years), used cars (tokunbo,
// Nigerian used, or no condition given) up to bnpl.usedMaxMonths (2 years), as our credit partners allow (Nov 2026).
const isNewCar = (condition) => /^\s*(brand[\s-]*)?new\s*$/i.test(String(condition || ''));
const bnplMaxMonths = (condition, b = settings.current().bnpl) => (isNewCar(condition) ? b.maxMonths : Math.min(b.maxMonths, b.usedMaxMonths || b.maxMonths));
function bnplPlan(price, depositIn, monthsIn, condition) {
  const b = settings.current().bnpl;
  const months = Math.min(bnplMaxMonths(condition, b), Math.max(b.minMonths, Math.round(monthsIn || b.minMonths)));
  const minDep = Math.ceil(price * b.minDeposit / 100);
  const deposit = Math.min(price, Math.max(minDep, Math.round(depositIn || 0)));
  const balance = price - deposit;
  const repay = Math.round(balance * (1 + b.markup / 100));
  return { deposit, months, balance, repay, monthly: Math.ceil(repay / months), total: deposit + repay, extra: deposit + repay - price };
}
r.get('/bnpl/quote', (req, res) => {
  const price = Number(req.query.price);
  if (!(price > 0)) return res.status(400).json({ error: 'Enter a car price' });
  res.json(bnplPlan(price, Number(req.query.deposit), Number(req.query.months), String(req.query.condition || '')));
});

// ---------- Blog and pages ----------
// Public guide fields (staff notes such as own_input stay private)
const PUBLIC_POST_COLS = 'id, slug, title, excerpt, content, image, category, published_at, updated_at, author, author_bio, seo_title, seo_desc, sources, image_credit, image_source';

// Free VIN checker: factory details from NHTSA, plus our cars of the same make and model
r.get('/vin/:vin', limiter(10, 30, 'Too many VIN checks. Please wait a few minutes.'), async (req, res) => {
  // Japanese home-market cars carry a chassis (frame) number instead of a 17-character VIN
  const id = require('../lib/vehicle-id').check(req.params.vin);
  if (id.type === 'chassis') {
    const basics = require('../lib/vin-prefill').prefill(id.value, {}, { chassis: true });
    return res.json({ vin: id.value, valid: false, chassis: true, inStock: [], basics: basics.model ? basics : undefined,
      message: basics.model ? 'This is a Japanese chassis (frame) number. Its model code tells us the model and engine below. There is no free online record of the year or history for these: send it to us on WhatsApp and we will check it for you.'
        : 'This looks like a Japanese chassis (frame) number, not a 17-character VIN. Japanese home-market cars use these, and there is no free online record for them. Send it to us on WhatsApp and we will check it for you.' });
  }
  const d = await require('../lib/vin').decode(req.params.vin);
  if (!d.valid) return res.json({ ...d, inStock: [] });
  // Not in the US database (common for European, Gulf, Chinese or Japanese-market cars): what the VIN itself says
  if (!d.found) return res.json({ ...d, basics: require('../lib/vin-prefill').prefill(d.vin, {}), inStock: [] });
  const inStock = (await listCars({ limit: 100, make: d.make })).filter((c) => c.status === 'available' && (!d.model || c.model.toLowerCase() === d.model.toLowerCase())).slice(0, 4);
  res.json({ ...d, inStock });
});

// Nigeria car market today: only shown once staff have entered enough figures
r.get('/market', async (_req, res) => {
  const s = require('../lib/settings'); const m = await s.market();
  if (m.items.length < s.MARKET_MIN) return res.status(404).json({ error: 'Not found' });
  res.json(m);
});

r.get('/posts', async (req, res) => {
  const lim = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  res.json({ posts: await q(`SELECT slug, title, excerpt, image, category, published_at, updated_at FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT ${lim}`) });
});
r.get('/posts/:slug', async (req, res) => {
  const post = await one(`SELECT ${PUBLIC_POST_COLS} FROM posts WHERE slug = ? AND status = 'published'`, [String(req.params.slug)]);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const more = await q("SELECT slug, title, image, published_at FROM posts WHERE id <> ? AND status = 'published' ORDER BY published_at DESC LIMIT 3", [post.id]);
  res.json({ post, more });
});
r.get('/pages/:slug', async (req, res) => {
  const page = await one('SELECT slug, title, content FROM pages WHERE slug = ?', [String(req.params.slug)]);
  if (!page) return res.status(404).json({ error: 'Page not found' });
  res.json({ page });
});

// ---------- Price guides: /car-prices and /car-prices/2015-toyota-camry (Dec 2026, see lib/price-guides.js) ----------
const pg = require('../lib/price-guides');
async function priceGuides() {
  return (await q("SELECT * FROM car_price_guides WHERE status = 'published' ORDER BY make, model, year").catch(() => [])).map(pg.fromRow);
}
async function priceGuideDetail(slug) {
  const row = await one("SELECT * FROM car_price_guides WHERE slug = ? AND status = 'published'", [String(slug)]).catch(() => null);
  if (!row) return null;
  const b = settings.current().bnpl;
  return pg.detail(pg.fromRow(row), { cars: await listCars({ limit: 'all' }), all: await priceGuides(), plan: (x) => bnplPlan(x, 0, 24, 'Used'), minPrice: Number(b.minPrice) || 0 });
}
r.get('/car-prices', async (_req, res) => res.json({ guides: await priceGuides() }));
r.get('/car-prices/:slug', async (req, res) => {
  const d = await priceGuideDetail(req.params.slug);
  if (!d) return res.status(404).json({ error: 'Price guide not found' });
  res.json(d);
});

module.exports = r;
Object.assign(module.exports, { priceGuides, priceGuideDetail, sellerPage, SELLER_INDEX_MIN, bnplPlan, bnplMaxMonths, isNewCar, publicConfig, facets, listCars, carDetail, publicUser, withDealer, PUBLIC_POST_COLS });
