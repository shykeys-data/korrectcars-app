// Car lots (Dec 2026, migration 020): dealers with more than one lot, in the same LGA, other LGAs of a state or other
// states. Each car sits at one lot, or at the dealer's main address from sign-up (lot_id NULL, shown as "Main address").
// Placing a car at a lot writes the lot's State and LGA onto the car (cars.state/lga), so the State and LGA filters,
// brand and city pages and saved-search alerts all see the right place with no other change.
const { q, one } = require('../db');
const { STATES, isLga } = require('./ng-lgas');
const { toE164 } = require('./sms');

const DEFAULT_LIMIT = 10;
const limitFor = (d) => Number(d && d.lot_limit) > 0 ? Number(d.lot_limit) : DEFAULT_LIMIT;
const where = (state, lga) => [lga, state].filter(Boolean).join(', ');

// Check and tidy what a dealer typed for a lot; returns { v } or { error, field }
function clean(b = {}) {
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const state = String(b.state || '').trim();
  const lga = String(b.lga || '').trim();
  const address = String(b.address || '').replace(/\s+/g, ' ').trim().slice(0, 250);
  if (name.length < 2) return { error: 'Give the lot a name buyers will recognise, e.g. "Ikeja yard" or "Wuse showroom".', field: 'name' };
  if (!STATES.includes(state)) return { error: 'Choose the state the lot is in.', field: 'state' };
  if (!isLga(state, lga)) return { error: 'Choose the local government area the lot is in.', field: 'lga' };
  if (address.length < 8) return { error: 'Enter the lot\'s street address so buyers can find it.', field: 'address' };
  const phone = b.phone ? toE164(b.phone) : null;
  if (b.phone && !phone) return { error: 'Enter a Nigerian phone number for this lot, or leave it empty to use your main number.', field: 'phone' };
  const whatsapp = b.whatsapp ? toE164(b.whatsapp) : null;
  if (b.whatsapp && !whatsapp) return { error: 'Enter a Nigerian WhatsApp number for this lot, or leave it empty to use your main number.', field: 'whatsapp' };
  return { v: { name, state, lga, address, phone, whatsapp } };
}

async function list(dealerId) {
  const lots = await q('SELECT id, name, state, lga, address, phone, whatsapp, status, note, created_at FROM dealer_lots WHERE dealer_id = ? ORDER BY id', [dealerId]);
  const counts = await q("SELECT lot_id, SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS live, COUNT(*) AS total FROM cars WHERE dealer_id = ? AND status <> 'hidden' GROUP BY lot_id", [dealerId]);
  const by = Object.fromEntries(counts.map((r) => [r.lot_id == null ? 0 : Number(r.lot_id), { live: Number(r.live) || 0, total: Number(r.total) || 0 }]));
  return { lots: lots.map((l) => ({ ...l, cars: by[Number(l.id)] || { live: 0, total: 0 } })), main: by[0] || { live: 0, total: 0 } };
}

// The lot a car should go to: a lot of this dealer that is active, or null for the main address.
// allowed = the team member's lots (null = all); 0 in that list means the main address.
async function pick(dealerId, lotId, allowed = null) {
  const id = Number(lotId) || 0;
  if (allowed && !allowed.includes(id)) return { error: allowed.length === 1 ? 'You can only add cars to your own lot.' : 'Choose one of your lots.', field: 'lotId' };
  if (!id) return { lot: null };
  const lot = await one('SELECT * FROM dealer_lots WHERE id = ? AND dealer_id = ?', [id, dealerId]);
  if (!lot) return { error: 'That car lot was not found. Choose another.', field: 'lotId' };
  if (lot.status !== 'active') return { error: 'That car lot is hidden by Korrect Cars. Fix its address or choose another lot.', field: 'lotId' };
  return { lot };
}

// Write a car's place: at a lot (its State and LGA) or at the dealer's main address (cars.state/lga cleared)
async function place(carId, lot, dealer) {
  if (lot) await q('UPDATE cars SET lot_id = ?, state = ?, lga = ?, location = ? WHERE id = ?', [lot.id, lot.state, lot.lga, where(lot.state, lot.lga), carId]);
  else await q('UPDATE cars SET lot_id = NULL, state = NULL, lga = NULL, location = ? WHERE id = ?', [where(dealer.state, dealer.lga) || 'Lagos', carId]);
}

// A lot moved (new State or LGA): its cars follow
async function moveCars(lot) {
  await q('UPDATE cars SET state = ?, lga = ?, location = ? WHERE lot_id = ?', [lot.state, lot.lga, where(lot.state, lot.lga), lot.id]);
}

// The lots a team member may work with (null = all lots). Owners always see everything.
function memberLots(role, raw) {
  if (role === 'owner' || raw == null || raw === '') return null;
  let a = raw; if (typeof a === 'string') { try { a = JSON.parse(a); } catch (_e) { return null; } }
  if (!Array.isArray(a) || !a.length) return null;
  return [...new Set(a.map(Number).filter((n) => Number.isInteger(n) && n >= 0))];
}

// Number a buyer should use for a car: the lot's own WhatsApp/phone when it has one, else the dealer's
function contactFor(dealer, lot) {
  const wa = (lot && lot.status === 'active' && (lot.whatsapp || lot.phone)) || (dealer && (dealer.whatsapp || dealer.phone)) || null;
  const phone = (lot && lot.status === 'active' && (lot.phone || lot.whatsapp)) || (dealer && dealer.phone) || null;
  return { whatsapp: wa, phone };
}

module.exports = { DEFAULT_LIMIT, limitFor, clean, list, pick, place, moveCars, memberLots, contactFor, where };
