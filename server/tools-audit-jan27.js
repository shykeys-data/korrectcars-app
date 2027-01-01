// One-time content update (1 Jan 2027) from the AdSense audit: removes the [OUR INPUT: ...] writer's notes, narrows
// "every car inspected / sellers verified" claims to the cars Korrect Cars sells itself, one cash rule (no cash for full
// payments), one phone number on About, Google's partner-sites link in the privacy policy, the team's websites as author of every guide,
// and the business name and number from the CAC certificate (Takara Marketplace, BN 8705072) in the settings, without the address.
// Usage: node server/tools-audit-jan27.js <htaccess> [--apply]   (without --apply it only reports what it would change)
// Each change is a find-and-replace on the stored text, so anything else staff have edited stays as it is. Backs up first.
// Safe to run twice: a change that is already in place is skipped. Guides keep their dates (no bulk "updated" stamp).
const fs = require('fs'); const path = require('path');
const [ht, flag] = process.argv.slice(2);
const apply = flag === '--apply';
if (ht && fs.existsSync(ht)) for (const m of fs.readFileSync(ht, 'utf8').matchAll(/^\s*SetEnv\s+(\w+)\s+(.*)$/gm)) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
const db = require('./db');

const NOTE = /<p>\s*\[OUR INPUT[^\]]*\]\s*<\/p>\s*/g;
const OWN = 'the cars we sell ourselves are inspected before we list them';
const POSTS = [
  ['At Korrect Cars, every car is inspected before we list it, and we deliver', `At Korrect Cars, ${OWN}, and we deliver`],
  ['At Korrect Cars, every car is inspected before we list it, and you can ask', `At Korrect Cars, ${OWN}, and you can ask`],
  ['Korrect Cars inspects every car we sell.', 'Korrect Cars inspects the cars it sells itself; for any other car, pay a trusted mechanic.'],
  ['At Korrect Cars, every car is inspected before sale.', 'At Korrect Cars, the cars we sell ourselves are inspected before sale.'],
  ['Every vehicle on the <a href="https://www.korrectcars.com/cars/">Korrect Cars inventory</a> passes a multi-point inspection before listing.',
    'Cars Korrect Cars sells itself are inspected before listing, and every <a href="https://www.korrectcars.com/cars/">car page</a> says who the seller is and whether we checked them.'],
  ['Every car is parked at one of our partner car lots in Lagos, so you can see it in person before anything is signed.', 'You can see the car in person before anything is signed.']
];
const PAGES = {
  faqs: [
    ['Yes. Every vehicle listed on Korrect Cars is VIN-verified and passes our multi-point inspection covering engine, transmission, brakes, suspension, electrical and bodywork before we publish it. Certified Pre-owned vehicles get a full documented inspection report available on request.',
      'Cars Korrect Cars sells itself are inspected before we list them: engine, transmission, brakes, suspension, electrical and bodywork. Cars from partner dealers and private sellers are described by their seller, and the car page says whether we checked the seller. Ask for an inspection before you pay for any car.'],
    ['Certified Pre-owned vehicles come with an inspection-backed guarantee and, on request, an extended mechanical warranty. Foreign-used (Tokunbo) and Nigerian-used vehicles are sold as-inspected — full condition report shared before you commit.',
      'Tokunbo and Nigerian-used cars are sold as inspected, with the condition report shared before you commit. A car that still has its maker\'s warranty keeps it.'],
    ['inspection report (for Certified vehicles)', 'inspection report (for cars Korrect Cars sells itself)']
  ],
  'terms-and-conditions': [
    ['Every vehicle undergoes a multi-point inspection before listing.', 'Vehicles Korrect Cars sells itself are inspected before listing. Vehicles listed by partner dealers or private sellers are described by their seller, and the car page says whether we checked the seller.'],
    ['Cash payments must be documented with a signed receipt.', 'We do not accept cash for full payments.'],
    ['in cleared funds (for cash purchases)', 'in cleared funds (for outright purchases)']
  ],
  'about-us': [
    ['Call <a href="tel:+234 806 313 5732">+234 806 313 5732</a> or <a href="tel:+234 806 313 5732">+234 806 313 5732</a>,', 'Call <a href="tel:+2348063135732">+234 806 313 5732</a>,'],
    ['<a href="https://wa.me/+234 806 313 5732">', '<a href="https://wa.me/2348063135732" target="_blank" rel="noopener">'],
    ['Before a car goes on the site, we inspect it and check its VIN and history. Every listing shows real photos of that exact car, the real mileage and its condition.',
      'Before one of our own cars goes on the site, we inspect it and check its VIN. Every listing shows real photos of that exact car and its condition, and its mileage once confirmed.']
  ],
  'privacy-policy': [
    ['You can opt out of personalised advertising by visiting Google Ads Settings.',
      'You can opt out of personalised advertising by visiting Google Ads Settings. Google explains how it uses information from sites that use its services at <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">policies.google.com/technologies/partner-sites</a>.']
  ]
};
// Guides and the About/Contact "Run by" line name the two websites behind the site, not a person (owner's choice)
const AUTHOR = 'Meet Oluwaseyi and YouKay Media';
const BIO = 'the team behind Korrect Cars (Takara Marketplace, CAC BN 8705072) and its buyer guides. See meetoluwaseyi.com and youkaymedia.com.ng.';
// No street address on the site (owner's choice, Jan 2027); an address saved earlier is cleared
const SETTINGS = { legalName: 'Takara Marketplace', cacNumber: 'BN 8705072', businessAddress: '', runBy: 'meetoluwaseyi.com and youkaymedia.com.ng' };

function edit(text, pairs, log, label) {
  let c = text;
  for (const [from, to] of pairs) {
    if (c.includes(to)) continue;
    if (c.includes(from)) { c = c.split(from).join(to); log.push(`${label}: changed "${from.slice(0, 50)}…"`); }
  }
  return c;
}

(async () => {
  await db.init();
  const posts = await db.q('SELECT id, slug, content, author, author_bio FROM posts');
  const pages = await db.q('SELECT id, slug, content FROM pages WHERE slug IN (?, ?, ?, ?)', Object.keys(PAGES));
  const settings = await db.q('SELECT k, v FROM settings WHERE k IN (?, ?, ?, ?)', Object.keys(SETTINGS));
  if (apply) {
    const bk = path.join(process.env.BACKUP_DIR || path.join(require('os').homedir(), 'backups'), `content-before-audit-jan27-${process.env.DB_NAME || 'local'}-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(bk), { recursive: true }); fs.writeFileSync(bk, JSON.stringify({ posts, pages, settings }), { mode: 0o600 }); console.log('backup:', bk);
  }
  const log = [];
  for (const p of posts) {
    const notes = (p.content.match(NOTE) || []).length;
    let c = p.content.replace(NOTE, '');
    if (notes) log.push(`${p.slug}: removed ${notes} [OUR INPUT] note(s)`);
    c = edit(c, POSTS, log, p.slug);
    const who = p.author !== AUTHOR || p.author_bio !== BIO;
    if (who) log.push(`${p.slug}: author "${p.author}" -> ${AUTHOR}`);
    if (apply && (c !== p.content || who)) await db.q('UPDATE posts SET content = ?, author = ?, author_bio = ? WHERE id = ?', [c, AUTHOR, BIO, p.id]);
  }
  for (const pg of pages) {
    const c = edit(pg.content, PAGES[pg.slug], log, 'page ' + pg.slug);
    if (apply && c !== pg.content) await db.q('UPDATE pages SET content = ? WHERE id = ?', [c, pg.id]);
  }
  for (const [label, pairs] of Object.entries(PAGES)) {
    const pg = pages.find((x) => x.slug === label);
    for (const [from, to] of pairs) if (!pg || (!pg.content.includes(from) && !pg.content.includes(to))) log.push(`page ${label}: NOT FOUND (left as is) "${from.slice(0, 50)}…"`);
  }
  for (const [from, to] of POSTS) if (!posts.some((p) => p.content.includes(from) || p.content.includes(to))) log.push(`guides: NOT FOUND (left as is) "${from.slice(0, 50)}…"`);
  const have = Object.fromEntries(settings.map((r) => [r.k, r.v]));
  for (const [k, v] of Object.entries(SETTINGS)) if ((have[k] || '') !== v) log.push(`setting ${k}: "${have[k] || ''}" -> "${v}"`);
  if (apply) await require('./lib/settings').save(SETTINGS);
  const left = apply ? (await db.q('SELECT slug FROM posts')).length && (await db.q("SELECT slug FROM posts WHERE content LIKE '%[OUR INPUT%'")).map((r) => r.slug) : [];
  console.log((apply ? 'APPLIED' : 'DRY RUN (add --apply to change)') + `, ${log.length} change(s):\n` + log.join('\n'));
  if (apply) console.log('guides still holding a note:', left.length ? left.join(', ') : 'none');
  process.exit(0);
})().catch((e) => { console.error('audit content update failed:', e.message); process.exit(1); });
