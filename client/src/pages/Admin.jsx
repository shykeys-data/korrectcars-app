// Staff area (loaded only for staff): the frame, tabs and overview. Each tab lives in its own file:
// AdminAuth (two-step login), AdminCars (cars with photos and inspection notes), AdminLeads (leads, swap listings, swaps),
// AdminSettings (site settings, users, audit log), AdminGuides (guides and market figures). Every action is checked again on the server.
import React, { useState } from 'react';
import { Link, useApi, useApp, useTitle, naira, date, api } from '../lib/core.jsx';
import { Guides, MarketFigures, PriceGuidesAdmin } from './AdminGuides.jsx';
import { Loading } from '../components/Bits.jsx';
import { Kpi, DayBars, BarList, Todo, Period, fmt, shortNaira } from '../components/Dash.jsx';
import { AuthPage } from './Account.jsx';
import { TwoFASetup, TwoFAVerify } from './AdminAuth.jsx';
import { Cars } from './AdminCars.jsx';
import { Dealers, CarChecks, Reports, Boosts } from './AdminDealers.jsx';
import { Leads, Listings, STATUS_LABEL, Swaps, TYPE_LABEL } from './AdminLeads.jsx';
import { Audit, Settings, Users } from './AdminSettings.jsx';
import { ROLE_LABEL, STAFF, T, stTag } from './AdminShared.jsx';


// Tabs each role can see. admin = Administrator; moderator is the old name for sales.
// Grouped by the job: daily selling work first, then stock, then content, then admin. [key, label, roles, group]
const ALL_TABS = [
  ['overview', 'Overview', 'admin sales editor', 'Today'], ['leads', 'Leads', 'admin sales', 'Today'],
  ['cars', 'Cars', 'admin sales editor', 'Stock'], ['dealers', 'Sellers to review', 'admin sales editor', 'Stock'],
  ['checks', 'Cars to check', 'admin sales editor', 'Stock'], ['reports', 'Reported listings', 'admin sales editor', 'Stock'], ['boosts', 'Boosts', 'admin sales', 'Stock'],
  ['listings', 'Swap listings', 'admin sales', 'Swap'], ['swaps', 'Swaps & fees', 'admin sales', 'Swap'],
  ['blog', 'Guides', 'admin editor', 'Content'], ['market', 'Market figures', 'admin editor', 'Content'], ['prices', 'Car prices', 'admin editor', 'Content'],
  ['users', 'Staff & users', 'admin', 'Admin'], ['settings', 'Settings', 'admin', 'Admin'], ['audit', 'Activity log', 'admin', 'Admin']];
const roleKey = (r) => (r === 'moderator' ? 'sales' : r);

export default function Admin() {
  useTitle('Admin | Korrect Cars');
  const { user } = useApp();
  if (user === undefined) return <Loading />;
  if (!user) return <AuthPage mode="login" adminGate />;
  if (!STAFF.includes(user.role)) return <NoAccess user={user} />;
  if (user.twofa && !user.twofa.enabled) return <TwoFASetup user={user} />;
  if (user.twofa && !user.twofa.ok) return <TwoFAVerify user={user} />;
  return <Console user={user} />;
}

function NoAccess({ user }) {
  const { setUser } = useApp();
  const switchAcc = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); };
  return (
    <div className="wrap sec" style={{ maxWidth: 620 }}>
      <h1 style={{ fontSize: 48 }}>Staff only</h1>
      <p>You are signed in as <b>{user.email}</b>, which is a customer account. The admin console needs a staff account.</p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><button className="btn btn-red" onClick={switchAcc}>Sign out and use a staff account</button><Link to="/" className="btn btn-line">Back to the site</Link></div>
    </div>
  );
}

function Console({ user }) {
  const { setUser, cfg } = useApp();
  const rk = roleKey(user.role);
  const TABS = ALL_TABS.filter((t) => t[2].split(' ').includes(rk) && ((cfg && cfg.swap) || !['listings', 'swaps'].includes(t[0])) && ((cfg && cfg.marketplace) || !['dealers', 'checks', 'boosts'].includes(t[0])));
  const [tab, setTab] = useState('overview');
  const stats = useApi('/admin/stats');
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); };
  return (
    <div className="wrap sec-sm">
      <div className="dash">
        <aside className="admin-side">
          <div style={{ padding: '6px 8px 14px', borderBottom: '1px solid #26262b', marginBottom: 8 }}>
            <div className="disp" style={{ fontSize: 22, color: '#fff' }}>Admin console</div>
            <div className="small" style={{ color: '#a1a1aa' }}>{user.name} · {ROLE_LABEL[user.role] || user.role}</div>
          </div>
          <nav className="sidenav">{TABS.map(([k, l, , g], i) => {
            const n = stats.data ? { listings: stats.data.pendingListings, leads: stats.data.newEnquiries, dealers: stats.data.dealersWaiting, checks: stats.data.carsToCheck, reports: stats.data.listingReports }[k] : 0;
            return <React.Fragment key={k}>{(i === 0 || TABS[i - 1][3] !== g) && <div className="grp" aria-hidden="true">{g}</div>}
              <button className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}{n ? <span className="n">{n}</span> : null}</button></React.Fragment>;
          })}</nav>
          <button className="btn btn-ghost btn-sm btn-block" style={{ marginTop: 12 }} onClick={logout}>Sign out</button>
        </aside>
        <main style={{ minWidth: 0, display: 'grid', gap: 18 }}>
          {tab === 'overview' && <Overview stats={stats} go={setTab} />}
          {tab === 'cars' && <Cars isAdmin={user.role === 'admin'} />}
          {tab === 'leads' && <Leads onChange={stats.reload} />}
          {tab === 'dealers' && <Dealers onChange={stats.reload} isAdmin={user.role === 'admin'} />}
          {tab === 'checks' && <CarChecks onChange={stats.reload} />}
          {tab === 'reports' && <Reports onChange={stats.reload} />}
          {tab === 'boosts' && <Boosts />}
          {tab === 'settings' && <Settings />}
          {tab === 'listings' && <Listings onChange={stats.reload} />}
          {tab === 'swaps' && <Swaps />}
          {tab === 'users' && <Users me={user} />}
          {tab === 'blog' && <Guides />}
          {tab === 'market' && <MarketFigures />}
          {tab === 'prices' && <PriceGuidesAdmin />}
          {tab === 'audit' && <Audit />}
        </main>
      </div>
    </div>
  );
}

// What buyers filter for, what found nothing, and WhatsApp taps (server/lib/insights.js). Counting started 27 Nov 2026.
const FIELD_LABEL = { make: '', model: '', body: '', condition: '', maxPrice: 'under', yearMin: 'from', yearMax: 'to', state: 'in', lga: 'in', verified: 'verified sellers', dealer: 'seller', category: 'page' };
function searchLabel(key) {
  return key.split('|').map((kv) => {
    const [k, v] = kv.split('=');
    if (k === 'maxPrice') return 'under ' + naira(Number(v));
    if (k === 'verified') return 'verified sellers only';
    return FIELD_LABEL[k] ? `${FIELD_LABEL[k]} ${v}` : v;
  }).join(' · ');
}
const PLACE_LABEL = { page: 'car page', bar: 'bottom bar', card: 'car cards', quick: 'quick view' };
function BuyerInsights() {
  const [days, setDays] = useState(30);
  const d = useApi(`/admin/insights?days=${days}`);
  const x = d.data;
  return (
    <div className="box">
      <div className="row" style={{ alignItems: 'center' }}><h3 style={{ margin: 0 }}>What buyers look for</h3>
        <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select></div>
      {!x ? <Loading /> : <>
        <p className="small muted">WhatsApp taps: <b>{x.whatsapp.taps}</b>{x.whatsapp.per100Views != null && <> · <b>{x.whatsapp.per100Views}</b> per 100 car page views</>}
          {Object.keys(x.whatsapp.byPlace).length > 0 && ' · ' + Object.entries(x.whatsapp.byPlace).map(([k, v]) => `${PLACE_LABEL[k] || k} ${v}`).join(', ')}</p>
        <div className="grid2">
          <div><h4>Top searches</h4>{x.searches.length ? x.searches.map((r) => <div className="row small" key={r.key}><span>{searchLabel(r.key)}</span><b>{r.searches}</b></div>) : <p className="small muted">No searches counted yet.</p>}</div>
          <div><h4>Searched but not in stock</h4><p className="small muted">Tell partner dealers what to source.</p>{x.noResults.length ? x.noResults.map((r) => <div className="row small" key={r.key}><span>{searchLabel(r.key)}</span><b>{r.zero}</b></div>) : <p className="small muted">None yet.</p>}</div>
        </div>
        {x.whatsapp.cars.length > 0 && <><h4>Most WhatsApp taps</h4>{x.whatsapp.cars.map((c) => <div className="row small" key={c.id}><Link to={`/cars/${c.slug}`}>{c.title}</Link><span><b>{c.taps}</b> taps · {c.views} views</span></div>)}</>}
      </>}
    </div>
  );
}

// The staff overview (Dec 2026, server/lib/dashboards.js): to-do list, trends against the previous period, day-by-day
// charts, leads, stock health, pricing against the price guides, traffic and what buyers search for.
const LEAD_TYPE = { viewing: 'Viewing requests', offer: 'Price offers', bnpl: 'Pay Small Small', contact: 'Messages', sell: 'Sell my car', swap: 'Swap' };
const SOURCE_LABEL = { search: 'Google and other search', ai: 'AI assistants (ChatGPT, Gemini…)', social: 'Social media and WhatsApp', direct: 'Direct (typed or saved)', internal: 'Moving between pages', other: 'Other websites' };
function Overview({ stats, go }) {
  const { cfg } = useApp();
  const swap = !!(cfg && cfg.swap);
  const [days, setDays] = useState(30);
  const dash = useApi(`/admin/dashboard?days=${days}`, [days]);
  const s = stats.data;
  const seesLeads = s && ['admin', 'sales', 'moderator'].includes(s.role);
  const enq = useApi(seesLeads ? '/admin/enquiries' : null);
  if (!s) return <Loading />;
  const d = dash.data;
  const K = ({ l, v, sub, to }) => <Kpi label={l} value={v} sub={sub} onClick={to ? () => go(to) : undefined} />;
  return (
    <>
      <div className="dash-head"><div><h2 style={{ fontSize: 30 }}>Overview</h2><div className="small muted">Figures for the last {days} days, compared with the {days} days before.</div></div><Period days={days} onChange={setDays} /></div>
      <div className="box"><h3 style={{ marginTop: 0 }}>To do</h3>{!d ? <Loading /> : <Todo items={d.todo.map((t) => ({ ...t, onClick: () => go(t.tab) }))} />}</div>
      {!d ? <Loading /> : <>
        <div className="kpis kpis-sm">
          <Kpi label="Car page views" k={d.kpis.carViews} days={days} />
          <Kpi label="WhatsApp taps" k={d.kpis.waTaps} days={days} sub={d.kpis.tapsPer100Views != null ? `${d.kpis.tapsPer100Views} per 100 car views` : ''} />
          {d.leads && <Kpi label="Leads" k={d.kpis.leads} days={days} sub={d.kpis.leadsPer100Views != null ? `${d.kpis.leadsPer100Views} per 100 car views` : ''} onClick={() => go('leads')} />}
          {d.leads && <Kpi label="Pay Small Small applications" k={d.kpis.pss} days={days} onClick={() => go('leads')} />}
          {d.leads && <Kpi label="Viewing requests" k={d.kpis.viewings} days={days} />}
          {d.leads && <Kpi label="Price offers" k={d.kpis.offers} days={days} />}
          <Kpi label="Cars sold" k={d.kpis.sold} days={days} sub="marked sold on the site" />
          <Kpi label="Cars added" k={d.kpis.carsAdded} days={days} onClick={() => go('cars')} />
          <Kpi label="New buyer accounts" k={d.kpis.newUsers} days={days} />
          {cfg && cfg.marketplace && <Kpi label="New sellers signed up" k={d.kpis.newSellers} days={days} onClick={() => go('dealers')} />}
        </div>
        <div className="box">
          <h3 style={{ marginTop: 0 }}>Day by day</h3>
          <div className="grid3">
            <DayBars title="Car page views" days={d.series.days} values={d.series.views} unit="views" />
            <DayBars title="WhatsApp taps" days={d.series.days} values={d.series.taps} unit="taps" />
            {d.leads && <DayBars title="Leads" days={d.series.days} values={d.series.leads} unit="leads" />}
          </div>
        </div>
        {d.leads && <div className="grid2">
          <div className="box"><h3 style={{ marginTop: 0 }}>Leads by kind</h3>
            <BarList rows={Object.entries(d.leads.byType).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ name: LEAD_TYPE[k] || TYPE_LABEL[k] || k, n }))} empty="No leads in this period." /></div>
          <div className="box"><h3 style={{ marginTop: 0 }}>Where the leads are now</h3>
            <BarList rows={['new', 'contacted', 'viewing', 'sent_to_bank', 'won', 'lost', 'closed'].map((k) => ({ name: STATUS_LABEL[k] || k, n: d.leads.byStage[k] || 0 })).filter((r) => r.n)} empty="No leads in this period." />
            <p className="small muted" style={{ marginBottom: 0 }}>{d.leads.won} of {d.leads.total} won{d.leads.total ? ` (${Math.round((d.leads.won / d.leads.total) * 100)}%)` : ''}.{d.leads.medianHours != null && <> Typical time to first reply: <b>{d.leads.medianHours < 1 ? 'under an hour' : `${d.leads.medianHours} hours`}</b>.</>}</p></div>
        </div>}
        <StockHealth st={d.stock} go={go} />
        <Traffic t={d.traffic} content={d.content} days={days} />
      </>}
      {['admin', 'sales'].includes(s.role) && <BuyerInsights />}
      <div className="kpis kpis-sm">
        {cfg && cfg.marketplace && <K l="Sellers to review" v={s.dealersWaiting || 0} to="dealers" />}
        {cfg && cfg.marketplace && <K l="Private seller cars to check" v={s.carsToCheck || 0} to="checks" />}
        {swap && <K l="Swap listings to review" v={s.pendingListings} sub={`${s.liveListings} live`} to="listings" />}
        {swap && <K l="Open swap offers" v={s.openOffers} to="swaps" />}
        {swap && <K l="Success fees paid" v={naira(s.feePaid)} sub={`${naira(s.feeDue)} due`} to="swaps" />}
        {s.role === 'admin' && <K l="Registered users" v={s.users} sub={s.reported ? `${s.reported} reported messages` : ''} to="users" />}
      </div>
      {seesLeads && <div className="box"><h3>Latest leads</h3>{enq.data && enq.data.enquiries.slice(0, 8).map((e) => (
        <div className="row" key={e.id}><div><b>{e.name}</b> · {TYPE_LABEL[e.type] || e.type}{e.car_title ? ` · ${e.car_title}` : ''}<div className="small muted">{e.phone} · {date(e.created_at)}</div></div><T c={stTag[e.status]}>{STATUS_LABEL[e.status] || e.status}</T></div>
      ))}{enq.data && !enq.data.enquiries.length && <p className="muted">No leads yet.</p>}</div>}
    </>
  );
}

function CarRows({ list, show }) {
  if (!list.length) return <p className="small muted">None.</p>;
  return <div className="scroll-x"><table className="tbl"><tbody>{list.map((c) => <tr key={c.id}><td><Link to={'/cars/' + c.slug} target="_blank">{c.title}</Link><div className="small muted">{c.seller} · {naira(c.price)}</div></td><td className="num small">{show(c)}</td></tr>)}</tbody></table></div>;
}

function StockHealth({ st, go }) {
  return (
    <>
      <div className="box">
        <div className="dash-head"><h3>Stock</h3><button className="btn btn-line btn-sm" onClick={() => go('cars')}>Manage cars</button></div>
        <div className="kpis kpis-sm" style={{ margin: '14px 0' }}>
          <Kpi label="Cars for sale" value={fmt(st.live)} />
          <Kpi label="Value of stock" value={shortNaira(st.value)} />
          <Kpi label="Typical days listed" value={fmt(st.medianDays)} sub={`${st.over60} listed over 60 days`} />
          <Kpi label="Price changes" value={fmt(st.priceDrops + st.priceRises)} sub={`${st.priceDrops} cut, ${st.priceRises} raised`} />
          <Kpi label="Missing details" value={fmt(st.gapCount)} sub="cars needing photos, mileage, VIN or text" />
        </div>
        <div className="grid3">
          <div><h4>Who is selling</h4><BarList rows={st.bySeller} /></div>
          <div><h4>By price</h4><BarList rows={st.byBand} /></div>
          <div><h4>By body type</h4><BarList rows={st.byBody} /></div>
        </div>
        <h4>Top makes</h4><BarList rows={st.byMake} />
      </div>
      <div className="grid2">
        <div className="box"><h3 style={{ marginTop: 0 }}>Most viewed cars</h3><CarRows list={st.topViewed} show={(c) => <>{fmt(c.views)} views<br />{c.taps} taps · {c.leads} leads</>} /></div>
        <div className="box"><h3 style={{ marginTop: 0 }}>Listed longest</h3><CarRows list={st.slowest} show={(c) => <>{c.days} days<br />{fmt(c.views)} views</>} /></div>
      </div>
      <div className="grid2">
        <div className="box"><h3 style={{ marginTop: 0 }}>Cars missing details</h3><p className="small muted">Complete listings get more views and rank better on Google.</p><CarRows list={st.gaps} show={(c) => c.gaps.join(', ')} /></div>
        <div className="box"><h3 style={{ marginTop: 0 }}>Prices against our guides</h3>
          <p className="small muted">{st.vsGuide.matched} cars match a price guide: {st.vsGuide.within} within the range, {st.vsGuide.below} below, {st.vsGuide.above.length} above.</p>
          <CarRows list={st.vsGuide.above} show={(c) => <>Guide {shortNaira(c.guide.low)}–{shortNaira(c.guide.high)}<br /><Link to={'/car-prices/' + c.guide.slug} target="_blank">See guide</Link></>} />
          {st.noInterest.length > 0 && <><h4>No views or leads after 2 weeks</h4><CarRows list={st.noInterest} show={(c) => `${c.days} days`} /></>}
        </div>
      </div>
    </>
  );
}

function Traffic({ t, content, days }) {
  if (!t) return null;
  const k = { now: t.total, before: t.previous, change: t.previous ? Math.round(((t.total - t.previous) / t.previous) * 100) : t.total ? null : 0 };
  return (
    <div className="box">
      <h3 style={{ marginTop: 0 }}>Traffic and search</h3>
      <p className="small muted">Views of public pages other than car pages (guides, price guides, brand pages, the home page…). Counting started 27 Dec 2026; search engines and staff are not counted.</p>
      <div className="kpis kpis-sm" style={{ marginBottom: 14 }}>
        <Kpi label="Page views" k={k} days={days} />
        <Kpi label="From Google and search" value={fmt(t.sources.search || 0)} />
        <Kpi label="From AI assistants" value={fmt(t.sources.ai || 0)} sub="ChatGPT, Gemini, Perplexity, Copilot, Claude" />
        <Kpi label="Guides published" value={fmt(content.posts)} sub={`${content.postsRecent} in the last 30 days · ${content.guides} price guides`} />
      </div>
      <DayBars title="Page views" days={t.daily.map((x) => x.day)} values={t.daily.map((x) => x.views)} unit="views" />
      <div className="grid2" style={{ marginTop: 14 }}>
        <div><h4>Where visitors came from</h4><BarList rows={Object.entries(t.sources).sort((a, b) => b[1] - a[1]).map(([s2, n]) => ({ name: SOURCE_LABEL[s2] || s2, n }))} empty="No visits counted yet." /></div>
        <div><h4>By section</h4><BarList rows={t.sections.map((x) => ({ name: x.name, n: x.views, hint: x.previous ? `${x.previous} before` : '' }))} empty="No visits counted yet." /></div>
      </div>
      <div className="grid2" style={{ marginTop: 14 }}>
        <div><h4>Most read pages</h4><BarList rows={t.topPages.map((x) => ({ name: x.path, n: x.views }))} empty="No visits counted yet." /></div>
        <div><h4>Pages people land on from Google and AI</h4><BarList rows={t.fromSearch.map((x) => ({ name: x.path, n: x.views }))} empty="None yet. These grow as Google indexes the guides." /></div>
      </div>
    </div>
  );
}
