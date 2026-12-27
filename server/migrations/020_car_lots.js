// Car lots (Dec 2026): a dealer with more than one lot (in the same LGA, other LGAs or other states) adds each lot once,
// and every car is placed at one. A car at a lot takes the lot's State and LGA (written to cars.state/lga, so search,
// city pages and alerts work as before) and, when the lot has its own number, buyers reach that lot.
// - dealer_lots: name, state, lga, address, optional phone and WhatsApp; status active or hidden (staff hide a lot with a wrong address)
// - cars.lot_id: the lot the car is at; NULL = the dealer's main address from sign-up
// - dealer_members.lot_ids: JSON list of lots a team member works at (0 = main address); NULL = every lot
// - dealers.lot_limit: staff can allow more than 10 lots for one dealer
module.exports = {
  about: 'dealer_lots, cars.lot_id, dealer_members.lot_ids, dealers.lot_limit',
  async up({ q, t, my, hasColumn, hasIndex }) {
    await q(`CREATE TABLE IF NOT EXISTS dealer_lots (id ${t.ID}, dealer_id ${t.FK} NOT NULL, name ${t.S(80)} NOT NULL,
      state ${t.S(40)} NOT NULL, lga ${t.S(60)} NOT NULL, address ${t.S(250)} NOT NULL, phone ${t.S(20)} NULL, whatsapp ${t.S(20)} NULL,
      status ${t.S(10)} NOT NULL DEFAULT 'active', note ${t.S(300)} NULL, created_at ${t.TS}, updated_at ${t.TSU})${t.TAIL}`);
    if (!(await hasIndex('dealer_lots', 'lots_dealer'))) await q(my ? 'ALTER TABLE dealer_lots ADD KEY lots_dealer (dealer_id)' : 'CREATE INDEX lots_dealer ON dealer_lots (dealer_id)');
    if (!(await hasColumn('cars', 'lot_id'))) await q(`ALTER TABLE cars ADD COLUMN lot_id ${t.FK} NULL`);
    if (!(await hasIndex('cars', 'cars_lot'))) await q(my ? 'ALTER TABLE cars ADD KEY cars_lot (lot_id)' : 'CREATE INDEX cars_lot ON cars (lot_id)');
    if (!(await hasColumn('dealer_members', 'lot_ids'))) await q(`ALTER TABLE dealer_members ADD COLUMN lot_ids ${t.S(200)} NULL`);
    if (!(await hasColumn('dealers', 'lot_limit'))) await q('ALTER TABLE dealers ADD COLUMN lot_limit INT NULL');
  }
};
