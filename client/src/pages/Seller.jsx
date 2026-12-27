// Public seller page (/dealers/:slug): an approved dealer or Verified Seller, their checks and their cars.
// The server sends the same facts as HTML first (render.js) for search engines and AI assistants.
import React, { useState } from 'react';
import { Link, useApi, useApp, useTitle, date, sellerWa, rs } from '../lib/core.jsx';
import { CarCard, Loading, SellerBadge, SELLER_TYPES } from '../components/Bits.jsx';
import { NotFound } from './Content.jsx';

export function SellerPage({ slug }) {
  const { cfg } = useApp();
  const { data, error, loading } = useApi('/dealers/' + slug, [slug]);
  const [showSold, setShowSold] = useState(false); const [lot, setLot] = useState(null);
  const s = data && data.seller;
  const lotStates = s ? [...new Set((s.lots || []).map((l) => l.state).filter(Boolean))] : [];
  const where = s ? (lotStates.length > 1 ? lotStates.join(' and ') : [s.lga, s.state].filter(Boolean).join(', ')) : '';
  useTitle(s ? `${s.name} — ${s.type === 'dealer' ? 'Verified car dealer' : 'Verified Seller'}${where ? ' in ' + where : ''} | Korrect Cars` : 'Seller | Korrect Cars');
  if (loading && !data) return <Loading />;
  if (error || !s) return <NotFound />;
  // Car lots (Dec 2026): a dealer with several lots lists each with its area and number; tap one to see its cars
  const lots = s.lots || [];
  const avail = data.cars.filter((c) => c.status === 'available' && (lot === null || Number(c.lot || 0) === lot));
  const lotNow = lot === null ? null : lots.find((l) => l.id === lot);
  const sold = data.cars.filter((c) => c.status === 'sold');
  const contact = { seller: s.name, seller_whatsapp: s.whatsapp, seller_phone: s.phone, dealer_id: 2 };
  return (
    <div className="wrap sec-sm">
      <div className="small muted"><Link to="/cars">Cars for sale</Link> / {s.name}</div>
      <div className="sec-head" style={{ alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>{s.logo && <span className="dealer-logo dealer-logo-lg"><img src={rs(s.logo, 400)} alt={`${s.name} logo`} width="96" height="96" /></span>}<div><h1 style={{ margin: '6px 0 4px' }}>{s.name}</h1>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><SellerBadge type={s.type} long /><span className="muted">{where}</span></div></div></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {s.whatsapp && <a className="btn btn-wa" href={sellerWa(contact, cfg, `Hello ${s.name}, I found you on Korrect Cars.`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          {s.phone && <a className="btn btn-dark" href={'tel:' + String(s.phone).replace(/\s/g, '')}>Call</a>}
        </div>
      </div>
      <div className="kpis">
        <div className="box kpi"><div className="small muted">Cars for sale</div><div className="v">{s.carsForSale}</div></div>
        <div className="box kpi"><div className="small muted">Sold on Korrect Cars</div><div className="v">{s.carsSold}</div></div>
        <div className="box kpi"><div className="small muted">{s.type === 'dealer' ? 'CAC checked' : 'ID checked'}</div><div className="v" style={{ fontSize: 22 }}>{s.verifiedAt ? date(s.verifiedAt) : '—'}</div></div>
      </div>
      <div className="box">
        <p style={{ marginTop: 0 }}>{SELLER_TYPES[s.type][2]} {s.type === 'dealer' && s.address ? <>Address: {s.address}.</> : null}</p>
        {s.about && String(s.about).split(/\n\n+/).map((p) => <p key={p}>{p}</p>)}
        <p className="small muted" style={{ marginBottom: 0 }}>Stay safe: see the car and its papers before you pay anything{s.type === 'dealer' ? `, then pay only into ${s.name}'s business account` : ', then pay only into an account in the seller\'s own name'}. <Link to="/how-we-check-sellers">How we check sellers</Link></p>
      </div>
      {lots.length > 1 && <section style={{ marginTop: 20 }} aria-labelledby="lots-h">
        <h2 id="lots-h">{lots.length} car lots</h2>
        <ul className="lots-list">{lots.map((l) => <li key={l.id}>
          <b>{l.name}</b><div className="small muted">{[l.address, l.lga, l.state].filter(Boolean).join(', ')}</div>
          <div className="small">{l.cars} car{l.cars === 1 ? '' : 's'} for sale</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {l.cars > 0 && <button type="button" className={'btn btn-line btn-sm' + (lot === l.id ? ' on' : '')} aria-pressed={lot === l.id} onClick={() => setLot(lot === l.id ? null : l.id)}>{lot === l.id ? 'Show all lots' : 'See these cars'}</button>}
            {l.whatsapp && <a className="btn btn-wa btn-sm" href={sellerWa({ ...contact, seller_whatsapp: l.whatsapp }, cfg, `Hello ${s.name} (${l.name}), I found you on Korrect Cars.`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            {l.phone && <a className="btn btn-dark btn-sm" href={'tel:' + String(l.phone).replace(/\s/g, '')}>Call</a>}
          </div></li>)}</ul>
      </section>}
      <h2>{avail.length ? `${avail.length} ${avail.length === 1 ? 'car' : 'cars'} for sale${lotNow ? ` at ${lotNow.name}` : ''}` : 'No cars for sale right now'}</h2>
      <div className="cards">{avail.map((c) => <CarCard key={c.id} car={c} />)}</div>
      {sold.length > 0 && <p style={{ marginTop: 16 }}><button className="btn btn-line btn-sm" onClick={() => setShowSold(!showSold)} aria-expanded={showSold}>{showSold ? 'Hide' : 'Show'} {sold.length} sold</button></p>}
      {showSold && <div className="cards">{sold.map((c) => <CarCard key={c.id} car={c} />)}</div>}
    </div>
  );
}
