// Error alerts (lib/alerts.js): one email per 15 minutes, later errors counted into the next one, no query strings
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

test('error alerts: the first error emails at once; the next ones wait and arrive together', async () => {
  const sent = [];
  const mailPath = path.join(__dirname, '../server/lib/mail.js');
  require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: { send: async (m) => { sent.push(m); } } };
  const was = process.env.NODE_ENV; process.env.NODE_ENV = 'development'; process.env.ALERT_EMAIL = 'alerts@example.com';
  const alerts = require('../server/lib/alerts');
  alerts._reset();
  const req = (u) => ({ method: 'POST', originalUrl: u });
  alerts.serverError('KC-AAA111', req('/api/enquiries?phone=0803'), new Error('boom'));
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, 'alerts@example.com');
  assert.match(sent[0].text, /KC-AAA111/);
  assert.doesNotMatch(sent[0].text, /0803/, 'no query strings (they can carry personal details)');
  alerts.serverError('KC-BBB222', req('/api/cars'), new Error('two'));
  alerts.serverError('KC-CCC333', req('/api/cars'), new Error('three'));
  assert.strictEqual(sent.length, 1, 'held for 15 minutes');
  process.env.NODE_ENV = was; delete process.env.ALERT_EMAIL;
});
