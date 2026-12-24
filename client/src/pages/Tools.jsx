// Free tools for buyers: the VIN checker (/vin-check) and "Nigeria car market today" (/car-market-today).
// Their written copy comes from server/lib/pagecopy.js so the server HTML and these pages match.
import React, { useState, useRef } from 'react';
import { Link, useApi, useApp, useTitle, useRouter, api, priceText, waLink, firstPhoto, rs, date, ContactUs, naira, slugify } from '../lib/core.jsx';
import { Loading } from '../components/Bits.jsx';
import { CopySections } from '../components/Copy.jsx';
import { VIN, MARKET } from '../../../server/lib/pagecopy.js';

const cleanVin = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
function vinHint(v, tried) {
  if (/[IOQ]/.test(v)) return { err: true, text: 'A VIN never uses I, O or Q. Try 1 (one) or 0 (zero).' };
  if (v.length >= 8 && v.length <= 14 && /[A-Z]/.test(v) && /\d{4,}$/.test(v)) return { err: false, text: 'Looks like a Japanese chassis number' };
  if (tried && v.length !== 17) return { err: true, text: `A VIN has 17 characters. This one has ${v.length}.` };
  return { err: false, text: 'Letters and numbers only' };
}

export function VinCheck() {
  useTitle('Free VIN Check Nigeria — Decode Any Car VIN | Korrect Cars');
  const { cfg } = useApp();
  const { query } = useRouter();
  const [vin, setVin] = useState(cleanVin(query.get('vin')));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const resultRef = useRef(null);
  const hint = vinHint(vin, tried);

  const check = async (e) => {
    e.preventDefault();
    setTried(true); setErr('');
    const chassis = vin.length >= 8 && vin.length <= 14 && /[A-Z]/.test(vin) && /\d{4,}$/.test(vin); // Japanese frame numbers
    if ((vin.length !== 17 && !chassis) || (vin.length === 17 && /[IOQ]/.test(vin))) return;
    setBusy(true);
    try {
      const r = await api('/vin/' + vin);
      setRes(r);
      window.history.replaceState({}, '', '/vin-check?vin=' + vin); // shareable result
      requestAnimationFrame(() => resultRef.current && resultRef.current.focus());
    } catch (x) { setErr(x.message); setRes(null); } finally { setBusy(false); }
  };

  return (
    <>
      <section className="sec-dark sec-sm"><div className="wrap" style={{ maxWidth: 760 }}>
        <div className="eyebrow">Free · no sign-up</div>
        <h1>{VIN.h1}</h1>
        <p style={{ color: '#d4d4d8', fontSize: 19 }}>{VIN.lead}</p>
        <form className="box vin-form" onSubmit={check} noValidate>
          <label htmlFor="vin">Vehicle identification number (VIN)</label>
          <input id="vin" className={'input vin-input' + (hint.err ? ' bad' : '')} value={vin} maxLength={17} autoComplete="off" autoCapitalize="characters" spellCheck="false" inputMode="text"
            aria-describedby="vin-hint" aria-invalid={hint.err} placeholder="17-character VIN or chassis number" onChange={(e) => { setVin(cleanVin(e.target.value)); setTried(false); }} />
          <div id="vin-hint" className={'small ' + (hint.err ? 'err-text' : 'muted')} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{hint.text}</span><span aria-hidden="true">{vin.length}/17</span></div>
          <button className="btn btn-red btn-block" disabled={busy}>{busy ? 'Checking…' : 'Check this VIN'}</button>
          {err && <div className="err-text small" role="alert">{err}</div>}
        </form>
      </div></section>

      {res && <section className="sec-sm"><div className="wrap" style={{ maxWidth: 760 }}>
        <div className="box vin-result" ref={resultRef} tabIndex={-1} aria-live="polite">
          {!res.valid ? <>{res.chassis && res.basics && <><h2>{res.basics.title}</h2><dl className="vin-dl">{[['Make', res.basics.make], ['Model', res.basics.model], ['Engine', res.basics.engine], ['Fuel', res.basics.fuel], ['Drive', res.basics.drivetrain], ['Model code', ((res.basics.specs || []).find((x) => x[0] === 'Model code') || [])[1]]].filter(([, v]) => v).map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></>}<p className={res.chassis ? '' : 'err-text'}>{res.message}</p>{res.chassis && <ContactUs className="btn btn-dark">Ask Korrect Cars</ContactUs>}</> : !res.found ? <>
            <h2>{res.basics && res.basics.make ? `${res.basics.year ? res.basics.year + ' ' : ''}${res.basics.make}` : 'What this VIN tells us'}</h2>
            {res.basics && (res.basics.make || res.basics.region) && <dl className="vin-dl">
              {res.basics.make && <><dt>Make</dt><dd>{res.basics.make}</dd></>}
              {res.basics.year && <><dt>Model year</dt><dd>{res.basics.year}</dd></>}
              {res.basics.region && <><dt>Made in</dt><dd>{res.basics.region}</dd></>}
            </dl>}
            <p>The full factory record (model, engine, trim) for <code>{res.vin}</code> is not in the free US database. That is normal for cars built for Europe, the Gulf, China or Japan's home market. {res.checkDigitOk ? '' : 'Its 9th character also fails the check digit, which on US and Chinese cars usually means a typo.'} We can look it up for you.</p>
            <ContactUs className="btn btn-dark">Ask Korrect Cars</ContactUs>
          </> : <>
            <div className="small muted"><code>{res.vin}</code> · {res.checkDigitOk ? 'check digit OK' : 'check digit does not match: confirm the VIN on the car'}</div>
            <h2 style={{ marginTop: 4 }}>{res.title}</h2>
            <dl className="vin-dl">{res.details.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
            {res.note && <p className="small muted">{res.note}</p>}
            <p className="small">Factory details only. This check does not show accidents, flood damage or past mileage.</p>
          </>}
        </div>
        {res.found && <div style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 22 }}>{res.inStock.length ? `${res.make} ${res.model} in stock at Korrect Cars` : `Looking for a ${res.make} ${res.model}?`}</h2>
          {res.inStock.length > 0 && <div className="mini-cards">{res.inStock.map((c) => (
            <Link key={c.slug} to={'/cars/' + c.slug} className="mini-card">
              <div className="ph">{firstPhoto(c) && <img src={rs(firstPhoto(c), 400)} alt="" loading="lazy" />}</div>
              <b>{c.title}</b><span>{priceText(c)}</span>
            </Link>
          ))}</div>}
          <ContactUs className="btn btn-dark" style={{ marginTop: 12 }}>Ask Korrect Cars about this VIN</ContactUs>
        </div>}
      </div></section>}

      <section className="sec-sm"><div className="wrap prose-wrap" style={{ maxWidth: 760 }}><CopySections page={VIN} /></div></section>
    </>
  );
}

export function Market() {
  useTitle('Nigeria Car Market Today — Fuel, Naira, Duty | Korrect Cars');
  const { data, loading, error } = useApi('/market');
  if (loading) return <Loading />;
  if (error || !data) return <div className="wrap sec-sm"><h1>{MARKET.h1}</h1><p className="muted">These figures are being updated. Please check back soon.</p></div>;
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 860 }}>
      {data.updated && <div className="eyebrow">Updated {date(data.updated)}</div>}
      <h1>{MARKET.h1}</h1>
      <p className="lead-text">{MARKET.lead}</p>
      <div className="market-grid">{data.items.map((i) => (
        <article key={i.label} className="box">
          <h2 className="small" style={{ margin: 0, fontWeight: 600 }}>{i.label}</h2>
          <div className="market-val">{i.value}</div>
          {i.detail && <p className="small" style={{ margin: '4px 0' }}>{i.detail}</p>}
          <div className="small muted">Source: {i.url ? <a href={i.url} target="_blank" rel="noopener nofollow noreferrer">{i.source}</a> : i.source} · checked {i.date}</div>
        </article>
      ))}</div>
      {data.note && <div className="box" style={{ marginTop: 20 }}><h2 style={{ fontSize: 20 }}>What this means for a car buyer</h2><p>{data.note}</p></div>}
    </div>
  );
}

// ---------- Price guides (Dec 2026): /car-prices and /car-prices/2015-toyota-camry ----------
// The server HTML (render.js) carries the same words. Every range shows its sources and the date checked.
const range = (r) => (r ? `${naira(r[0])} to ${naira(r[1])}` : '');
export function PriceGuides() {
  useTitle('Car Prices in Nigeria — Tokunbo & Nigerian Used, by Year | Korrect Cars');
  const { data, loading } = useApi('/car-prices');
  if (loading) return <Loading />;
  const guides = (data && data.guides) || [];
  const byModel = {}; for (const g of guides) (byModel[`${g.make} ${g.model}`] = byModel[`${g.make} ${g.model}`] || []).push(g);
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 900 }}>
      <nav className="small muted" aria-label="Breadcrumb" style={{ marginBottom: 8 }}><Link to="/">Home</Link> / Car prices</nav>
      <h1>Car prices in Nigeria</h1>
      <p className="lead-text">What {guides.length} popular cars cost in Nigeria by model and year, tokunbo and Nigerian used, with the sources and the date each price was checked.</p>
      {Object.entries(byModel).map(([m, gs]) => (
        <section key={m} style={{ marginTop: 22 }}>
          <h2>{m} prices</h2>
          <div className="price-list">{gs.map((g) => (
            <Link key={g.slug} to={'/car-prices/' + g.slug} className="box price-card">
              <b>{g.year}</b>
              {g.tokunbo && <span className="small">Tokunbo {range(g.tokunbo)}</span>}
              {g.used && <span className="small muted">Nigerian used {range(g.used)}</span>}
            </Link>
          ))}</div>
        </section>
      ))}
    </div>
  );
}

// Buying advice sections under each price guide (server/lib/price-guide-content.js)
function GuideMore({ list }) {
  return list.map((x) => (
    <section key={x.h2} style={{ marginTop: 20 }}>
      <h2>{x.h2}</h2>
      {(x.p || []).map((t, i) => <p key={i}>{t}</p>)}
      {x.li && <ul>{x.li.map((t, i) => <li key={i}>{t}</li>)}</ul>}
    </section>
  ));
}

export function PriceGuide({ slug }) {
  const { data, loading, error } = useApi('/car-prices/' + slug);
  const d = data; const g = d && d.guide;
  useTitle(g ? `${g.title} Price in Nigeria (${g.month}) — Tokunbo & Used | Korrect Cars` : 'Car price guide | Korrect Cars');
  if (loading) return <Loading />;
  if (error || !g) return <div className="wrap sec-sm"><h1>Price guide not found</h1><p><Link to="/car-prices">See all car prices</Link></p></div>;
  const hub = `/cars/${slugify(g.make)}/${slugify(g.model)}`;
  const sp = d.specs;
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 860 }}>
      <nav className="small muted" aria-label="Breadcrumb" style={{ marginBottom: 8 }}><Link to="/">Home</Link> / <Link to="/car-prices">Car prices</Link> / <Link to={hub}>{g.make} {g.model}</Link> / {g.year}</nav>
      <div className="eyebrow">Checked {date(g.checked)}</div>
      <h1>{g.title} price in Nigeria</h1>
      <p className="lead-text">{d.answer}</p>
      <div className="price-ranges">
        {g.tokunbo && <div className="box"><div className="small muted">Tokunbo (foreign used)</div><div className="market-val">{range(g.tokunbo)}</div></div>}
        {g.used && <div className="box"><div className="small muted">Nigerian used</div><div className="market-val">{range(g.used)}</div></div>}
      </div>
      <p className="small muted">Prices checked on {date(g.checked)} from {g.sources.map((x, i) => <React.Fragment key={i}>{i ? ', ' : ''}{x.url ? <a href={x.url} target="_blank" rel="nofollow noopener noreferrer">{x.name}</a> : x.name}</React.Fragment>)}.</p>
      {g.notes && <p>{g.notes}</p>}
      <GuideMore list={(d.more || []).slice(0, 2)} />
      {d.pss && <section className="box" style={{ marginTop: 16 }}>
        <h2>Pay Small Small on a {g.title}</h2>
        <p>On a {naira(d.pss.price)} car: a deposit of about <b>{naira(d.pss.deposit)}</b>, then about <b>{naira(d.pss.monthly)} a month</b> for {d.pss.months} months (total about {naira(d.pss.total)}). Estimate only; our credit partner sets the final figures.</p>
        <Link to="/pay-small-small" className="btn btn-line btn-sm">How Pay Small Small works</Link>
      </section>}
      {sp && <section style={{ marginTop: 20 }}>
        <h2>{g.title} specs</h2>
        <ul>
          {sp.body && <li>Body: {sp.body}{sp.seats ? `, ${sp.seats} seats` : ''}</li>}
          {sp.engines.map((e) => <li key={e.engine}>Engine: {e.engine} ({e.fuel}){e.gearbox ? `, ${e.gearbox}` : ''}</li>)}
          {sp.drives.length > 0 && <li>Drive: {sp.drives.join(' or ')}</li>}
        </ul>
      </section>}
      <GuideMore list={(d.more || []).slice(2)} />
      <section style={{ marginTop: 20 }}>
        <h2>{g.make} {g.model} for sale on Korrect Cars</h2>
        {d.stock.length ? <ul>{d.stock.map((c) => <li key={c.id}><Link to={'/cars/' + c.slug}>{c.title}</Link> — {priceText(c)}</li>)}</ul>
          : <p>None from these years in stock right now. <Link to={hub}>See every {g.make} {g.model} for sale</Link> or <ContactUs className="">contact us</ContactUs> and we will find one.</p>}
      </section>
      {d.otherYears.length > 0 && <section style={{ marginTop: 20 }}>
        <h2>Other years</h2>
        <div className="pills">{d.otherYears.map((x) => <Link key={x.slug} to={'/car-prices/' + x.slug} className="pill">{x.year}</Link>)}</div>
      </section>}
      <p style={{ marginTop: 24 }}><Link to="/car-prices">All car prices</Link> · <Link to={hub}>{g.make} {g.model} for sale</Link></p>
    </div>
  );
}
