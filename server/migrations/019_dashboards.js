// Fuller dashboards (Dec 2026):
// - car_events: when a car's price changes, it is sold or put back on sale (for "sold this month", price-drop counts and
//   price history on buyers' saved cars). Written by lib/car-alerts.js onCarChange, which every car edit already calls.
// - page_views_daily: views of public pages (guides, price guides, brand pages...) per Lagos day, path and where the
//   visitor came from (search, AI assistant, social, direct, internal). Same rules as car views: no bots, no staff,
//   one count per visitor per page per day. Nothing personal is stored.
// - saved_cars.saved_price: the price when the buyer saved the car, so My account can show "down ₦500,000 since you saved it".
module.exports = {
  about: 'car_events, page_views_daily, saved_cars.saved_price',
  async up({ q, t, my, hasColumn, hasIndex }) {
    await q(`CREATE TABLE IF NOT EXISTS car_events (id ${t.ID}, car_id ${t.FK} NOT NULL, kind ${t.S(10)} NOT NULL,
      old_price BIGINT NULL, new_price BIGINT NULL, created_at ${t.TS})${t.TAIL}`);
    if (!(await hasIndex('car_events', 'ce_car'))) await q(my ? 'ALTER TABLE car_events ADD KEY ce_car (car_id, created_at)' : 'CREATE INDEX ce_car ON car_events (car_id, created_at)');
    if (!(await hasIndex('car_events', 'ce_kind'))) await q(my ? 'ALTER TABLE car_events ADD KEY ce_kind (kind, created_at)' : 'CREATE INDEX ce_kind ON car_events (kind, created_at)');
    await q(`CREATE TABLE IF NOT EXISTS page_views_daily (day ${t.S(10)} NOT NULL, path ${t.S(160)} NOT NULL, source ${t.S(10)} NOT NULL,
      views INT NOT NULL DEFAULT 0, PRIMARY KEY (day, path, source))${t.TAIL}`);
    if (!(await hasColumn('saved_cars', 'saved_price'))) await q('ALTER TABLE saved_cars ADD COLUMN saved_price BIGINT NULL');
  }
};
