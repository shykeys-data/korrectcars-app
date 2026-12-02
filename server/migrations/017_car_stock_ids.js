// Stock numbers in car web addresses (Dec 2026): /cars/2012-toyota-sienna-xle becomes /cars/2012-toyota-sienna-xle-kc104,
// so partner dealers listing the same model never collide. Every address a car has had is kept in car_slug_history
// and redirects (301) to the current one, so Google rankings and shared links carry over.
const { stockSlug } = require('../lib/car-slug');
// The words of the current address, without the endings older code added to make it unique:
// a partner's random 6-character ending, a staff duplicate's time code, or "-<id>" from the 2026 rename tool.
function baseOf(c) {
  let s = String(c.slug || '');
  if (Number(c.dealer_id) > 1) s = s.replace(/-[0-9a-f]{6}$/, '');
  s = s.replace(/-[lmn](?=[0-9a-z]*\d)[0-9a-z]{7}$/, '').replace(new RegExp(`-${c.id}$`), '');
  return s;
}
module.exports = {
  about: 'car_slug_history (every old car address, for 301s) and stock numbers (-kc<id>) at the end of car addresses',
  baseOf,
  async up({ q, t, hasColumn }) {
    await q(`CREATE TABLE IF NOT EXISTS car_slug_history (slug ${t.S(160)} NOT NULL PRIMARY KEY, car_id ${t.FK} NOT NULL, created_at ${t.TS})${t.TAIL}`);
    const keep = async (slug, id) => { if (slug && !(await q('SELECT slug FROM car_slug_history WHERE slug = ?', [slug])).length) await q('INSERT INTO car_slug_history (slug, car_id) VALUES (?, ?)', [slug, id]); };
    const hasOld = await hasColumn('cars', 'old_slug');
    const cars = await q(`SELECT id, slug, dealer_id${hasOld ? ', old_slug' : ''} FROM cars`);
    for (const c of cars) {
      if (hasOld && c.old_slug) await keep(c.old_slug, c.id);
      const want = stockSlug(baseOf(c), c.id);
      if (want === c.slug) continue;
      await keep(c.slug, c.id);
      await q('UPDATE cars SET slug = ? WHERE id = ?', [want, c.id]);
    }
  }
};
