# Korrect Cars security rules (Zero Trust)

Korrect Cars trusts no person, device, network or partner by default. Every request proves who is asking and what they may do, every time. These rules apply to staff, dealers, buyers, partners such as Credit Clan, developers and AI agents working on the code.

Last reviewed: 27 Dec 2026. Review every 6 months and after any security incident.

## Reporting a problem

Email info@korrectcars.com with "Security" in the subject. Don't open a public GitHub issue: this repo is public. We reply within 3 working days.

## The rules

### 1. Check every request

- Every API route checks the session itself (`server/lib/security.js`: `requireAuth`, `requireRole`, `requireStaff`). Never trust a page, a hidden field or a header to say who someone is.
- Sessions are signed cookies (`kc_session`): `httpOnly`, `secure` in production, `sameSite=lax`. Staff sessions last 12 hours, others 7 days.
- Changing a user's role, disabling them or resetting their two-step login raises `token_version`, which signs them out everywhere at once.
- Requests that change data must come from our own site (`csrfGuard` checks the Origin header).

### 2. Give the least access that does the job

- Staff roles: `admin`, `sales`, `editor` (`moderator` is the old name for sales). Each route names the roles it allows; anything not named is refused.
- Dealer team roles: the `owner` sees the whole business. Other members see only the car lots they are linked to (`memberLots` in `server/lib/lots.js`).
- Partners get only the data their job needs, through a named endpoint, never database access. A finance partner such as Credit Clan sees a buyer's details only after that buyer asks for finance.
- Hosting access: only the site owner holds the DirectAdmin passwords. A developer gets their own SSH key, removed when the work ends.

### 3. Staff prove who they are twice

- Every staff account must set up two-step codes (`server/lib/totp.js`) before it can open any staff page. The secret is stored encrypted (AES-256-GCM).
- The staff sign-in address (`ADMIN_PATH`) is set only on the server and never written in this public code. It is not a password. The two-step code is the real check.
- Dealers confirm their email and phone with one-time codes before they can list.

### 4. Assume a breach and limit the damage

- Passwords are hashed with bcrypt (cost 12). Unknown emails take the same time to check as real ones, so sign-in doesn't reveal who has an account.
- The whole API is rate-limited (600 requests per 15 minutes per address), with tighter limits on sign-in, codes, emails, Swap listings, offers and messages.
- ID cards, CAC papers and swap papers are saved outside the web folder, in the private upload folder. They are served only to staff, through a checked route.
- Buyer and seller phone numbers are masked in Swap chats (`maskContacts`).
- A strict Content Security Policy with a fresh nonce on every page blocks injected scripts.
- Every database query uses parameters. No query is built by pasting user text.

### 5. Keep secrets off the code

- Database password, JWT secret, encryption key and `ADMIN_PATH` live only in the server's environment (`.htaccess` SetEnv and `.env`), never in Git.
- Never print a secret in logs, error emails, screenshots or chat. Error alerts strip query strings.
- If a secret leaks, change it the same day. Changing the JWT secret signs everyone out.

### 6. Record what happens

- Staff actions go to the audit log (`audit()`): who, what, when.
- Server errors email info@korrectcars.com, at most once every 15 minutes (`server/lib/alerts.js`).
- The uptime monitor watches `/api/health`.

### 7. Be able to recover

- The database is backed up at 2:30am every night, checked, and emailed off the server (`~/deploy/nightly-backup.js`, kept on the server, not in Git).
- Once a month, restore last night's copy into staging to prove it works.
- Each live release keeps a database copy and the previous build, so a bad release can be rolled back.

### 8. Change code safely

- Every change goes to staging first and goes live only after the owner says yes.
- GitHub runs the API and browser tests on every push. A failing check blocks the release.
- Update a dependency with a high or critical advisory within 7 days. Check with `npm audit --omit=dev`.
- AI agents and developers follow these rules too: no secrets in prompts or commits, no sign-ins or CAPTCHAs done on the owner's behalf, no data deleted without the owner's yes.

## Still to do

- Deploy over SSH with a key, so releases no longer depend on a signed-in browser.
- Run the API tests on MySQL in GitHub, not only SQLite.
- Move to a VPS so other customers' traffic on shared hosting can't affect the site.

## Decision records

The big technical choices and why we made them are in [docs/decisions](docs/decisions/README.md).
