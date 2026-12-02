// Price guides (Dec 2026): "2015 Toyota Camry price in Nigeria" pages at /car-prices/<year-make-model>.
// Each guide holds the tokunbo and Nigerian-used price ranges staff checked, with sources and the date checked.
// The first set (server/data/price-guides.json) was researched from public Nigerian listings and price reports;
// staff keep them current in Admin → Car prices.
const fs = require('fs');
const path = require('path');
module.exports = {
  about: 'car_price_guides (model + year price ranges with sources) and the first researched set',
  async up({ q, t }) {
    const BIG = t.FK === 'INTEGER' ? 'INTEGER' : 'BIGINT UNSIGNED';
    await q(`CREATE TABLE IF NOT EXISTS car_price_guides (id ${t.ID}, slug ${t.S(120)} NOT NULL UNIQUE, make ${t.S(60)} NOT NULL, model ${t.S(60)} NOT NULL,
      year INT NOT NULL, tokunbo_low ${BIG} NULL, tokunbo_high ${BIG} NULL, used_low ${BIG} NULL, used_high ${BIG} NULL,
      notes TEXT NULL, sources TEXT NOT NULL, checked_on ${t.S(10)} NOT NULL, status ${t.S(12)} NOT NULL DEFAULT 'published',
      created_at ${t.TS}, updated_at ${t.TS})${t.TAIL}`);
    const file = path.join(__dirname, '..', 'data', 'price-guides.json');
    if (!fs.existsSync(file)) return;
    if ((await q('SELECT id FROM car_price_guides LIMIT 1')).length) return;
    const { slugFor } = require('../lib/price-guides');
    for (const g of JSON.parse(fs.readFileSync(file, 'utf8'))) {
      await q(`INSERT INTO car_price_guides (slug, make, model, year, tokunbo_low, tokunbo_high, used_low, used_high, notes, sources, checked_on, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')`, [slugFor(g), g.make, g.model, g.year, g.tokunbo ? g.tokunbo[0] : null, g.tokunbo ? g.tokunbo[1] : null,
        g.used ? g.used[0] : null, g.used ? g.used[1] : null, g.notes || null, JSON.stringify(g.sources || []), g.checked]);
    }
  }
};
