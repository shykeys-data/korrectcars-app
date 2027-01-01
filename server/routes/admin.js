// Staff API (mounted at /api/admin). Every route checks the role and the two-step code through requireStaff():
// carTeam = admin, sales, editor (cars); salesTeam = admin, sales (leads, swaps, private files);
// contentTeam = admin, editor (blog); adminOnly = users, settings, audit, deleting cars.
// Staff actions are written to the audit table.
const express = require('express');
const fs = require('fs');
const path = require('path');
const { q, one, J } = require('../db');
const { validate, list } = require('../lib/validate');
const registry = require('../lib/registry');
const { requireStaff, audit } = require('../lib/security');
const settings = require('../lib/settings');
const seo = require('../lib/seo');
const searches = require('../lib/searches');
const carAlerts = require('../lib/car-alerts');
const MAX_PHOTOS = 20; // photos per save (more can be added by editing the car)
const { memory, save, discard, PRIVATE_DIR } = require('../lib/uploads');

const r = express.Router();
const MAX_ADMINS = 3;
// Who can do what: admin = Administrator (everything, up to 3 people); sales = leads, swaps, edit cars; editor = cars and blog
const adminOnly = requireStaff('admin');
const salesTeam = requireStaff('admin', 'sales');
const carTeam = requireStaff('admin', 'sales', 'editor');
const contentTeam = requireStaff('admin', 'editor');
const isId = (s) => /^\d{1,10}$/.test(String(s));
const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);

r.use(requireStaff('admin', 'sales', 'editor'));

// What buyers filter for, searches that found nothing, and WhatsApp taps per car (lib/insights.js)
r.get('/insights', salesTeam, async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  res.json(await require('../lib/insights').report(days));
});
// Send the monthly seller reports for a month now (they also go out by themselves on the 1st); each seller gets a month's report once
r.post('/seller-reports', salesTeam, async (req, res) => {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String((req.body && req.body.month) || '')) ? req.body.month : require('../lib/dealer-report').previousMonth();
  const sent = await require('../lib/dealer-report').sendReports({ month });
  await audit(req, 'Sent monthly seller reports', `${month}: ${sent} sent`);
  res.json({ month, sent });
});
r.use('/dealers', require('./admin-dealers')); // every staff role may review dealers (owner decision, Nov 2026)
r.use('/listings', require('./admin-listings')); // cars to check (private sellers) and reported listings

// The full overview (lib/dashboards.js): trends, leads, stock health, traffic and the staff to-do list. Lead figures are for sales and admins.
r.get('/dashboard', async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const d = await require('../lib/dashboards').staff(days);
  if (!['admin', 'sales', 'moderator'].includes(req.user.role)) { d.leads = null; d.todo = d.todo.filter((t) => !['leads', 'leadsNew', 'pss', 'boosts', 'swap'].includes(t.key)); }
  res.json(d);
});
r.get('/stats', async (req, res) => {
  const c = async (sql, p) => Number((await one(sql, p)).n) || 0;
  res.json({
    carsAvail: await c("SELECT COUNT(*) AS n FROM cars WHERE status = 'available'"),
    carsSold: await c("SELECT COUNT(*) AS n FROM cars WHERE status = 'sold'"),
    pendingListings: await c("SELECT COUNT(*) AS n FROM swap_listings WHERE status = 'pending'"),
    liveListings: await c("SELECT COUNT(*) AS n FROM swap_listings WHERE status = 'live'"),
    openOffers: await c("SELECT COUNT(*) AS n FROM offers WHERE status IN ('pending','accepted','inspection')"),
    newEnquiries: await c("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'"),
    users: await c('SELECT COUNT(*) AS n FROM users'),
    feeDue: await c("SELECT COALESCE(SUM(fee),0) AS n FROM offers WHERE fee_status = 'due'"),
    feePaid: await c("SELECT COALESCE(SUM(fee),0) AS n FROM offers WHERE fee_status = 'paid'"),
    reported: await c('SELECT COUNT(*) AS n FROM messages WHERE reported = 1'),
    newPss: await c("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new' AND type = 'bnpl'"),
    dealersWaiting: await c("SELECT COUNT(*) AS n FROM dealers WHERE status = 'pending_review'"),
    carsToCheck: await c("SELECT COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'pending' AND c.reviewed_at IS NULL AND d.kind = 'personal' AND d.status NOT IN ('approved','rejected','suspended')"),
    listingReports: await c("SELECT COUNT(*) AS n FROM listing_reports WHERE status = 'open'"),
    role: req.user.role
  });
});

// ---------- Dealer inventory ----------
r.get('/cars', carTeam, async (_req, res) => res.json({ cars: await q('SELECT c.*, d.business_name AS dealer_name FROM cars c LEFT JOIN dealers d ON d.id = c.dealer_id ORDER BY c.created_at DESC, c.id DESC') }));

const { carValues } = require('../lib/car-values');

r.post('/cars', carTeam, memory.array('photos', MAX_PHOTOS), validate('car'), async (req, res) => {
  const v = carValues(req.valid, { staff: true });
  // Every VIN goes through the register: one live listing per car, across Korrect Cars and partner dealers
  let ref = null;
  if (v.vin) { const reg = await registry.refFor(v.vin); ref = reg.ref; v.vin = reg.v.value; }
  const carSlug = require('../lib/car-slug');
  const base = slugify(require('../lib/titles').publicTitle(req.valid.title)); // photo names without staff codes
  const slug = carSlug.tempSlug(); // replaced below by the stock-number address, e.g. 2016-lexus-es-350-kc104
  const photos = (/** @type {any[]} */ (req.files || [])).map((f, i) => save(f, { folder: 'cars', name: `${base}-lagos-${i + 1}` })); // e.g. 2016-lexus-es-350-lagos-1-3fa9c1.jpg
  const cols = Object.keys(v);
  const ins = await registry.guarded(ref, 1, () => q(`INSERT INTO cars (slug, photos, vehicle_id_ref, created_by, ${cols.join(', ')}) VALUES (?, ?, ?, ?, ${cols.map(() => '?').join(', ')})`, [slug, J(photos), ref, req.user.id, ...cols.map((c) => v[c])]))
    .catch((e) => { discard(photos); throw e; });
  await carSlug.assign(q, ins.insertId, req.valid.title);
  await audit(req, 'Added car', v.title);
  const added = await one('SELECT * FROM cars WHERE id = ?', [ins.insertId]);
  seo.notify(seo.carPaths(added)); // tell Bing & co. straight away (does not slow the save)
  searches.notifyNewCar(added); // email customers whose saved search fits (in the background)
  res.status(201).json({ car: added });
});

r.put('/cars/:id', carTeam, memory.array('photos', MAX_PHOTOS), validate('car'), async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const car = await one('SELECT id, photos, status, vin, vehicle_id_ref, dealer_id FROM cars WHERE id = ?', [req.params.id]);
  if (!car) return res.status(404).json({ error: 'Not found' });
  const v = carValues(req.valid, { staff: true });
  // A partner dealer's car stays waiting until the dealer is approved, even if staff edit it
  if (car.dealer_id !== 1 && v.status === 'available') {
    const d = await one('SELECT status FROM dealers WHERE id = ?', [car.dealer_id]);
    if (!d || d.status !== 'approved') v.status = 'pending';
  }
  // An old VIN that breaks today's rules (or was never registered) may stay as it is; a new or changed one is checked
  let ref = null;
  const same = v.vin && registry.check(v.vin).value === registry.check(car.vin).value;
  if (v.vin && same && !car.vehicle_id_ref) { ref = null; v.vin = car.vin; } else if (v.vin) { const reg = await registry.refFor(v.vin); ref = reg.ref; v.vin = reg.v.value; }
  const current = car.photos || [];
  const keep = req.valid.keepPhotos !== undefined ? list(req.valid.keepPhotos).filter((p) => current.includes(p)) : current;
  const added = (/** @type {any[]} */ (req.files || [])).map((f, i) => save(f, { folder: 'cars', name: `${slugify(require('../lib/titles').publicTitle(req.valid.title))}-lagos-${keep.length + i + 1}` }));
  const cols = Object.keys(v);
  await registry.guarded(ref, car.dealer_id, () => q(`UPDATE cars SET ${cols.map((c) => `${c} = ?`).join(', ')}, photos = ?, vehicle_id_ref = ? WHERE id = ?`, [...cols.map((c) => v[c]), J([...keep, ...added]), ref, car.id]))
    .catch((e) => { discard(added); throw e; });
  await audit(req, 'Edited car', v.title);
  const saved = await one('SELECT * FROM cars WHERE id = ?', [car.id]);
  seo.notify(seo.carPaths(saved));
  if (car.status !== 'available' && saved.status === 'available') searches.notifyNewCar(saved); // e.g. a hidden car goes on sale
  carAlerts.onCarChange(car, saved, req.user.id); // price drop, sold or new photos: email people who saved it (in the background)
  res.json({ car: saved });
});

r.delete('/cars/:id', adminOnly, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const car = await one('SELECT title, slug, make, model FROM cars WHERE id = ?', [req.params.id]);
  if (!car) return res.status(404).json({ error: 'Not found' });
  await q('DELETE FROM cars WHERE id = ?', [req.params.id]);
  await q('DELETE FROM saved_cars WHERE car_id = ?', [req.params.id]);
  seo.notify(seo.carPaths(car));
  await audit(req, 'Deleted car', car.title);
  res.json({ ok: true });
});

// ---------- Leads (enquiries, viewings, offers, Pay Small Small applications) ----------
const LEAD_STATUSES = ['new', 'contacted', 'viewing', 'sent_to_bank', 'won', 'lost', 'closed'];
r.get('/enquiries', salesTeam, async (req, res) => {
  const where = []; const p = [];
  if (['viewing', 'offer', 'bnpl', 'contact'].includes(String(req.query.type))) { where.push('e.type = ?'); p.push(req.query.type); }
  if (LEAD_STATUSES.includes(String(req.query.status))) { where.push('e.status = ?'); p.push(req.query.status); }
  res.json({ statuses: LEAD_STATUSES, enquiries: await q(`SELECT e.*, c.title AS car_title, c.slug AS car_slug, c.price AS car_price, u.name AS assigned_name, sd.business_name AS seller_name
    FROM enquiries e LEFT JOIN cars c ON c.id = e.car_id LEFT JOIN users u ON u.id = e.assigned_to LEFT JOIN dealers sd ON sd.id = e.dealer_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.id DESC LIMIT 500`, p) });
});
async function updateLead(req, res) {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad request' });
  const e = await one('SELECT id, name, type FROM enquiries WHERE id = ?', [req.params.id]);
  if (!e) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {}; const sets = []; const p = [];
  if (b.status !== undefined) { if (!LEAD_STATUSES.includes(String(b.status))) return res.status(400).json({ error: 'Unknown status' }); sets.push('status = ?'); p.push(String(b.status)); }
  if (b.notes !== undefined) { sets.push('notes = ?'); p.push(String(b.notes).slice(0, 2000)); }
  if (b.assignToMe) { sets.push('assigned_to = ?'); p.push(req.user.id); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to change' });
  await q(`UPDATE enquiries SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ?`, [...p, e.id]);
  await audit(req, `Updated lead #${e.id}`, `${e.name} (${e.type}) ${b.status ? '→ ' + b.status : ''}${b.notes !== undefined ? ' notes' : ''}`);
  res.json({ ok: true });
}
r.post('/enquiries/:id', salesTeam, updateLead);
r.post('/enquiries/:id/status', salesTeam, updateLead);

// ---------- Swap listings ----------
r.get('/listings', salesTeam, async (req, res) => {
  const st = ['pending', 'live', 'rejected', 'swapped', 'withdrawn'].includes(String(req.query.status)) ? req.query.status : null;
  res.json({ listings: await q(`SELECT l.*, u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone, u.verified AS owner_verified
    FROM swap_listings l JOIN users u ON u.id = l.owner_id ${st ? 'WHERE l.status = ?' : ''} ORDER BY l.id DESC LIMIT 300`, st ? [st] : []) });
});
r.post('/listings/:id/status', salesTeam, async (req, res) => {
  const status = String(req.body.status);
  if (!isId(req.params.id) || !['pending', 'live', 'rejected', 'swapped', 'withdrawn'].includes(status)) return res.status(400).json({ error: 'Bad request' });
  const l = await one('SELECT id, year, make, model FROM swap_listings WHERE id = ?', [req.params.id]);
  if (!l) return res.status(404).json({ error: 'Not found' });
  await q('UPDATE swap_listings SET status = ?, reject_reason = ? WHERE id = ?', [status, status === 'rejected' ? String(req.body.reason || '').slice(0, 300) : null, l.id]);
  await audit(req, `Set swap listing to ${status}`, `${l.year} ${l.make} ${l.model}`);
  res.json({ ok: true });
});

// Private documents (car papers): staff only, never cached, every view logged
r.get('/files/:name', salesTeam, async (req, res) => {
  const name = path.basename(String(req.params.name));
  if (!/^[a-f0-9]{32}\.(jpg|png|webp|pdf)$/.test(name)) return res.status(404).end();
  const file = path.join(PRIVATE_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).end();
  await audit(req, 'Viewed private document', name);
  res.set('Cache-Control', 'no-store');
  res.sendFile(file);
});

// ---------- Swaps and success fees ----------
r.get('/offers', salesTeam, async (_req, res) => {
  res.json({ offers: await q(`SELECT o.*, uf.name AS from_name, uf.phone AS from_phone, ut.name AS to_name, ut.phone AS to_phone,
      CONCAT_WS(' ', t.year, t.make, t.model) AS target_car, CONCAT_WS(' ', f.year, f.make, f.model) AS offered_car
    FROM offers o JOIN users uf ON uf.id = o.from_user JOIN users ut ON ut.id = o.to_user
    JOIN swap_listings t ON t.id = o.listing_id JOIN swap_listings f ON f.id = o.from_listing_id ORDER BY o.updated_at DESC LIMIT 300`) });
});
r.post('/offers/:id', salesTeam, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const o = await one('SELECT * FROM offers WHERE id = ?', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Not found' });
  const { action, place, time } = req.body;
  if (action === 'inspection') {
    if (!['accepted', 'inspection'].includes(o.status)) return res.status(400).json({ error: 'Both owners must accept first.' });
    await q("UPDATE offers SET status = 'inspection', inspection_place = ?, inspection_time = ? WHERE id = ?", [String(place || '').slice(0, 120), String(time || '').slice(0, 60), o.id]);
  } else if (action === 'complete') {
    if (o.status !== 'inspection') return res.status(400).json({ error: 'Book and pass the inspection first.' });
    await q("UPDATE offers SET status = 'completed', fee_status = 'due' WHERE id = ?", [o.id]);
    await q("UPDATE swap_listings SET status = 'swapped' WHERE id IN (?, ?)", [o.listing_id, o.from_listing_id]);
  } else if (action === 'feePaid') {
    if (o.fee_status !== 'due') return res.status(400).json({ error: 'No fee is due on this swap.' });
    await q("UPDATE offers SET fee_status = 'paid' WHERE id = ?", [o.id]);
  } else if (action === 'cancel') {
    await q("UPDATE offers SET status = 'cancelled' WHERE id = ?", [o.id]);
  } else return res.status(400).json({ error: 'Unknown action' });
  await audit(req, `Swap #${o.id}: ${action}`, `fee ${o.fee}`);
  res.json({ ok: true });
});
r.get('/reported', salesTeam, async (_req, res) => {
  res.json({ messages: await q('SELECT m.id, m.offer_id, m.text, m.created_at, u.name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.reported = 1 ORDER BY m.id DESC LIMIT 100') });
});

// ---------- Users ----------
r.get('/users', adminOnly, async (_req, res) => res.json({ users: await q('SELECT id, name, email, phone, role, verified, email_verified, disabled, totp_enabled, created_at FROM users ORDER BY id DESC LIMIT 500') }));
r.post('/users/:id', adminOnly, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const u = await one('SELECT id, email, role FROM users WHERE id = ?', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const self = u.id === req.user.id;
  const { verified, role, disabled, reset2fa } = req.body;
  if (typeof verified === 'boolean') await q('UPDATE users SET verified = ? WHERE id = ?', [verified, u.id]);
  if (role === 'admin' && !self && u.role !== 'admin') {
    const c = await one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0");
    if (Number(c.n) >= MAX_ADMINS) return res.status(400).json({ error: `You can have up to ${MAX_ADMINS} administrators. Change another administrator to Sales or Editor first.` });
  }
  if (['user', 'sales', 'editor', 'admin'].includes(role) && !self) await q('UPDATE users SET role = ?, token_version = token_version + 1 WHERE id = ?', [role, u.id]);
  if (typeof disabled === 'boolean' && !self) await q('UPDATE users SET disabled = ?, token_version = token_version + 1 WHERE id = ?', [disabled, u.id]);
  // For a staff member who lost their phone: they set up two-step login again at next sign-in
  if (reset2fa === true && !self) await q('UPDATE users SET totp_enabled = 0, totp_secret = NULL, recovery_codes = NULL, token_version = token_version + 1 WHERE id = ?', [u.id]);
  await audit(req, 'Updated user', `${u.email} ${JSON.stringify({ verified, role, disabled, reset2fa })}`);
  res.json({ ok: true });
});

// ---------- Blog ----------
// ---------- Guides (blog posts): drafts, review, publish, covers ----------
// A draft is invisible to the public. Publishing the first time sets today's date, so new guides show their
// real dates (AdSense flagged guides that all share one date). Before publishing we require a cover, an
// excerpt, at least one source and "what only Korrect Cars can add", unless the guide was already live.
const sanitize = require('../lib/sanitize');
const covers = require('../lib/covers');
const drafts = require('../lib/drafts');
const POST_COLS = 'id, slug, title, excerpt, content, image, status, published_at, created_at, updated_at, author, category, sources, own_input, image_source, image_credit, covers';

r.get('/posts', contentTeam, async (_req, res) => res.json({ posts: await q("SELECT id, slug, title, image, status, published_at, created_at, category, sources, own_input FROM posts ORDER BY CASE WHEN status = 'draft' THEN 0 ELSE 1 END, COALESCE(published_at, created_at) DESC") }));
r.get('/posts/:id', contentTeam, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const post = await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [req.params.id]);
  if (!post) return res.status(404).json({ error: 'Not found' });
  res.json({ post, weekCount: await publishedThisWeek() });
});

async function publishedThisWeek() {
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  return Number((await one("SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND published_at >= ?", [since])).n) || 0;
}

function postValues(v) {
  return {
    title: v.title, category: v.category, excerpt: v.excerpt || null,
    content: sanitize.sanitize(v.content || ''), author: v.author || null, own_input: v.ownInput || null,
    sources: J((v.sources || []).map((x) => ({ title: x.title || '', url: x.url }))),
    image_source: v.imageSource || 'template', image_credit: v.imageCredit || null
  };
}
async function uniqueSlug(base, id) {
  let slug = slugify(base) || 'guide';
  while (await one('SELECT id FROM posts WHERE slug = ? AND id <> ?', [slug, id || 0])) slug += '-' + Date.now().toString(36).slice(-4);
  return slug;
}
async function newCover(post) {
  const c = await covers.make({ slug: post.slug, title: post.title, category: post.category });
  await q('UPDATE posts SET image = ?, covers = ?, image_source = ? WHERE id = ?', [c.site, JSON.stringify(c), 'template', post.id]);
  return c;
}

r.post('/posts', contentTeam, validate('post'), async (req, res) => {
  const v = postValues(req.valid);
  const slug = await uniqueSlug(req.valid.slug || req.valid.title);
  const cols = Object.keys(v);
  const ins = await q(`INSERT INTO posts (slug, status, published_at, ${cols.join(', ')}) VALUES (?, 'draft', NULL, ${cols.map(() => '?').join(', ')})`, [slug, ...cols.map((c) => v[c])]);
  const post = await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [ins.insertId]);
  await newCover(post).catch((e) => console.warn('[covers]', e.message));
  await audit(req, 'Created guide draft', v.title);
  res.status(201).json({ post: await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [ins.insertId]) });
});

r.put('/posts/:id', contentTeam, validate('post'), async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const before = await one('SELECT id, slug, status FROM posts WHERE id = ?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Not found' });
  const v = postValues(req.valid);
  if (before.status === 'published' && (NOTE.test(String(v.content || '')) || NOTE.test(String(v.excerpt || '')))) return res.status(400).json({ error: noteError });
  // A live guide keeps its web address (links and Google rankings point at it)
  if (before.status === 'draft' && req.valid.slug && req.valid.slug !== before.slug) v.slug = await uniqueSlug(req.valid.slug, before.id);
  const cols = Object.keys(v);
  await q(`UPDATE posts SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = NOW() WHERE id = ?`, [...cols.map((c) => v[c]), before.id]);
  await audit(req, 'Edited guide', v.title);
  const post = await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [before.id]);
  if (post.status === 'published') seo.notify([`/blog/${post.slug}`, '/blog']);
  res.json({ post });
});

// Writer's notes such as "[OUR INPUT: ...]" must never reach readers (AdSense flagged them as unfinished pages, Jan 2027)
const NOTE = /\[(OUR INPUT|TODO|ADD|INSERT|TBC)\b[^\]]*\]/i;
const noteError = 'Replace or delete the [OUR INPUT: ...] note before this guide can be live.';

// What still stops a draft going live (shown as the "Before you publish" list)
function publishProblems(p) {
  const out = [];
  if (NOTE.test(String(p.content || '')) || NOTE.test(String(p.excerpt || ''))) out.push('Replace or delete the [OUR INPUT: ...] notes');
  if (!p.image) out.push('Add a cover');
  if (!p.excerpt || p.excerpt.trim().length < 40) out.push('Write an excerpt of at least 40 characters');
  if (!(p.sources || []).length) out.push('Add at least one source');
  if (!p.own_input || p.own_input.trim().length < 10) out.push('Fill in "What only Korrect Cars can add"');
  if (sanitize.toText(p.content).split(' ').length < 300) out.push('Write at least 300 words');
  return out;
}

r.post('/posts/:id/status', contentTeam, async (req, res) => {
  const status = String(req.body.status);
  if (!isId(req.params.id) || !['published', 'draft'].includes(status)) return res.status(400).json({ error: 'Bad request' });
  const p = await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (status === 'published' && !p.published_at) {
    const problems = publishProblems(p);
    if (problems.length) return res.status(400).json({ error: 'Not ready to publish: ' + problems.join('; ') + '.', problems });
    await q("UPDATE posts SET status = 'published', published_at = NOW(), updated_at = NOW() WHERE id = ?", [p.id]);
  } else {
    if (status === 'published' && (NOTE.test(String(p.content || '')) || NOTE.test(String(p.excerpt || '')))) return res.status(400).json({ error: noteError });
    await q('UPDATE posts SET status = ? WHERE id = ?', [status, p.id]);
  }
  seo.notify([`/blog/${p.slug}`, '/blog']);
  await audit(req, `Set guide to ${status}`, p.title);
  res.json({ ok: true });
});

r.delete('/posts/:id', contentTeam, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const p = await one('SELECT id, title, published_at FROM posts WHERE id = ?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (p.published_at) return res.status(400).json({ error: 'A guide that has been live cannot be deleted. Set it back to draft instead.' });
  await q('DELETE FROM posts WHERE id = ?', [p.id]);
  await audit(req, 'Deleted guide draft', p.title);
  res.json({ ok: true });
});

// Branded cover from the title and category
r.post('/posts/:id/cover', contentTeam, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const p = await one('SELECT id, slug, title, category FROM posts WHERE id = ?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Not found' });
  const c = await newCover(p);
  await audit(req, 'Made guide cover', p.title);
  res.json({ covers: c, image: c.site });
});

// "Replace image": one of our own photos inside the branded frame. The credit is required.
r.post('/posts/:id/cover-photo', contentTeam, memory.single('photo'), async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const p = await one('SELECT id, slug, title, category FROM posts WHERE id = ?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Not found' });
  const source = String(req.body.imageSource || '');
  const credit = String(req.body.imageCredit || '').trim().slice(0, 200);
  if (!['own', 'press', 'stock', 'free', 'ai'].includes(source)) return res.status(400).json({ error: 'Choose where the photo comes from.' });
  if (credit.length < 3) return res.status(400).json({ error: 'Add the photo credit and licence, e.g. "Photo: Korrect Cars, own work".' });
  if (!req.file) return res.status(400).json({ error: 'Choose a photo.' });
  const saved = save(req.file, { folder: 'blog', name: `${p.slug}-photo` });
  const c = await covers.make({ slug: p.slug, title: p.title, category: p.category, photoFile: path.join(require('../config').uploadsDir, 'public', saved.replace(/^\/uploads\//, '')) });
  c.photo = saved;
  await q('UPDATE posts SET image = ?, covers = ?, image_source = ?, image_credit = ? WHERE id = ?', [c.site, JSON.stringify(c), source, credit, p.id]);
  await audit(req, 'Replaced guide cover photo', p.title);
  res.json({ covers: c, image: c.site });
});

// Paste in the morning task's draft
r.post('/posts/import', contentTeam, validate('importDraft'), async (req, res) => {
  const d = drafts.parse(req.valid.text);
  if (d.errors.length) return res.status(400).json({ error: d.errors.join(' ') });
  const v = postValues({ ...d, author: req.user.name, imageSource: 'template' });
  const slug = await uniqueSlug(d.title);
  const cols = Object.keys(v);
  const ins = await q(`INSERT INTO posts (slug, status, published_at, ${cols.join(', ')}) VALUES (?, 'draft', NULL, ${cols.map(() => '?').join(', ')})`, [slug, ...cols.map((c) => v[c])]);
  const post = await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [ins.insertId]);
  await newCover(post).catch((e) => console.warn('[covers]', e.message));
  await audit(req, 'Imported guide draft', d.title);
  res.status(201).json({ post: await one(`SELECT ${POST_COLS} FROM posts WHERE id = ?`, [ins.insertId]) });
});

// ---------- Price guides (Dec 2026): /car-prices pages, typed and kept current by staff ----------
const pg = require('../lib/price-guides');
const guideVals = (v) => [v.make, v.model, v.year, v.tokunboLow || null, v.tokunboHigh || null, v.usedLow || null, v.usedHigh || null, v.notes || null, JSON.stringify(v.sources), v.checked, v.status];
r.get('/price-guides', contentTeam, async (_req, res) => res.json({ guides: (await q('SELECT * FROM car_price_guides ORDER BY make, model, year')).map(pg.fromRow) }));
r.post('/price-guides', contentTeam, validate('priceGuide'), async (req, res) => {
  const v = req.valid; const slug = pg.slugFor(v);
  if (await one('SELECT id FROM car_price_guides WHERE slug = ?', [slug])) return res.status(409).json({ error: `There is already a guide for the ${v.year} ${v.make} ${v.model}. Edit that one.` });
  const ins = await q(`INSERT INTO car_price_guides (make, model, year, tokunbo_low, tokunbo_high, used_low, used_high, notes, sources, checked_on, status, slug)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...guideVals(v), slug]);
  if (v.status === 'published') seo.notify(['/car-prices/' + slug, '/car-prices']);
  await audit(req, 'Added price guide', `${v.year} ${v.make} ${v.model}`);
  res.status(201).json({ guide: pg.fromRow(await one('SELECT * FROM car_price_guides WHERE id = ?', [ins.insertId])) });
});
r.put('/price-guides/:id', contentTeam, validate('priceGuide'), async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const before = await one('SELECT id, slug FROM car_price_guides WHERE id = ?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Not found' });
  const v = req.valid; const slug = pg.slugFor(v);
  if (slug !== before.slug && await one('SELECT id FROM car_price_guides WHERE slug = ?', [slug])) return res.status(409).json({ error: `There is already a guide for the ${v.year} ${v.make} ${v.model}.` });
  await q(`UPDATE car_price_guides SET make = ?, model = ?, year = ?, tokunbo_low = ?, tokunbo_high = ?, used_low = ?, used_high = ?, notes = ?, sources = ?, checked_on = ?, status = ?, slug = ?,
    updated_at = NOW() WHERE id = ?`, [...guideVals(v), slug, before.id]);
  if (v.status === 'published') seo.notify(['/car-prices/' + slug]);
  await audit(req, 'Updated price guide', `${v.year} ${v.make} ${v.model}`);
  res.json({ guide: pg.fromRow(await one('SELECT * FROM car_price_guides WHERE id = ?', [before.id])) });
});
r.delete('/price-guides/:id', contentTeam, async (req, res) => {
  const g = isId(req.params.id) && await one('SELECT id, year, make, model FROM car_price_guides WHERE id = ?', [req.params.id]);
  if (!g) return res.status(404).json({ error: 'Not found' });
  await q('DELETE FROM car_price_guides WHERE id = ?', [g.id]);
  await audit(req, 'Deleted price guide', `${g.year} ${g.make} ${g.model}`);
  res.json({ ok: true });
});

// ---------- Nigeria car market today (figures typed by staff) ----------
r.get('/market', contentTeam, async (_req, res) => res.json(await settings.market()));
r.put('/market', contentTeam, validate('market'), async (req, res) => {
  await settings.saveMarket({ note: req.valid.note || '', items: req.valid.items, updated: new Date().toISOString() });
  seo.notify(['/car-market-today']);
  await audit(req, 'Updated market figures', `${req.valid.items.length} figures`);
  res.json(await settings.market());
});

r.get('/audit', adminOnly, async (_req, res) => res.json({ audit: await q('SELECT * FROM audit ORDER BY id DESC LIMIT 300') }));

// ---------- Settings (owner only) ----------
// On/off switches are true/false inside the app; the form's dropdowns need 'on'/'off', or the browser shows the
// first option ("Off") and a save would send true back. Every on/off switch is converted, so a new one can't miss it.
r.get('/settings', adminOnly, (_req, res) => {
  const v = settings.current();
  const form = { ...v };
  for (const [k, f] of Object.entries(settings.FIELDS)) if (f.type === 'choice' && typeof v[k] === 'boolean') form[k] = v[k] ? 'on' : 'off';
  res.json({ fields: settings.FIELDS, values: form });
});
r.put('/settings', adminOnly, async (req, res) => {
  const saved = await settings.save(req.body || {});
  await audit(req, 'Changed settings', Object.keys(saved).join(', '));
  res.json({ values: settings.current() });
});

module.exports = r;
