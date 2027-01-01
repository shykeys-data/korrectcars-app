// Partner dealers, end to end on a fresh SQLite database: email code before any account, phone code, business
// papers, staff review, VIN rules, one live listing per VIN and dealers kept apart from each other.
// Run with: node --test test/*.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkDigit } = require('../server/lib/vehicle-id');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kc-dealer-'));
const DBFILE = path.join(TMP, 'test.db');
const PORT = 4200 + Math.floor(Math.random() * 400);
const B = `http://127.0.0.1:${PORT}`;
// A staging address switches the Partner dealers feature on and lets the phone step show test codes
const ENV = { ...process.env, DB_DRIVER: 'sqlite', SQLITE_FILE: DBFILE, PORT: String(PORT), MAIL_DISABLED: '1', ADSENSE_CLIENT: '', GA_ID: '', ADMIN_PATH: 'staff-test-address-2', PRIVATE_DIR: path.join(TMP, 'private'), TOTP_KEY: 'c'.repeat(64), NODE_ENV: 'test', SITE_URL: 'http://staging.localhost', TERMII_API_KEY: '', SMS_OTP: 'on' };
let app; let log = '';
const sqlite = () => { const db = new (require('node:sqlite').DatabaseSync)(DBFILE); db.exec('PRAGMA busy_timeout = 3000'); return db; }; // the app may be writing (photo fingerprints) at the same moment
// A real-looking VIN with a correct check digit, different for each n
const makeVin = (n) => { const base = `1HGCM826X3A${String(n).padStart(6, '0')}`; return base.slice(0, 8) + checkDigit(base) + base.slice(9); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');

// Each call comes from its own address (the app trusts one proxy, like Apache on the server) unless ip is given
let n = 0;
async function call(method, p, { body, cookie, form, ip } = {}) {
  const headers = { 'x-requested-with': 'korrect', 'x-forwarded-for': ip || `10.1.${Math.floor(++n / 250)}.${n % 250}` };
  if (cookie) headers.cookie = cookie;
  let payload;
  if (form) payload = form; else if (body) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(B + p, { method, headers, body: payload });
  const set = r.headers.get('set-cookie');
  let json = {}; try { json = await r.json(); } catch (_e) { /* not JSON */ }
  return { status: r.status, json, cookie: set ? set.split(';')[0] : null };
}
const codeFor = (email) => { const m = [...log.matchAll(new RegExp(`To: ${email.replace(/[.+]/g, '\\$&')} \\| (\\d{6}) is your`, 'g'))]; return m.length ? m[m.length - 1][1] : null; };
const mailsTo = (email) => log.split('\n').filter((l) => l.includes(`To: ${email} |`)).length;
const wait = (ms) => new Promise((s) => setTimeout(s, ms));

// Email code -> account -> phone -> business; returns the signed-in cookie
async function signUp(email, { business = 'Ade Motors Ltd', cac = '1234567', phone = '08031234567', personal = null } = {}) {
  assert.strictEqual((await call('POST', '/api/dealer/signup/code', { body: { email } })).status, 200);
  await wait(50);
  const v = await call('POST', '/api/dealer/signup/verify', { body: { email, code: codeFor(email) } });
  assert.strictEqual(v.status, 200, JSON.stringify(v.json));
  const a = await call('POST', '/api/dealer/signup/account', { body: { pass: v.json.pass, name: 'Ade Bello', phone, password: 'blue horse river 7' } });
  assert.strictEqual(a.status, 201, JSON.stringify(a.json));
  const cookie = a.cookie;
  const s = await call('POST', '/api/dealer/phone/send', { cookie, body: {} });
  assert.strictEqual(s.status, 200, JSON.stringify(s.json));
  assert.strictEqual((await call('POST', '/api/dealer/phone/verify', { cookie, body: { code: s.json.testCode } })).status, 200);
  if (personal) { // selling my own car: no CAC; an ID and a selfie are optional
    const pf = new FormData();
    for (const [k, val] of Object.entries({ displayName: personal.name || 'Tunde Ojo', state: 'Lagos', lga: 'Surulere', ...(personal.idType ? { idType: personal.idType } : {}) })) pf.append(k, val);
    if (personal.idType) { pf.append('idDoc', new Blob([PNG], { type: 'image/png' }), 'id.png'); pf.append('selfie', new Blob([PNG], { type: 'image/png' }), 'me.png'); }
    const pd = await call('POST', '/api/dealer/personal', { cookie, form: pf });
    assert.strictEqual(pd.status, 201, JSON.stringify(pd.json));
    return { cookie, dealer: pd.json.dealer };
  }
  const f = new FormData();
  for (const [k, val] of Object.entries({ businessName: business, cacType: 'RC', cacNumber: cac, state: 'Lagos', lga: 'Ikeja', address: '12 Allen Avenue, Ikeja' })) f.append(k, val);
  f.append('cac', new Blob([PNG], { type: 'image/png' }), 'cac.png');
  const d = await call('POST', '/api/dealer', { cookie, form: f });
  assert.strictEqual(d.status, 201, JSON.stringify(d.json));
  return { cookie, dealer: d.json.dealer };
}
function carForm(vin, extra = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ title: '2016 Toyota Camry SE', make: 'Toyota', model: 'Camry', body: 'Sedan', year: '2016', price: '9500000', mileage: '68,000 miles', vin, ...extra })) f.append(k, v);
  f.append('photos', new Blob([PNG], { type: 'image/png' }), 'car.png');
  return f;
}
async function staff() {
  const totp = require('../server/lib/totp');
  const email = 'reviewer@example.com';
  await call('POST', '/api/auth/register', { body: { name: 'Staff Reviewer', email, phone: '08012345678', password: 'testpass123' } });
  const db = sqlite(); db.prepare('UPDATE users SET email_verified = 1 WHERE email = ?').run(email); db.close();
  execFileSync(process.execPath, [path.join(ROOT, 'server/tools-make-staff.js'), email, 'sales'], { env: ENV, stdio: 'pipe' });
  let cookie = (await call('POST', '/api/auth/login', { body: { email, password: 'testpass123' } })).cookie;
  const s = await call('POST', '/api/auth/2fa/setup', { cookie });
  cookie = (await call('POST', '/api/auth/2fa/enable', { cookie, body: { code: totp.hotp(s.json.secret, Math.floor(Date.now() / 30000)) } })).cookie;
  return cookie;
}

before(async () => {
  app = spawn(process.execPath, ['app.js'], { cwd: ROOT, env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', (d) => { log += d; }); app.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(B + '/api/health')).ok) return; } catch (_e) { /* not up yet */ }
    await wait(200);
  }
  throw new Error('App did not start:\n' + log);
});
after(() => { if (app) app.kill(); fs.rmSync(TMP, { recursive: true, force: true }); });

let ade; let staffCookie;

test('temporary email services are refused before any code is sent', async () => {
  const r = await call('POST', '/api/dealer/signup/code', { body: { email: 'someone@mailinator.com' } });
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Temporary/);
  assert.strictEqual(mailsTo('someone@mailinator.com'), 0);
});

test('a wrong code is refused and no account exists until the code is entered', async () => {
  const email = 'wrong@example.com';
  await call('POST', '/api/dealer/signup/code', { body: { email } });
  assert.strictEqual((await call('POST', '/api/dealer/signup/verify', { body: { email, code: '000000' } })).status, 400);
  const db = sqlite(); assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM users WHERE email = ?').get(email).n, 0); db.close();
  assert.strictEqual((await call('POST', '/api/dealer/signup/account', { body: { pass: 'made-up', name: 'X Y', phone: '08031234567', password: 'blue horse river 7' } })).status, 400);
});

test('an email gets at most 3 codes an hour, and the answer never changes', async () => {
  const email = 'many@example.com';
  for (let i = 0; i < 4; i++) {
    const r = await call('POST', '/api/dealer/signup/code', { body: { email } });
    assert.deepStrictEqual([r.status, r.json.sent], [200, true]);
  }
  await wait(100);
  assert.strictEqual(mailsTo(email), 3);
});

test('one connection can ask for at most 10 codes an hour', async () => {
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await call('POST', '/api/dealer/signup/code', { body: { email: `ip${i}@example.com` }, ip: '10.9.9.9' })).status);
  assert.deepStrictEqual([codes[9], codes[10]], [200, 429]);
});

test('an email that already has an account gets a sign-in email, not a code', async () => {
  const email = 'customer@example.com';
  await call('POST', '/api/auth/register', { body: { name: 'Old Customer', email, phone: '08012345678', password: 'testpass123' } });
  const r = await call('POST', '/api/dealer/signup/code', { body: { email } });
  assert.deepStrictEqual([r.status, r.json.sent], [200, true]);
  await wait(100);
  assert.match(log, /To: customer@example\.com \| You already have a Korrect Cars account/);
});

test('weak passwords are refused at the account step', async () => {
  const email = 'weak@example.com';
  await call('POST', '/api/dealer/signup/code', { body: { email } }); await wait(50);
  const v = await call('POST', '/api/dealer/signup/verify', { body: { email, code: codeFor(email) } });
  const a = await call('POST', '/api/dealer/signup/account', { body: { pass: v.json.pass, name: 'Weak Person', phone: '08031234567', password: 'password123' } });
  assert.strictEqual(a.status, 400);
  assert.strictEqual(a.json.field, 'password');
});

test('full sign-up: email code, account, phone code, business papers -> waiting for review', async () => {
  ade = await signUp('ade@example.com');
  assert.strictEqual(ade.dealer.status, 'pending_review');
  assert.strictEqual(ade.dealer.liveLimit, 50);
  const db = sqlite();
  const doc = db.prepare('SELECT * FROM dealer_documents').get();
  db.close();
  assert.strictEqual(doc.kind, 'cac');
  assert.ok(fs.existsSync(path.join(TMP, 'private', doc.file_key)), 'CAC file kept in the private folder');
  assert.ok(!fs.existsSync(path.join(ROOT, 'uploads', 'public', doc.file_key)));
});

test('the business step needs a confirmed phone, and a CAC number can be used once', async () => {
  const email = 'nophone@example.com';
  await call('POST', '/api/dealer/signup/code', { body: { email } }); await wait(50);
  const v = await call('POST', '/api/dealer/signup/verify', { body: { email, code: codeFor(email) } });
  const a = await call('POST', '/api/dealer/signup/account', { body: { pass: v.json.pass, name: 'No Phone', phone: '08091112222', password: 'green lamp ocean 4' } });
  const f = new FormData(); f.append('businessName', 'No Phone Autos'); f.append('cacType', 'RC'); f.append('cacNumber', '1234567');
  assert.strictEqual((await call('POST', '/api/dealer', { cookie: a.cookie, form: f })).json.step, 'phone');
  const s = await call('POST', '/api/dealer/phone/send', { cookie: a.cookie, body: {} });
  await call('POST', '/api/dealer/phone/verify', { cookie: a.cookie, body: { code: s.json.testCode } });
  const g = new FormData();
  for (const [k, val] of Object.entries({ businessName: 'Copy Motors', cacType: 'RC', cacNumber: 'RC 1234567', state: 'Lagos', lga: 'Ikeja', address: '1 Copy Street, Ikeja' })) g.append(k, val);
  g.append('cac', new Blob([PNG], { type: 'image/png' }), 'cac.png');
  const r = await call('POST', '/api/dealer', { cookie: a.cookie, form: g });
  assert.strictEqual(r.status, 409);
  // Business name, CAC number, state, LGA and the certificate are all required; the certificate is a PDF or photo
  const base = { businessName: 'Rules Motors', cacType: 'RC', cacNumber: '8881234', state: 'Lagos', lga: 'Ikeja', address: '1 Rules Street, Ikeja' };
  const send = async (fields, file) => {
    const fd = new FormData(); for (const [k, val] of Object.entries(fields)) if (val !== undefined) fd.append(k, val);
    if (file) fd.append('cac', file[0], file[1]);
    return call('POST', '/api/dealer', { cookie: a.cookie, form: fd });
  };
  const png = [new Blob([PNG], { type: 'image/png' }), 'cac.png'];
  for (const [missing, fieldName] of [['businessName', 'businessName'], ['cacNumber', 'cacNumber'], ['state', 'state'], ['lga', 'lga']]) {
    const res = await send({ ...base, [missing]: undefined }, png);
    assert.deepStrictEqual([res.status, res.json.field], [400, fieldName], `missing ${missing}`);
  }
  assert.deepStrictEqual([(await send(base)).status, (await send(base)).json.field], [400, 'cac'], 'no certificate');
  assert.strictEqual((await send(base, [new Blob(['just some text, not a certificate'], { type: 'text/plain' }), 'cac.txt'])).status, 400, 'a text file is refused');
  // The LGA must belong to the chosen state
  const h = new FormData();
  for (const [k, val] of Object.entries({ businessName: 'Wrong Area Motors', cacType: 'RC', cacNumber: '5551234', state: 'Lagos', lga: 'Bwari', address: '1 Some Street, Ikeja' })) h.append(k, val);
  h.append('cac', new Blob([PNG], { type: 'image/png' }), 'cac.png');
  const w = await call('POST', '/api/dealer', { cookie: a.cookie, form: h });
  assert.deepStrictEqual([w.status, w.json.field], [400, 'lga']);
});

test('phone codes: wrong codes are counted and a number gets at most 3 a day', async () => {
  const email = 'phone@example.com';
  await call('POST', '/api/dealer/signup/code', { body: { email } }); await wait(50);
  const v = await call('POST', '/api/dealer/signup/verify', { body: { email, code: codeFor(email) } });
  const { cookie } = await call('POST', '/api/dealer/signup/account', { body: { pass: v.json.pass, name: 'Phone Person', phone: '08055556666', password: 'yellow kite paper 3' } });
  assert.strictEqual((await call('POST', '/api/dealer/phone/send', { cookie, body: { phone: '12345' } })).status, 400);
  for (let i = 0; i < 3; i++) assert.strictEqual((await call('POST', '/api/dealer/phone/send', { cookie, body: {} })).status, 200);
  assert.strictEqual((await call('POST', '/api/dealer/phone/send', { cookie, body: {} })).status, 429);
  assert.strictEqual((await call('POST', '/api/dealer/phone/verify', { cookie, body: { code: '999999' } })).status, 400);
});

test('VIN check: rules first, then free / yours / taken', async () => {
  const bad = await call('GET', '/api/dealer/vin-check?vin=1HGCM82633A00435O&decode=0', { cookie: ade.cookie });
  assert.strictEqual(bad.status, 422);
  assert.strictEqual(bad.json.code, 'VIN_INVALID');
  const wrongDigit = await call('GET', `/api/dealer/vin-check?vin=${makeVin(1).slice(0, 8)}${makeVin(1)[8] === '0' ? '1' : '0'}${makeVin(1).slice(9)}&decode=0`, { cookie: ade.cookie });
  assert.strictEqual(wrongDigit.status, 422, 'a US VIN with a wrong check digit is a typo');
  const ok = await call('GET', `/api/dealer/vin-check?vin=${makeVin(1).toLowerCase()}&decode=0`, { cookie: ade.cookie });
  assert.deepStrictEqual([ok.status, ok.json.state, ok.json.value], [200, 'free', makeVin(1)]);
});

test('a waiting dealer\'s car is saved but stays off the site until approval', async () => {
  const r = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(1)) });
  assert.strictEqual(r.status, 201, JSON.stringify(r.json));
  assert.strictEqual(r.json.car.status, 'pending');
  assert.match(r.json.car.slug, new RegExp(`-kc${r.json.car.id}$`));
  const pub = await call('GET', '/api/cars');
  assert.ok(!pub.json.cars.some((c) => c.id === r.json.car.id));
  assert.strictEqual((await call('GET', '/api/cars/' + r.json.car.slug)).status, 404, 'not even by its web address');
  assert.strictEqual((await fetch(B + '/cars/' + r.json.car.slug)).status, 404);
  const again = await call('GET', `/api/dealer/vin-check?vin=${makeVin(1)}&decode=0`, { cookie: ade.cookie });
  assert.strictEqual(again.json.state, 'yours');
});

test('a signed-in dealer is marked as one, so the header shows "My dealer page"', async () => {
  const me = await call('GET', '/api/auth/me', { cookie: ade.cookie });
  assert.strictEqual(me.json.user.dealer.status, 'pending_review');
});

test('dealers cannot open the staff review, staff can approve, and waiting cars go live', async () => {
  assert.strictEqual((await call('GET', '/api/admin/dealers', { cookie: ade.cookie })).status, 403);
  staffCookie = await staff();
  const list = await call('GET', '/api/admin/dealers', { cookie: staffCookie });
  assert.strictEqual(list.status, 200);
  assert.ok(list.json.waiting >= 1);
  const d = list.json.dealers.find((x) => x.business_name === 'Ade Motors Ltd');
  const detail = await call('GET', `/api/admin/dealers/${d.id}`, { cookie: staffCookie });
  assert.strictEqual(detail.json.documents.length, 1);
  const doc = await fetch(`${B}/api/admin/dealers/${d.id}/documents/${detail.json.documents[0].id}`, { headers: { cookie: staffCookie } });
  assert.strictEqual(doc.status, 200);
  assert.strictEqual(doc.headers.get('cache-control'), 'no-store');
  assert.strictEqual((await call('POST', `/api/admin/dealers/${d.id}/decision`, { cookie: staffCookie, body: { decision: 'reject' } })).status, 400, 'a refusal needs a note');
  const ok = await call('POST', `/api/admin/dealers/${d.id}/decision`, { cookie: staffCookie, body: { decision: 'approve' } });
  assert.deepStrictEqual([ok.status, ok.json.status, ok.json.carsChanged], [200, 'approved', 1]);
  const pub = await call('GET', '/api/cars');
  assert.ok(pub.json.cars.some((c) => c.title === '2016 Toyota Camry SE'));
  const db = sqlite(); assert.ok(db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action LIKE 'Viewed dealer paper%'").get().n >= 1); db.close();
});

test('a second dealer cannot list a car that is already live (VIN_TAKEN, can claim)', async () => {
  const bisi = await signUp('bisi@example.com', { business: 'Bisi Autos', cac: '7654321', phone: '08077778888' });
  const r = await call('POST', '/api/dealer/cars', { cookie: bisi.cookie, form: carForm(makeVin(1).replace(/^1H/, '1h')) });
  assert.strictEqual(r.status, 409, JSON.stringify(r.json));
  assert.deepStrictEqual([r.json.code, r.json.canClaim], ['VIN_TAKEN', true]);
  const check = await call('GET', `/api/dealer/vin-check?vin=${makeVin(1)}&decode=0`, { cookie: bisi.cookie });
  assert.strictEqual(check.json.state, 'taken');
  // Dealers are kept apart: Bisi sees none of Ade's cars and cannot change them
  const mine = await call('GET', '/api/dealer/cars', { cookie: bisi.cookie });
  assert.strictEqual(mine.json.cars.length, 0);
  const adeCar = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars[0];
  assert.strictEqual((await call('GET', `/api/dealer/cars/${adeCar.id}`, { cookie: bisi.cookie })).status, 404);
  assert.strictEqual((await call('PUT', `/api/dealer/cars/${adeCar.id}`, { cookie: bisi.cookie, form: carForm(makeVin(1)) })).status, 404);
  assert.strictEqual((await call('POST', `/api/dealer/cars/${adeCar.id}/status`, { cookie: bisi.cookie, body: { status: 'hidden' } })).status, 404);
  // Once Ade marks it sold, the VIN is free again (sold cars keep their history but hold nothing)
  assert.strictEqual((await call('POST', `/api/dealer/cars/${adeCar.id}/status`, { cookie: ade.cookie, body: { status: 'sold' } })).status, 200);
  const relist = await call('POST', '/api/dealer/cars', { cookie: bisi.cookie, form: carForm(makeVin(1)) });
  assert.strictEqual(relist.status, 201, JSON.stringify(relist.json));
});

test('ten saves of the same new VIN at the same moment: exactly one wins', async () => {
  const vin = makeVin(77);
  const results = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(vin) })));
  const codes = results.map((r) => r.status).sort();
  assert.strictEqual(codes.filter((c) => c === 201).length, 1, codes.join(','));
  assert.strictEqual(codes.filter((c) => c === 409).length, 9, codes.join(','));
  const db = sqlite();
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM cars WHERE vin = ? AND status IN ('pending','available','reserved')").get(vin).n, 1);
  db.close();
});

test('a car for sale needs its mileage, and a price or "Call for price"; such cars stay out of price filters', async () => {
  const noMiles = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(81), { mileage: '' }) });
  assert.strictEqual(noMiles.status, 400); assert.match(noMiles.json.error, /mileage/i);
  const noPrice = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(81), { price: '' }) });
  assert.strictEqual(noPrice.status, 400); assert.match(noPrice.json.error, /Call for price/);
  const draft = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(82), { price: '', mileage: '', status: 'hidden' }) });
  assert.strictEqual(draft.status, 201, 'a hidden draft can wait for them');
  const r = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(81), { title: '2015 Toyota Venza XLE', price: '12000000', callForPrice: 'true', location: 'Abuja' }) });
  assert.strictEqual(r.status, 201, JSON.stringify(r.json));
  assert.deepStrictEqual([Number(r.json.car.price), r.json.car.location], [0, 'Ikeja, Lagos'], 'price left out; the car is where the dealer is');
  const all = (await call('GET', '/api/cars')).json.cars;
  assert.ok(all.some((c) => c.title === '2015 Toyota Venza XLE'));
  assert.ok(!(await call('GET', '/api/cars?maxPrice=15000000')).json.cars.some((c) => c.title === '2015 Toyota Venza XLE'), 'not "under ₦15m"');
  const html = await (await fetch(`${B}/cars/${r.json.car.slug}`, { headers: { 'x-forwarded-for': '10.9.9.9' } })).text();
  assert.match(html, /Call for price/);
  assert.strictEqual((await call('GET', `/api/cars/${r.json.car.slug}`)).json.car.seller, 'Ade Motors Ltd', 'the car page names the business buyers pay');
  const page = (await call('GET', `/api/cars/${r.json.car.slug}`)).json.car;
  assert.deepStrictEqual([page.seller_whatsapp, page.state], ['+2348031234567', 'Lagos'], "buyers reach the dealer's own WhatsApp");
  // Lists carry no seller numbers (only Korrect Cars' one number is in list pages); a tap on a card still reaches the dealer
  const card = (await call('GET', '/api/cars')).json.cars.find((c) => c.slug === r.json.car.slug);
  assert.deepStrictEqual([card.seller_whatsapp, card.seller_phone, card.seller_contact], [undefined, undefined, 1], 'no dealer number in lists');
  const go = await fetch(`${B}/api/wa/${r.json.car.slug}?text=Hi`, { redirect: 'manual', headers: { 'x-forwarded-for': '10.9.9.9' } });
  // An earlier address of this car (car_slug_history) sends buyers and Google to the current one
  { const d = sqlite(); d.prepare('INSERT INTO car_slug_history (slug, car_id) VALUES (?, ?)').run('old-address-of-this-car', r.json.car.id); d.close(); }
  const moved = await fetch(`${B}/cars/old-address-of-this-car`, { redirect: 'manual' });
  assert.strictEqual(moved.status, 301);
  assert.strictEqual(new URL(moved.headers.get('location'), B).pathname, `/cars/${r.json.car.slug}`);
  assert.strictEqual((await call('GET', '/api/cars/old-address-of-this-car')).json.movedTo, r.json.car.slug);
  assert.strictEqual(go.status, 302);
  assert.match(go.headers.get('location'), /^https:\/\/wa\.me\/2348031234567\?text=Hi$/, "the card's WhatsApp opens the dealer's own chat");
  assert.doesNotMatch(html, /"Offer","price":0/, 'no ₦0 offer for search engines');
  // Quick status change cannot put a car without mileage on sale
  const d = await call('POST', `/api/dealer/cars/${draft.json.car.id}/status`, { cookie: ade.cookie, body: { status: 'available' } });
  assert.strictEqual(d.status, 400);
});

test('views: once per buyer per car per day; bots and the dealer team are not counted; the dashboard shows today, 7 days, 30 days and all time', async () => {
  const car = (await call('GET', '/api/cars')).json.cars.find((c) => c.seller === 'Ade Motors Ltd');
  assert.ok(car, 'an approved dealer car is public');
  const before = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.find((c) => c.id === car.id);
  const view = (opts) => call('POST', `/api/cars/${car.id}/view`, opts);
  assert.strictEqual((await view({ ip: '10.77.0.1' })).json.result, 'counted');
  assert.strictEqual((await view({ ip: '10.77.0.1' })).json.result, 'repeat', 'same buyer, same day');
  assert.strictEqual((await view({ ip: '10.77.0.2' })).json.result, 'counted');
  assert.strictEqual((await view({ cookie: ade.cookie })).json.result, 'own');
  const bot = await fetch(`${B}/api/cars/${car.id}/view`, { method: 'POST', headers: { 'x-requested-with': 'korrect', 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'x-forwarded-for': '10.77.0.3' } });
  assert.strictEqual((await bot.json()).result, 'bot');
  assert.strictEqual((await call('GET', `/api/cars/${car.slug}`)).status, 200, 'opening the page data no longer counts by itself');
  const after = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.find((c) => c.id === car.id);
  assert.deepStrictEqual([after.views - before.views, after.views_today - before.views_today, after.views_week - before.views_week, after.views_month - before.views_month], [2, 2, 2, 2]);
  const st = (await call('GET', '/api/dealer/stats', { cookie: ade.cookie })).json;
  assert.strictEqual(st.daily.length, 30);
  assert.ok(st.today >= 2 && st.week >= st.today && st.month >= st.week && st.total >= st.month);
  assert.strictEqual(st.daily[29].views, st.today);
  assert.strictEqual((await call('GET', '/api/dealer/stats', { cookie: (await signUp('noview@example.com', { business: 'No View Autos', cac: '5550001', phone: '08055550001' })).cookie })).json.total, 0, 'each dealer sees only their own');
});

test('the staff car form uses the same register', async () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ title: '2016 Toyota Camry SE BF', make: 'Toyota', model: 'Camry', body: 'Sedan', year: '2016', price: '9000000', mileage: '50,000 km', vin: makeVin(77) })) f.append(k, v);
  const r = await call('POST', '/api/admin/cars', { cookie: staffCookie, form: f });
  assert.deepStrictEqual([r.status, r.json.code], [409, 'VIN_TAKEN']);
  const g = new FormData();
  for (const [k, v] of Object.entries({ title: 'Bad VIN car', make: 'Toyota', model: 'Camry', body: 'Sedan', year: '2016', price: '9000000', mileage: '1 km', vin: 'ABC' })) g.append(k, v);
  assert.strictEqual((await call('POST', '/api/admin/cars', { cookie: staffCookie, form: g })).status, 422);
  // A car without its year is refused (Nov 2026 audit: a listing had no year)
  const n = new FormData();
  for (const [k, v] of Object.entries({ title: 'Lexus NX 200t', make: 'Lexus', model: 'NX', body: 'SUV', price: '9000000' })) n.append(k, v);
  const nr = await call('POST', '/api/admin/cars', { cookie: staffCookie, form: n });
  assert.strictEqual(nr.status, 400); assert.match(JSON.stringify(nr.json), /year/i);
});

test('a new dealer can have 50 cars for sale in the first 3 months', async () => {
  const db = sqlite();
  const id = db.prepare("SELECT id FROM dealers WHERE business_name = 'Ade Motors Ltd'").get().id;
  const live = db.prepare("SELECT COUNT(*) AS n FROM cars WHERE dealer_id = ? AND status IN ('pending','available','reserved')").get(id).n;
  const ins = db.prepare("INSERT INTO cars (slug, title, make, model, body, price, dealer_id, status) VALUES (?, 'Filler', 'Kia', 'Rio', 'Sedan', 1, ?, 'available')");
  for (let i = live; i < 50; i++) ins.run(`filler-${i}`, id);
  db.close();
  const r = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(99)) });
  assert.deepStrictEqual([r.status, r.json.code, r.json.limit], [403, 'LIMIT', 50]);
  const hidden = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(99), { status: 'hidden' }) });
  assert.strictEqual(hidden.status, 201, 'a hidden car does not count');
});

test('the dealer pages open (200) and the private ones are kept out of search', async () => {
  const join = await fetch(B + '/dealers/join');
  assert.strictEqual(join.status, 200);
  const html = await join.text();
  assert.match(html, /<h1>Sell your car anywhere in Nigeria<\/h1>/, 'the sell page has its words in the HTML for search engines');
  assert.match(html, /"@type":"FAQPage"/);
  assert.doesNotMatch(html, /noindex/, 'the sell page is open to search');
  assert.doesNotMatch(await (await fetch(B + '/robots.txt')).text(), /dealers\/join/, 'robots.txt does not block the sell page');
  assert.match(await (await fetch(B + '/sitemap.xml')).text(), /\/dealers\/join</);
  assert.match(await (await fetch(B + '/llms.txt')).text(), /any state in Nigeria/);
  const short = await fetch(B + '/sell-my-car', { redirect: 'manual' });
  assert.deepStrictEqual([short.status, new URL(short.headers.get('location'), B).pathname], [301, '/dealers/join']);
  const home = await fetch(B + '/dealer');
  assert.strictEqual(home.status, 200);
  assert.match(await home.text(), /noindex/);
});

test('buyers can search by state and LGA; a car is where its dealer is', async () => {
  const pub = await call('GET', '/api/cars?state=Lagos&lga=Ikeja&limit=100');
  assert.strictEqual(pub.status, 200);
  assert.ok(pub.json.cars.length >= 1, 'Ade Motors (Lagos, Ikeja) has cars for sale');
  assert.ok(pub.json.cars.every((c) => c.state === 'Lagos' && c.lga === 'Ikeja'));
  const lagos = await call('GET', '/api/cars?state=Lagos&limit=100');
  assert.ok(lagos.json.cars.length > pub.json.cars.length, 'Korrect Cars stock counts as Lagos');
  assert.strictEqual((await call('GET', '/api/cars?state=Kano')).json.cars.length, 0);
  // The car page names the place: the town in the title, LGA and town in the text; only Korrect Cars' own cars mention the Lagos car lots
  const page = await (await fetch(B + '/cars/' + pub.json.cars[0].slug)).text();
  assert.match(page, /<title>[^<]* for Sale in Lagos[^<]*<\/title>/);
  assert.match(page, /for sale in Ikeja, Lagos/);
  assert.match(page, /This car is in Ikeja, Lagos\. Book a viewing/);
  assert.doesNotMatch(page, /View it at a partner car lot/);
  const own = lagos.json.cars.find((c) => c.seller === 'Korrect Cars');
  if (own) assert.match(await (await fetch(B + '/cars/' + own.slug)).text(), /View it at a partner car lot in Lagos/);
});

test('an administrator can hand Korrect Cars\' cars to a dealer; codes like BF come off; the limit ignores them', async () => {
  const db = sqlite();
  db.prepare("INSERT INTO cars (slug, title, stock, make, model, body, price, status) VALUES ('buffy-test-car', '2019 Lexus RX 350 BF', 'KC-77 BF', 'Lexus', 'RX', 'SUV', 30000000, 'available')").run();
  const kcCars = db.prepare('SELECT id FROM cars WHERE dealer_id = 1').all().map((r) => r.id);
  const adeId = db.prepare("SELECT id FROM dealers WHERE business_name = 'Ade Motors Ltd'").get().id;
  db.close();
  const before = (await call('GET', '/api/dealer/me', { cookie: ade.cookie })).json.dealer.liveCars;
  // Editors may review dealers but not move stock
  assert.strictEqual((await call('POST', `/api/admin/dealers/${adeId}/move-cars`, { cookie: staffCookie, body: { carIds: kcCars } })).status, 403);
  const totp = require('../server/lib/totp');
  await call('POST', '/api/auth/register', { body: { name: 'Owner Admin', email: 'owner@example.com', phone: '08012345678', password: 'testpass123' } });
  const d2 = sqlite(); d2.prepare("UPDATE users SET email_verified = 1 WHERE email = 'owner@example.com'").run(); d2.close();
  execFileSync(process.execPath, [path.join(ROOT, 'server/tools-make-staff.js'), 'owner@example.com', 'admin'], { env: ENV, stdio: 'pipe' });
  let admin = (await call('POST', '/api/auth/login', { body: { email: 'owner@example.com', password: 'testpass123' } })).cookie;
  const s = await call('POST', '/api/auth/2fa/setup', { cookie: admin });
  admin = (await call('POST', '/api/auth/2fa/enable', { cookie: admin, body: { code: totp.hotp(s.json.secret, Math.floor(Date.now() / 30000)) } })).cookie;
  const r = await call('POST', `/api/admin/dealers/${adeId}/move-cars`, { cookie: admin, body: { carIds: kcCars } });
  assert.deepStrictEqual([r.status, r.json.moved], [200, kcCars.length]);
  const db3 = sqlite();
  const moved = db3.prepare("SELECT * FROM cars WHERE slug = 'buffy-test-car'").get();
  assert.strictEqual(db3.prepare('SELECT COUNT(*) AS n FROM cars WHERE dealer_id = 1').get().n, 0);
  db3.close();
  assert.deepStrictEqual([moved.dealer_id, moved.title, moved.stock, moved.moved_from], [adeId, '2019 Lexus RX 350', 'KC-77', 1]);
  assert.strictEqual((await call('GET', '/api/cars/buffy-test-car')).status, 200, 'same web address');
  assert.strictEqual((await call('GET', '/api/dealer/me', { cookie: ade.cookie })).json.dealer.liveCars, before, 'moved cars do not count towards the limit');
  assert.ok((await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.some((c) => c.slug === 'buffy-test-car'));
});

// ---------- Seller types (Nov 2026): Verified Dealer, Verified Seller, Private Seller (not verified) ----------
let tunde; let kemi;
test('a private seller (no ID) can list 1 car; it waits for a staff check and then shows as "private"', async () => {
  tunde = await signUp('tunde@example.com', { phone: '08035550001', personal: { name: 'Tunde Ojo' } });
  assert.deepStrictEqual([tunde.dealer.kind, tunde.dealer.status, tunde.dealer.liveLimit], ['personal', 'unverified', 1]);
  const first = await call('POST', '/api/dealer/cars', { cookie: tunde.cookie, form: carForm(makeVin(501), { title: '2012 Honda Accord EX' }) });
  assert.deepStrictEqual([first.status, first.json.car.status], [201, 'pending'], 'waits for a staff check');
  const second = await call('POST', '/api/dealer/cars', { cookie: tunde.cookie, form: carForm(makeVin(502)) });
  assert.deepStrictEqual([second.status, second.json.code, second.json.limit], [403, 'LIMIT', 1]);
  assert.match(second.json.error, /Private sellers can list 1 car/);
  assert.ok(!(await call('GET', '/api/cars')).json.cars.some((c) => c.title === '2012 Honda Accord EX'), 'not public before the check');

  const checks = await call('GET', '/api/admin/listings/checks', { cookie: staffCookie });
  const row = checks.json.cars.find((c) => c.title === '2012 Honda Accord EX');
  assert.ok(row, 'staff see it in Cars to check');
  assert.strictEqual((await call('POST', `/api/admin/listings/checks/${row.id}`, { cookie: tunde.cookie, body: { decision: 'approve' } })).status, 403);
  const ok = await call('POST', `/api/admin/listings/checks/${row.id}`, { cookie: staffCookie, body: { decision: 'approve' } });
  assert.deepStrictEqual([ok.status, ok.json.status], [200, 'available']);
  const pub = (await call('GET', '/api/cars')).json.cars.find((c) => c.title === '2012 Honda Accord EX');
  assert.deepStrictEqual([pub.seller, pub.seller_type], ['Tunde Ojo', 'private']);
  assert.ok(!(await call('GET', '/api/cars?verified=1')).json.cars.some((c) => c.title === '2012 Honda Accord EX'), '"verified only" leaves it out');
  const detail = await call('GET', `/api/cars/${pub.slug}`);
  assert.strictEqual(detail.json.car.seller_type, 'private');
  assert.strictEqual(detail.json.car.reviewed_by, undefined);

  // Editing words keeps it live; new photos send it back for a check
  const words = carForm(makeVin(501), { title: '2012 Honda Accord EX', description: 'Clean, first body' }); words.delete('photos');
  const e1 = await call('PUT', `/api/dealer/cars/${row.id}`, { cookie: tunde.cookie, form: words });
  assert.deepStrictEqual([e1.status, e1.json.car.status], [200, 'available']);
  const e2 = await call('PUT', `/api/dealer/cars/${row.id}`, { cookie: tunde.cookie, form: carForm(makeVin(501), { title: '2012 Honda Accord EX' }) });
  assert.deepStrictEqual([e2.status, e2.json.car.status], [200, 'pending']);
  assert.strictEqual((await call('POST', `/api/admin/listings/checks/${row.id}`, { cookie: staffCookie, body: { decision: 'approve' } })).json.status, 'available');
});

test('a seller who sends an ID becomes a Verified Seller once staff approve: 5 cars, shown as "verified"', async () => {
  kemi = await signUp('kemi@example.com', { phone: '08035550002', personal: { name: 'Kemi Ade', idType: 'nin' } });
  assert.deepStrictEqual([kemi.dealer.kind, kemi.dealer.status, kemi.dealer.liveLimit], ['personal', 'pending_review', 1]);
  assert.strictEqual((await call('POST', '/api/dealer/personal', { cookie: kemi.cookie, form: (() => { const f = new FormData(); f.append('state', 'Lagos'); f.append('lga', 'Surulere'); f.append('idType', 'nin'); f.append('idDoc', new Blob([PNG], { type: 'image/png' }), 'id.png'); return f; })() })).status, 400, 'an ID needs a selfie');
  const list = await call('GET', '/api/admin/dealers?kind=personal', { cookie: staffCookie });
  const d = list.json.dealers.find((x) => x.business_name === 'Kemi Ade');
  assert.ok(d && d.kind === 'personal' && list.json.dealers.every((x) => x.kind === 'personal'));
  assert.strictEqual((await call('GET', `/api/admin/dealers/${d.id}`, { cookie: staffCookie })).json.documents.length, 2, 'ID and selfie');
  assert.strictEqual((await call('POST', `/api/admin/dealers/${d.id}/decision`, { cookie: staffCookie, body: { decision: 'approve' } })).json.status, 'approved');
  const me = (await call('GET', '/api/dealer/me', { cookie: kemi.cookie })).json.dealer;
  assert.strictEqual(me.liveLimit, 5);
  for (let i = 0; i < 5; i++) {
    const c = await call('POST', '/api/dealer/cars', { cookie: kemi.cookie, form: carForm(makeVin(600 + i), { title: `2015 Kia Rio ${i}` }) });
    assert.deepStrictEqual([c.status, c.json.car.status], [201, 'available'], 'a Verified Seller\'s cars go live at once');
  }
  const sixth = await call('POST', '/api/dealer/cars', { cookie: kemi.cookie, form: carForm(makeVin(610)) });
  assert.deepStrictEqual([sixth.status, sixth.json.limit], [403, 5]);
  assert.match(sixth.json.error, /Register as a dealer/);
  assert.strictEqual((await call('GET', '/api/cars')).json.cars.find((c) => c.title === '2015 Kia Rio 0').seller_type, 'verified');
  assert.ok((await call('GET', '/api/cars?verified=1')).json.cars.some((c) => c.title === '2015 Kia Rio 0'));
});

test('a Verified Seller can register as a dealer (CAC), and dealers show as "dealer"', async () => {
  const f = new FormData();
  for (const [k, val] of Object.entries({ businessName: 'Kemi Autos', cacType: 'BN', cacNumber: '7654321', state: 'Lagos', lga: 'Ikeja', address: '3 Opebi Road, Ikeja' })) f.append(k, val);
  assert.strictEqual((await call('POST', '/api/dealer', { cookie: kemi.cookie, form: f })).status, 400, 'needs the CAC paper');
  f.append('cac', new Blob([PNG], { type: 'image/png' }), 'cac.png');
  const up = await call('POST', '/api/dealer', { cookie: kemi.cookie, form: f });
  assert.deepStrictEqual([up.status, up.json.dealer.kind, up.json.dealer.status, up.json.dealer.businessName], [200, 'business', 'pending_review', 'Kemi Autos']);
  assert.ok((await call('GET', '/api/cars')).json.cars.some((c) => c.title === '2015 Kia Rio 0'), 'cars already live stay live while the CAC is checked');
  assert.strictEqual((await call('POST', '/api/dealer/personal', { cookie: ade.cookie, form: new FormData() })).status, 409, 'a dealer is not a private seller');
  assert.strictEqual((await call('GET', '/api/cars')).json.cars.find((c) => c.seller === 'Ade Motors Ltd').seller_type, 'dealer');
});

test('report this listing: buyers report, staff hide the car in one click', async () => {
  const car = (await call('GET', '/api/cars')).json.cars.find((c) => c.title === '2012 Honda Accord EX');
  assert.strictEqual((await call('POST', `/api/cars/${car.id}/report`, { body: { reason: 'nonsense' } })).status, 400);
  assert.strictEqual((await call('POST', `/api/cars/${car.id}/report`, { body: { reason: 'other' } })).status, 400, '"something else" needs a few words');
  assert.strictEqual((await call('POST', `/api/cars/${car.id}/report`, { body: { reason: 'scam', details: 'Asked me to pay before viewing' }, ip: '10.9.9.9' })).status, 200);
  assert.strictEqual((await call('POST', `/api/cars/${car.id}/report`, { body: { reason: 'scam' }, ip: '10.9.9.9' })).status, 200, 'a repeat gets the same answer');
  const db = sqlite(); assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM listing_reports WHERE car_id = ?').get(car.id).n, 1, 'but is saved once'); db.close();
  assert.strictEqual((await call('GET', '/api/admin/listings/reports', { cookie: tunde.cookie })).status, 403);
  const reps = await call('GET', '/api/admin/listings/reports', { cookie: staffCookie });
  const rep = reps.json.reports.find((x) => x.car_id === car.id);
  assert.deepStrictEqual([rep.reason, rep.seller, rep.kind], ['scam', 'Tunde Ojo', 'personal']);
  assert.strictEqual((await call('POST', `/api/admin/listings/reports/${rep.id}`, { cookie: staffCookie, body: { action: 'hide' } })).status, 200);
  assert.strictEqual((await call('GET', `/api/cars/${car.slug}`)).status, 404, 'hidden at once');
  assert.strictEqual((await call('GET', '/api/admin/listings/reports', { cookie: staffCookie })).json.reports.filter((x) => x.car_id === car.id).length, 0, 'no longer open');
});

// ---------- Milestones 2, 5 and 7 (Nov 2026): buyer requests, seller pages, teams, unusual sign-ins ----------
const loginCodeFor = (email) => { const m = [...log.matchAll(new RegExp(`To: ${email.replace(/[.+]/g, '\\$&')} \\| Your Korrect Cars sign-in code: (\\d{6})`, 'g'))]; return m.length ? m[m.length - 1][1] : null; };
const inviteFor = (email) => { const i = log.lastIndexOf(`To: ${email} |`); const m = i >= 0 && log.slice(i).match(/dealers\/invite\?token=([a-f0-9]{64})/); return m ? m[1] : null; };
const adeSlug = () => { const db = sqlite(); const s = db.prepare("SELECT slug FROM dealers WHERE business_name = 'Ade Motors Ltd'").get().slug; db.close(); return s; };

test('buyer requests on a seller\'s car go to that seller (email + their list); Pay Small Small stays with Korrect Cars', async () => {
  const car = (await call('GET', '/api/cars')).json.cars.find((c) => c.title === '2015 Kia Rio 1');
  const before = mailsTo('kemi@example.com');
  const v = await call('POST', '/api/enquiries', { body: { type: 'viewing', car: String(car.id), name: 'Bola Buyer', phone: '08039990000', preferredDate: '2026-12-01', message: 'Is it still available?', consent: true } });
  assert.deepStrictEqual([v.status, v.json.seller], [201, true]);
  await wait(100);
  assert.strictEqual(mailsTo('kemi@example.com'), before + 1, 'the seller got an email');
  assert.match(log, /Buyer request: Bola Buyer wants to view your 2015 Kia Rio 1/);
  const b = await call('POST', '/api/enquiries', { body: { type: 'bnpl', car: String(car.id), name: 'Pss Buyer', phone: '08039990001', months: 48, consent: true } });
  assert.strictEqual(b.json.seller, undefined, 'Pay Small Small goes to Korrect Cars only');
  { const db = sqlite(); const row = db.prepare("SELECT e.bnpl_months, c.car_condition FROM enquiries e JOIN cars c ON c.id = e.car_id WHERE e.name = 'Pss Buyer'").get(); db.close();
    if (!/new/i.test(row.car_condition || '')) assert.strictEqual(row.bnpl_months, 24, 'a used car is estimated over 2 years at most, even if 4 were asked for'); }
  const leads = await call('GET', '/api/dealer/leads', { cookie: kemi.cookie });
  assert.deepStrictEqual([leads.status, leads.json.leads.length, leads.json.open], [200, 1, 1]);
  const id = leads.json.leads[0].id;
  assert.strictEqual((await call('POST', `/api/dealer/leads/${id}`, { cookie: tunde.cookie, body: { status: 'replied' } })).status, 404, 'another seller cannot touch it');
  assert.strictEqual((await call('POST', `/api/dealer/leads/${id}`, { cookie: kemi.cookie, body: { status: 'replied' } })).json.status, 'replied');
  const db = sqlite(); assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM enquiries WHERE car_id = ?').get(car.id).n, 2, 'staff keep a copy of both in Leads'); db.close();
});

test('seller pages: approved dealers get a page (AutoDealer, in the sitemap); private sellers do not; filter by dealer', async () => {
  const slug = adeSlug();
  const api = await call('GET', `/api/dealers/${slug}`);
  assert.deepStrictEqual([api.status, api.json.seller.type, api.json.seller.indexable], [200, 'dealer', true]);
  assert.ok(api.json.cars.length >= 3 && api.json.cars.every((c) => c.seller === 'Ade Motors Ltd'));
  const html = await (await fetch(`${B}/dealers/${slug}`)).text();
  assert.match(html, /"@type":"AutoDealer","name":"Ade Motors Ltd"/);
  assert.match(html, /Verified car dealer in Ikeja, Lagos/);
  assert.doesNotMatch(html, /noindex/);
  const db = sqlite(); const tundeSlug = db.prepare("SELECT slug FROM dealers WHERE business_name = 'Tunde Ojo'").get().slug; db.close();
  assert.strictEqual((await call('GET', `/api/dealers/${tundeSlug}`)).status, 404, 'no page for a private seller');
  assert.strictEqual((await fetch(`${B}/dealers/${tundeSlug}`)).status, 404);
  const only = (await call('GET', `/api/cars?dealer=${slug}`)).json.cars;
  assert.ok(only.length && only.every((c) => c.seller === 'Ade Motors Ltd' && c.seller_slug === slug));
  const car = (await call('GET', '/api/cars')).json.cars.find((c) => c.seller === 'Ade Motors Ltd' && c.slug && !c.slug.startsWith('filler'));
  const carHtml = await (await fetch(`${B}/cars/${car.slug}`)).text();
  assert.match(carHtml, new RegExp(`Sold by <a href="/dealers/${slug}">Ade Motors Ltd</a> in Ikeja, Lagos, a car dealer whose CAC registration Korrect Cars has checked`));
  const how = await fetch(`${B}/how-we-check-sellers`);
  assert.strictEqual(how.status, 200);
  assert.match(await how.text(), /"@type":"FAQPage"/);
  assert.match(await (await fetch(`${B}/sitemap.xml`)).text(), new RegExp(`/dealers/${slug}<`));
  assert.match(await (await fetch(`${B}/llms.txt`)).text(), /Verified dealers and sellers \(3 or more cars for sale\)[\s\S]*Ade Motors Ltd/);
});

let lister;
test('teams: the owner invites a lister (code needed first); the lister sees and edits only their own cars', async () => {
  const first = await call('POST', '/api/dealer/team', { cookie: ade.cookie, body: { email: 'lola@example.com', role: 'lister' } });
  assert.deepStrictEqual([first.status, first.json.code], [403, 'STEP_UP'], 'a team change from a new device needs a code');
  await wait(100);
  const code = loginCodeFor('ade@example.com');
  assert.ok(code, 'code emailed');
  assert.strictEqual((await call('POST', '/api/dealer/team', { cookie: ade.cookie, body: { email: 'lola@example.com', role: 'boss', stepCode: code } })).status, 400);
  const ok = await call('POST', '/api/dealer/team', { cookie: ade.cookie, body: { email: 'lola@example.com', role: 'lister', stepCode: code } });
  assert.strictEqual(ok.status, 201, JSON.stringify(ok.json));
  await wait(100);
  const token = inviteFor('lola@example.com');
  assert.ok(token, 'invite emailed');
  const look = await call('GET', `/api/dealer/invite/${token}`);
  assert.deepStrictEqual([look.json.business, look.json.role, look.json.hasAccount], ['Ade Motors Ltd', 'lister', false]);
  const acc = await call('POST', `/api/dealer/invite/${token}`, { body: { name: 'Lola Lister', phone: '08035550009', password: 'green mango table 4' } });
  assert.strictEqual(acc.status, 201, JSON.stringify(acc.json));
  lister = acc.cookie;
  assert.strictEqual((await call('POST', `/api/dealer/invite/${token}`, { body: { name: 'X Y', phone: '08035550010', password: 'green mango table 4' } })).status, 404, 'single use');
  const mine = await call('POST', '/api/dealer/cars', { cookie: lister, form: carForm(makeVin(700), { title: '2013 Lexus ES 350', status: 'hidden' }) });
  assert.strictEqual(mine.status, 201, JSON.stringify(mine.json));
  const list = (await call('GET', '/api/dealer/cars', { cookie: lister })).json.cars;
  assert.deepStrictEqual(list.map((c) => c.title), ['2013 Lexus ES 350'], 'a lister sees only the cars they added');
  const other = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.find((c) => c.title !== '2013 Lexus ES 350');
  assert.strictEqual((await call('GET', `/api/dealer/cars/${other.id}`, { cookie: lister })).status, 404);
  assert.strictEqual((await call('POST', `/api/dealer/cars/${other.id}/status`, { cookie: lister, body: { status: 'sold' } })).status, 404);
  assert.strictEqual((await call('GET', '/api/dealer/team', { cookie: lister })).status, 403);
  assert.strictEqual((await call('POST', '/api/dealer/team', { cookie: lister, body: { email: 'x@example.com', role: 'lister' } })).status, 403);
  const biz = new FormData(); biz.append('businessName', 'Hijack Ltd');
  assert.strictEqual((await call('POST', '/api/dealer', { cookie: lister, form: biz })).status, 403, 'only the owner changes the business');
  assert.strictEqual((await call('GET', '/api/dealer/team', { cookie: ade.cookie })).json.members.length, 2);
  assert.strictEqual((await call('POST', '/api/dealer/team', { cookie: tunde.cookie, body: { email: 'y@example.com', role: 'lister' } })).status, 403, 'private sellers have no team');
});

test('unusual sign-ins: a seller signing in on a new device needs an emailed code; then that browser is trusted', async () => {
  const login = (cookie) => fetch(B + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'korrect', 'x-forwarded-for': '10.7.7.7', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ email: 'ade@example.com', password: 'blue horse river 7' }) });
  const r1 = await login();
  const j1 = await r1.json();
  assert.deepStrictEqual([r1.status, j1.code], [202, 'STEP_UP']);
  assert.ok(!(r1.headers.getSetCookie() || []).some((c) => c.startsWith('kc_session=')), 'no session yet');
  await wait(100);
  const bad = await call('POST', '/api/auth/login/code', { body: { ticket: j1.ticket, code: '000000' } });
  assert.strictEqual(bad.status, 400);
  const good = await fetch(B + '/api/auth/login/code', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'korrect', 'x-forwarded-for': '10.7.7.8' }, body: JSON.stringify({ ticket: j1.ticket, code: loginCodeFor('ade@example.com') }) });
  assert.strictEqual(good.status, 200);
  const cookies = good.headers.getSetCookie().map((c) => c.split(';')[0]);
  assert.ok(cookies.some((c) => c.startsWith('kc_session=')) && cookies.some((c) => c.startsWith('kc_td=')));
  await wait(100);
  assert.match(log, /New sign-in to your Korrect Cars seller account/);
  const r2 = await login(cookies.find((c) => c.startsWith('kc_td=')));
  assert.strictEqual(r2.status, 200, 'the trusted browser signs straight in');
  const away = await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'korrect', 'x-forwarded-for': '10.7.7.9', 'cf-ipcountry': 'GB', cookie: cookies.find((c) => c.startsWith('kc_td=')) }, body: JSON.stringify({ email: 'ade@example.com', password: 'blue horse river 7' }) });
  assert.strictEqual(away.status, 202, 'from outside Nigeria a code is asked again');
});

test('every dealer route keeps sellers apart: another seller\'s car id is "not found"', async () => {
  const kemiCar = (await call('GET', '/api/dealer/cars', { cookie: kemi.cookie })).json.cars[0];
  for (const [m, p, body] of [['GET', `/api/dealer/cars/${kemiCar.id}`], ['POST', `/api/dealer/cars/${kemiCar.id}/status`, { status: 'sold' }]]) {
    assert.strictEqual((await call(m, p, { cookie: ade.cookie, body })).status, 404, `${m} ${p}`);
  }
  const f = carForm(kemiCar.vin);
  assert.strictEqual((await call('PUT', `/api/dealer/cars/${kemiCar.id}`, { cookie: ade.cookie, form: f })).status, 404);
  assert.ok(!(await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.some((c) => c.id === kemiCar.id));
  assert.ok(!(await call('GET', '/api/dealer/leads', { cookie: ade.cookie })).json.leads.some((l) => l.car_id === kemiCar.id));
  assert.strictEqual((await call('GET', '/api/dealer/cars', {})).status, 403, 'signed out');
});

// ---------- Milestone 6 (Nov 2026): boosts ----------
test('boost prices: Jiji less 20% for 30 days, shorter plans cost more per day, VAT on top', () => {
  const b = require('../server/lib/boosts');
  const basic = b.quote('basic', 30);
  assert.deepStrictEqual([basic.amount, basic.vat, basic.total], [12799, 960, 13759]);
  assert.strictEqual(b.quote('enterprise_lux', 30).amount, 426399);
  assert.ok(b.quote('basic', 7).perDay > basic.perDay && b.quote('basic', 365).perDay < basic.perDay);
  assert.strictEqual(b.quote('basic', 5), null);
  assert.strictEqual(b.quote('gold', 30), null);
});

test('boosts: staff give a plan; the seller boosts cars up to the plan; boosted cars show as Featured and come first', async () => {
  const off = await call('POST', '/api/dealer/boosts', { cookie: ade.cookie, body: { plan: 'basic', days: 30 } });
  assert.deepStrictEqual([off.status, off.json.code], [503, 'PAY_OFF'], 'no Paystack key: online payment is off');
  const cars = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.filter((c) => c.status === 'available');
  assert.strictEqual((await call('POST', `/api/dealer/cars/${cars[0].id}/boost`, { cookie: ade.cookie, body: { on: true } })).json.code, 'NO_PLAN');
  const adeId = (() => { const db = sqlite(); const id = db.prepare("SELECT id FROM dealers WHERE business_name = 'Ade Motors Ltd'").get().id; db.close(); return id; })();
  assert.strictEqual((await call('POST', '/api/admin/listings/boosts/grant', { cookie: ade.cookie, body: { dealerId: adeId, plan: 'basic', days: 30, note: 'test' } })).status, 403, 'sellers cannot give themselves a plan');
  assert.strictEqual((await call('POST', '/api/admin/listings/boosts/grant', { cookie: staffCookie, body: { dealerId: adeId, plan: 'basic', days: 30, note: 'paid by transfer' } })).status, 201);
  const info = (await call('GET', '/api/dealer/boosts', { cookie: ade.cookie })).json;
  assert.deepStrictEqual([info.active.name, info.active.cars, info.boosted], ['Basic', 1, 0]);
  assert.strictEqual((await call('POST', `/api/dealer/cars/${cars[0].id}/boost`, { cookie: ade.cookie, body: { on: true } })).json.boosted, true);
  const full = await call('POST', `/api/dealer/cars/${cars[1].id}/boost`, { cookie: ade.cookie, body: { on: true } });
  assert.deepStrictEqual([full.status, full.json.code], [403, 'BOOST_FULL']);
  assert.strictEqual((await call('POST', `/api/dealer/cars/${cars[0].id}/boost`, { cookie: kemi.cookie, body: { on: true } })).status, 404, 'not another seller\'s car');
  const pub = (await call('GET', '/api/cars?limit=all')).json.cars.find((c) => c.id === cars[0].id);
  assert.strictEqual(pub.boosted, 1);
  assert.strictEqual(pub.boost_until, undefined, 'the end date is not shown publicly');
  assert.ok((await call('GET', '/api/cars?featured=1')).json.cars.some((c) => c.id === cars[0].id), 'in the featured row');
  assert.ok((await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.find((c) => c.id === cars[0].id).boosted);
  assert.strictEqual((await call('POST', `/api/dealer/cars/${cars[0].id}/boost`, { cookie: ade.cookie, body: { on: false } })).json.boosted, false);
  assert.strictEqual((await call('GET', '/api/cars?limit=all')).json.cars.find((c) => c.id === cars[0].id).boosted, 0);
  const staffList = (await call('GET', '/api/admin/listings/boosts', { cookie: staffCookie })).json;
  assert.ok(staffList.orders.some((o) => o.status === 'granted' && o.seller === 'Ade Motors Ltd'));
});

test('the Paystack webhook refuses anything without a valid signature', async () => {
  const r = await fetch(B + '/api/payments/paystack/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': 'abc' }, body: JSON.stringify({ event: 'charge.success', data: { reference: 'KCB-X' } }) });
  assert.strictEqual(r.status, 401);
  const b = require('../server/lib/boosts');
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'x'.repeat(40);
  const raw = Buffer.from('{"event":"charge.success"}');
  const sig = require('crypto').createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
  assert.ok(b.signatureOk(raw, sig));
  assert.ok(!b.signatureOk(raw, sig.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))));
  delete process.env.PAYSTACK_SECRET_KEY;
});

test('the boost plan fees page lists every plan for 7 days to 1 year (readable without scripts) and is in the sitemap', async () => {
  const r = await fetch(B + '/boost-plans');
  assert.strictEqual(r.status, 200);
  const html = await r.text();
  for (const s of ['7 days', '14 days', '30 days', '3 months', '6 months', '1 year', 'Enterprise Lux', '₦12,799', '₦4,499', '"@type":"FAQPage"']) assert.ok(html.includes(s), s);
  assert.match(await (await fetch(B + '/sitemap.xml')).text(), /\/boost-plans</);
});

test('administrators switch a seller between Private Seller, Verified Dealer and Verified Seller; other staff cannot', async () => {
  const sola = await signUp('sola@example.com', { phone: '08035550077', personal: { name: 'Sola Bello' } });
  assert.deepStrictEqual([sola.dealer.kind, sola.dealer.status], ['personal', 'unverified']);
  const id = sola.dealer.id;
  assert.strictEqual((await call('POST', `/api/admin/dealers/${id}/seller-type`, { cookie: staffCookie, body: { type: 'dealer' } })).status, 403, 'sales staff cannot');
  const totp = require('../server/lib/totp');
  await call('POST', '/api/auth/register', { body: { name: 'Second Admin', email: 'admin2@example.com', phone: '08012340099', password: 'testpass123' } });
  const d2 = sqlite(); d2.prepare("UPDATE users SET email_verified = 1 WHERE email = 'admin2@example.com'").run(); d2.close();
  execFileSync(process.execPath, [path.join(ROOT, 'server/tools-make-staff.js'), 'admin2@example.com', 'admin'], { env: ENV, stdio: 'pipe' });
  let admin = (await call('POST', '/api/auth/login', { body: { email: 'admin2@example.com', password: 'testpass123' } })).cookie;
  const s = await call('POST', '/api/auth/2fa/setup', { cookie: admin });
  admin = (await call('POST', '/api/auth/2fa/enable', { cookie: admin, body: { code: totp.hotp(s.json.secret, Math.floor(Date.now() / 30000)) } })).cookie;
  const noCac = await call('POST', `/api/admin/dealers/${id}/seller-type`, { cookie: admin, body: { type: 'dealer' } });
  assert.deepStrictEqual([noCac.status, noCac.json.field], [400, 'cacNumber'], 'a dealer needs a CAC number');
  const up = await call('POST', `/api/admin/dealers/${id}/seller-type`, { cookie: admin, body: { type: 'dealer', cacType: 'BN', cacNumber: '1112223', businessName: 'Sola Cars', note: 'showed CAC in the office' } });
  assert.deepStrictEqual([up.status, up.json.type], [200, 'dealer']);
  let me = (await call('GET', '/api/dealer/me', { cookie: sola.cookie })).json.dealer;
  assert.deepStrictEqual([me.kind, me.status, me.businessName, me.cacNumber], ['business', 'approved', 'Sola Cars', '1112223']);
  assert.strictEqual((await call('POST', `/api/admin/dealers/${id}/seller-type`, { cookie: admin, body: { type: 'dealer' } })).status, 400, 'already a dealer');
  assert.strictEqual((await call('POST', `/api/admin/dealers/${id}/seller-type`, { cookie: admin, body: { type: 'private' } })).json.type, 'private');
  me = (await call('GET', '/api/dealer/me', { cookie: sola.cookie })).json.dealer;
  assert.deepStrictEqual([me.kind, me.status, me.liveLimit], ['personal', 'unverified', 1]);
  assert.strictEqual((await call('POST', `/api/admin/dealers/${id}/seller-type`, { cookie: admin, body: { type: 'verified' } })).json.type, 'verified');
  me = (await call('GET', '/api/dealer/me', { cookie: sola.cookie })).json.dealer;
  assert.deepStrictEqual([me.kind, me.status, me.liveLimit], ['personal', 'approved', 5]);
  const hist = (await call('GET', `/api/admin/dealers/${id}`, { cookie: admin })).json.events.filter((e) => e.step === 'seller_type').map((e) => e.note);
  assert.deepStrictEqual(hist, ['Private Seller → Verified Seller', 'Verified Dealer → Private Seller', 'Private Seller → Verified Dealer: showed CAC in the office']);
});

// ---------- Dealer logo (Nov 2026): add at sign-up or later from "My seller page"; staff can take it down ----------
test('dealer logo: given at sign-up, changed or removed later, shown on the seller page; checked by its bytes and size', async () => {
  // At sign-up, alongside the business details
  const sf = await signUp('logo-signup@example.com', { business: 'Logo Motors Ltd', cac: '8810001', phone: '08066660001' });
  assert.strictEqual(sf.dealer.logo, null, 'no logo unless one is added');
  const f = new FormData();
  for (const [k, val] of Object.entries({ businessName: 'Logo Motors Ltd', cacType: 'RC', cacNumber: '8810002', state: 'Lagos', lga: 'Ikeja', address: '3 Oba Akran Avenue, Ikeja' })) f.append(k, val);
  f.append('cac', new Blob([PNG], { type: 'image/png' }), 'cac.png');
  f.append('logo', new Blob([PNG], { type: 'image/png' }), 'logo.png');
  const second = await signUp('logo-signup2@example.com', { business: 'Other Name Ltd', cac: '8810003', phone: '08066660003' });
  const db0 = sqlite(); db0.prepare("UPDATE dealers SET status = 'more_info' WHERE id = ?").run(second.dealer.id); db0.close(); // "we need more": the form can be sent again
  const withLogo = await call('POST', '/api/dealer', { cookie: second.cookie, form: f });
  assert.strictEqual(withLogo.status, 200, JSON.stringify(withLogo.json));
  assert.match(String(withLogo.json.dealer.logo), /^\/uploads\/logos\/logo-motors-ltd-logo-[a-f0-9]{6}\.png$/);

  // Later, from "My seller page" (Ade is approved): add, refuse bad files, change, remove
  const send = (file, name, cookie = ade.cookie) => { const fd = new FormData(); fd.append('logo', file, name); return call('POST', '/api/dealer/logo', { cookie, form: fd }); };
  assert.strictEqual((await send(new Blob(['not a picture'], { type: 'image/png' }), 'logo.png')).status, 400, 'checked by its real bytes, not the name');
  assert.strictEqual((await send(new Blob([PNG, Buffer.alloc(2 * 1024 * 1024)], { type: 'image/png' }), 'big.png')).status, 400, 'over 2 MB is refused');
  assert.strictEqual((await call('POST', '/api/dealer/logo', { cookie: ade.cookie, form: new FormData() })).status, 400, 'no file');
  const added = await send(new Blob([PNG], { type: 'image/png' }), 'ade.png');
  assert.strictEqual(added.status, 200, JSON.stringify(added.json));
  assert.strictEqual((await fetch(B + added.json.logo)).status, 200, 'the logo is served');
  const slug = adeSlug();
  assert.strictEqual((await call('GET', `/api/dealers/${slug}`)).json.seller.logo, added.json.logo);
  const html = await (await fetch(`${B}/dealers/${slug}`)).text();
  assert.match(html, /<img class="ssr-logo-img" src="\/r\/400\/logos\/ade-motors-ltd-logo-[a-f0-9]{6}\.webp"/);
  assert.match(html, /"logo":"[^"]+\/uploads\/logos\/ade-motors-ltd-logo-/, 'the logo is in the AutoDealer structured data');
  const changed = await send(new Blob([PNG], { type: 'image/png' }), 'ade2.png');
  assert.notStrictEqual(changed.json.logo, added.json.logo);
  assert.strictEqual((await fetch(B + added.json.logo)).status, 404, 'the old logo file is deleted');
  if (lister) assert.strictEqual((await send(new Blob([PNG], { type: 'image/png' }), 'x.png', lister)).status, 403, 'listers cannot change the logo');
  assert.strictEqual((await call('POST', '/api/dealer/logo', { form: new FormData() })).status, 403, 'signed out');

  // Staff can take a logo down; it is logged
  const id = (await call('GET', '/api/dealer/me', { cookie: ade.cookie })).json.dealer.id;
  assert.strictEqual((await call('POST', `/api/admin/dealers/${id}/remove-logo`, { cookie: ade.cookie })).status, 403, 'dealers cannot use the staff route');
  assert.strictEqual((await call('POST', `/api/admin/dealers/${id}/remove-logo`, { cookie: staffCookie })).status, 200);
  assert.strictEqual((await call('GET', '/api/dealer/me', { cookie: ade.cookie })).json.dealer.logo, null);
  const ev = (await call('GET', `/api/admin/dealers/${id}`, { cookie: staffCookie })).json.events.filter((e) => e.step === 'logo').map((e) => e.note);
  assert.deepStrictEqual(ev, ['Logo taken down by Korrect Cars', 'Changed the business logo', 'Added a business logo']);

  // The dealer can add one again, then remove it themselves
  assert.strictEqual((await send(new Blob([PNG], { type: 'image/png' }), 'again.png')).status, 200);
  assert.strictEqual((await call('DELETE', '/api/dealer/logo', { cookie: ade.cookie })).json.logo, null);
  assert.strictEqual((await call('GET', `/api/dealers/${slug}`)).json.seller.logo, null);
});

// ---------- Settings page (Nov 2026 bug): on/off switches must load as 'on'/'off', or the form shows "Off" ----------
test('settings form: Partner dealers and Swap load as on/off, and saving the form unchanged keeps them on', async () => {
  const totp = require('../server/lib/totp');
  await call('POST', '/api/auth/register', { body: { name: 'Settings Admin', email: 'admin3@example.com', phone: '08012340077', password: 'testpass123' } });
  const d3 = sqlite(); d3.prepare("UPDATE users SET email_verified = 1 WHERE email = 'admin3@example.com'").run(); d3.close();
  execFileSync(process.execPath, [path.join(ROOT, 'server/tools-make-staff.js'), 'admin3@example.com', 'admin'], { env: ENV, stdio: 'pipe' });
  let admin = (await call('POST', '/api/auth/login', { body: { email: 'admin3@example.com', password: 'testpass123' } })).cookie;
  const s = await call('POST', '/api/auth/2fa/setup', { cookie: admin });
  admin = (await call('POST', '/api/auth/2fa/enable', { cookie: admin, body: { code: totp.hotp(s.json.secret, Math.floor(Date.now() / 30000)) } })).cookie;

  assert.strictEqual((await call('PUT', '/api/admin/settings', { cookie: admin, body: { marketplace: 'on', swap: 'on' } })).status, 200);
  const form = (await call('GET', '/api/admin/settings', { cookie: admin })).json;
  for (const [k, f] of Object.entries(form.fields)) {
    if (f.type !== 'choice') continue;
    assert.ok(f.options.some(([o]) => o === form.values[k]), `${k} loads as one of its options, not ${JSON.stringify(form.values[k])}`);
  }
  assert.deepStrictEqual([form.values.marketplace, form.values.swap], ['on', 'on']);
  // What the page sends back when someone only edits another field
  const saved = await call('PUT', '/api/admin/settings', { cookie: admin, body: { ...form.values, hours: 'Mon–Sat, 8am – 6pm' } });
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.json));
  const after = (await call('GET', '/api/admin/settings', { cookie: admin })).json.values;
  assert.deepStrictEqual([after.marketplace, after.swap], ['on', 'on'], 'saving the page does not switch them off');

  // Pay Small Small calculator minimum (Dec 2026): ₦7,000,000 unless staff change it; "8,000,000" with commas saves
  assert.strictEqual((await call('GET', '/api/config')).json.bnpl.minPrice, 7000000);
  assert.strictEqual((await call('PUT', '/api/admin/settings', { cookie: admin, body: { bnplMinPrice: '8,000,000' } })).status, 200);
  assert.strictEqual((await call('GET', '/api/config')).json.bnpl.minPrice, 8000000);
  assert.strictEqual((await call('PUT', '/api/admin/settings', { cookie: admin, body: { bnplMinPrice: '-5' } })).status, 400, 'no negative minimum');
  assert.strictEqual((await call('PUT', '/api/admin/settings', { cookie: admin, body: { bnplMinPrice: '7000000' } })).status, 200);
  assert.strictEqual((await call('GET', '/api/config')).json.bnpl.minPrice, 7000000);

  // Price guides (Dec 2026): a range needs both ends, low ≤ high, and at least one source
  const base = { make: 'Toyota', model: 'Avalon', year: 2012, checked: '2026-12-01', sources: [{ name: 'Test source', url: 'https://example.com/avalon' }] };
  assert.strictEqual((await call('POST', '/api/admin/price-guides', { cookie: admin, body: { ...base } })).status, 400, 'no price range');
  assert.strictEqual((await call('POST', '/api/admin/price-guides', { cookie: admin, body: { ...base, tokunboLow: 9000000 } })).status, 400, 'half a range');
  assert.strictEqual((await call('POST', '/api/admin/price-guides', { cookie: admin, body: { ...base, tokunboLow: 9000000, tokunboHigh: 8000000 } })).status, 400, 'low above high');
  assert.strictEqual((await call('POST', '/api/admin/price-guides', { cookie: admin, body: { ...base, sources: [], tokunboLow: 8000000, tokunboHigh: 9000000 } })).status, 400, 'no source');
  const made = await call('POST', '/api/admin/price-guides', { cookie: admin, body: { ...base, tokunboLow: 8000000, tokunboHigh: 9500000 } });
  assert.strictEqual(made.status, 201, JSON.stringify(made.json));
  assert.strictEqual(made.json.guide.slug, '2012-toyota-avalon');
  assert.strictEqual((await call('POST', '/api/admin/price-guides', { cookie: admin, body: { ...base, tokunboLow: 8000000, tokunboHigh: 9500000 } })).status, 409, 'one guide per model and year');
  assert.match(await (await fetch(B + '/car-prices/2012-toyota-avalon')).text(), /<h1>2012 Toyota Avalon price in Nigeria<\/h1>/);
  assert.strictEqual((await call('PUT', '/api/admin/price-guides/' + made.json.guide.id, { cookie: admin, body: { ...base, tokunboLow: 8000000, tokunboHigh: 9500000, status: 'draft' } })).status, 200);
  assert.strictEqual((await fetch(B + '/car-prices/2012-toyota-avalon')).status, 404, 'a draft is not on the site');
  assert.strictEqual((await call('DELETE', '/api/admin/price-guides/' + made.json.guide.id, { cookie: admin })).status, 200);
});

// ---------- Saved-car alerts (Nov 2026): price drop, sold (with similar cars), new photos; no repeats; switch off ----------
test('saved-car alerts: emails on a real price drop, new photos and sold; never twice; not when switched off', async () => {
  const buyer = 'saver@example.com';
  await call('POST', '/api/auth/register', { body: { name: 'Sade Saver', email: buyer, phone: '08012340055', password: 'testpass123' } });
  const db = sqlite(); db.prepare('UPDATE users SET email_verified = 1 WHERE email = ?').run(buyer); db.close();
  const me = (await call('POST', '/api/auth/login', { body: { email: buyer, password: 'testpass123' } })).cookie;
  const d0 = sqlite(); const was = d0.prepare("SELECT verified_at FROM dealers WHERE business_name = 'Ade Motors Ltd'").get().verified_at;
  d0.prepare("UPDATE dealers SET verified_at = '2025-01-01 00:00:00' WHERE business_name = 'Ade Motors Ltd'").run(); d0.close(); // past the new-dealer limit for this test
  const added = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(901), { title: '2017 Toyota Camry XLE', year: '2017', price: '10000000' }) });
  assert.strictEqual(added.status, 201, JSON.stringify(added.json));
  const id = added.json.car.id;
  assert.strictEqual((await call('POST', `/api/me/saved/${id}`, { cookie: me })).status, 200);
  assert.strictEqual((await call('GET', '/api/me/saved', { cookie: me })).json.alerts, true, 'on by default');

  const mails = (kind) => (log.match(new RegExp(`To: ${buyer} \\| ${kind}`, 'g')) || []).length;
  const settle = () => new Promise((s) => setTimeout(s, 600));
  const edit = (extra, photo = false) => {
    const f = carForm(makeVin(901), { title: '2017 Toyota Camry XLE', year: '2017', ...extra });
    if (!photo) { f.delete('photos'); }
    return call('PUT', `/api/dealer/cars/${id}`, { cookie: ade.cookie, form: f });
  };

  // A small change (₦20,000) is not a price drop worth an email
  assert.strictEqual((await edit({ price: '9980000' })).status, 200); await settle();
  assert.strictEqual(mails('Price drop'), 0);
  // A real drop: one email, with old and new price
  await edit({ price: '9000000' }); await settle();
  assert.strictEqual(mails('Price drop: 2017 Toyota Camry XLE is now ₦9,000,000 \\(was ₦9,980,000\\)'), 1);
  // Same price again (other edits): no repeat
  await edit({ price: '9000000', mileage: '61,000 miles' }); await settle();
  assert.strictEqual(mails('Price drop'), 1);
  // New photos: one email, then nothing more for a week
  await edit({ price: '9000000' }, true); await settle();
  assert.strictEqual(mails('New photos: 2017 Toyota Camry XLE'), 1);
  await edit({ price: '9000000' }, true); await settle();
  assert.strictEqual(mails('New photos'), 1, 'at most once a week');

  // Switched off: nothing
  assert.strictEqual((await call('POST', '/api/me/car-alerts', { cookie: me, body: { on: false } })).json.alerts, false);
  await edit({ price: '8500000' }); await settle();
  assert.strictEqual(mails('Price drop'), 1, 'no email while alerts are off');
  await call('POST', '/api/me/car-alerts', { cookie: me, body: { on: true } });

  // Sold: one email naming similar cars still for sale; never a second time
  assert.strictEqual((await call('POST', `/api/dealer/cars/${id}/status`, { cookie: ade.cookie, body: { status: 'sold' } })).status, 200); await settle();
  assert.strictEqual(mails('The 2017 Toyota Camry XLE you saved has been sold'), 1);
  const soldMail = log.slice(log.lastIndexOf(`To: ${buyer} | The 2017 Toyota Camry XLE you saved has been sold`));
  assert.match(soldMail.slice(0, 1500), /Similar cars still for sale:\n- /, 'lists similar cars');
  await call('POST', `/api/dealer/cars/${id}/status`, { cookie: ade.cookie, body: { status: 'available' } });
  await call('POST', `/api/dealer/cars/${id}/status`, { cookie: ade.cookie, body: { status: 'sold' } }); await settle();
  assert.strictEqual(mails('The 2017 Toyota Camry XLE you saved has been sold'), 1, 'sold email only once');
  assert.strictEqual((log.match(new RegExp(`To: ${'ade@example.com'} \\| (Price drop|New photos|The 2017)`, 'g')) || []).length, 0, 'the seller who made the change is not emailed');
  const d1 = sqlite(); d1.prepare("UPDATE dealers SET verified_at = ? WHERE business_name = 'Ade Motors Ltd'").run(was); d1.close();
});

test('seller growth kit: a badge for approved sellers, a share panel switch, and one monthly report per seller', async () => {
  const slug = (await call('GET', '/api/cars?state=Lagos&lga=Ikeja&limit=100')).json.cars.find((c) => c.seller_slug).seller_slug;
  const badge = await fetch(`${B}/badge/${slug}.svg`);
  assert.strictEqual(badge.status, 200);
  assert.match(badge.headers.get('content-type'), /image\/svg\+xml/);
  assert.strictEqual(badge.headers.get('cross-origin-resource-policy'), 'cross-origin', 'other websites may show the badge');
  assert.match(await badge.text(), /Verified Dealer on Korrect Cars/);
  assert.strictEqual((await fetch(`${B}/badge/no-such-seller.svg`)).status, 404);
  // The switch is on by default, and the owner can turn it off and on
  const me = await call('GET', '/api/dealer/me', { cookie: ade.cookie });
  assert.strictEqual(me.json.dealer.reportEmails, true);
  assert.strictEqual((await call('POST', '/api/dealer/report', { cookie: ade.cookie, body: { on: false } })).json.reportEmails, false);
  const month = new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 7); // this Lagos month, so today's views count
  const off = await call('POST', '/api/admin/seller-reports', { cookie: staffCookie, body: { month } });
  assert.strictEqual(off.json.sent, 0, 'switched off: no report');
  await call('POST', '/api/dealer/report', { cookie: ade.cookie, body: { on: true } });
  // Staff (administrators and sales) can send reports by hand; sellers cannot
  assert.strictEqual((await call('POST', '/api/admin/seller-reports', { cookie: ade.cookie, body: { month } })).status, 403);
  const before = mailsTo('ade@example.com');
  const first = await call('POST', '/api/admin/seller-reports', { cookie: staffCookie, body: { month } });
  assert.ok(first.json.sent >= 1);
  await wait(50);
  assert.strictEqual(mailsTo('ade@example.com'), before + 1);
  assert.match(log, /Your cars on Korrect Cars in [A-Z][a-z]+ \d{4}: [\d,]+ views, [\d,]+ WhatsApp taps/);
  assert.strictEqual((await call('POST', '/api/admin/seller-reports', { cookie: staffCookie, body: { month } })).json.sent, 0, 'never twice in a month');
  const stats = await call('GET', '/api/dealer/stats', { cookie: ade.cookie });
  assert.strictEqual(typeof stats.json.waMonth, 'number');
});

test('a car can be placed away from its seller (Buffy cars in Abuja on Korrect Cars\' account); staff only', async () => {
  const { carValues } = require('../server/lib/car-values');
  const base = { title: 'X', make: 'Toyota', model: 'Camry', body: 'Sedan', year: 2015, price: 1000000, mileage: '50000', status: 'available' };
  assert.deepStrictEqual([carValues({ ...base, carState: 'Abuja (FCT)', carLga: 'Abuja Municipal (AMAC)' }, { staff: true }).state, carValues({ ...base, carState: 'Abuja (FCT)', carLga: 'Abuja Municipal (AMAC)' }, { staff: true }).lga], ['Abuja (FCT)', 'Abuja Municipal (AMAC)']);
  assert.strictEqual(carValues({ ...base, carState: 'Abuja (FCT)' }, { staff: false }).state, undefined, 'dealers cannot move a car away from their own place');
  assert.throws(() => carValues({ ...base, carState: 'Abuja (FCT)', carLga: 'Ikeja' }, { staff: true }), /local government/);
  assert.deepStrictEqual([carValues({ ...base, carState: '' }, { staff: true }).state], [null], 'empty: back to the seller\'s place');
  // One of Korrect Cars' own cars, placed in Abuja Municipal
  const own = { slug: '2016-lexus-es-350-bf-test' };
  { const db = sqlite(); db.prepare("INSERT INTO cars (slug, title, make, model, body, year, price, mileage, status, dealer_id, photos) VALUES (?, '2016 Lexus ES 350 BF', 'Lexus', 'ES 350', 'Sedan', 2016, 20000000, '60000', 'available', 1, '[]')").run(own.slug); db.close(); }
  { const db = sqlite(); db.prepare("UPDATE cars SET state = 'Abuja (FCT)', lga = 'Abuja Municipal (AMAC)' WHERE slug = ?").run(own.slug); db.close(); }
  const inAbuja = (await call('GET', '/api/cars?state=' + encodeURIComponent('Abuja (FCT)') + '&lga=' + encodeURIComponent('Abuja Municipal (AMAC)') + '&limit=100')).json.cars;
  assert.ok(inAbuja.some((c) => c.slug === own.slug), 'found by the Abuja filter');
  assert.ok(!(await call('GET', '/api/cars?state=Lagos&limit=100')).json.cars.some((c) => c.slug === own.slug), 'no longer under Lagos');
  const page = await (await fetch(B + '/cars/' + own.slug)).text();
  assert.match(page, /<title>[^<]* for Sale in Abuja[^<]*<\/title>/);
  assert.match(page, /View it at a partner car lot in Abuja/);
  assert.strictEqual((await call('GET', '/api/cars/' + own.slug)).json.car.lga, 'Abuja Municipal (AMAC)');
  { const db = sqlite(); db.prepare('UPDATE cars SET state = NULL, lga = NULL WHERE slug = ?').run(own.slug); db.close(); }
});

// ---------- Brand/model hubs and city pages (Dec 2026) ----------
test('brand pages show live figures; city links appear only when stock is in 2+ states; empty cities redirect', async () => {
  const toy = (await call('GET', '/api/cars?limit=all')).json.cars.filter((c) => c.make === 'Toyota' && c.status === 'available');
  assert.ok(toy.length >= 2, 'test data has Toyotas');
  const d0 = sqlite(); const was = d0.prepare('SELECT state, lga FROM cars WHERE id = ?').get(toy[0].id);
  // All Toyotas in one state: no city links
  d0.prepare("UPDATE cars SET state = 'Lagos', lga = NULL WHERE make = 'Toyota'").run(); d0.close();
  const fresh = () => call('POST', '/api/enquiries', { body: {} }); // any change through the API clears the short-lived stock copy (lib/memo.js)
  await fresh();
  let html = await (await fetch(B + '/cars/toyota')).text();
  assert.match(html, /<h1>Toyota for sale in Nigeria<\/h1>/);
  assert.match(html, /Toyota cars for sale in Nigeria, ₦[\d,]+ to ₦[\d,]+\. Pay Small Small from about ₦[\d,]+ a month/);
  assert.doesNotMatch(html, /Toyota by city/, 'one state only: no city links');
  // Lagos holds every Toyota, so its city page names the brand page as canonical
  html = await (await fetch(B + '/cars/toyota/lagos')).text();
  assert.match(html, /<link rel="canonical" href="[^"]*\/cars\/toyota">/);
  // One Toyota moves to Abuja: both cities are linked and Abuja's page stands on its own
  const d1 = sqlite(); d1.prepare("UPDATE cars SET state = 'Abuja (FCT)' WHERE id = ?").run(toy[0].id); d1.close(); await fresh();
  html = await (await fetch(B + '/cars/toyota')).text();
  assert.match(html, /Toyota by city/);
  assert.match(html, /href="\/cars\/toyota\/lagos">Toyota in Lagos<\/a>/);
  assert.match(html, /href="\/cars\/toyota\/abuja-fct">Toyota in Abuja<\/a> \(1 for sale\)/);
  const ab = await fetch(B + '/cars/toyota/abuja-fct');
  assert.strictEqual(ab.status, 200);
  html = await ab.text();
  assert.match(html, /<h1>Toyota for sale in Abuja<\/h1>/);
  assert.match(html, /<title>Toyota for Sale in Abuja/);
  // One car is too thin for Google (hubs.MIN_INDEX): visitors see the page, search engines are told not to index it
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
  assert.doesNotMatch(html, /pagead2\.googlesyndication/, 'no ads on thin pages');
  // A model's city page; a state with no Toyota redirects to the brand; a made-up place is not found
  const model = toy[0].model.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  assert.strictEqual((await fetch(`${B}/cars/toyota/${model}/abuja-fct`)).status, 200);
  const empty = await fetch(B + '/cars/toyota/rivers', { redirect: 'manual' });
  assert.strictEqual(empty.status, 301);
  assert.strictEqual(new URL(empty.headers.get('location'), B).pathname, '/cars/toyota');
  assert.strictEqual((await fetch(B + '/cars/toyota/atlantis')).status, 404);
  const map = await (await fetch(B + '/sitemap.xml')).text();
  assert.doesNotMatch(map, /\/cars\/toyota\/abuja-fct</, 'a city with under 3 cars stays out of the sitemap');
  assert.strictEqual(/\/cars\/toyota\/lagos</.test(map), toy.length - 1 >= 3, 'Lagos is listed only with 3 or more cars');
  const d2 = sqlite(); d2.prepare("UPDATE cars SET state = NULL, lga = NULL WHERE make = 'Toyota'").run(); d2.prepare('UPDATE cars SET state = ?, lga = ? WHERE id = ?').run(was.state, was.lga, toy[0].id); d2.close(); await fresh();
});

// ---------- Price guides (Dec 2026): /car-prices pages with sources, specs and live stock ----------
test('price guide pages: researched set loaded, each with sources, date, specs and FAQ; in sitemap and llms.txt', async () => {
  const list = (await call('GET', '/api/car-prices')).json.guides;
  assert.ok(list.length >= 30, `at least 30 guides (got ${list.length})`);
  for (const g of list) {
    assert.ok(g.sources.length >= 1 && g.sources.every((x) => x.name && /^https:\/\//.test(x.url)), `${g.title} has linked sources`);
    assert.ok(g.tokunbo || g.used, `${g.title} has a price range`);
    for (const r of [g.tokunbo, g.used].filter(Boolean)) assert.ok(r[0] > 0 && r[0] <= r[1], `${g.title} range is low ≤ high`);
    assert.match(g.checked, /^\d{4}-\d{2}-\d{2}$/);
  }
  const res = await fetch(B + '/car-prices/2014-toyota-camry');
  assert.strictEqual(res.status, 200);
  const html = await res.text();
  assert.match(html, /<title>2014 Toyota Camry Price in Nigeria \(December 2026\)/);
  assert.match(html, /<h1>2014 Toyota Camry price in Nigeria<\/h1>/);
  assert.match(html, /tokunbo \(foreign used\)/);
  assert.match(html, /Prices checked on <time datetime="2026-12-02">/);
  assert.match(html, /carlots\.ng/);
  assert.match(html, /2014 Toyota Camry specs<\/h2>.*2\.5L 4-cylinder/s, 'specs from lib/model-facts.js');
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /href="\/car-prices\/2012-toyota-camry"/, 'links to other years');
  // Buying advice (lib/price-guide-content.js) makes each guide a full page, not a bare price (AdSense, Dec 2026)
  assert.match(html, /<h2>What you get in a 2014 Toyota Camry<\/h2>.*seventh generation \(XV50\)/s);
  assert.match(html, /<h2>2014 Toyota Camry price against other years<\/h2>/);
  assert.match(html, /<h2>What to check before you buy a 2014 Toyota Camry<\/h2>/);
  assert.match(html, /<h2>Running a Toyota Camry in Nigeria<\/h2>/);
  const words = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
  assert.ok(words > 650, `guide page has ${words} words`);
  assert.strictEqual((await fetch(B + '/car-prices/1999-made-up-car')).status, 404);
  const idx = await (await fetch(B + '/car-prices')).text();
  assert.match(idx, /<h1>Car prices in Nigeria<\/h1>/);
  assert.match(await (await fetch(B + '/sitemap.xml')).text(), /\/car-prices\/2014-toyota-camry</);
  assert.match(await (await fetch(B + '/llms.txt')).text(), /2014 Toyota Camry price in Nigeria/);
  // The Toyota brand page links to its price guides
  assert.match(await (await fetch(B + '/cars/toyota')).text(), /Toyota prices by year/);
});

// Category and budget pages (Dec 2026): offered to Google only with 10+ cars in stock; thinner ones are noindex and
// left out of the sitemap, so a small stock doesn't produce many near-identical lists
test('category and budget pages: indexed only from 10 cars in stock', async () => {
  const cats = require('../server/lib/categories');
  assert.strictEqual(cats.MIN_INDEX, 10);
  const stock = (await call('GET', '/api/cars?limit=all')).json.cars.filter((c) => c.status === 'available');
  const map = await (await fetch(B + '/sitemap.xml')).text();
  for (const c of cats.pages()) {
    const n = stock.filter(c.test).length;
    const html = await (await fetch(`${B}/cars/${c.slug}`)).text();
    const hidden = /<meta name="robots" content="noindex/.test(html);
    assert.strictEqual(hidden, n < 10, `/cars/${c.slug} with ${n} cars: noindex should be ${n < 10}`);
    assert.strictEqual(map.includes(`/cars/${c.slug}<`), n >= 10, `/cars/${c.slug} with ${n} cars in the sitemap: ${n >= 10}`);
  }
});

// ---------- Dashboards (Dec 2026): staff overview, seller dashboard, buyer overview, page views, car history ----------
test('dashboards: staff overview, seller dashboard and buyer overview have their figures; page views and car history are recorded', async () => {
  const sc = staffCookie || await staff();
  // Page views: public pages only, once per visitor a day, sources grouped, private pages and bots skipped
  const pv = (body, ip, ua) => fetch(`${B}/api/pv`, { method: 'POST', headers: { 'x-requested-with': 'korrect', 'content-type': 'application/json', 'x-forwarded-for': ip, ...(ua ? { 'user-agent': ua } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
  assert.strictEqual((await pv({ path: '/car-prices/2014-toyota-camry', ref: 'https://www.google.com/' }, '10.88.0.1')).result, 'counted');
  assert.strictEqual((await pv({ path: '/car-prices/2014-toyota-camry', ref: 'internal' }, '10.88.0.1')).result, 'repeat');
  assert.strictEqual((await pv({ path: '/blog', ref: 'https://chatgpt.com/' }, '10.88.0.2')).result, 'counted');
  assert.strictEqual((await pv({ path: '/account', ref: '' }, '10.88.0.3')).result, 'skipped', 'account pages are never counted');
  assert.strictEqual((await pv({ path: '/blog', ref: '' }, '10.88.0.4', 'Googlebot/2.1')).result, 'bot');
  // Car history: marking a car sold and back on sale is logged
  const car = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.find((c) => c.status === 'available' && Number(c.price) > 0 && /\d/.test(String(c.mileage || '')));
  assert.ok(car, 'Ade has a car for sale with its mileage (needed to put it back on sale)');
  await call('POST', `/api/dealer/cars/${car.id}/status`, { cookie: ade.cookie, body: { status: 'sold' } });
  assert.strictEqual((await call('POST', `/api/dealer/cars/${car.id}/status`, { cookie: ade.cookie, body: { status: 'available' } })).status, 200);
  await wait(300); // the history is written alongside the saved-car alerts, in the background
  const db = sqlite(); const ev = db.prepare('SELECT kind FROM car_events WHERE car_id = ? ORDER BY id').all(car.id).map((r) => r.kind); db.close();
  assert.deepStrictEqual(ev.slice(-2), ['sold', 'relisted']);
  // Staff overview
  const d = await call('GET', '/api/admin/dashboard?days=30', { cookie: sc });
  assert.strictEqual(d.status, 200);
  const x = d.json;
  assert.strictEqual(x.series.days.length, 30);
  assert.strictEqual(x.series.views.length, 30);
  for (const k of ['carViews', 'waTaps', 'leads', 'pss', 'sold', 'carsAdded', 'newUsers']) assert.ok(x.kpis[k] && typeof x.kpis[k].now === 'number', `kpi ${k}`);
  assert.ok(x.kpis.sold.now >= 1, 'the car marked sold counts');
  assert.ok(x.stock.live >= 1 && Array.isArray(x.stock.bySeller) && x.stock.byBand.length === 6);
  assert.ok(Array.isArray(x.todo));
  assert.ok(x.traffic.total >= 2 && x.traffic.sources.search >= 1 && x.traffic.sources.ai >= 1, 'page views by source');
  assert.ok(x.traffic.topPages.some((p) => p.path === '/car-prices/2014-toyota-camry'));
  assert.strictEqual((await call('GET', '/api/admin/dashboard', { cookie: ade.cookie })).status, 403, 'sellers cannot open the staff overview');
  // Seller dashboard: own cars only
  const s = (await call('GET', '/api/dealer/dashboard?days=7', { cookie: ade.cookie })).json;
  assert.strictEqual(s.series.days.length, 7);
  assert.ok(s.stock.live >= 1 && s.health.length === s.stock.live);
  for (const h of s.health) assert.ok(h.score >= 0 && h.score <= 100 && Array.isArray(h.tips));
  assert.strictEqual((await call('GET', '/api/dealer/dashboard', { cookie: (await signUp('nodash@example.com', { business: 'No Dash Autos', cac: '5550002', phone: '08055550002' })).cookie })).json.stock.live, 0, 'each seller sees only their own');
  // Buyer overview: price change since saving
  await call('POST', '/api/auth/register', { body: { name: 'Bola Buyer', email: 'bola@example.com', phone: '08033334444', password: 'testpass123' } });
  const dbv = sqlite(); dbv.prepare('UPDATE users SET email_verified = 1 WHERE email = ?').run('bola@example.com'); dbv.close();
  const bc = (await call('POST', '/api/auth/login', { body: { email: 'bola@example.com', password: 'testpass123' } })).cookie;
  await call('POST', `/api/me/saved/${car.id}`, { cookie: bc });
  const db2 = sqlite(); db2.prepare('UPDATE saved_cars SET saved_price = saved_price + 500000 WHERE car_id = ?').run(car.id); db2.close();
  const or = await call('GET', '/api/me/overview', { cookie: bc }); assert.strictEqual(or.status, 200, JSON.stringify(or.json)); const o = or.json;
  assert.strictEqual(o.saved.count, 1);
  assert.strictEqual(o.saved.cars[0].change, -500000, 'down ₦500,000 since saved');
  assert.strictEqual(o.saved.drops, 1);
  assert.ok(Array.isArray(o.searches) && Array.isArray(o.similar));
  assert.ok([401, 403].includes((await call('GET', '/api/me/overview')).status), 'signed-out visitors get nothing');
});

// ---------- Car lots (Dec 2026): several lots per dealer, in the same LGA, other LGAs or other states ----------
test('car lots: a dealer adds lots; cars take the lot\'s place and number; team members can be linked to lots; staff can hide a lot', async () => {
  const sc = staffCookie || await staff();
  const add = (body, cookie = ade.cookie) => call('POST', '/api/dealer/lots', { cookie, body });
  // Checks on what the dealer types
  assert.strictEqual((await add({ name: 'Wuse yard', state: 'Atlantis', lga: 'X', address: '1 Main Street' })).json.field, 'state');
  assert.strictEqual((await add({ name: 'Wuse yard', state: 'Abuja (FCT)', lga: 'Ikeja', address: '1 Main Street' })).json.field, 'lga', 'the LGA must be in that state');
  assert.strictEqual((await add({ name: 'Wuse yard', state: 'Abuja (FCT)', lga: 'Abuja Municipal (AMAC)', address: '1 Main Street', whatsapp: '123' })).json.field, 'whatsapp');
  const abuja = await add({ name: 'Wuse yard', state: 'Abuja (FCT)', lga: 'Abuja Municipal (AMAC)', address: '5 Aminu Kano Crescent, Wuse 2', whatsapp: '08091112222' });
  assert.strictEqual(abuja.status, 201, JSON.stringify(abuja.json));
  const ikeja2 = await add({ name: 'Allen Avenue lot', state: 'Lagos', lga: 'Ikeja', address: '40 Allen Avenue, Ikeja' });
  assert.strictEqual(ikeja2.status, 201, 'a second lot in the same LGA is fine');
  assert.strictEqual((await add({ name: 'My yard', state: 'Lagos', lga: 'Ikeja', address: '1 Somewhere Road' }, tunde.cookie)).status, 403, 'private sellers have no lots');
  const lots = (await call('GET', '/api/dealer/lots', { cookie: ade.cookie })).json;
  assert.strictEqual(lots.lots.length, 2); assert.strictEqual(lots.limit, 10);
  // A car placed at the Abuja lot: Abuja in search, the lot on the car page, the lot's WhatsApp for buyers
  const made = await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(880), { title: '2017 Toyota Corolla LE', make: 'Toyota', model: 'Corolla', status: 'hidden', lotId: String(abuja.json.id) }) }); // hidden first: Ade is at the 50-car limit
  assert.strictEqual(made.status, 201, JSON.stringify(made.json));
  const id = made.json.car.id;
  const db = sqlite(); db.prepare("UPDATE cars SET status = 'available' WHERE id = ?").run(id); db.close();
  await call('POST', '/api/enquiries', { body: {} }); // clears the short-lived stock copy
  const slug = (await call('GET', '/api/dealer/cars', { cookie: ade.cookie })).json.cars.find((c) => c.id === id).slug;
  const page = (await call('GET', `/api/cars/${slug}`)).json.car;
  assert.deepStrictEqual([page.state, page.lga], ['Abuja (FCT)', 'Abuja Municipal (AMAC)']);
  assert.strictEqual(page.lot.name, 'Wuse yard');
  assert.strictEqual(page.seller_whatsapp, '+2348091112222', 'buyers reach the lot\'s own WhatsApp');
  const wa = await fetch(`${B}/api/wa/${slug}`, { redirect: 'manual' });
  assert.match(wa.headers.get('location'), /wa\.me\/2348091112222/);
  const inAbuja = (await call('GET', '/api/cars?state=' + encodeURIComponent('Abuja (FCT)') + '&lga=' + encodeURIComponent('Abuja Municipal (AMAC)'))).json.cars;
  assert.ok(inAbuja.some((c) => c.id === id), 'the State and LGA filters find it');
  const seller = (await call('GET', '/api/dealers/' + (await call('GET', '/api/dealer/me', { cookie: ade.cookie })).json.dealer.slug)).json;
  assert.ok(seller.seller.lots.some((l) => l.name === 'Wuse yard' && l.cars >= 1), 'the seller page lists the lots');
  // A lot that moves takes its cars along
  assert.strictEqual((await call('PUT', `/api/dealer/lots/${abuja.json.id}`, { cookie: ade.cookie, body: { name: 'Garki yard', state: 'Abuja (FCT)', lga: 'Gwagwalada', address: '2 Garki Road', whatsapp: '08091112222' } })).status, 200);
  const db2 = sqlite(); const moved = db2.prepare('SELECT lga, location FROM cars WHERE id = ?').get(id); db2.close();
  assert.deepStrictEqual([moved.lga, moved.location], ['Gwagwalada', 'Gwagwalada, Abuja (FCT)']);
  // A lister linked to the Allen Avenue lot sees only that lot's cars, and cannot put a car elsewhere
  const listerId = (await call('GET', '/api/dealer/team', { cookie: ade.cookie })).json.members.find((m) => m.role === 'lister').id;
  assert.strictEqual((await call('PUT', `/api/dealer/team/${listerId}/lots`, { cookie: ade.cookie, body: { lots: [ikeja2.json.id] } })).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/dealer/cars', { cookie: lister })).json.cars, [], 'nothing at that lot yet');
  const wrong = await call('POST', '/api/dealer/cars', { cookie: lister, form: carForm(makeVin(881), { title: '2015 Honda Accord', make: 'Honda', model: 'Accord', status: 'hidden', lotId: String(abuja.json.id) }) });
  assert.strictEqual(wrong.status, 400, 'not their lot');
  const right = await call('POST', '/api/dealer/cars', { cookie: lister, form: carForm(makeVin(882), { title: '2015 Honda Accord', make: 'Honda', model: 'Accord', status: 'hidden' }) });
  assert.strictEqual(right.status, 201, 'no lot chosen: goes to their own lot');
  assert.deepStrictEqual((await call('GET', '/api/dealer/cars', { cookie: lister })).json.cars.map((c) => c.lot_id), [ikeja2.json.id]);
  assert.strictEqual((await call('POST', '/api/dealer/lots', { cookie: lister, body: { name: 'X', state: 'Lagos', lga: 'Ikeja', address: '1 Long Street' } })).status, 403, 'listers do not add lots');
  // Staff hide a lot with a wrong address: its cars come off sale and the dealer is told why
  const dealerId = (await call('GET', '/api/dealer/me', { cookie: ade.cookie })).json.dealer.id;
  assert.strictEqual((await call('POST', `/api/admin/dealers/${dealerId}/lots/${abuja.json.id}/hide`, { cookie: sc, body: { note: '' } })).status, 400, 'a reason is needed');
  const hid = await call('POST', `/api/admin/dealers/${dealerId}/lots/${abuja.json.id}/hide`, { cookie: sc, body: { note: 'The cars are not at this address.' } });
  assert.strictEqual(hid.json.carsOff, 1);
  const db3 = sqlite(); assert.strictEqual(db3.prepare('SELECT status FROM cars WHERE id = ?').get(id).status, 'hidden'); db3.close();
  assert.strictEqual((await call('POST', '/api/dealer/cars', { cookie: ade.cookie, form: carForm(makeVin(883), { status: 'hidden', lotId: String(abuja.json.id) }) })).status, 400, 'no new cars at a hidden lot');
  // Removing a lot moves its cars to the main address
  assert.strictEqual((await call('DELETE', `/api/dealer/lots/${abuja.json.id}`, { cookie: ade.cookie, body: { moveTo: 0 } })).status, 200);
  const db4 = sqlite(); const back = db4.prepare('SELECT lot_id, state FROM cars WHERE id = ?').get(id); db4.close();
  assert.deepStrictEqual([back.lot_id, back.state], [null, null], 'back at the main address');
  // At most 10 lots
  for (let i = 0; i < 9; i++) await add({ name: 'Lot ' + i, state: 'Lagos', lga: 'Ikeja', address: `${i + 10} Long Street, Ikeja` });
  assert.strictEqual((await add({ name: 'One too many', state: 'Lagos', lga: 'Ikeja', address: '99 Long Street' })).status, 400);
});

test('AdSense audit (Jan 2027): [OUR INPUT] notes block publishing; Pay Small Small only from the minimum; business details once set', async () => {
  const totp = require('../server/lib/totp');
  await call('POST', '/api/auth/register', { body: { name: 'Audit Admin', email: 'admin4@example.com', phone: '08012340078', password: 'testpass123' } });
  const d = sqlite(); d.prepare("UPDATE users SET email_verified = 1 WHERE email = 'admin4@example.com'").run(); d.close();
  execFileSync(process.execPath, [path.join(ROOT, 'server/tools-make-staff.js'), 'admin4@example.com', 'admin'], { env: ENV, stdio: 'pipe' });
  let admin = (await call('POST', '/api/auth/login', { body: { email: 'admin4@example.com', password: 'testpass123' } })).cookie;
  const s = await call('POST', '/api/auth/2fa/setup', { cookie: admin });
  admin = (await call('POST', '/api/auth/2fa/enable', { cookie: admin, body: { code: totp.hotp(s.json.secret, Math.floor(Date.now() / 30000)) } })).cookie;

  // A writer's note stops a guide going live, and cannot be added back to a live guide
  const words = Array(320).fill('tokunbo').join(' ');
  const base = { title: 'Audit note test guide', category: 'News', excerpt: 'An excerpt long enough to pass the forty character rule for guides.', ownInput: 'What we saw at our own inspections.', sources: [{ title: 'Source', url: 'https://example.com/a' }] };
  const made = await call('POST', '/api/admin/posts', { cookie: admin, body: { ...base, content: `<p>${words}</p><p>[OUR INPUT: e.g. what we paid]</p>` } });
  assert.strictEqual(made.status, 201, JSON.stringify(made.json));
  const id = made.json.post.id;
  const d2 = sqlite(); d2.prepare("UPDATE posts SET image = '/uploads/test-cover.jpg' WHERE id = ?").run(id); d2.close();
  const blocked = await call('POST', `/api/admin/posts/${id}/status`, { cookie: admin, body: { status: 'published' } });
  assert.strictEqual(blocked.status, 400);
  assert.ok(blocked.json.problems.some((x) => /OUR INPUT/.test(x)), JSON.stringify(blocked.json));
  assert.strictEqual((await call('PUT', `/api/admin/posts/${id}`, { cookie: admin, body: { ...base, content: `<p>${words}</p>` } })).status, 200);
  assert.strictEqual((await call('POST', `/api/admin/posts/${id}/status`, { cookie: admin, body: { status: 'published' } })).status, 200);
  const again = await call('PUT', `/api/admin/posts/${id}`, { cookie: admin, body: { ...base, content: `<p>${words}</p><p>[OUR INPUT: figure]</p>` } });
  assert.strictEqual(again.status, 400, 'a live guide cannot take a note back');

  // A car under the Pay Small Small minimum (₦7m) shows no plan on its page and is left off the Pay Small Small page
  const fresh = () => call('POST', '/api/enquiries', { body: {} });
  const d3 = sqlite(); const car = d3.prepare("SELECT id, slug, price FROM cars WHERE status = 'available' AND price > 0 ORDER BY id LIMIT 1").get();
  d3.prepare('UPDATE cars SET price = 3500000 WHERE id = ?').run(car.id); d3.close();
  await fresh();
  const carHtml = await (await fetch(`${B}/cars/${car.slug}`)).text();
  assert.doesNotMatch(carHtml, /Pay small small for this/);
  const pss = await (await fetch(`${B}/pay-small-small`)).text();
  assert.match(pss, /Pay Small Small is for cars from ₦7,000,000/);
  assert.doesNotMatch(pss, new RegExp(`href="/cars/${car.slug}"`), 'a ₦3.5m car is not listed');
  const d4 = sqlite(); d4.prepare('UPDATE cars SET price = ? WHERE id = ?').run(car.price, car.id); d4.close(); await fresh();

  // Who runs the site shows on About, Contact and in the footer once staff fill it in
  const biz = { legalName: 'Test Marketplace', cacNumber: 'BN 1234567', businessAddress: '1 Test Street, Lagos', runBy: 'Ada Test' };
  assert.strictEqual((await call('PUT', '/api/admin/settings', { cookie: admin, body: biz })).status, 200);
  const contact = await (await fetch(B + '/contact')).text();
  assert.match(contact, /Who runs Korrect Cars/);
  assert.match(contact, /Korrect Cars is run by Test Marketplace \(CAC BN 1234567\), 1 Test Street, Lagos\./);
  assert.strictEqual((await call('PUT', '/api/admin/settings', { cookie: admin, body: { legalName: '', cacNumber: '', businessAddress: '', runBy: '' } })).status, 200);
});
