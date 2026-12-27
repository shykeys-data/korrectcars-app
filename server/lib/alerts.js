// Error alerts (Dec 2026, stack playbook stage 8): email the team when the site hits unexpected server errors, so a
// broken form is noticed in minutes, not days. At most one email per 15 minutes; errors in between are counted and
// reported in the next one. The email holds the reference code, page address and error text only: no request body,
// no passwords, no buyer details. Address: ALERT_EMAIL, else the contact email in Settings. ALERTS=off turns it off.
const config = require('../config');

const WINDOW = 15 * 60 * 1000;
let lastSent = 0;
let held = []; // errors since the last email

function to() {
  if (process.env.ALERTS === 'off' || process.env.NODE_ENV === 'test') return null;
  let s = {}; try { s = require('./settings').current(); } catch (_e) { s = {}; }
  return process.env.ALERT_EMAIL || s.email || config.email || null;
}

// ref = the KC-xxxxxx code the visitor saw; where = method + path (query string removed)
function serverError(ref, req, err) {
  const address = to();
  if (!address) return;
  held.push({ at: new Date().toISOString(), ref, where: `${req.method} ${String(req.originalUrl || '').split('?')[0].slice(0, 200)}`,
    what: String((err && (err.code || err.name)) || 'Error') + ': ' + String((err && err.message) || '').slice(0, 300) });
  if (held.length > 50) held = held.slice(-50);
  const now = Date.now();
  if (now - lastSent < WINDOW) return;
  lastSent = now;
  const list = held; held = [];
  const lines = list.map((e) => `${e.at}  [${e.ref}]  ${e.where}\n  ${e.what}`).join('\n\n');
  const mail = require('./mail');
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = mail.layout ? mail.layout('Server errors on Korrect Cars', `<p>The site returned ${list.length} unexpected error${list.length === 1 ? '' : 's'}. Visitors saw the reference code; the details are in the server log next to it.</p><pre style="white-space:pre-wrap;font-size:13px">${esc(lines)}</pre><p>Next alert at most in 15 minutes.</p>`) : `<pre>${esc(lines)}</pre>`;
  mail.send({ to: address, subject: `Korrect Cars: ${list.length} server error${list.length === 1 ? '' : 's'} (${list[list.length - 1].ref})`,
    html, text: `The site returned ${list.length} unexpected error${list.length === 1 ? '' : 's'}${list.length > 1 ? ' since the last alert' : ''}. Visitors saw the reference code; the full details are in the server log next to it.\n\n${lines}\n\nNext alert at most in 15 minutes.\n${config.siteUrl}` })
    .catch((e) => console.error('Alert email failed:', e && e.message));
}

module.exports = { serverError, WINDOW, _reset: () => { lastSent = 0; held = []; } };
