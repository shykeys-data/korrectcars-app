// Home page: the banner with the search box, trust tiles, "Shop by budget" links and the category rows
// (buildRows uses server/lib/categories.js; a row shows only with MIN_HOME cars and a car appears in at most 2 rows).
import React, { useState, useMemo } from 'react';
import { Link, useRouter, useApi, useApp, useTitle, naira, priced, bnplMinPrice, date, waLink, slugify, rs, srcset, ContactUs, useLocalList, track } from '../lib/core.jsx';
import { CarCard, BnplCalc } from '../components/Bits.jsx';
import { CATEGORIES, MIN_HOME, budgets } from '../../../server/lib/categories.js';
import { recommended, newestFirst } from '../lib/rank.js';

const BUDGETS = [['', 'Any budget'], ['20000000', 'Up to ₦20m'], ['30000000', 'Up to ₦30m'], ['50000000', 'Up to ₦50m'], ['100000000', 'Up to ₦100m']];
const ROW_MAX = 8; // cars per homepage row
const MAX_REPEAT = 2; // one car appears in at most this many rows (unless a row would be too short without it)

// Homepage rows: one per category with enough cars, then "Recently sold".
// Each row has its own visitor-specific mix, so the homepage is not the same few cars for everyone.
function buildRows(all) {
  const avail = all.filter((c) => c.status === 'available');
  const used = new Map();
  const take = (list) => {
    const fresh = list.filter((c) => (used.get(c.id) || 0) < MAX_REPEAT);
    const pick = (fresh.length >= MIN_HOME ? fresh : list).slice(0, ROW_MAX);
    pick.forEach((c) => used.set(c.id, (used.get(c.id) || 0) + 1));
    return pick;
  };
  const rows = [];
  for (const cat of CATEGORIES) {
    if (cat.home === false) continue; // budget pages: linked under "Shop by budget", not a row
    const inCat = avail.filter(cat.test);
    if (inCat.length < MIN_HOME) continue; // e.g. no electric cars in stock: no empty row
    const ordered = cat.sort === 'newest' ? newestFirst(inCat) : cat.sort === 'price-desc' ? inCat.slice().sort((a, b) => b.price - a.price) : recommended(inCat, cat.slug);
    rows.push({ key: cat.slug, name: cat.name, total: inCat.length, link: cat.page === false ? '/cars' : '/cars/' + cat.slug, cars: take(ordered) });
  }
  const sold = newestFirst(all.filter((c) => c.status === 'sold')).slice(0, 4);
  if (sold.length >= 2) rows.push({ key: 'sold', name: 'Recently sold', cars: sold, note: 'Proof our cars move fast. Ask us to find you one like it.' });
  return rows;
}

// Homepage band for the free VIN check: type a VIN here, see the result on /vin-check
function VinBand() {
  const { go } = useRouter();
  const [v, setV] = useState('');
  const submit = (e) => { e.preventDefault(); go('/vin-check' + (v ? '?vin=' + encodeURIComponent(v) : '')); };
  return (
    <section className="vin-band" aria-labelledby="vin-band-h">
      <div className="wrap vin-band-grid">
        <div>
          <div className="eyebrow">Free tool · no sign-up</div>
          <h2 id="vin-band-h">Check any car's VIN free</h2>
          <p className="muted">Type the 17-character VIN to see the year, make, model, engine and where the car was built. Use it before you pay for any car, from us or anyone else.</p>
        </div>
        <form className="vin-band-form" onSubmit={submit}>
          <label htmlFor="home-vin" className="f">Vehicle identification number (VIN)</label>
          <div className="vin-band-row">
            <input id="home-vin" className="input vin-input" value={v} maxLength={17} autoComplete="off" autoCapitalize="characters" spellCheck="false" placeholder="17 letters and numbers"
              onChange={(e) => setV(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17))} />
            <button className="btn btn-red">Check VIN</button>
          </div>
        </form>
      </div>
    </section>
  );
}

export default function Home() {
  useTitle('Tokunbo Cars for Sale in Lagos & Across Nigeria | Korrect Cars');
  const { go } = useRouter();
  const { cfg } = useApp();
  const swap = !!(cfg && cfg.swap);
  const stock = useApi('/cars?limit=all');
  const posts = useApi('/posts?limit=3');
  const [s, setS] = useState({ make: '', model: '', yearMin: '', body: '', state: '', lga: '' });
  const [budget, setBudget] = useState('');
  const everything = (stock.data && stock.data.cars) || [];
  const all = everything.filter((c) => c.status === 'available');
  const rows = useMemo(() => buildRows(everything), [everything]);
  const budgetLinks = budgets().map((c) => [c, all.filter(c.test).length]).filter(([, n]) => n > 0);
  // Calculator: cars in stock from the calculator minimum up (₦7m by default, staff setting), cheapest first
  const minCalc = bnplMinPrice(cfg);
  const cars = useMemo(() => priced(all).filter((c) => Number(c.price) >= minCalc).sort((a, b) => a.price - b.price), [everything, minCalc]); // eslint-disable-line react-hooks/exhaustive-deps
  const makes = [...new Set(all.map((c) => c.make))].sort();
  const models = [...new Set(all.filter((c) => !s.make || c.make === s.make).map((c) => c.model))].sort();
  const years = [...new Set(all.map((c) => Number(c.year)).filter(Boolean))].sort((a, b) => b - a);
  const bodiesFor = (mk, md) => [...new Set(all.filter((c) => (!mk || c.make === mk) && (!md || c.model === md)).map((c) => c.body).filter(Boolean))].sort();
  const bodies = bodiesFor(s.make, s.model);
  const autoBody = s.model && bodies.length === 1 ? bodies[0] : '';
  // Where the cars are: only states and LGAs that have a car for sale, so a search never leads nowhere
  const states = [...new Set(all.map((c) => c.state).filter(Boolean))].sort();
  const lgas = [...new Set(all.filter((c) => c.state === s.state).map((c) => c.lga).filter(Boolean))].sort();
  // When make or model changes, pick the body type automatically if there is only one, and drop one that no longer fits
  const pick = (mk, md) => { const b = bodiesFor(mk, md); return md && b.length === 1 ? b[0] : (b.includes(s.body) && !autoBody ? s.body : ''); };
  const [calcPick, setCalcIdx] = useState(0);
  const calcIdx = cars.length && calcPick < cars.length ? calcPick : -1; // no car at or above the minimum: typed price only
  const [customPrice, setCustomPrice] = useState(10000000);
  const calcPrice = calcIdx === -1 ? customPrice : (cars[calcIdx] ? Number(cars[calcIdx].price) : customPrice);

  const search = (e) => {
    e.preventDefault();
    const base = s.make ? `/cars/${slugify(s.make)}${s.model ? '/' + slugify(s.model) : ''}` : '/cars';
    const qs = new URLSearchParams(Object.entries({ yearMin: s.yearMin, body: autoBody ? '' : s.body, maxPrice: budget, state: s.state, lga: s.state ? s.lga : '' }).filter(([, v]) => v));
    go(base + (qs.toString() ? '?' + qs : ''));
  };

  return (
    <>
      <section className="hero">
        <img className="bg" src={rs('/img/hero.jpg', 1600)} srcSet={srcset('/img/hero.jpg', [800, 1200, 1600])} sizes="100vw" alt="" fetchpriority="high" decoding="async" />
        <div className="shade" />
        <div className="wrap hero-grid">
          <div className="hero-copy">
          <div className="eyebrow" style={{ color: '#fca5a5' }}>Lagos & all of Nigeria · Free VIN check · Seller shown on every car</div>
          <h1>Drive the right car. Pay the Korrect way.</h1>
          <p className="lead">Tokunbo and foreign-used cars from Korrect Cars and checked dealers. {swap ? 'Buy outright, pay small small through our credit partners, or swap your car with a verified owner.' : 'Buy outright or pay small small through our credit partners.'}</p>
          <div className="ctas">
            <Link to="/cars" className="btn btn-red">Browse cars</Link>
            <Link to="/vin-check" className="btn btn-ghost">Free VIN check</Link>
          </div>
          </div>
            <form className="search-card" onSubmit={search} aria-label="Find a car">
              <div className="field"><label className="f" htmlFor="home-make">Make</label><select id="home-make" className="input" value={s.make} onChange={(e) => setS({ ...s, make: e.target.value, model: '', body: pick(e.target.value, '') })}><option value="">Any make</option>{makes.map((m) => <option key={m}>{m}</option>)}</select></div>
              <div className="field"><label className="f" htmlFor="home-model">Model</label><select id="home-model" className="input" value={s.model} onChange={(e) => { const mk = s.make || (all.find((c) => c.model === e.target.value) || {}).make || ''; setS({ ...s, model: e.target.value, make: mk, body: pick(mk, e.target.value) }); }}><option value="">Any model</option>{models.map((m) => <option key={m}>{m}</option>)}</select></div>
              <div className="field"><label className="f" htmlFor="home-year">Year from</label><select id="home-year" className="input" value={s.yearMin} onChange={(e) => setS({ ...s, yearMin: e.target.value })}><option value="">Any year</option>{years.map((y) => <option key={y} value={y}>{y} or newer</option>)}</select></div>
              <div className="field"><label className="f" htmlFor="home-body">Body type{autoBody && <span className="muted small" style={{ fontWeight: 400 }}> · auto-selected</span>}</label><select id="home-body" className="input" value={autoBody || s.body} disabled={!!autoBody} onChange={(e) => setS({ ...s, body: e.target.value })}><option value="">Any body type</option>{bodies.map((m) => <option key={m}>{m}</option>)}</select></div>
              <div className="field"><label className="f" htmlFor="home-state">State</label><select id="home-state" className="input" value={s.state} onChange={(e) => setS({ ...s, state: e.target.value, lga: '' })}><option value="">Any state</option>{states.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div className="field"><label className="f" htmlFor="home-lga">LGA</label><select id="home-lga" className="input" value={s.lga} disabled={!s.state} onChange={(e) => setS({ ...s, lga: e.target.value })}><option value="">{s.state ? 'Any LGA' : 'Choose a state first'}</option>{lgas.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div className="field">
                <label className="f" htmlFor="home-budget">Budget</label>
                <select id="home-budget" className="input" value={budget} onChange={(e) => setBudget(e.target.value)}>{BUDGETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </div>
              <button className="btn btn-red" style={{ marginBottom: 14 }}>Search cars</button>
            </form>
        </div>
      </section>

      <div className="wrap">
        <div className="trust">
          <div><b>Inspected</b><span className="muted">Mechanical, electrical and body checks on the cars Korrect Cars sells</span></div>
          <Link to="/vin-check" className="trust-link"><b>Know the seller</b><span className="muted">Each car page says who is selling and whether we checked them. <u>Check any VIN free</u></span></Link>
          <div><b>Pay Small Small</b><span className="muted">Spread the cost through our credit partners</span></div>
          {swap ? <div><b>Swap safely</b><span className="muted">Verified owners, inspection before handover</span></div>
            : <div><b>See it first</b><span className="muted">View and test-drive at a partner car lot in Lagos</span></div>}
        </div>
      </div>

      <VinBand />

      <RecentlyViewed all={all} />

      <section className="sec">
        <div className="wrap">
          <div className="sec-head"><div><div className="eyebrow">In stock now · {all.length} cars</div><h2>Find your next car</h2></div><Link to="/cars" className="btn btn-line">See all cars</Link></div>
          <nav className="cat-links" aria-label="Browse by category">
            {rows.filter((r) => r.key !== 'sold' && r.key !== 'featured' && !(budgetLinks.length && budgets().some((b) => b.slug === r.key))).map((r) => <Link key={r.key} to={r.link} className="pill">{r.name}<span className="n">{r.total}</span></Link>)}
          </nav>
          {budgetLinks.length > 0 && <><div className="small muted" style={{ margin: '12px 0 6px', fontWeight: 600 }}>Shop by budget</div><nav className="cat-links" aria-label="Shop by budget">
                        {budgetLinks.map(([c, n]) => <Link key={c.slug} to={'/cars/' + c.slug} className="pill">{c.name}<span className="n">{n}</span></Link>)}
          </nav></>}
          {rows.map((r) => (
            <div className="home-row" key={r.key}>
              <div className="row-head">
                <div><h3>{r.name}</h3>{r.note && <div className="small muted">{r.note}</div>}</div>
                {r.total > r.cars.length && <Link to={r.link} className="row-more">See all {r.total} →</Link>}
              </div>
              <div className="rail" role="list">{r.cars.map((c) => <div role="listitem" key={c.id}><CarCard car={c} /></div>)}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="sec sec-grey">
        <div className="wrap">
          <div className="eyebrow">{swap ? 'Three ways to own' : 'Two ways to own'}</div>
          <h2>Your car, your way</h2>
          <div className="ways" style={{ marginTop: 24 }}>
            <div className="box"><h3>Buy outright</h3><p className="muted">Pick a car, see it in person, pay and drive. Papers handed over the same day.</p><Link to="/cars">Browse cars</Link></div>
            <div className="box"><h3>Pay Small Small</h3><p className="muted">Get an estimate, apply in minutes, and we connect you to our credit partners. Once they approve you, we sell you the car.</p><Link to="/pay-small-small">See how it works</Link></div>
            {swap && <div className="box"><h3>Swap your car</h3><p className="muted">List your car, say what you want, and swap with a verified owner. Add or receive cash to balance it. 2% swap fee.</p><Link to="/swap">How Korrect Swap works</Link></div>}
          </div>
        </div>
      </section>

      <section className="sec" id="bnpl">
        <div className="wrap">
          <div className="sec-head"><div><div className="eyebrow">Pay Small Small</div><h2>Estimate your monthly payment</h2></div></div>
          <div className="field" style={{ maxWidth: 520 }}>
            <label className="f" htmlFor="calc-car">Choose a car</label>
            <select id="calc-car" className="input" value={calcIdx} onChange={(e) => setCalcIdx(Number(e.target.value))}>
              {cars.map((c, i) => <option key={c.id} value={i}>{c.title} — {naira(c.price)}</option>)}
              <option value={-1}>Enter my own price</option>
            </select>
          </div>
          <BnplCalc price={calcPrice} onPrice={calcIdx === -1 ? setCustomPrice : null} carTitle={calcIdx >= 0 && cars[calcIdx] ? cars[calcIdx].title : ''} carSlug={calcIdx >= 0 && cars[calcIdx] ? cars[calcIdx].slug : ''} condition={calcIdx >= 0 && cars[calcIdx] ? cars[calcIdx].car_condition : undefined} />
        </div>
      </section>

      {swap ? <section className="sec sec-dark">
        <div className="wrap" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 32, alignItems: 'center' }}>
          <div>
            <div className="eyebrow">Korrect Swap</div>
            <h2>Swap your car with a verified owner</h2>
            <p style={{ color: '#d4d4d8' }}>Tell us your car and the car you want. We check both owners and both cars' papers, match you, and host the inspection at one of our partner car lots in Lagos. No strangers' houses, no money before inspection.</p>
            <div className="ctas" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><Link to="/swap/new" className="btn btn-red">List my car</Link><Link to="/swap" className="btn btn-ghost">Browse swaps</Link></div>
          </div>
          <ol className="steps" style={{ gridTemplateColumns: '1fr 1fr', padding: 0, margin: 0 }}>
            <li><b>List your car</b><div style={{ color: '#a1a1aa' }}>Photos and papers, checked by our team</div></li>
            <li><b>Get matched</b><div style={{ color: '#a1a1aa' }}>See cars that fit what you want</div></li>
            <li><b>Agree the deal</b><div style={{ color: '#a1a1aa' }}>Chat safely, agree any cash top-up</div></li>
            <li><b>Inspect and swap</b><div style={{ color: '#a1a1aa' }}>At a partner car lot in Lagos</div></li>
          </ol>
        </div>
      </section> : <section className="sec sec-dark">
        <div className="wrap" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 32, alignItems: 'center' }}>
          <div>
            <div className="eyebrow">Free account</div>
            <h2>Not in stock yet? We will email you</h2>
            <p style={{ color: '#d4d4d8' }}>Save the make, model, year and budget you want. The moment a matching car arrives, we email you, before it is shared anywhere else. Your saved cars follow you to every device.</p>
            <div className="ctas" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><Link to="/cars" className="btn btn-red">Choose a car and save the search</Link><Link to="/register" className="btn btn-ghost">Create a free account</Link></div>
          </div>
          <ol className="steps" style={{ gridTemplateColumns: '1fr 1fr', padding: 0, margin: 0 }}>
            <li><b>Pick what you want</b><div style={{ color: '#a1a1aa' }}>Make, model, year, body type, budget</div></li>
            <li><b>Save the search</b><div style={{ color: '#a1a1aa' }}>One tap on the cars page</div></li>
            <li><b>Get an email</b><div style={{ color: '#a1a1aa' }}>As soon as a matching car arrives</div></li>
            <li><b>Book a viewing</b><div style={{ color: '#a1a1aa' }}>At a partner car lot in Lagos</div></li>
          </ol>
        </div>
      </section>}

      <section className="sec">
        <div className="wrap">
          <div className="eyebrow">How buying works</div>
          <h2>Simple, safe, sorted</h2>
          <ol className="steps" style={{ padding: 0, marginTop: 24 }}>
            <li><b>Choose a car</b><div className="muted">Real photos, real prices, full history</div></li>
            <li><b>See it in Lagos</b><div className="muted">Book a viewing at the partner car lot where it is parked</div></li>
            <li><b>Pay safely</b><div className="muted">Only into the Korrect Cars company account</div></li>
            <li><b>Drive away</b><div className="muted">Papers, plates and handover</div></li>
          </ol>
        </div>
      </section>

      <section className="sec sec-grey" id="blog">
        <div className="wrap">
          <div className="sec-head"><div><div className="eyebrow">Guides</div><h2>Buy smarter</h2></div><Link to="/blog" className="btn btn-line">All guides</Link></div>
          <div className="post-cards">
            {((posts.data && posts.data.posts) || []).map((p) => (
              <Link key={p.slug} to={'/blog/' + p.slug} className="card">
                <div className="ph" style={{ aspectRatio: '16/9' }}>{p.image && <img src={rs(p.image, 800)} srcSet={srcset(p.image)} sizes="(max-width: 640px) 92vw, 400px" alt="" loading="lazy" />}</div>
                <div className="bd"><div className="small muted">{date(p.published_at)}</div><div className="ttl">{p.title}</div></div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="contact-band">
        <div className="wrap">
          <div><h2 style={{ marginBottom: 6 }}>Not sure which car?</h2><div>Search by budget, body type and where you are, then contact the dealer on the car's page.</div></div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Link to="/cars" className="btn btn-red">Browse cars</Link>
            <ContactUs className="btn btn-dark" />
          </div>
        </div>
      </section>
    </>
  );
}

// "Recently viewed" (Nov 2026): the last cars this visitor opened, still for sale, newest first. Lives in this
// browser only (rememberViewed in core.jsx), so it works without an account and shows nothing to first-time visitors.
function RecentlyViewed({ all }) {
  const viewed = useLocalList('kc-viewed', 12);
  const byId = new Map(all.map((c) => [Number(c.id), c]));
  const cars = viewed.list.map((id) => byId.get(Number(id))).filter(Boolean).slice(0, 4);
  if (!cars.length) return null;
  return (
    <section className="sec recent" aria-labelledby="recent-h">
      <div className="wrap">
        <div className="sec-head"><div><div className="eyebrow">Pick up where you left off</div><h2 id="recent-h">Recently viewed</h2></div>
          <button type="button" className="btn btn-line btn-sm" onClick={() => { viewed.clear(); track('recently_viewed_clear'); }}>Clear</button></div>
        <div className="cards recent-row" onClick={(e) => { if (e.target.closest('a')) track('recently_viewed_click'); }}>{cars.map((c) => <CarCard key={c.id} car={c} />)}</div>
      </div>
    </section>
  );
}
