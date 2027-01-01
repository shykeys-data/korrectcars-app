// Content pages: blog / guides list and posts, About and legal pages, FAQs, Contact and the 404 page.
import React, { useState } from 'react';
import { Link, useApi, useApp, useTitle, date, waLink, rs, srcset, ContactUs } from '../lib/core.jsx';
import { Loading, ErrorBox, EnquiryForm, SellerBadge } from '../components/Bits.jsx';
import { CopySections } from '../components/Copy.jsx';
import { GUIDES, CONTACT, SELLERS, PRIVACY_MARKETPLACE, settingsFaq, businessLines, siteParts } from '../../../server/lib/pagecopy.js';

// Website names in text become links that open in a new tab
const Linked = ({ text }) => <>{siteParts(text).map((x, i) => (x.url ? <a key={i} href={x.url} target="_blank" rel="noopener">{x.t}</a> : <React.Fragment key={i}>{x.t}</React.Fragment>))}</>;

// Who runs Korrect Cars (About and Contact): only the details staff have filled in
function BusinessDetails({ cfg }) {
  const rows = cfg ? businessLines(cfg) : [];
  if (!rows.length) return null;
  return <div className="prose"><h2>Who runs Korrect Cars</h2><dl className="facts">{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd><Linked text={v} /></dd></React.Fragment>)}</dl></div>;
}

// Post HTML comes from our own admin/WordPress import; strip anything executable before showing it.
export function clean(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,form,link,meta').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on') || n === 'style' || n === 'class' || n === 'id' || ((n === 'href' || n === 'src') && /^\s*(javascript|data|vbscript):/i.test(a.value))) el.removeAttribute(a.name);
    }
    if (el.tagName === 'A' && /^https?:/i.test(el.getAttribute('href') || '') && !/korrectcars\.com/i.test(el.getAttribute('href'))) { el.setAttribute('rel', 'noopener noreferrer'); el.setAttribute('target', '_blank'); }
    if (el.tagName === 'A') el.setAttribute('href', (el.getAttribute('href') || '').replace(/^https?:\/\/(www\.)?korrectcars\.com/i, '') || '/');
  });
  return doc.body.innerHTML.replace(/<!--[\s\S]*?-->/g, '');
}

export function Blog() {
  useTitle('Car Buying Guides for Nigeria | Korrect Cars Blog');
  const { data, loading, error } = useApi('/posts');
  const [topic, setTopic] = useState('All');
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const topics = ['All', ...new Set(data.posts.map((p) => p.category || 'Buying guide'))];
  const shown = topic === 'All' ? data.posts : data.posts.filter((p) => (p.category || 'Buying guide') === topic);
  return (
    <div className="wrap sec-sm">
      <div className="eyebrow">Guides</div><h1>{GUIDES.h1}</h1>
      <p className="lead-text">{GUIDES.lead}</p>
      {topics.length > 2 && <div className="pills" role="group" aria-label="Guide topics" style={{ marginTop: 16 }}>{topics.map((t) => <button key={t} type="button" className={'pill' + (t === topic ? ' on' : '')} aria-pressed={t === topic} onClick={() => setTopic(t)}>{t}</button>)}</div>}
      <div className="post-cards" style={{ marginTop: 20 }}>
        {shown.map((p) => (
          <Link key={p.slug} to={'/blog/' + p.slug} className="card">
            <div className="ph" style={{ aspectRatio: '1200/630' }}>{p.image && <img src={rs(p.image, 800)} srcSet={srcset(p.image)} sizes="(max-width: 640px) 92vw, 400px" alt="" loading="lazy" />}</div>
            <div className="bd"><div className="small muted">{p.category || 'Buying guide'} · {date(p.updated_at || p.published_at)}</div><h2 className="ttl">{p.title}</h2>{p.excerpt && <p className="small muted" style={{ margin: '6px 0 0' }}>{p.excerpt}</p>}</div>
          </Link>
        ))}
      </div>
      <div className="box" style={{ marginTop: 28, maxWidth: 760 }}><CopySections page={GUIDES} /></div>
    </div>
  );
}

export function Post({ slug }) {
  const { cfg } = useApp();
  const { data, loading, error } = useApi('/posts/' + slug);
  useTitle(data && data.post ? `${data.post.seo_title || data.post.title}` : null);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const p = data.post;
  return (
    <article className="wrap sec-sm">
      <nav className="small muted" style={{ marginBottom: 12 }}><Link to="/blog">Guides</Link></nav>
      <h1 style={{ maxWidth: 900 }}>{p.title}</h1>
      <div className="muted" style={{ marginBottom: 20 }}>By <b style={{ color: 'var(--ink)' }}>{p.author || 'The Korrect Cars team'}</b> · {date(p.published_at)}{p.updated_at ? <> · Updated {date(p.updated_at)}</> : null}</div>
      {p.image && <img src={rs(p.image, 1200)} srcSet={srcset(p.image, [800, 1200, 1600])} sizes="(max-width: 900px) 100vw, 860px" alt="" style={{ borderRadius: 18, marginBottom: 28, maxHeight: 460, width: '100%', objectFit: 'cover' }} />}
      <div className="prose" dangerouslySetInnerHTML={{ __html: clean(p.content) }} />
      {(p.sources || []).length > 0 && <section style={{ marginTop: 28, maxWidth: 760 }}><h2 style={{ fontSize: 20 }}>Sources</h2><ul>{p.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noopener nofollow noreferrer">{x.title || x.url}</a></li>)}</ul></section>}
      {p.image_credit && <p className="small muted" style={{ maxWidth: 760 }}>Cover: {p.image_credit}</p>}
      {p.author_bio && <div className="box" style={{ marginTop: 28, maxWidth: 760 }}><div className="small muted" style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em' }}>About the author</div><p style={{ margin: '6px 0 0' }}><b>{p.author || 'The Korrect Cars team'}</b>: <Linked text={p.author_bio} /></p></div>}
      <div className="box" style={{ marginTop: 32, maxWidth: 760, display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div><b>Looking for a car?</b><div className="muted small">See cars from dealers and private sellers, each listed with its VIN. A badge shows who we have checked.</div></div>
        <div style={{ display: 'flex', gap: 10 }}><Link to="/cars" className="btn btn-red btn-sm">Browse cars</Link></div>
      </div>
      {data.more.length > 0 && <section className="sec-sm"><h2>More guides</h2><div className="post-cards">{data.more.map((m) => (
        <Link key={m.slug} to={'/blog/' + m.slug} className="card"><div className="ph" style={{ aspectRatio: '16/9' }}>{m.image && <img src={rs(m.image, 800)} alt="" loading="lazy" />}</div><div className="bd"><div className="ttl">{m.title}</div></div></Link>
      ))}</div></section>}
    </article>
  );
}

export function Page({ slug }) {
  const { cfg } = useApp();
  const { data, loading, error } = useApi('/pages/' + slug);
  useTitle(data && data.page ? `${data.page.title} | Korrect Cars` : null);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const html = clean(data.page.content).replace(/^\s*<h1>[\s\S]*?<\/h1>/i, '');
  return <div className="wrap sec-sm"><h1>{data.page.title}</h1><div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
    {slug === 'about-us' && <BusinessDetails cfg={cfg} />}
    {slug === 'privacy-policy' && cfg && cfg.marketplace && <div className="prose"><h2>{PRIVACY_MARKETPLACE.h1}</h2><p>{PRIVACY_MARKETPLACE.lead}</p><CopySections page={PRIVACY_MARKETPLACE} /></div>}</div>;
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function Faqs() {
  useTitle('Frequently Asked Questions | Korrect Cars');
  const { cfg } = useApp();
  const { data, loading } = useApi('/pages/faqs');
  let items = [];
  try { items = data ? JSON.parse(data.page.content) : []; } catch (_e) { items = []; }
  // Answers that depend on Settings (estimate figures, swap fee, CAC number, returns, inspection); same list as the server HTML
  const extra = cfg ? settingsFaq(cfg).map(([q, a]) => ({ q, a: esc(a) })) : [];
  if (loading) return <Loading />;
  const all = extra.concat(items.filter((f) => !extra.some((x) => x.q === f.q))).filter((f) => (cfg && cfg.swap) || !/swap/i.test(f.q || ''));
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 860 }}>
      <h1>Frequently asked questions</h1>
      {all.map((f, k) => <details key={k} className="box" style={{ marginBottom: 12 }}><summary style={{ fontWeight: 700, cursor: 'pointer', fontSize: 18 }}>{f.q}</summary><div className="prose" style={{ marginTop: 10 }} dangerouslySetInnerHTML={{ __html: clean(f.a) }} /></details>)}
    </div>
  );
}

export function Contact() {
  useTitle('Contact Korrect Cars — WhatsApp, Call, Hours | Lagos');
  const { cfg } = useApp();
  const email = (cfg && cfg.email) || 'info@korrectcars.com';
  return (
    <div className="wrap sec-sm">
      <div className="eyebrow">Contact</div><h1>{CONTACT.h1}</h1>
      <p className="lead-text">{CONTACT.lead}</p>
      <div className="detail" style={{ marginTop: 20 }}>
        <div>
          <div className="box"><EnquiryForm type="contact" title="Send us a message" cta="Send message" /></div>
          <div className="box" style={{ marginTop: 16 }}><CopySections page={CONTACT} only={['Where we are']} />
            <div className="map"><iframe title="Map of Lagos, Nigeria" src={"https://www.google.com/maps?q=Lagos,Nigeria&z=11&output=embed"} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /></div>
          </div>
          <div className="box" style={{ marginTop: 16 }}><CopySections page={CONTACT} skip={['Where we are', 'Stay safe']} /></div>
        </div>
        <aside className="side">
          <div className="box">
            <h3>About a car</h3>
            <p className="small">Contact the seller: their WhatsApp and phone are on the car's page.</p>
            <h3 style={{ marginTop: 20 }}>About the site, your account or Pay Small Small</h3>
            <ContactUs className="btn btn-dark btn-block">Contact Korrect Cars</ContactUs>
            <h3 style={{ marginTop: 20 }}>Email</h3>
            <a href={'mailto:' + email}>{email}</a>
            <dl className="facts"><dt>Open</dt><dd>{(cfg && cfg.hours) || 'Mon–Sat, 8am – 6pm'}</dd><dt>Viewings</dt><dd>By appointment</dd><dt>Delivery</dt><dd>Anywhere in Nigeria</dd></dl>
          </div>
          {cfg && businessLines(cfg).length > 0 && <div className="box" style={{ marginTop: 16 }}><BusinessDetails cfg={cfg} /></div>}
          <div className="note-warn" role="note" style={{ marginTop: 16 }}><b>Stay safe.</b> {CONTACT.sections.find((x) => x.h2 === 'Stay safe').p[0]}</div>
        </aside>
      </div>
    </div>
  );
}

export function NotFound() {
  useTitle('Page not found | Korrect Cars');
  return <div className="wrap sec"><h1>Page not found</h1><p className="muted">The page you wanted has moved or no longer exists.</p><div style={{ display: 'flex', gap: 12 }}><Link to="/" className="btn btn-red">Home</Link><Link to="/cars" className="btn btn-line">Browse cars</Link></div></div>;
}

// /how-we-check-sellers: the plain answer to "how do I know a seller on Korrect Cars is real?" (same words as the server page)
export function HowWeCheckSellers() {
  useTitle('How Korrect Cars checks car sellers | Verified Dealers and Sellers', SELLERS.lead);
  return (
    <div className="wrap sec-sm" style={{ maxWidth: 820 }}>
      <div className="eyebrow">Buying safely</div><h1>{SELLERS.h1}</h1>
      <p className="lead-text">{SELLERS.lead}</p>
      <div className="seller-key" aria-hidden="true"><SellerBadge type="dealer" /><SellerBadge type="verified" /><SellerBadge type="private" /></div>
      <div className="box"><CopySections page={SELLERS} /></div>
      <p style={{ marginTop: 16 }}><Link to="/cars?verified=1" className="btn btn-red">See cars from verified sellers</Link> <Link to="/dealers/join" className="btn btn-line">Sell your car</Link></p>
    </div>
  );
}
