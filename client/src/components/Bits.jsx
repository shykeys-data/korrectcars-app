// Small shared pieces: CarCard (car tile in every list), BnplCalc (Pay Small Small estimate), EnquiryForm,
// Loading (skeleton cards), ErrorBox and Modal.
import React, { useState } from 'react';
import { Link, naira, hasPrice, priceText, bnpl, bnplMax, bnplMinPrice, isNewCar, bnplFrom, bnplOk, useApp, api, firstPhoto, waLink, useLocalList, sellerWa, sellerName, rs, srcset, waTap } from '../lib/core.jsx';
import { useQV } from './QuickView.jsx';

// Every card shows the state the car is in (the seller's state; Korrect Cars' own stock is in Lagos)
export const carState = (car) => car.state || (car.location ? String(car.location).split(',').pop().trim() : '') || 'Lagos';

export function CarCard({ car }) {
  const { cfg } = useApp();
  const saved = useLocalList('kc-saved');
  const cmp = useLocalList('kc-compare', 3);
  const sold = car.status === 'sold';
  const plan = bnplFrom(Number(car.price), cfg);
  const url = '/cars/' + car.slug;
  const isSaved = saved.has(car.id); const isCmp = cmp.has(car.id);
  const qv = useQV();
  const cardRef = React.useRef(null);
  return (
    <article className="card" ref={cardRef}>
      <Link to={url} className="card-link">
        <div className="ph" onMouseEnter={qv ? () => qv.hoverIn(car, cardRef.current) : undefined} onMouseLeave={qv ? qv.hoverOut : undefined}>
          <img src={rs(firstPhoto(car), 800)} srcSet={srcset(firstPhoto(car))} sizes="(max-width: 640px) 80vw, 340px" alt={car.title} loading="lazy" decoding="async" width="400" height="300" />
          {car.boosted && !sold ? <span className="badge badge-feat">Featured</span> : hasPrice(car) && car.old_price && !sold ? <span className="badge">Price drop</span> : null}
          {sold && <div className="sold-ov">SOLD</div>}
        </div>
        <div className="bd">
          <div className="ttl">{car.title}</div>
          <div className="seller-line"><SellerBadge type={car.seller_type} /></div>
          <div className="meta">{[car.body, /^to be confirmed$/i.test(String(car.mileage || '').trim()) ? 'Mileage TBC' : car.mileage, car.transmission && car.transmission.replace(/-Speed/i, '-spd')].filter(Boolean).slice(0, 2).concat(carState(car)).map((m) => <span key={m}>{m}</span>)}</div>
          <div className="price">{priceText(car)}{hasPrice(car) && car.old_price && !sold ? <span className="old">{naira(car.old_price)}</span> : null}</div>
          {!sold && hasPrice(car) && bnplOk(car.price, cfg) && <div className="monthly">Pay small small from about <b>{naira(plan.monthly)}/mo</b></div>}
        </div>
      </Link>
      {qv && <button type="button" className="qv-btn" aria-label={`Quick view ${car.title}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); qv.open(car, cardRef.current, window.matchMedia('(hover: hover) and (pointer: fine)').matches ? 'pop' : 'sheet'); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z" /><circle cx="12" cy="12" r="3" /></svg>
        <span>Quick view</span>
      </button>}
      <div className="card-actions">
        {!sold && <a className="btn btn-wa btn-sm" onClick={() => waTap(car, 'card')} href={sellerWa(car, cfg, `Hello ${sellerName(car)}, I saw this on Korrect Cars. I am interested in the ${car.title}${hasPrice(car) ? ` (${priceText(car)})` : ''}. ${window.location.origin}${url}`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        <button type="button" className={'btn btn-sm ' + (isSaved ? 'btn-saved' : 'btn-line')} aria-pressed={isSaved} onClick={() => saved.toggle(car.id)}>{isSaved ? 'Saved ✓' : 'Save'}</button>
        <button type="button" className={'btn btn-sm ' + (isCmp ? 'btn-dark' : 'btn-line')} aria-pressed={isCmp} disabled={!isCmp && cmp.full} title={!isCmp && cmp.full ? 'You can compare up to 3 cars' : undefined} onClick={() => cmp.toggle(car.id)}>{isCmp ? 'Compare ✓' : 'Compare'}</button>
      </div>
    </article>
  );
}

// Who sells the car (Nov 2026): Verified Dealer (CAC checked by us), Verified Seller (ID checked by us),
// Private Seller (not verified by Korrect Cars). Cars with no seller type are Korrect Cars' own stock (a dealer).
export const SELLER_TYPES = {
  dealer: ['✓ Verified Dealer', 'sb-dealer', 'A car business. Korrect Cars checked its CAC registration.'],
  verified: ['✓ Verified Seller', 'sb-verified', 'A person selling their own car. Korrect Cars checked their ID.'],
  private: ['Private Seller · not verified', 'sb-private', 'A person selling their own car. Korrect Cars has not checked who they are.']
};
export function SellerBadge({ type, long = false }) {
  const t = SELLER_TYPES[type || 'dealer'] || SELLER_TYPES.dealer;
  return <span className={'sbadge ' + t[1]} title={t[2]}>{t[0]}{long ? <span className="sr">: {t[2]}</span> : null}</span>;
}

// The longest plan follows the car's condition (brand new: 4 years, used: 2 years). With a typed-in price
// there is no car, so the buyer says whether it is used or brand new. A typed-in price must be at least
// the calculator minimum (staff setting, ₦7,000,000 by default); below it there is no estimate to apply with.
export function BnplCalc({ price, onPrice, carTitle, carSlug, condition, compact = false }) {
  const { cfg } = useApp();
  const b = (cfg && cfg.bnpl) || { minDeposit: 40, markup: 20, minMonths: 6, maxMonths: 48, usedMaxMonths: 24 };
  const [pct, setPct] = useState(b.minDeposit);
  const [months, setMonths] = useState(12);
  const [brandNew, setBrandNew] = useState(false);
  const cond = onPrice ? (brandNew ? 'Brand New' : 'Used') : condition;
  const max = bnplMax(cfg, cond);
  const p = bnpl(price || 0, pct, months, cfg, cond);
  const minPrice = bnplMinPrice(cfg);
  const tooLow = Boolean(onPrice) && Number(price || 0) < minPrice;
  const yrs = (m) => (m % 12 === 0 ? `${m / 12} year${m > 12 ? 's' : ''}` : m > 12 ? `${Math.floor(m / 12)} yr ${m % 12} mo` : `${m} months`);

  return (
    <div className="bnpl" style={compact ? { gridTemplateColumns: '1fr' } : undefined}>
      <div>
        {onPrice && (
          <div className="field">
            <label className="f" htmlFor="bnpl-price">Car price</label>
            <input id="bnpl-price" className="input" inputMode="numeric" value={price ? Number(price).toLocaleString('en-NG') : ''} placeholder="e.g. 10,000,000"
              aria-describedby="bnpl-price-hint" aria-invalid={tooLow || undefined}
              onChange={(e) => onPrice(Number(e.target.value.replace(/[^0-9]/g, '')) || 0)} />
            {minPrice > 0 && <div id="bnpl-price-hint" className={tooLow ? 'hint err-text' : 'hint'}>{tooLow ? `Pay Small Small starts from ${naira(minPrice)}. Enter ${naira(minPrice)} or more.` : `From ${naira(minPrice)}.`}</div>}
          </div>
        )}
        <div className="range-row">
          <div className="top"><label className="f" htmlFor="bnpl-dep" style={{ margin: 0 }}>Deposit ({pct}%)</label><span className="val">{naira(p.deposit)}</span></div>
          <input id="bnpl-dep" type="range" min={b.minDeposit} max={90} step={1} value={pct} onChange={(e) => setPct(Number(e.target.value))} aria-valuetext={`${pct} percent, ${naira(p.deposit)}`} />
          <div className="ends"><span>{b.minDeposit}% minimum</span><span>90%</span></div>
        </div>
        {onPrice && (
          <div className="field"><div className="f">The car is</div>
            <div className="pills" role="group" aria-label="Car condition">
              <button type="button" className={'pill' + (!brandNew ? ' on' : '')} aria-pressed={!brandNew} onClick={() => setBrandNew(false)}>Used (tokunbo or Nigerian used)</button>
              <button type="button" className={'pill' + (brandNew ? ' on' : '')} aria-pressed={brandNew} onClick={() => setBrandNew(true)}>Brand new</button>
            </div>
          </div>
        )}
        <div className="range-row">
          <div className="top"><label className="f" htmlFor="bnpl-m" style={{ margin: 0 }}>Pay over</label><span className="val">{p.months} months</span></div>
          <input id="bnpl-m" type="range" min={b.minMonths} max={max} step={1} value={Math.min(months, max)} onChange={(e) => setMonths(Number(e.target.value))} aria-valuetext={`${p.months} months`} />
          <div className="ends"><span>{b.minMonths} months</span><span>{yrs(max)}</span></div>
        </div>
        <p className="small muted">{isNewCar(cond) ? `Brand-new cars: up to ${yrs(max)}.` : `Used cars (tokunbo and Nigerian used): up to ${yrs(max)}. Brand-new cars: up to ${yrs(b.maxMonths)}.`} Estimate only: a deposit of at least {b.minDeposit}%, then a {b.markup}% charge on the balance. Our credit partner checks if you qualify and sets the final deposit, charge and months.</p>
      </div>
      <div className="summary" aria-live="polite">
        {tooLow ? <>
          <div className="small" style={{ color: '#a1a1aa' }}>Estimated monthly payment</div>
          <p style={{ margin: '8px 0 0' }}>Pay Small Small starts from <b>{naira(minPrice)}</b>. Enter a car price of {naira(minPrice)} or more to see your estimate.</p>
        </> : <>
        <div className="small" style={{ color: '#a1a1aa' }}>Estimated monthly payment</div>
        <div className="big">{naira(p.monthly)}</div>
        <div className="small" style={{ color: '#a1a1aa', marginBottom: 6 }}>for {yrs(p.months)}</div>
        <div className="ln"><span>Deposit today</span><span>{naira(p.deposit)}</span></div>
        <div className="ln"><span>Balance</span><span>{naira(p.balance)}</span></div>
        <div className="ln"><span>Estimated {b.markup}% charge</span><span>{naira(p.charge)}</span></div>
        <div className="ln"><span>Total to repay</span><span>{naira(p.repay)}</span></div>
        <div className="ln"><span>Total you pay</span><span>{naira(p.total)}</span></div>
        <div className="ln" style={{ borderBottom: 0 }}><span>More than the cash price</span><span>{naira(p.extra)}</span></div>
        <Link className="btn btn-red" to={'/pay-small-small?' + new URLSearchParams(Object.entries({ car: carSlug || '', price: carSlug ? '' : String(price || ''), deposit: String(pct), months: String(p.months), new: !carSlug && brandNew ? '1' : '' }).filter(([, v]) => v))} style={{ marginTop: 8 }}>Apply through our credit partners</Link>
        </>}
      </div>
    </div>
  );
}

export function EnquiryForm({ type, car, title, cta, extra, onDone }) {
  const { user } = useApp();
  const [f, setF] = useState({ name: (user && user.name) || '', phone: (user && user.phone) || '', email: (user && user.email) || '', message: '', offerAmount: '', preferredDate: '', consent: false, website: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const body = { type, name: f.name, phone: f.phone, email: f.email, message: f.message, consent: f.consent, website: f.website };
      if (car) body.car = String(car.id);
      if (type === 'offer') body.offerAmount = Number(String(f.offerAmount).replace(/[^0-9]/g, '')) || undefined;
      if (type === 'viewing') body.preferredDate = f.preferredDate;
      await api('/enquiries', { method: 'POST', body });
      setDone(true); if (onDone) onDone();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  // Viewings, offers and questions on another seller's car go to that seller (Korrect Cars keeps a copy)
  const toSeller = car && car.dealer_id && Number(car.dealer_id) !== 1 && type !== 'bnpl' && car.seller;
  if (done && toSeller) return <div className="okmsg">Thank you. Your request went to <b>{car.seller}</b>, who will contact you{type === 'viewing' ? ' to agree the time and place' : ''}. See the car and its papers before you pay anything.{user ? <> You can follow it in <Link to="/account?tab=requests">My account</Link>.</> : null}</div>;
  if (done) return <div className="okmsg">Thank you. We have your request and will contact you shortly{type === 'viewing' ? ' to confirm the time and send the address of the car lot on WhatsApp' : ''}.{user ? <> You can follow it in <Link to="/account?tab=requests">My account</Link>.</> : null}</div>;
  const id = (k) => `${type}-${k}`;
  return (
    <form onSubmit={submit} noValidate={false}>
      {title && <h3>{title}</h3>}
      {err && <div className="err" role="alert">{err}</div>}
      <div className="field"><label className="f" htmlFor={id('name')}>Full name</label><input id={id('name')} className="input" value={f.name} onChange={set('name')} required minLength={2} maxLength={80} autoComplete="name" /></div>
      <div className="grid2">
        <div className="field"><label className="f" htmlFor={id('phone')}>Phone</label><input id={id('phone')} className="input" type="tel" value={f.phone} onChange={set('phone')} required autoComplete="tel" placeholder="0803 000 0000" /></div>
        <div className="field"><label className="f" htmlFor={id('email')}>Email (optional)</label><input id={id('email')} className="input" type="email" value={f.email} onChange={set('email')} autoComplete="email" /></div>
      </div>
      {type === 'offer' && <div className="field"><label className="f" htmlFor={id('amt')}>Your offer (₦)</label><input id={id('amt')} className="input" inputMode="numeric" value={f.offerAmount} onChange={set('offerAmount')} required placeholder={car ? Number(car.price).toLocaleString('en-NG') : ''} /></div>}
      {type === 'viewing' && <div className="field"><label className="f" htmlFor={id('date')}>Preferred day</label><input id={id('date')} className="input" type="date" value={f.preferredDate} onChange={set('preferredDate')} required min={new Date().toISOString().slice(0, 10)} /></div>}
      {extra}
      <div className="field"><label className="f" htmlFor={id('msg')}>Message (optional)</label><textarea id={id('msg')} className="input" rows={3} value={f.message} onChange={set('message')} maxLength={1500} /></div>
      <div style={{ position: 'absolute', left: -9999 }} aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label></div>
      <label className="check field"><input type="checkbox" checked={f.consent} onChange={set('consent')} required /> {toSeller ? <>I agree that my name, phone and message go to <b>{car.seller}</b> (the seller) and to Korrect Cars, who may contact me about this request, as described in the privacy policy.</> : 'I agree that Korrect Cars may contact me about this request and store my details as described in the privacy policy.'}</label>
      <button className="btn btn-red btn-block" disabled={busy}>{busy ? 'Sending…' : cta || 'Send'}</button>
    </form>
  );
}

export function Loading() {
  return (
    <div className="wrap loading" role="status" aria-label="Loading">
      <div className="sk sk-title" />
      <div className="sk-cards">{[0, 1, 2].map((k) => <div key={k} className="sk sk-card" />)}</div>
    </div>
  );
}
export function ErrorBox({ error }) { return <div className="wrap sec-sm"><div className="err">{(error && error.message) || 'Something went wrong.'}</div></div>; }

export function Modal({ children, onClose, label }) {
  return (
    <div className="modal-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={label}>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="x" aria-label="Close" onClick={onClose} style={{ color: '#18181b' }}>×</button></div>
        {children}
      </div>
    </div>
  );
}
