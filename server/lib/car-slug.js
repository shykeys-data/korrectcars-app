// Car web addresses end with the car's stock number (Dec 2026), e.g. /cars/2012-toyota-sienna-xle-kc104.
// Two dealers listing the same model never fight over an address, and buyers can quote "KC104" to staff.
// Older addresses stay in car_slug_history and redirect (301) to the current one.
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const STOCK = /-kc\d+$/;
const stockSlug = (base, id) => `${(slugify(base).replace(STOCK, '').slice(0, 140).replace(/-+$/, '') || 'car')}-kc${id}`;
// A unique placeholder used for the moment between INSERT and knowing the new car's id
const tempSlug = () => `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
// Give a just-inserted car its stock-number address
async function assign(q, id, title) {
  const slug = stockSlug(require('./titles').publicTitle(title), id); // web address without staff codes
  await q('UPDATE cars SET slug = ? WHERE id = ?', [slug, id]);
  return slug;
}
module.exports = { slugify, stockSlug, tempSlug, assign, STOCK };
