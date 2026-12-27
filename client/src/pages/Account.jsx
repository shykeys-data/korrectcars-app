// Customer account: sign in / register, email check, password reset, saved cars, saved searches,
// their requests and swap chats.
import React, { useState, useEffect, useRef } from 'react';
import { Link, useRouter, useApi, useApp, useTitle, naira, priceText, date, api, firstPhoto, waLink, rs, srcset, useLocalList, ContactUs } from '../lib/core.jsx';
import { Loading, CarCard } from '../components/Bits.jsx';
import { Kpi, fmt } from '../components/Dash.jsx';

export function AuthPage({ mode, adminGate = false }) {
  useTitle(mode === 'login' ? 'Sign in | Korrect Cars' : 'Create account | Korrect Cars');
  const { user, setUser } = useApp();
  const { go, query } = useRouter();
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(''); const [unverified, setUnverified] = useState(false);
  const [step, setStep] = useState(null); const [code, setCode] = useState(''); // sellers: emailed code when a sign-in looks unusual
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const next = adminGate ? window.location.pathname : (query.get('next') || '/account');
  if (user && !adminGate) return (
    <div className="wrap sec-sm" style={{ maxWidth: 480 }}>
      <h1 style={{ fontSize: 44 }}>You are signed in</h1>
      <p>Signed in as <b>{user.email}</b>.</p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><Link to="/account" className="btn btn-red">My account</Link>
        <button className="btn btn-line" onClick={async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); }}>Sign out</button></div>
    </div>
  );
  if (pending) return <CheckEmail email={pending} />;
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setUnverified(false); setBusy(true);
    try {
      const d = await api('/auth/' + (mode === 'login' ? 'login' : 'register'), { method: 'POST', body: mode === 'login' ? { email: f.email, password: f.password } : f });
      if (d.pending) { setPending(d.email); return; }
      if (d.code === 'STEP_UP') { setStep(d); return; }
      setUser(d.user); go(next.startsWith('/') && !next.startsWith('//') ? next : '/account');
    } catch (e2) { setErr(e2.message); setUnverified(!!(e2.data && e2.data.unverified)); } finally { setBusy(false); }
  };
  const sendCode = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const d = await api('/auth/login/code', { method: 'POST', body: { ticket: step.ticket, code } }); setUser(d.user); go(next.startsWith('/') && !next.startsWith('//') ? next : '/account'); } catch (e2) { setErr(e2.message); if (e2.data && e2.data.restart) { setStep(null); setCode(''); } } finally { setBusy(false); }
  };
  if (step) return (
    <div className="wrap sec-sm" style={{ maxWidth: 480 }}>
      <h1 style={{ fontSize: 44 }}>Check your email</h1>
      <form className="box" onSubmit={sendCode}>
        <p>For your safety we sent a 6-digit code to <b>{step.email}</b> because of: {step.reason}. Type it to finish signing in. We will remember this browser for 90 days.</p>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="field"><label className="f" htmlFor="a-code">Code</label><input id="a-code" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></div>
        <button className="btn btn-red btn-block" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Sign in'}</button>
        <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>No email? Check spam, or <button type="button" className="linkbtn" onClick={() => { setStep(null); setCode(''); }}>sign in again</button> for a new code.</p>
      </form>
    </div>
  );
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 480 }}>
      <h1 style={{ fontSize: 48 }}>{adminGate ? 'Staff sign in' : mode === 'login' ? 'Sign in' : 'Create your account'}</h1>
      <form className="box" onSubmit={submit}>
        {err && <div className="err" role="alert">{err}{unverified && <div style={{ marginTop: 8 }}><ResendButton email={f.email} /></div>}</div>}
        {mode === 'register' && <>
          <div className="field"><label className="f" htmlFor="a-name">Full name</label><input id="a-name" className="input" required minLength={2} maxLength={80} autoComplete="name" value={f.name} onChange={set('name')} /></div>
          <div className="field"><label className="f" htmlFor="a-phone">Phone</label><input id="a-phone" className="input" type="tel" required autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="0803 000 0000" /></div>
        </>}
        <div className="field"><label className="f" htmlFor="a-email">Email</label><input id="a-email" className="input" type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></div>
        <div className="field"><label className="f" htmlFor="a-pw">Password</label><input id="a-pw" className="input" type="password" required minLength={mode === 'login' ? 1 : 8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={f.password} onChange={set('password')} />
          {mode === 'register' && <div className="hint">At least 8 characters, with a letter and a number. We will email you a link to confirm your address.</div>}
          {mode === 'login' && <div className="hint"><Link to="/forgot-password">Forgot your password?</Link></div>}</div>
        <button className="btn btn-red btn-block" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        {!adminGate && <p className="small muted" style={{ marginTop: 14, marginBottom: 0 }}>{mode === 'login'
          ? <>New here? <Link to={'/register' + (query.get('next') ? '?next=' + encodeURIComponent(query.get('next')) : '')}>Create an account</Link></>
          : <>Already have an account? <Link to={'/login' + (query.get('next') ? '?next=' + encodeURIComponent(query.get('next')) : '')}>Sign in</Link></>}</p>}
      </form>
      <p className="small muted" style={{ marginTop: 14 }}>After 5 wrong passwords an account is locked for 15 minutes.</p>
    </div>
  );
}

function ResendButton({ email }) {
  const [state, setState] = useState('');
  const resend = async () => { setState('sending'); try { await api('/auth/resend', { method: 'POST', body: { email } }); setState('sent'); } catch (e) { setState(e.message); } };
  if (state === 'sent') return <span>A new link is on its way to {email}.</span>;
  return <button type="button" className="btn btn-line btn-sm" onClick={resend} disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send the link again'}</button>;
}

function CheckEmail({ email }) {
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 560 }}>
      <h1 style={{ fontSize: 46 }}>Check your email</h1>
      <div className="box">
        <p>We sent a confirmation link to <b>{email}</b>. Click it to activate your account. The link works for 24 hours.</p>
        <p className="small muted">Can't find it? Check your spam or promotions folder.</p>
        <ResendButton email={email} />
      </div>
    </div>
  );
}

export function VerifyEmail() {
  useTitle('Confirm your email | Korrect Cars');
  const { setUser } = useApp();
  const { query, go } = useRouter();
  const [state, setState] = useState({ busy: true, err: '' });
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    api('/auth/verify', { method: 'POST', body: { token: query.get('token') || '' } })
      .then((d) => { setUser(d.user); setState({ busy: false, err: '' }); setTimeout(() => go('/account', { replace: true }), 1800); })
      .catch((e) => setState({ busy: false, err: e.message }));
  }, []); // eslint-disable-line
  return (
    <div className="wrap sec" style={{ maxWidth: 560 }}>
      {state.busy ? <><h1 style={{ fontSize: 44 }}>Confirming…</h1><p className="muted">One moment.</p></>
        : state.err ? <><h1 style={{ fontSize: 44 }}>Link not valid</h1><div className="err">{state.err}</div><Link to="/login" className="btn btn-red">Sign in</Link></>
          : <><h1 style={{ fontSize: 44 }}>Email confirmed</h1><div className="okmsg">Your account is active. Taking you to your account…</div></>}
    </div>
  );
}

export function ForgotPassword() {
  useTitle('Forgot password | Korrect Cars');
  const [email, setEmail] = useState(''); const [done, setDone] = useState(false); const [err, setErr] = useState('');
  const submit = async (e) => { e.preventDefault(); setErr(''); try { await api('/auth/forgot', { method: 'POST', body: { email } }); setDone(true); } catch (e2) { setErr(e2.message); } };
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 480 }}>
      <h1 style={{ fontSize: 46 }}>Reset your password</h1>
      {done ? <div className="okmsg">If an account uses {email}, a reset link is on its way. It works for 1 hour.</div>
        : <form className="box" onSubmit={submit}>
          {err && <div className="err">{err}</div>}
          <div className="field"><label className="f" htmlFor="fp-email">Your email</label><input id="fp-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
          <button className="btn btn-red btn-block">Email me a reset link</button>
        </form>}
    </div>
  );
}

export function ResetPassword() {
  useTitle('Choose a new password | Korrect Cars');
  const { setUser } = useApp();
  const { query, go } = useRouter();
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (pw !== pw2) return setErr('The two passwords do not match.');
    setBusy(true);
    try { const d = await api('/auth/reset', { method: 'POST', body: { token: query.get('token') || '', password: pw } }); setUser(d.user); go('/account'); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 480 }}>
      <h1 style={{ fontSize: 46 }}>Choose a new password</h1>
      <form className="box" onSubmit={submit}>
        {err && <div className="err">{err}</div>}
        <div className="field"><label className="f" htmlFor="rp-1">New password</label><input id="rp-1" className="input" type="password" required minLength={8} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /><div className="hint">At least 8 characters, with a letter and a number.</div></div>
        <div className="field"><label className="f" htmlFor="rp-2">Type it again</label><input id="rp-2" className="input" type="password" required minLength={8} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
        <button className="btn btn-red btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
      </form>
    </div>
  );
}

const ST = { pending: ['Pending review', 'tag-info'], live: ['Live', 'tag-ok'], rejected: ['Not approved', 'tag-bad'], swapped: ['Swapped', 'tag-grey'], withdrawn: ['Withdrawn', 'tag-grey'],
  accepted: ['Accepted', 'tag-ok'], declined: ['Declined', 'tag-bad'], inspection: ['Inspection booked', 'tag-warn'], completed: ['Completed', 'tag-ok'], cancelled: ['Cancelled', 'tag-grey'] };
const Tag = ({ s }) => <span className={'tag ' + (ST[s] ? ST[s][1] : 'tag-warn')}>{ST[s] ? ST[s][0] : s === 'pending' ? 'Waiting' : s}</span>;

// What the customer sees for each stage of a request (staff notes stay internal)
const REQ_ST = { new: ['Received', 'tag-info'], contacted: ['We contacted you', 'tag-warn'], viewing: ['Viewing booked', 'tag-warn'], sent_to_bank: ['With our credit partner', 'tag-warn'],
  won: ['Completed', 'tag-ok'], lost: ['Closed', 'tag-grey'], closed: ['Closed', 'tag-grey'] };
const REQ_TYPE = { viewing: 'Viewing request', offer: 'Price offer', bnpl: 'Pay Small Small application', contact: 'Message to us' };
const PSS_STEPS = ['Application received', 'Sent to our credit partner', 'Partner decision', 'Approved: we sell you the car'];
const pssStep = (st) => ({ new: 0, contacted: 1, viewing: 1, sent_to_bank: 2, won: 4 }[st] ?? 0);

// The account overview (Dec 2026, server/lib/dashboards.js buyer()): saved cars and how their prices moved since saving,
// requests in progress, the latest Pay Small Small application, saved searches with new cars, and cars like the saved ones.
function Overview({ user, pick }) {
  const d = useApi('/me/overview', [user.id]);
  const x = d.data;
  if (!x) return <Loading />;
  const first = String(user.name || '').split(' ')[0];
  const newCars = x.searches.reduce((n, s) => n + s.newThisWeek, 0);
  return (
    <>
      <div><h2 style={{ margin: 0 }}>Hello{first ? `, ${first}` : ''}</h2><div className="small muted">Here is where your car search stands.</div></div>
      <div className="kpis kpis-sm">
        <Kpi label="Saved cars" value={fmt(x.saved.count)} sub={x.saved.sold ? `${x.saved.sold} now sold` : `${x.saved.live} still for sale`} onClick={() => pick('saved')} />
        <Kpi label="Price drops on saved cars" value={fmt(x.saved.drops)} sub={x.saved.drops ? `${naira(x.saved.dropTotal)} off in total` : 'since you saved them'} onClick={() => pick('saved')} />
        <Kpi label="Requests in progress" value={fmt(x.requests.open)} sub={`${x.requests.total} sent in all`} onClick={() => pick('requests')} />
        <Kpi label="New cars for your searches" value={fmt(newCars)} sub="added in the last 7 days" onClick={() => pick('searches')} />
      </div>
      {x.pss && !['lost', 'closed'].includes(x.pss.status) && <div className="box">
        <div className="dash-head"><h3>Your Pay Small Small application</h3><span className="small muted">#{x.pss.id} · {date(x.pss.created_at)}</span></div>
        <ol className="track" style={{ marginTop: 12 }}>{PSS_STEPS.map((t, i) => <li key={t} className={i < pssStep(x.pss.status) ? 'done' : i === pssStep(x.pss.status) ? 'on' : ''}>{t}</li>)}</ol>
        <button className="btn btn-line btn-sm" style={{ marginTop: 10 }} onClick={() => pick('requests')}>See all my requests</button>
      </div>}
      <div className="box">
        <div className="dash-head"><h3>Your saved cars</h3>{x.saved.count > 0 && <button className="btn btn-line btn-sm" onClick={() => pick('saved')}>See all</button>}</div>
        {!x.saved.cars.length ? <p className="muted">No saved cars yet. Tap Save on any car to follow its price. <Link to="/cars">Browse cars</Link></p>
          : <div className="scroll-x"><table className="tbl" style={{ marginTop: 8 }}><thead><tr><th>Car</th><th className="num">Price now</th><th className="num">Since you saved it</th><th>Status</th></tr></thead><tbody>
            {x.saved.cars.map((c) => <tr key={c.id}>
              <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>{c.photo && <img className="thumb" src={rs(c.photo, 400)} alt="" />}<div><Link to={'/cars/' + c.slug}>{c.title}</Link><div className="small muted">saved {date(c.savedAt)}</div></div></div></td>
              <td className="num">{naira(c.price)}</td>
              <td className="num">{!c.savedPrice ? <span className="muted">–</span> : c.change < 0 ? <span className="down-price">▼ {naira(-c.change)}</span> : c.change > 0 ? <span className="up-price">▲ {naira(c.change)}</span> : <span className="muted">no change</span>}</td>
              <td>{c.status === 'sold' ? <span className="tag tag-grey">Sold</span> : c.status === 'reserved' ? <span className="tag tag-warn">Reserved</span> : <span className="tag tag-ok">For sale</span>}</td>
            </tr>)}</tbody></table></div>}
      </div>
      {x.searches.length > 0 && <div className="box">
        <div className="dash-head"><h3>Your saved searches</h3><button className="btn btn-line btn-sm" onClick={() => pick('searches')}>Manage</button></div>
        {x.searches.map((s) => <div className="row" key={s.id}><div style={{ minWidth: 0 }}><Link to={s.url}><b>{s.name}</b></Link><div className="small muted">{s.matches} in stock{s.newThisWeek ? ` · ${s.newThisWeek} new this week` : ''}{s.alerts ? ' · email alerts on' : ''}</div></div>{s.newThisWeek > 0 && <span className="tag tag-info">New</span>}</div>)}
      </div>}
      {x.similar.length > 0 && <div><h3>Cars like the ones you saved</h3><div className="cards">{x.similar.map((c) => <CarCard key={c.id} car={c} />)}</div></div>}
      <div className="box">
        <h3 style={{ marginTop: 0 }}>Before you buy</h3>
        <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
          <li><Link to="/vin-check">Run a free VIN check</Link> on any car you like, to see its accident and mileage history.</li>
          <li>Check what the car should cost in our <Link to="/car-prices">price guides</Link>.</li>
          <li>Spread the cost with <Link to="/pay-small-small">Pay Small Small</Link>.</li>
        </ul>
      </div>
    </>
  );
}

function SavedCars({ user }) {
  const saved = useLocalList('kc-saved');
  const d = useApi('/me/saved', [user.id, saved.list.length]);
  const cars = ((d.data && d.data.cars) || []).filter((c) => saved.has(Number(c.id)));
  if (d.loading && !d.data) return <Loading />;
  if (!cars.length) return <div className="empty box"><h3>No saved cars yet</h3><p className="muted">Tap Save on any car and it shows up here on every device you sign in on.</p><Link to="/cars" className="btn btn-red">Browse cars</Link></div>;
  return <div><h2 style={{ marginTop: 0 }}>Saved cars <span className="muted" style={{ fontSize: 18 }}>({cars.length})</span></h2>
    <CarAlertsSwitch user={user} on={d.data ? d.data.alerts !== false : true} />
    <div className="cards">{cars.map((c) => <CarCard key={c.id} car={c} />)}</div></div>;
}

// Emails when a saved car drops in price, is sold (with similar cars) or gets new photos
function CarAlertsSwitch({ user, on }) {
  const [val, setVal] = useState(null); const [err, setErr] = useState('');
  const cur = val === null ? on : val;
  const flip = async (next) => { setErr(''); setVal(next); try { await api('/me/car-alerts', { method: 'POST', body: { on: next } }); } catch (e) { setVal(!next); setErr(e.message); } };
  return (
    <div className="box" style={{ padding: '12px 16px', marginBottom: 16 }}>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
        <input type="checkbox" checked={cur} onChange={(e) => flip(e.target.checked)} style={{ marginTop: 4 }} />
        <span><b>Email me about my saved cars</b><span className="small muted" style={{ display: 'block' }}>We email <b>{user.email}</b> when a saved car drops in price, gets new photos or is sold. When one sells, we suggest similar cars.</span></span>
      </label>
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  );
}

function SavedSearches({ user }) {
  const d = useApi('/me/searches', [user.id]);
  const [list, setList] = useState(null); const [err, setErr] = useState('');
  const rows = list || (d.data && d.data.searches) || [];
  const run = async (path, method, body, optimistic) => {
    setErr(''); const before = rows; if (optimistic) setList(optimistic);
    try { const r = await api(path, { method, body }); setList(r.searches); } catch (e) { setList(before); setErr(e.message); }
  };
  if (d.loading && !d.data) return <Loading />;
  return (
    <div className="box">
      <h2 style={{ marginTop: 0 }}>Saved searches</h2>
      <p className="muted small" style={{ marginTop: -6 }}>We email you at <b>{user.email}</b> when a new car matches a search with alerts on.</p>
      {err && <div className="err">{err}</div>}
      {!rows.length ? <p className="muted">No saved searches yet. On the <Link to="/cars">cars page</Link>, pick a make, model, year or budget and tap <b>Save search &amp; email me</b>.</p>
        : rows.map((s) => (
          <div className="row" key={s.id} style={{ flexWrap: 'wrap', gap: 10 }}>
            <div style={{ minWidth: 0 }}><Link to={s.url}><b>{s.name}</b></Link><div className="small muted">{s.matches ? `${s.matches} car${s.matches === 1 ? '' : 's'} in stock now` : 'None in stock right now'} · saved {date(s.created_at)}</div></div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" checked={s.alerts} onChange={(e) => run('/me/searches/' + s.id, 'POST', { alerts: e.target.checked }, rows.map((x) => (x.id === s.id ? { ...x, alerts: e.target.checked } : x)))} /> Email alerts</label>
              <Link to={s.url} className="btn btn-line btn-sm">View</Link>
              <button className="btn btn-line btn-sm" onClick={() => run('/me/searches/' + s.id, 'DELETE', undefined, rows.filter((x) => x.id !== s.id))} aria-label={'Delete search ' + s.name}>Delete</button>
            </div>
          </div>))}
    </div>
  );
}

function MyRequests({ user, cfg }) {
  const d = useApi('/me/enquiries', [user.id]);
  const rows = (d.data && d.data.enquiries) || [];
  if (d.loading && !d.data) return <Loading />;
  if (!rows.length) return <div className="empty box"><h3>No requests yet</h3><p className="muted">Viewings you book, offers you make and Pay Small Small applications show up here with their progress.</p><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}><Link to="/cars" className="btn btn-red">Browse cars</Link><Link to="/pay-small-small" className="btn btn-line">Pay Small Small</Link></div></div>;
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <h2 style={{ margin: 0 }}>My requests</h2>
      {rows.map((e) => {
        const st = REQ_ST[e.status] || REQ_ST.new;
        const label = e.type === 'bnpl' && e.status === 'won' ? 'Approved' : st[0];
        return (
          <div className="box" key={e.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                {e.car && e.car.photo && <img className="thumb" src={rs(e.car.photo, 400)} alt="" />}
                <div style={{ minWidth: 0 }}><div className="small muted">{REQ_TYPE[e.type] || 'Request'} · #{e.id} · {date(e.created_at)}</div>
                  <b>{e.car ? <Link to={'/cars/' + e.car.slug}>{e.car.title}</Link> : e.type === 'bnpl' ? 'Car to be chosen' : 'General'}</b>
                  {e.car && <div className="small">{priceText(e.car)}{e.car.status === 'sold' ? ' · sold' : ''}</div>}</div>
              </div>
              <span className={'tag ' + st[1]}>{label}</span>
            </div>
            {e.type === 'offer' && e.offer_amount ? <p className="small" style={{ margin: '10px 0 0' }}>Your offer: <b>{naira(e.offer_amount)}</b></p> : null}
            {e.type === 'viewing' && e.preferred_date ? <p className="small" style={{ margin: '10px 0 0' }}>Preferred day: <b>{e.preferred_date}</b>. We send the car lot address on WhatsApp.</p> : null}
            {e.type === 'bnpl' && <>
              {e.plan && <p className="small" style={{ margin: '10px 0 0' }}>Estimate: deposit <b>{naira(e.plan.deposit)}</b>, about <b>{naira(e.plan.monthly)}</b>/month for {e.plan.months} months. The bank sets the final figures.</p>}
              {['lost', 'closed'].includes(e.status) ? <p className="small muted" style={{ margin: '10px 0 0' }}>This application is closed. Message us if you want to try again or pick another car.</p>
                : <ol className="track" style={{ marginTop: 12 }}>{PSS_STEPS.map((t, i) => <li key={t} className={i < pssStep(e.status) ? 'done' : i === pssStep(e.status) ? 'on' : ''}>{t}</li>)}</ol>}
            </>}
            {!['won', 'lost', 'closed'].includes(e.status) && <ContactUs className="btn btn-line btn-sm" style={{ marginTop: 12 }}>Ask about it (request #{e.id})</ContactUs>}
          </div>
        );
      })}
    </div>
  );
}

export function Account() {
  useTitle('My account | Korrect Cars');
  const { user, setUser, cfg } = useApp();
  const { go, query } = useRouter();
  const [view, setView] = useState(query.get('tab') || 'overview');
  const [open, setOpen] = useState(null);
  const saved = useLocalList('kc-saved');
  const swap = !!(cfg && cfg.swap);
  const mine = useApi(user && swap ? '/swap/mine' : null, [user, swap]);
  useEffect(() => { if (user === null) go('/login?next=' + encodeURIComponent('/account' + (query.get('tab') ? '?tab=' + query.get('tab') : '')), { replace: true }); }, [user]); // eslint-disable-line
  useEffect(() => { const t = query.get('tab'); if (t && t !== view) setView(t); }, [query.get('tab')]); // eslint-disable-line
  if (!user) return <Loading />;
  const offers = (mine.data && mine.data.offers) || [];
  const listings = (mine.data && mine.data.listings) || [];
  const waiting = offers.filter((o) => !o.mine && o.status === 'pending').length;
  const logout = async (all) => { await api('/auth/' + (all ? 'logout-all' : 'logout'), { method: 'POST' }); setUser(null); go('/'); };
  const act = async (o, action) => { try { await api(`/swap/offers/${o.id}/respond`, { method: 'POST', body: { action } }); mine.reload(); } catch (e) { alertBox(e.message); } };
  const withdraw = async (l) => { await api(`/swap/listings/${l.id}/withdraw`, { method: 'POST' }); mine.reload(); };
  const tabs = [['overview', 'Overview', 0], ['saved', 'Saved cars', saved.list.length], ['searches', 'Saved searches', 0], ['requests', 'My requests', 0], ...(swap ? [['offers', 'Swap offers', waiting], ['cars', 'My swap cars', 0]] : []), ['security', 'Login & security', 0]];
  const pick = (k) => { setView(k); go('/account?tab=' + k, { replace: true, keepScroll: true }); };
  return (
    <div className="wrap sec-sm">
      <div className="dash">
        <aside className="box acct-side" style={{ padding: 14 }}>
          <div className="acct-who" style={{ padding: '6px 6px 14px', borderBottom: '1px solid var(--line)', marginBottom: 8 }}>
            <b>{user.name}</b><div className="small" style={{ color: user.verified ? 'var(--ok)' : 'var(--muted)', fontWeight: 600 }}>{swap ? (user.verified ? 'Verified owner' : 'Owner ID not checked yet') : user.email}</div>
          </div>
          <nav className="sidenav">{tabs.map(([k, l, n]) => <button key={k} className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => pick(k)}>{l}{n ? <span className="n">{n}</span> : null}</button>)}</nav>
          <div className="acct-actions">
            {swap ? <Link to="/swap/new" className="btn btn-red btn-sm btn-block" style={{ marginTop: 10, color: '#fff' }}>List a car to swap</Link>
              : <Link to="/cars" className="btn btn-red btn-sm btn-block" style={{ marginTop: 10, color: '#fff' }}>Browse cars</Link>}
            <button className="btn btn-line btn-sm btn-block" style={{ marginTop: 8 }} onClick={() => logout(false)}>Sign out</button>
          </div>
        </aside>
        <main style={{ minWidth: 0, display: 'grid', gap: 18 }}>
          {(view === 'saved' || (!swap && ['offers', 'cars'].includes(view))) && <SavedCars user={user} />}
          {view === 'overview' && <Overview user={user} pick={pick} />}
          {view === 'searches' && <SavedSearches user={user} />}
          {view === 'requests' && <MyRequests user={user} cfg={cfg} />}
          {swap && ['offers', 'cars'].includes(view) && mine.loading && !mine.data ? <Loading /> : null}
          {swap && view === 'offers' && (offers.length === 0
            ? <div className="empty"><h3>No swap offers yet</h3><p className="muted">When your car is live, browse cars and make offers, or wait for owners to make offers on yours.</p><Link to="/swap" className="btn btn-line">Browse swaps</Link></div>
            : offers.map((o) => (
              <div key={o.id} className="box">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div><div className="small muted">Offer #{o.id} · {o.mine ? 'you offered' : `${o.from.name} offered`}</div>
                    <h3 style={{ margin: '4px 0 0' }}>{o.offered.make} {o.offered.model} ⇄ {o.target.make} {o.target.model}</h3></div>
                  <Tag s={o.status} />
                </div>
                <div className="grid2" style={{ marginTop: 14 }}>
                  {[['Their car', o.mine ? o.target : o.offered], ['Your car', o.mine ? o.offered : o.target]].map(([lab, c]) => (
                    <div key={lab} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><img className="thumb" src={rs(firstPhoto(c), 400)} alt="" /><div><div className="small muted">{lab}</div><b>{c.year} {c.make} {c.model}</b><div className="small">{naira(c.value)}{c.location ? ' · ' + c.location : ''}</div></div></div>
                  ))}
                </div>
                {o.top_up > 0 && <p style={{ marginTop: 12 }}><b>Cash top-up:</b> {(o.top_up_payer === 'from') === o.mine ? 'you add' : 'they add'} {naira(o.top_up)}</p>}
                {o.inspection && <p><b>Inspection:</b> {o.inspection.place}, {o.inspection.time}</p>}
                {o.contact && <div className="okmsg" style={{ marginTop: 10 }}>Contact {o.contact.name}: <a href={'tel:' + o.contact.phone}>{o.contact.phone}</a> · <a href={waLink({ whatsapp: String(o.contact.phone).replace(/[^0-9]/g, '').replace(/^0/, '234') }, `Hello ${o.contact.name}, this is about our Korrect Swap offer #${o.id}.`)} target="_blank" rel="noopener noreferrer">WhatsApp</a><div className="small" style={{ fontWeight: 500 }}>Meet only at a Korrect Cars inspection point. Message us to book it.</div></div>}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
                  {!o.mine && o.status === 'pending' && <><button className="btn btn-ok btn-sm" onClick={() => act(o, 'accept')}>Accept offer</button><button className="btn btn-line btn-sm" onClick={() => act(o, 'decline')}>Decline</button></>}
                  {o.mine && ['pending', 'accepted'].includes(o.status) && <button className="btn btn-line btn-sm" onClick={() => act(o, 'withdraw')}>Withdraw offer</button>}
                  <button className="btn btn-dark btn-sm" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? 'Hide messages' : 'Messages'}</button>
                  {['accepted', 'inspection'].includes(o.status) && <ContactUs className="btn btn-wa btn-sm">Book inspection (offer #{o.id})</ContactUs>}
                </div>
                {open === o.id && <Chat offerId={o.id} closed={['declined', 'withdrawn', 'cancelled'].includes(o.status)} />}
              </div>
            )))}
          {swap && view === 'cars' && <div className="box">
            <h2>My cars</h2>
            {listings.length === 0 ? <p className="muted">You have not listed a car yet. <Link to="/swap/new">List one now</Link>.</p>
              : listings.map((l) => (
                <div className="row" key={l.id}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><img className="thumb" src={rs(firstPhoto(l), 400)} alt="" /><div><b>{l.year} {l.make} {l.model}</b><div className="small muted">{naira(l.value)} · listed {date(l.created_at)}</div>{l.status === 'rejected' && l.reject_reason && <div className="small" style={{ color: 'var(--bad)' }}>{l.reject_reason}</div>}</div></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Tag s={l.status} />{['pending', 'live'].includes(l.status) && <button className="btn btn-line btn-sm" onClick={() => withdraw(l)}>Withdraw</button>}</div>
                </div>))}
          </div>}
          {view === 'security' && <div className="box">
            <h2>Login &amp; security</h2>
            <div className="row"><div><b>Email</b><div className="small muted">{user.email}</div></div></div>
            <div className="row"><div><b>Phone</b><div className="small muted">{user.phone}</div></div></div>
            <div className="row"><div><b>Sign out everywhere</b><div className="small muted">Ends every session on every device, including this one</div></div><button className="btn btn-line btn-sm" onClick={() => logout(true)}>Sign out all devices</button></div>
            <div className="row" style={{ borderBottom: 0 }}><div><b>Your data</b><div className="small muted">To download or delete your data, message us from your registered number</div></div><ContactUs className="btn btn-line btn-sm">Request</ContactUs></div>
            <button className="btn btn-dark" style={{ marginTop: 14 }} onClick={() => logout(false)}>Sign out</button>
          </div>}
        </main>
      </div>
    </div>
  );
}

function alertBox(msg) { const d = document.createElement('div'); d.className = 'err'; d.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:99'; d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 4000); }

function Chat({ offerId, closed }) {
  const { data, reload } = useApi(`/swap/offers/${offerId}/messages`);
  const [text, setText] = useState(''); const [note, setNote] = useState('');
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [data]);
  useEffect(() => { const t = setInterval(reload, 15000); return () => clearInterval(t); }, [reload]);
  const send = async (e) => {
    e.preventDefault(); if (!text.trim()) return;
    try { const r = await api(`/swap/offers/${offerId}/messages`, { method: 'POST', body: { text } }); setText(''); setNote(r.masked ? 'Contact details were hidden. They are shared automatically once the offer is accepted.' : ''); reload(); } catch (e2) { setNote(e2.message); }
  };
  const report = async (m) => { await api(`/swap/messages/${m.id}/report`, { method: 'POST' }); setNote('Thanks. Our team will review that message.'); };
  const msgs = (data && data.messages) || [];
  return (
    <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
      <div className="chat" ref={box}>
        {msgs.length === 0 && <p className="muted small">No messages yet.</p>}
        {msgs.map((m) => <div key={m.id} className={'bubble ' + (m.me ? 'me' : 'them')}><div>{m.text}</div><div className="small muted">{m.me ? 'You' : m.name} · {date(m.created_at)}{!m.me && <> · <button onClick={() => report(m)} style={{ background: 'none', border: 0, color: 'var(--link)', cursor: 'pointer', padding: 0, font: 'inherit' }}>Report</button></>}</div></div>)}
      </div>
      {!closed && <form onSubmit={send} style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        <label className="sr" htmlFor={'m-' + offerId}>Message</label>
        <input id={'m-' + offerId} className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Write a message…" />
        <button className="btn btn-red">Send</button>
      </form>}
      {note && <p className="small muted" style={{ marginTop: 6 }}>{note}</p>}
    </div>
  );
}
