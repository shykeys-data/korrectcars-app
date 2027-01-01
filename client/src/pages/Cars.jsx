// Cars for sale: the stock list with filters (make, model, year, body, budget, sort), saved searches and Compare.
// The car page is in CarDetail.jsx and the Pay Small Small page in PaySmallSmall.jsx (re-exported below).
import React, { useState, useEffect, useMemo } from 'react';
import { Link, useRouter, useApi, useApp, useTitle, naira, hasPrice, priceText, priced, waLink, slugify, useLocalList, bnpl, bnplFrom, bnplMinPrice, bnplOk, firstPhoto, api, rs, track, beacon } from '../lib/core.jsx';
import { CarCard, Loading, SellerBadge } from '../components/Bits.jsx';
import { pages as categoryPages } from '../../../server/lib/categories.js';
import { recommended } from '../lib/rank.js';

const PAGE = 24;
const BUDGETS = [['', 'Any budget'], ['20000000', 'Under ₦20m'], ['30000000', 'Under ₦30m'], ['50000000', 'Under ₦50m'], ['100000000', 'Under ₦100m']];
const SORTS = [['recommended', 'Recommended'], ['price-desc', 'Price: high to low'], ['price-asc', 'Price: low to high'], ['year-desc', 'Newest year first'], ['newest', 'Recently added']];
const YEAR_QUICK = [['2018', '', '2018 and newer'], ['2015', '2017', '2015–2017'], ['', '2014', '2014 and older']];

// Filtering happens in the browser over the whole stock (it arrives with the page).
// "Recommended" (the default) is a per-visitor daily shuffle, see lib/rank.js. Sold cars always go last.
function applyFilters(all, f, cat) {
  let cars = all.filter((c) => (!cat || cat.test(c)) && (!f.make || c.make === f.make) && (!f.model || c.model === f.model) && (!f.body || c.body === f.body)
    && (!f.condition || c.car_condition === f.condition) && (!f.maxPrice || (Number(c.price) > 0 && Number(c.price) <= Number(f.maxPrice)))
    && (!f.yearMin || Number(c.year) >= Number(f.yearMin)) && (!f.yearMax || Number(c.year) <= Number(f.yearMax))
    && (!f.state || c.state === f.state) && (!f.lga || c.lga === f.lga) && (!f.verified || c.seller_type !== 'private') && (!f.dealer || c.seller_slug === f.dealer));
  const newest = (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0) || b.id - a.id;
  const by = { 'price-asc': (a, b) => (!hasPrice(a) - !hasPrice(b)) || (a.price - b.price), 'price-desc': (a, b) => b.price - a.price, 'year-desc': (a, b) => (b.year - a.year) || (b.price - a.price), newest };
  if (by[f.sort]) cars = cars.slice().sort(by[f.sort]);
  else cars = recommended(cars, 'inventory');
  return cars.filter((c) => c.status !== 'sold').concat(cars.filter((c) => c.status === 'sold'));
}

// "Abuja (FCT)" reads as "Abuja" in headings and links (same as server/lib/hubs.js)
const placeName = (s) => String(s || '').replace(/\s*\(FCT\)\s*$/i, '');

export function Inventory({ makeSlug, modelSlug, stateSlug, category }) {
  const { query, go } = useRouter();
  const { cfg } = useApp();
  const list = useApi('/cars?limit=all');
  const all = (list.data && list.data.cars) || [];
  const cmp = useLocalList('kc-compare', 3);
  const [open, setOpen] = useState(false);
  // make and model come from the page address (/cars/toyota/camry), the rest from ?query
  const makeFromSlug = makeSlug ? (all.find((c) => slugify(c.make) === makeSlug) || {}).make || '' : '';
  const modelFromSlug = modelSlug ? (all.find((c) => c.make === makeFromSlug && slugify(c.model) === modelSlug) || {}).model || '' : '';
  // City pages: /cars/toyota/lagos (the second part is a state, not a model) and /cars/toyota/camry/lagos
  const citySlug = stateSlug || (modelSlug && !modelFromSlug ? modelSlug : '');
  const stateFromSlug = citySlug ? (all.find((c) => c.state && slugify(c.state) === citySlug) || {}).state || '' : '';
  const f = {
    make: makeFromSlug || query.get('make') || '', model: modelFromSlug || query.get('model') || '',
    body: query.get('body') || '', condition: query.get('condition') || '', maxPrice: query.get('maxPrice') || '',
    yearMin: query.get('yearMin') || '', yearMax: query.get('yearMax') || '', state: stateFromSlug || query.get('state') || '', lga: query.get('lga') || '', verified: query.get('verified') || '', dealer: query.get('dealer') || '', sort: query.get('sort') || (category && category.sort) || 'recommended'
  };
  const defaultSort = (category && category.sort) || 'recommended';
  const setF = (patch) => {
    const n = { ...f, ...patch };
    if ('make' in patch && patch.make !== f.make) n.model = patch.model || '';
    if ('state' in patch && patch.state !== f.state) n.lga = patch.lga || '';
    // Body type follows make/model: drop a body type the chosen make/model doesn't come in
    if (('make' in patch || 'model' in patch) && n.body && !all.some((c) => c.body === n.body && (!n.make || c.make === n.make) && (!n.model || c.model === n.model))) n.body = '';
    // On a category page (/cars/suv) make and model go in the query, so the visitor stays in the category
    const statePath = !category && n.make && n.state; // a brand or model with a state lives at /cars/toyota(/camry)/lagos
    const rest = Object.entries({ ...(category ? { make: n.make, model: n.model } : {}), body: n.body, condition: n.condition, maxPrice: n.maxPrice, yearMin: n.yearMin, yearMax: n.yearMax, state: statePath ? '' : n.state, lga: n.lga, verified: n.verified, dealer: n.dealer, sort: n.sort === defaultSort ? '' : n.sort }).filter(([, v]) => v);
    const base = category ? `/cars/${category.slug}` : n.make ? `/cars/${slugify(n.make)}${n.model ? '/' + slugify(n.model) : ''}${statePath ? '/' + slugify(n.state) : ''}` : '/cars';
    go(base + (rest.length ? '?' + new URLSearchParams(rest) : ''), { replace: true, keepScroll: true });
  };
  // Re-shuffle only when the stock or the filters change, not on every redraw
  const fKey = JSON.stringify(f);
  const cars = useMemo(() => applyFilters(all, f, category), [all, fKey, category]); // eslint-disable-line react-hooks/exhaustive-deps
  // 24 cars at a time; "Show more" adds 24. Back to 24 when the filters change.
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [fKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Buyer insights: count the search once the filters have stayed the same for 3 seconds (not every tap),
  // with how many cars it found, so staff can see what buyers want and what we don't have
  useEffect(() => {
    if (!list.data) return undefined;
    const filters = { ...f, category: category ? category.slug : '' }; delete filters.sort;
    if (!Object.values(filters).some(Boolean)) return undefined;
    const t = setTimeout(() => beacon('/searches', { filters, results: cars.filter((c) => c.status !== 'sold').length }), 3000);
    return () => clearTimeout(t);
  }, [fKey, !!list.data, category && category.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const subject = f.model ? `${f.make} ${f.model}` : f.make;
  const place = f.lga ? `${f.lga}, ${placeName(f.state)}` : placeName(f.state) || 'Nigeria';
  // Brand and model hubs (Dec 2026): live count, price range and Pay Small Small figure, and links to the cities
  // that have this brand or model (only when its cars are in 2+ states). Same rules as server/lib/hubs.js.
  const hub = useMemo(() => {
    if (category || !f.make) return null;
    const hubCars = all.filter((c) => c.status === 'available' && c.make === f.make && (!f.model || c.model === f.model));
    const n = {}; for (const c of hubCars) if (c.state) n[c.state] = (n[c.state] || 0) + 1;
    const cities = Object.entries(n).map(([state, count]) => ({ state, count })).sort((a, b) => b.count - a.count || placeName(a.state).localeCompare(placeName(b.state)));
    const here = f.state ? hubCars.filter((c) => c.state === f.state) : hubCars;
    const prices = here.map((c) => Number(c.price) || 0).filter((x) => x > 0);
    const min = bnplMinPrice(cfg); const ok = prices.filter((x) => x >= min);
    const from = ok.length ? bnplFrom(Math.min(...ok), cfg) : null;
    return { path: `/cars/${slugify(f.make)}${f.model ? '/' + slugify(f.model) : ''}`, cities, count: here.length, lo: prices.length ? Math.min(...prices) : 0, hi: prices.length ? Math.max(...prices) : 0, monthly: from ? from.monthly : 0, carPrice: ok.length ? Math.min(...ok) : 0, months: from ? from.months : 0 };
  }, [all, f.make, f.model, f.state, category, cfg]); // eslint-disable-line react-hooks/exhaustive-deps
  // Price guides of this brand or model ("2015 Toyota Camry price in Nigeria")
  const guidesApi = useApi(!category && f.make ? '/car-prices' : null);
  const guideLinks = ((guidesApi.data && guidesApi.data.guides) || []).filter((g) => g.make === f.make && (!f.model || g.model === f.model));
  const hubText = hub && hub.count ? `${hub.count} ${subject} ${hub.count === 1 ? 'car' : 'cars'} for sale in ${placeName(f.state) || 'Nigeria'}${hub.lo ? (hub.lo === hub.hi ? ` at ${naira(hub.lo)}` : `, ${naira(hub.lo)} to ${naira(hub.hi)}`) : ''}.` : '';
  const hubPss = hub && hub.monthly ? `Pay Small Small from about ${naira(hub.monthly)} a month (estimate on a ${naira(hub.carPrice)} car, minimum deposit, ${hub.months} months).` : '';
  const heading = category ? (subject ? `${subject}: ${category.h1.replace(/ in Nigeria$/, '')}` : category.h1) : subject ? `${subject} for sale in ${place}` : `Cars for sale in ${place}`;
  // The browser title says the same as the H1, place included (a Lagos filter must not leave "Nigeria" in the title)
  useTitle(category ? `${subject ? `${subject}: ` : ''}${category.h1} — Prices & Pay Small Small | Korrect Cars` : subject ? `${subject} for Sale in ${place} — Prices & Pay Small Small | Korrect Cars` : `Cars for Sale in ${place} — Tokunbo & Foreign Used | Korrect Cars`);
  // Category links with live counts (only categories that have cars)
  const catCount = (c) => [c, all.filter((x) => x.status === 'available' && c.test(x)).length];
  const catLinks = categoryPages().filter((c) => !c.budget).map(catCount).filter(([, n]) => n > 0);
  const budgetLinks = categoryPages().filter((c) => c.budget).map(catCount).filter(([, n]) => n > 0);

  // Option lists with counts, from the cars in stock
  const count = (pred) => all.filter(pred).length;
  const makes = [...new Set(all.map((c) => c.make))].sort();
  const models = [...new Set(all.filter((c) => !f.make || c.make === f.make).map((c) => c.model))].sort();
  // Body types the chosen make/model actually come in; one body type for a model = selected automatically
  const bodies = [...new Set(all.filter((c) => (!f.make || c.make === f.make) && (!f.model || c.model === f.model)).map((c) => c.body).filter(Boolean))].sort();
  const autoBody = f.model && bodies.length === 1 ? bodies[0] : '';
  const conds = [...new Set(all.map((c) => c.car_condition).filter(Boolean))].sort();
  // Dealers and Verified Sellers with cars for sale (sellers with a public page), for the "Seller" filter
  const sellers = Object.values(all.filter((c) => c.seller_slug && c.status === 'available').reduce((o, c) => { o[c.seller_slug] = [c.seller_slug, c.seller, ((o[c.seller_slug] || [])[2] || 0) + 1]; return o; }, {})).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  // Where the cars are: states and LGAs that have cars, with counts
  const states = [...new Set(all.map((c) => c.state).filter(Boolean))].sort();
  const lgas = [...new Set(all.filter((c) => c.state === f.state).map((c) => c.lga).filter(Boolean))].sort();
  const years = [...new Set(all.map((c) => Number(c.year)).filter(Boolean))].sort((a, b) => a - b);
  const yMin = years[0] || 2000; const yMax = years[years.length - 1] || new Date().getFullYear();
  const yearOpts = []; for (let y = yMax; y >= yMin; y--) yearOpts.push(y);

  const chips = [];
  if (f.make) chips.push([f.make, { make: '', model: '' }]);
  if (f.model) chips.push([f.model, { model: '' }]);
  if (f.yearMin || f.yearMax) chips.push([f.yearMin && f.yearMax ? (f.yearMin === f.yearMax ? f.yearMin : `${f.yearMin}–${f.yearMax}`) : f.yearMin ? `${f.yearMin} and newer` : `${f.yearMax} and older`, { yearMin: '', yearMax: '' }]);
  if (f.body) chips.push([f.body, { body: '' }]);
  if (f.maxPrice) chips.push([BUDGETS.find(([v]) => v === f.maxPrice)?.[1] || 'Budget', { maxPrice: '' }]);
  if (f.condition) chips.push([f.condition, { condition: '' }]);
  if (f.state) chips.push([f.state, { state: '', lga: '' }]);
  if (f.lga) chips.push([f.lga, { lga: '' }]);
  if (f.verified) chips.push(['Verified sellers only', { verified: '' }]);
  if (f.dealer) chips.push([(all.find((c) => c.seller_slug === f.dealer) || {}).seller || 'One seller', { dealer: '' }]);
  const reset = () => go(category ? '/cars/' + category.slug : '/cars', { replace: true, keepScroll: true });

  const avail = cars.filter((c) => c.status === 'available');
  const pricedAvail = priced(avail);
  const lo = pricedAvail.length ? Math.min(...pricedAvail.map((c) => Number(c.price))) : 0;
  const hi = pricedAvail.length ? Math.max(...pricedAvail.map((c) => Number(c.price))) : 0;
  const cmpCars = all.filter((c) => cmp.has(c.id));
  const alertMsg = `Hello Korrect Cars, please alert me when you have: ${chips.map((c) => c[0]).join(', ') || 'any car'}.`;

  return (
    <>
      <div className="wrap sec-sm">
        <nav className="small muted" aria-label="Breadcrumb" style={{ marginBottom: 8 }}><Link to="/">Home</Link> / <Link to="/cars">Cars for sale</Link>{category && <> / <Link to={'/cars/' + category.slug}>{category.name}</Link></>}{!category && f.make && <> / <Link to={'/cars/' + slugify(f.make)}>{f.make}</Link></>}{!category && f.model && <> / {f.model}</>}</nav>
        <h1>{heading}</h1>
        <p className="muted" style={{ marginTop: -4 }}>{category ? category.intro : 'Cars from Korrect Cars in Lagos and checked sellers across Nigeria · filter by state'}</p>
        {hubText && <p className="hub-sum" style={{ margin: '4px 0 10px' }}><b>{hubText}</b>{hubPss && <> {hubPss} <Link to="/pay-small-small">How Pay Small Small works</Link></>}</p>}
        {hub && hub.cities.length >= 2 && <nav className="cat-links" aria-label={`${subject} by city`}>
          <Link to={hub.path} className={'pill' + (!f.state ? ' on' : '')}>All of Nigeria</Link>
          {hub.cities.map((x) => <Link key={x.state} to={`${hub.path}/${slugify(x.state)}`} className={'pill' + (f.state === x.state ? ' on' : '')} aria-current={f.state === x.state ? 'page' : undefined}>{subject} in {placeName(x.state)}<span className="n">{x.count}</span></Link>)}
        </nav>}
        {guideLinks.length > 0 && <><div className="small muted" style={{ margin: '12px 0 6px', fontWeight: 600 }}>{subject} prices by year</div><nav className="cat-links" aria-label={`${subject} prices by year`}>
          {guideLinks.map((g) => <Link key={g.slug} to={'/car-prices/' + g.slug} className="pill">{f.model ? g.year : `${g.model} ${g.year}`}</Link>)}
        </nav></>}
        {catLinks.length > 1 && <nav className="cat-links" aria-label="Browse by category">
          <Link to="/cars" className={'pill' + (!category ? ' on' : '')}>All cars</Link>
          {catLinks.map(([c, n]) => <Link key={c.slug} to={'/cars/' + c.slug} className={'pill' + (category && category.slug === c.slug ? ' on' : '')} aria-current={category && category.slug === c.slug ? 'page' : undefined}>{c.name}<span className="n">{n}</span></Link>)}
        </nav>}
        {budgetLinks.length > 0 && <><div className="small muted" style={{ margin: '12px 0 6px', fontWeight: 600 }}>Shop by budget</div><nav className="cat-links" aria-label="Shop by budget">
                    {budgetLinks.map(([c, n]) => <Link key={c.slug} to={'/cars/' + c.slug} className={'pill' + (category && category.slug === c.slug ? ' on' : '')} aria-current={category && category.slug === c.slug ? 'page' : undefined}>{c.name}<span className="n">{n}</span></Link>)}
        </nav></>}
        <div className="inv" style={{ marginTop: 20 }}>
          <aside className={'filters box' + (open ? '' : ' closed')} aria-label="Filters">
            <div className="grp" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 style={{ fontSize: 26, margin: 0 }}>Filters</h2><button className="btn btn-sm" style={{ background: 'none', color: 'var(--red)', padding: 0 }} onClick={reset}>Reset</button></div>
            <div className="grp"><h3>Make</h3><div className="pills">
              <button className={'pill' + (!f.make ? ' on' : '')} onClick={() => setF({ make: '' })}>All</button>
              {makes.map((m) => <button key={m} className={'pill' + (f.make === m ? ' on' : '')} aria-pressed={f.make === m} onClick={() => setF({ make: m })}>{m}<span className="n">{count((c) => c.make === m)}</span></button>)}
            </div></div>
            <div className="grp"><h3>Model {!f.make && <span className="small muted" style={{ fontWeight: 400 }}>· all makes</span>}</h3><div className="pills">
              <button className={'pill' + (!f.model ? ' on' : '')} onClick={() => setF({ model: '' })}>All</button>
              {models.map((m) => <button key={m} className={'pill' + (f.model === m ? ' on' : '')} aria-pressed={f.model === m} onClick={() => setF({ make: (all.find((c) => c.model === m && (!f.make || c.make === f.make)) || {}).make, model: m })}>{m}<span className="n">{count((c) => c.model === m && (!f.make || c.make === f.make))}</span></button>)}
            </div></div>
            <div className="grp"><h3>Year</h3>
              <div className="yr">
                <label className="small">From<select className="input" value={f.yearMin} onChange={(e) => setF({ yearMin: e.target.value, yearMax: f.yearMax && e.target.value && Number(f.yearMax) < Number(e.target.value) ? '' : f.yearMax })} aria-label="Year from"><option value="">Any</option>{yearOpts.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
                <label className="small">To<select className="input" value={f.yearMax} onChange={(e) => setF({ yearMax: e.target.value, yearMin: f.yearMin && e.target.value && Number(f.yearMin) > Number(e.target.value) ? '' : f.yearMin })} aria-label="Year to"><option value="">Any</option>{yearOpts.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
              </div>
              <div className="pills" style={{ marginTop: 8 }}>{YEAR_QUICK.map(([a, b, l]) => <button key={l} className={'pill' + (f.yearMin === a && f.yearMax === b ? ' on' : '')} onClick={() => setF({ yearMin: a, yearMax: b })}>{l}</button>)}</div>
            </div>
            <div className="grp"><h3>Body type {autoBody && <span className="small muted" style={{ fontWeight: 400 }}>· set by model</span>}</h3><div className="pills">
              {autoBody ? <button className="pill on" disabled aria-disabled="true" title={`The ${f.model} comes as a ${autoBody}`}>{autoBody} ✓</button> : <>
                <button className={'pill' + (!f.body ? ' on' : '')} onClick={() => setF({ body: '' })}>All</button>
                {bodies.map((m) => <button key={m} className={'pill' + (f.body === m ? ' on' : '')} onClick={() => setF({ body: m })}>{m}</button>)}
              </>}
            </div></div>
            {states.length > 0 && <div className="grp"><h3>Location</h3>
              <div className="yr">
                <label className="small">State<select className="input" value={f.state} onChange={(e) => setF({ state: e.target.value })} aria-label="State"><option value="">Any state</option>{states.map((x) => <option key={x} value={x}>{x} ({count((c) => c.state === x)})</option>)}</select></label>
                <label className="small">LGA<select className="input" value={f.lga} disabled={!f.state} onChange={(e) => setF({ lga: e.target.value })} aria-label="LGA"><option value="">{f.state ? 'Any LGA' : 'Pick a state'}</option>{lgas.map((x) => <option key={x} value={x}>{x} ({count((c) => c.state === f.state && c.lga === x)})</option>)}</select></label>
              </div>
            </div>}
            <div className="grp"><h3>Budget</h3><div className="pills">{BUDGETS.map(([v, l]) => <button key={l} className={'pill' + (f.maxPrice === v ? ' on' : '')} onClick={() => setF({ maxPrice: v })}>{l}</button>)}</div></div>
            {conds.length > 1 && <div className="grp"><h3>Condition</h3><div className="pills">
              <button className={'pill' + (!f.condition ? ' on' : '')} onClick={() => setF({ condition: '' })}>Any</button>
              {conds.map((m) => <button key={m} className={'pill' + (f.condition === m ? ' on' : '')} onClick={() => setF({ condition: m })}>{m}</button>)}
            </div></div>}
            <div className="grp"><h3>Seller</h3>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.verified} onChange={(e) => setF({ verified: e.target.checked ? '1' : '' })} /> Verified dealers and sellers only</label>
              <p className="small muted" style={{ margin: '6px 0 0' }}>Hides Private Sellers, whose identity Korrect Cars has not checked.</p>
              {sellers.length > 1 && <select className="input" style={{ marginTop: 10 }} aria-label="Seller" value={f.dealer} onChange={(e) => setF({ dealer: e.target.value })}>
                <option value="">Any seller</option>{sellers.map(([slug, name, n]) => <option key={slug} value={slug}>{name} ({n})</option>)}</select>}
            </div>
            <SaveSearch filters={f} />
            <button className="btn btn-red btn-block filt-toggle" style={{ marginTop: 10 }} onClick={() => setOpen(false)}>Show {cars.length} car{cars.length === 1 ? '' : 's'}</button>
          </aside>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button className="btn btn-dark btn-sm filt-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide filters' : `Filters${chips.length ? ' (' + chips.length + ')' : ''}`}</button>
                <div className="muted" aria-live="polite" style={{ fontWeight: 600 }}>{list.loading ? 'Loading…' : `${cars.length} car${cars.length === 1 ? '' : 's'} match`}</div>
              </div>
              <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Sort
                <select className="input" style={{ width: 'auto', minHeight: 42 }} value={f.sort} onChange={(e) => setF({ sort: e.target.value })}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
            </div>
            <div className="seller-key" aria-label="Who sells the cars"><SellerBadge type="dealer" /><span className="small muted">CAC checked</span><SellerBadge type="verified" /><span className="small muted">ID checked</span><SellerBadge type="private" /><span className="small muted">identity not checked by us: see the car before you pay</span></div>
            {chips.length > 0 && <div className="chips">{chips.map(([l, patch]) => <button key={l} className="chip" onClick={() => setF(patch)} aria-label={`Remove filter ${l}`}>{l} ✕</button>)}<button className="chip" style={{ background: 'none', color: 'var(--muted)' }} onClick={reset}>Clear all</button></div>}
            {list.error ? <div className="err">{list.error.message}</div> : !list.loading && !cars.length
              ? <div className="empty box center"><h3>No cars match right now</h3><p className="muted">Save this search and we will email you as soon as one arrives.</p><div style={{ maxWidth: 340, margin: '0 auto 10px' }}><SaveSearch filters={f} /></div><div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}><button className="btn btn-line" onClick={reset}>Clear filters</button></div></div>
              : <><div className="cards">{cars.slice(0, shown).map((c) => <CarCard key={c.id} car={c} />)}</div>
                {cars.length > shown && <div className="center" style={{ marginTop: 24 }}><p className="small muted">Showing {shown} of {cars.length} cars</p><button type="button" className="btn btn-dark" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, cars.length - shown)} more cars</button></div>}</>}
            {avail.length > 0 && (
              <section className="box faq-box">
                <h2 style={{ fontSize: 26 }}>{subject ? `How much is a ${subject} in Nigeria?` : category ? category.faq : 'How much are the cars at Korrect Cars in Nigeria?'}</h2>
                <p style={{ marginBottom: 0 }}>The {avail.length} {subject ? subject + ' ' : ''}{avail.length === 1 ? 'car' : 'cars'} {category && !subject ? `in "${category.name}" ` : ''}in stock {lo === hi ? `costs ${naira(lo)}` : `cost from ${naira(lo)} to ${naira(hi)}`}. Each car page says who is selling it and whether we checked them. Cars from {naira(bnplMinPrice(cfg))} can be bought on <Link to="/pay-small-small">Pay Small Small through our credit partners</Link>.</p>
              </section>
            )}
          </div>
        </div>
      </div>
      <SaveSearchPrompt filters={f} raised={cmpCars.length > 0} />
      {cmpCars.length > 0 && (
        <div className="cmp-bar" role="region" aria-label="Compare cars">
          <div className="wrap">
            <strong>Compare {cmpCars.length} of 3</strong>
            <span className="names">{cmpCars.map((c) => c.title).join(' · ')}</span>
            <button className="btn btn-sm" style={{ background: 'transparent', color: '#fff', border: '1px solid #5B616E' }} onClick={cmp.clear}>Clear</button>
            <Link to={'/compare?ids=' + cmpCars.map((c) => c.id).join(',')} className="btn btn-sm" style={{ background: '#fff', color: 'var(--ink)' }}>Compare side by side</Link>
          </div>
        </div>
      )}
    </>
  );
}

// ---------- Save-search prompt (Nov 2026) ----------
// After someone has narrowed the list (make, model, body, budget, year, area) and spent a while on it (20 s, or
// scrolled well down), one small card offers: "Get an email when a car like this arrives". Shown once per filter set,
// never again this visit once closed or saved, and not at all without filters. Signed-out visitors sign in and come
// back with ?kcsave=1, and the search is saved for them then.
const ALERT_KEYS = ['make', 'model', 'body', 'condition', 'maxPrice', 'yearMin', 'yearMax', 'state', 'lga'];
const short = (n) => (n >= 1e6 ? '₦' + (n / 1e6).toLocaleString('en-NG', { maximumFractionDigits: 1 }) + 'm' : naira(n));
function describeSearch(f) {
  const parts = [[f.make, f.model].filter(Boolean).join(' ') || (f.body ? f.body + 's' : 'Cars')];
  if (f.body && (f.make || f.model)) parts.push(f.body);
  if (f.yearMin && f.yearMax) parts.push(f.yearMin === f.yearMax ? f.yearMin : `${f.yearMin}–${f.yearMax}`);
  else if (f.yearMin) parts.push(`${f.yearMin} or newer`); else if (f.yearMax) parts.push(`${f.yearMax} or older`);
  if (f.condition) parts.push(f.condition);
  if (f.maxPrice) parts.push(`under ${short(Number(f.maxPrice))}`);
  if (f.lga || f.state) parts.push(`in ${[f.lga, f.state].filter(Boolean).join(', ')}`);
  return parts.join(', ');
}
const alertFilters = (f) => Object.fromEntries(ALERT_KEYS.filter((k) => f[k]).map((k) => [k, f[k]]));
function withSaveFlag() { const u = new URL(window.location.href); u.searchParams.set('kcsave', '1'); return u.pathname + u.search; }
const sess = { get: (k) => { try { return sessionStorage.getItem(k); } catch (_e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (_e) { /* private mode */ } } };

function SaveSearchPrompt({ filters, raised }) {
  const { user } = useApp();
  const { go } = useRouter();
  const af = alertFilters(filters);
  const key = JSON.stringify(af);
  const has = Object.keys(af).length > 0;
  const [show, setShow] = useState(false);
  const [state, setState] = useState({ busy: false, msg: '', err: '' });
  const save = async (why) => {
    setState({ busy: true, msg: '', err: '' });
    try {
      const d = await api('/me/searches', { method: 'POST', body: { filters: af, alerts: true } });
      setState({ busy: false, err: '', msg: d.existed ? 'You already have this search. We will email you when a match arrives.' : 'Saved. We will email you when a car like this arrives.' });
      sess.set('kc-prompt-off', '1'); track('save_search_prompt_saved', { via: why });
      setTimeout(() => setShow(false), 5000);
    } catch (e) { setState({ busy: false, msg: '', err: e.message }); }
  };
  // Show once someone has stayed 20 s on a filtered list, or scrolled well down it
  useEffect(() => {
    setState({ busy: false, msg: '', err: '' }); setShow(false);
    if (!has || sess.get('kc-prompt-off') || sess.get('kc-prompt:' + key)) return undefined;
    let done = false;
    let t = null;
    const open = () => {
      if (done) return;
      if (document.querySelector('.cookie-bar, .install-card')) { clearTimeout(t); t = setTimeout(open, 5000); return; } // wait for the cookie choice (or the install card), never on top of them
      done = true; sess.set('kc-prompt:' + key, '1'); setShow(true); track('save_search_prompt_shown');
    };
    t = setTimeout(open, 20000);
    const onScroll = () => { if (window.scrollY > window.innerHeight * 1.5) open(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { clearTimeout(t); window.removeEventListener('scroll', onScroll); };
  }, [key]); // eslint-disable-line
  // Back from sign-in with ?kcsave=1: save the search the visitor asked for, then tidy the address
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get('kcsave') !== '1' || !user || !has) return;
    u.searchParams.delete('kcsave'); window.history.replaceState(window.history.state, '', u.pathname + u.search);
    setShow(true); save('after_sign_in');
  }, [user && user.id, key]); // eslint-disable-line
  if (!show || !has) return null;
  const close = () => { setShow(false); sess.set('kc-prompt-off', '1'); track('save_search_prompt_closed'); };
  return (
    <div className={'ss-prompt' + (raised ? ' raised' : '')} role="dialog" aria-modal="false" aria-labelledby="ss-prompt-h">
      <button type="button" className="ss-x" onClick={close} aria-label="Close">✕</button>
      {state.msg ? <p className="okmsg small" role="status" style={{ margin: 0 }}>{state.msg} <Link to="/account?tab=searches">Manage alerts</Link></p> : <>
        <p id="ss-prompt-h" style={{ margin: '0 24px 4px 0', fontWeight: 700 }}>Get an email when a car like this arrives</p>
        <p className="small muted" style={{ margin: '0 0 10px' }}>{describeSearch(af)}. New cars come in every week.</p>
        {state.err && <div className="err small" role="alert">{state.err}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-red btn-sm" disabled={state.busy} onClick={() => { track('save_search_prompt_click'); if (user) save('prompt'); else go('/login?next=' + encodeURIComponent(withSaveFlag())); }}>{state.busy ? 'Saving…' : user ? 'Alert me' : 'Sign in to get alerts'}</button>
          <button type="button" className="btn btn-line btn-sm" onClick={close}>No thanks</button>
        </div></>}
    </div>
  );
}

// Save the current filters to the account; we email the customer when a matching car arrives
function SaveSearch({ filters }) {
  const { user } = useApp();
  const { go } = useRouter();
  const [state, setState] = useState({ busy: false, msg: '', err: '' });
  const key = JSON.stringify({ ...filters, sort: undefined });
  useEffect(() => { setState({ busy: false, msg: '', err: '' }); }, [key]);
  const save = async () => {
    if (!user) { go('/login?next=' + encodeURIComponent(withSaveFlag())); return; }
    setState({ busy: true, msg: '', err: '' });
    try {
      const { sort, ...rest } = filters; // eslint-disable-line no-unused-vars
      const d = await api('/me/searches', { method: 'POST', body: { filters: rest, alerts: true } });
      setState({ busy: false, err: '', msg: d.existed ? 'Already saved. We will email you when a match arrives.' : 'Saved. We will email you when a matching car arrives.' });
    } catch (e) { setState({ busy: false, msg: '', err: e.message }); }
  };
  if (state.msg) return <div className="okmsg small" role="status" style={{ margin: 0 }}>{state.msg} <Link to="/account?tab=searches">Manage</Link></div>;
  return (
    <>
      <button className="btn btn-red btn-block" onClick={save} disabled={state.busy}>{state.busy ? 'Saving…' : '🔔 Save search & email me'}</button>
      {!user && <div className="small muted" style={{ marginTop: 6, textAlign: 'center' }}>Free account · sign in to save</div>}
      {state.err && <div className="err small" role="alert" style={{ marginTop: 8 }}>{state.err}</div>}
    </>
  );
}

export function Compare() {
  useTitle('Compare cars | Korrect Cars');
  const { query } = useRouter();
  const { cfg } = useApp();
  const cmp = useLocalList('kc-compare', 3);
  const list = useApi('/cars?limit=all');
  const ids = (query.get('ids') || cmp.list.join(',')).split(',').map(Number).filter(Boolean);
  const cars = ((list.data && list.data.cars) || []).filter((c) => ids.includes(c.id));
  const rows = [['Price', (c) => priceText(c)], ['Pay small small (estimate)', (c) => (!hasPrice(c) ? 'Ask us' : bnplOk(c.price, cfg) ? `about ${naira(bnplFrom(Number(c.price), cfg).monthly)}/mo` : `Only from ${naira(bnplMinPrice(cfg))}`)], ['Year', (c) => c.year], ['Body type', (c) => c.body], ['Mileage', (c) => c.mileage], ['Engine', (c) => c.engine], ['Transmission', (c) => c.transmission], ['Fuel', (c) => c.fuel], ['Colour', (c) => c.color], ['Status', (c) => (c.status === 'sold' ? 'Sold' : 'Available')]];
  return (
    <div className="wrap sec-sm">
      <h1>Compare cars</h1>
      {list.loading ? <Loading /> : !cars.length ? <div className="box"><p>Pick up to 3 cars with the Compare button on <Link to="/cars">Cars for sale</Link>.</p></div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="compare-tbl">
            <thead><tr><th scope="col">Car</th>{cars.map((c) => <th key={c.id} scope="col" style={{ width: 'auto', background: '#fff' }}><Link to={'/cars/' + c.slug}><img src={rs(firstPhoto(c), 400)} alt="" style={{ borderRadius: 8, aspectRatio: '4/3', objectFit: 'cover', marginBottom: 8 }} />{c.title}</Link></th>)}</tr></thead>
            <tbody>{rows.map(([l, fn]) => <tr key={l}><th scope="row">{l}</th>{cars.map((c) => <td key={c.id}>{fn(c) || '—'}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export { CarDetail } from './CarDetail.jsx';
export { PaySmallSmall } from './PaySmallSmall.jsx';
