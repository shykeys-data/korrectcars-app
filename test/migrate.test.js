// Database changes (server/migrations): each runs once, Korrect Cars is dealer 1 and owns every car,
// and a restart on the same database changes nothing. Starts the real app twice on one SQLite file.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kc-migrate-'));
const DBFILE = path.join(TMP, 'test.db');
const PORT = 3800 + Math.floor(Math.random() * 400);
const ENV = { ...process.env, DB_DRIVER: 'sqlite', SQLITE_FILE: DBFILE, PORT: String(PORT), MAIL_DISABLED: '1', ADSENSE_CLIENT: '', GA_ID: '', PRIVATE_DIR: path.join(TMP, 'private'), TOTP_KEY: 'b'.repeat(64), NODE_ENV: 'test' };
const sqlite = () => new (require('node:sqlite').DatabaseSync)(DBFILE);

async function startStop() {
  const app = spawn(process.execPath, ['app.js'], { cwd: ROOT, env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; app.stdout.on('data', (d) => { log += d; }); app.stderr.on('data', (d) => { log += d; });
  let up = false;
  try {
    for (let i = 0; i < 100 && !up; i++) {
      try { up = (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok; } catch (_e) { /* not up yet */ }
      if (!up) await new Promise((s) => setTimeout(s, 200));
    }
  } finally {
    app.kill(); // SIGTERM, as the restart script sends
    lastExit = await new Promise((s) => app.once('exit', (code) => s(code)));
  }
  if (!up) throw new Error('App did not start:\n' + log);
  return log; // everything the app printed, including how it stopped
}
let lastExit = null;
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('first start applies the dealer change and moves every car to Korrect Cars', async () => {
  const log = await startStop();
  assert.match(log, /Database change 001_dealers/);
  const db = sqlite();
  assert.deepStrictEqual(db.prepare('SELECT id FROM schema_migrations').all().map((r) => r.id), ['001_dealers', '002_dealer_signup', '003_vehicle_ids', '004_car_moves', '005_cac_per_type', '006_car_views', '007_seller_kinds', '008_seller_leads', '009_boosts', '010_whatsapp_format', '011_contact_number', '012_saved_car_alerts', '013_car_data_fixes', '014_buyer_insights', '015_dealer_reports', '016_car_location', '017_car_stock_ids', '018_price_guides', '019_dashboards', '020_car_lots']);
  const kc = db.prepare('SELECT * FROM dealers WHERE id = 1').get();
  assert.strictEqual(kc.business_name, 'Korrect Cars');
  assert.strictEqual(kc.status, 'approved');
  const cars = db.prepare('SELECT COUNT(*) AS n FROM cars').get().n;
  assert.ok(cars > 0, 'seed cars loaded');
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM cars WHERE dealer_id = 1').get().n, cars);
  db.close();
});

test('a restart runs no change twice and keeps one Korrect Cars row', async () => {
  const log = await startStop();
  assert.doesNotMatch(log, /Database change 001_dealers/);
  const db = sqlite();
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n, 20);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM dealers').get().n, 1);
  db.close();
});

test('a car added without a dealer belongs to Korrect Cars', async () => {
  const db = sqlite();
  db.prepare("INSERT INTO cars (slug, title, make, model, body, price) VALUES ('test-car-x', 'Test car', 'Toyota', 'Camry', 'Sedan', 1000000)").run();
  assert.strictEqual(db.prepare("SELECT dealer_id FROM cars WHERE slug = 'test-car-x'").get().dealer_id, 1);
  db.close();
});

test('a CAC number can belong to one dealer per register (RC or BN)', async () => {
  const db = sqlite();
  db.prepare("INSERT INTO dealers (slug, business_name, cac_type, cac_number) VALUES ('ade-motors', 'Ade Motors', 'RC', '1234567')").run();
  assert.throws(() => db.prepare("INSERT INTO dealers (slug, business_name, cac_type, cac_number) VALUES ('ade-motors-2', 'Copy', 'RC', '1234567')").run(), /UNIQUE/);
  // A business name (BN) may share digits with a company (RC): they are different CAC registers
  db.prepare("INSERT INTO dealers (slug, business_name, cac_type, cac_number) VALUES ('bn-autos', 'BN Autos', 'BN', '1234567')").run();
  db.close();
});

test('the database itself refuses a second live listing of one VIN, but sold cars keep theirs', async () => {
  const db = sqlite();
  const ref = db.prepare("INSERT INTO vehicle_ids (id_type, id_value) VALUES ('vin17', '1HGCM82633A004352')").run().lastInsertRowid;
  const add = (slug, status) => db.prepare('INSERT INTO cars (slug, title, make, model, body, price, status, vehicle_id_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(slug, 'T', 'Honda', 'Accord', 'Sedan', 1, status, ref);
  add('live-a', 'available');
  assert.throws(() => add('live-b', 'pending'), /UNIQUE/);
  add('sold-a', 'sold'); add('hidden-a', 'hidden'); // history: any number of sold or hidden rows
  assert.throws(() => db.prepare("UPDATE cars SET status = 'available' WHERE slug = 'sold-a'").run(), /UNIQUE/);
  db.close();
});

// Clean stop (Nov 2026): old copies are stopped with SIGTERM after each deploy; they must finish and close the database
test('SIGTERM stops the app cleanly: requests finish, database closed, exit code 0', async () => {
  const log = await startStop();
  assert.match(log, /SIGTERM: finishing requests, closing database connections/);
  assert.match(log, /Stopped cleanly/);
  assert.strictEqual(lastExit, 0);
});

test('013 reads a missing year from the VIN and marks empty mileage "To be confirmed"', async () => {
  const m = require('../server/migrations/013_car_data_fixes');
  const rows = { cars: [{ id: 7, title: 'Lexus NX 200t', vin: 'JTJYARBZ1G2000000' }] };
  const calls = [];
  await m.up({ q: async (sql, params) => { calls.push([sql, params]); return /^SELECT/.test(sql) ? rows.cars : []; } });
  assert.deepStrictEqual(calls[1][1], [2016, '2016 Lexus NX 200t', 7]);
  assert.match(calls[2][0], /To be confirmed/);
});

// Stock numbers in car addresses (Dec 2026): every car gets -kc<id>, every old address is kept for a 301
test('017: car addresses end with the stock number and every old address is kept', async () => {
  const m = require('../server/migrations/017_car_stock_ids');
  assert.strictEqual(m.baseOf({ id: 7, slug: '2015-toyota-corolla-a1b2c3', dealer_id: 3 }), '2015-toyota-corolla', 'partner random ending dropped');
  assert.strictEqual(m.baseOf({ id: 8, slug: '2016-lexus-es-350-mkd3x9q2', dealer_id: 1 }), '2016-lexus-es-350', 'staff duplicate time code dropped');
  assert.strictEqual(m.baseOf({ id: 9, slug: '2012-toyota-camry-xle-9', dealer_id: 1 }), '2012-toyota-camry-xle', 'rename tool "-id" dropped');
  assert.strictEqual(m.baseOf({ id: 10, slug: '2019-mercedes-benz-c-300', dealer_id: 1 }), '2019-mercedes-benz-c-300', 'model numbers kept');
  const cars = [{ id: 104, slug: '2012-toyota-sienna-xle', dealer_id: 1, old_slug: '2012-toyota-sienna-xle-bf' }, { id: 105, slug: 'x-kc105', dealer_id: 1, old_slug: null }];
  const hist = new Map();
  const q = async (sql, p = []) => {
    if (/^SELECT id, slug/.test(sql)) return cars;
    if (/^SELECT slug FROM car_slug_history/.test(sql)) return hist.has(p[0]) ? [{ slug: p[0] }] : [];
    if (/^INSERT INTO car_slug_history/.test(sql)) { hist.set(p[0], p[1]); return []; }
    if (/^UPDATE cars SET slug/.test(sql)) { cars.find((c) => c.id === p[1]).slug = p[0]; return []; }
    return [];
  };
  await m.up({ q, t: { S: () => 'TEXT', FK: 'INTEGER', TS: 'TEXT', TAIL: '' }, hasColumn: async () => true });
  assert.strictEqual(cars[0].slug, '2012-toyota-sienna-xle-kc104');
  assert.strictEqual(cars[1].slug, 'x-kc105', 'an address that already has its stock number is left alone');
  assert.deepStrictEqual([...hist.entries()].sort(), [['2012-toyota-sienna-xle', 104], ['2012-toyota-sienna-xle-bf', 104]]);
  const { stockSlug } = require('../server/lib/car-slug');
  assert.strictEqual(stockSlug('2012 Toyota Sienna XLE', 104), '2012-toyota-sienna-xle-kc104');
  assert.strictEqual(stockSlug('2012-toyota-sienna-xle-kc99', 104), '2012-toyota-sienna-xle-kc104', 'never two stock numbers');
});
