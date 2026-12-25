# Korrect Cars

[![CI](https://github.com/shykeys-data/korrectcars-app/actions/workflows/ci.yml/badge.svg)](https://github.com/shykeys-data/korrectcars-app/actions/workflows/ci.yml)
![Node 22](https://img.shields.io/badge/Node-22-339933?logo=node.js&logoColor=white)
![Express 5](https://img.shields.io/badge/Express-5-000000?logo=express)
![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![MySQL](https://img.shields.io/badge/MySQL-4479A1?logo=mysql&logoColor=white)
![TypeScript checked](https://img.shields.io/badge/TypeScript-checked-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-e2e-2EAD33?logo=playwright&logoColor=white)
![API tests](https://img.shields.io/badge/API%20tests-96-2EAD33)
![Docker](https://img.shields.io/badge/Docker-compose-2496ED?logo=docker&logoColor=white)

**Live: [korrectcars.com](https://www.korrectcars.com)**, a car marketplace for Nigeria, run from Lagos. Buyers pay cash, pay in instalments through credit partners ("Pay Small Small"), or swap their car with another owner. Korrect Cars and verified partner dealers list on the same site.

I rebuilt it from WordPress into a custom Node.js, Express, React and MySQL app, and I run it in production: real stock, real buyer enquiries, staging before every release.

| Home page | Pay Small Small calculator |
| --- | --- |
| ![Korrect Cars home page](docs/screenshots/home.jpg) | ![Pay Small Small instalment calculator](docs/screenshots/pay-small-small.jpg) |

## At a glance

- **Marketplace:** Korrect Cars' own stock plus partner dealers and private sellers anywhere in Nigeria. Each seller works in their own account, with owner, manager and lister roles, and three trust levels (Verified Dealer with CAC papers, Verified Seller with ID, Private Seller checked car by car).
- **Three ways to buy:** cash, Pay Small Small instalments, and Korrect Swap (owner to owner, with Korrect Cars in the middle).
- **One live listing per car:** the VIN register blocks a second seller from listing a car that is already live, and photo fingerprints flag the same photos posted by two sellers.
- **Seller sign-in that adapts to risk:** an emailed code when the browser is new, after 3 wrong passwords, or from outside Nigeria; throw-away email addresses refused at sign-up.
- **Price guides and model hubs:** 42 staff-checked price guides ("2015 Toyota Camry price in Nigeria") with sources and dates, plus brand, model and city pages built from live stock.
- **Data for sellers:** views, WhatsApp taps and buyer requests per car, searches that found nothing, and a monthly report email to every seller.
- **Paid boosts:** Paystack checkout confirmed by a signed webhook, with plans from 7 days to a year.
- **Staff console:** cars, leads, seller checks, reported listings, boosts and site settings, behind a private address and two-step sign-in.
- **Search and AI search:** server-rendered pages, JSON-LD for every car, a sitemap, `llms.txt` and IndexNow.
- **Checks on every push:** TypeScript over the server code, 96 API tests and Playwright browser tests on a phone and a desktop screen, plus a Docker start-up test.
- **18 numbered database changes** in `server/migrations`, run at start-up under a lock so two app processes never apply one twice.

## How it fits together

```mermaid
flowchart LR
  B[Buyer's phone or laptop] --> CF[Cloudflare<br/>cache for assets]
  CF --> N[Node.js + Express 5<br/>on LiteSpeed]
  N -->|first visit| R[render.js<br/>full HTML + JSON-LD<br/>+ boot data]
  R --> B
  B -->|React app takes over| API[/api routes<br/>zod-checked/]
  API --> DB[(MySQL<br/>one data layer,<br/>SQLite in tests)]
  API --> UP[Photos: public<br/>Papers and IDs: private,<br/>staff only]
  API --> M[Email: alerts,<br/>codes, leads]
  S[Staff console<br/>private address + 2FA] --> API
```

A request for a page gets complete HTML first (`server/render.js`), so search engines, AI assistants and slow phones see every car, price and spec without running any JavaScript. The React app then loads and takes over. All writes go through `/api`, where Zod checks every body and the session decides which seller's data a request may touch.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the full map: business rules, every folder, how a request flows, and how to find and fix a bug.

## Engineering decisions

- **MySQL, with SQLite in tests.** The host offers MySQL, so production uses it. `server/db.js` runs the same SQL on Node's built-in SQLite for tests, so the 96 API tests need no database server.
- **Seller data stays apart in one place.** Seller routes take the seller account from the signed-in session, never from the request, and add `dealer_id = ?` to every query and update. A test signs in as one seller and tries to read, edit and sell another seller's car; each attempt must return 404.
- **One live listing per VIN.** A unique register sits under every listing (`server/lib/registry.js`), and the database itself refuses a second live row for the same car, so two saves at the same moment cannot both win. A second seller who tries gets a `VIN_TAKEN` refusal. VIN and Japanese chassis numbers also fill the car form (make, model, trim, engine, gearbox, drive, safety features).
- **Duplicate photos.** Each car photo gets a 64-bit difference hash (`server/lib/phash.js`), which stays nearly the same after resizing or recompression, so staff can spot one car listed by two sellers with the same pictures.
- **Sign-in checks that scale with risk.** Sellers sign in with a password as usual; `server/lib/stepup.js` adds an emailed 6-digit code for a new browser, after repeated wrong passwords, or for a sign-in from outside Nigeria. A password reset signs every other device out. Staff use TOTP two-step sign-in behind a private console address.
- **Payments the server can trust.** Boost payments go through Paystack checkout, and a plan switches on only when Paystack's signed webhook confirms it; the browser's word is never enough.
- **Contact numbers.** A partner's own number appears on their car page and seller page only. List pages carry Korrect Cars' number, and the WhatsApp button on a partner's card looks the number up when tapped (`/api/wa/:slug`), so list pages never hold a seller's number. A sitemap-wide scan in November 2026 found the leak this fixes; a test now guards it.
- **A slow shared database host.** The host sometimes stalls for 10 to 25 seconds on the smallest query. `server/lib/memo.js` keeps the public car list, filters and latest posts in memory: a fresh copy is used as is, an older one is served at once while a single refresh runs in the background, and any change through the API clears it.
- **Scheduled work with no cron.** Monthly seller reports go out from the app itself: it checks at most once an hour while serving visitors, and a row per seller and month is written before the email, so two copies of the app never send the same report twice.
- **Small database pools.** The host allows 8 connections per database user and LiteSpeed can run several copies of the app. Each copy keeps 2 connections, retries "too many connections" twice, and closes its pool on shutdown. `scripts/restart-app.sh` waits for the new copy before stopping old ones.
- **One Pay Small Small formula.** The browser and the server share one rule (minimum deposit from Settings, 24 months for the headline figure), so cards, car pages, search results and `llms.txt` always show the same estimate, with the total paid and the extra over the cash price.
- **Privacy in the numbers.** Car views, search counts and WhatsApp taps leave out bots, staff and sellers looking at their own cars, count each visitor once a day, and store nothing personal (`server/lib/views.js`, `server/lib/insights.js`).
- **TypeScript checking without a rewrite.** `tsconfig.json` turns on `checkJs` over the server's JavaScript, with types for what the middleware adds to requests (`server/types/express.d.ts`). The site gets type checks in CI while the live code stays as it is.
- **Releases.** Every change goes to a private staging copy first, then live. The live database is backed up before each update, and commits made on the server are GPG-signed.

## Search and AI search

- Every public page arrives as full HTML with a unique title, description, canonical link and Open Graph tags.
- Car pages carry `Car` structured data (price, year, mileage when known, engine); dealers carry `AutoDealer`; guides carry `BlogPosting`; FAQs carry `FAQPage`.
- `/llms.txt` gives AI assistants a plain summary of the business, the stock and the Pay Small Small rule, from the same data as the pages.
- New and changed cars go to search engines through IndexNow; the sitemap leaves out empty categories until a car arrives.
- Price guides refuse a price range without a source and a date checked (`server/lib/price-guides.js`), and say which figures are tokunbo and which are Nigerian used.
- Thin pages stay out of Google: category and budget pages are offered to search only from 10 cars in stock, city pages need cars in 2 or more states, a city page with no car redirects to its hub, and sold cars are `noindex` with no ads.
- Guide covers are drawn on the server from one template (`server/lib/covers.js`), so every cover is original, in sizes for the site, Instagram and Reels.

## Features in detail

<details>
<summary>Every feature, with the file that holds it</summary>

- **Car listings** with search, imported from the old WordPress site
- **Homepage by category:** rows for New arrivals, Featured, Under ₦20m, SUVs, Sedans, Premium (₦30m+), Electric & hybrid and Recently sold. A row only appears when it has at least 3 cars, and one car shows in at most 2 rows
- **Category pages** at `/cars/<category>` (for example `/cars/suv`, `/cars/under-20-million`), each with its own title, intro, price answer and structured data for Google and AI assistants
- **"Recommended" order** on Cars for sale (the default): a shuffle that is different for each visitor and changes daily, so every car gets seen, not only the most expensive ones. New arrivals (last 21 days) and featured cars get a head start; sold cars always go last. The other sorts (price, year, recently added) are still in the Sort menu
- **Pay Small Small:** an instalment calculator (40% minimum deposit, 6 to 48 month terms) and a 3-step application sent to credit partners
- **Korrect Swap:** peer-to-peer car exchange, with private document uploads visible only to staff
- **Accounts** with email verification, plus two-factor login (TOTP)
- **Dealer logos:** dealers add a logo when they register their business or later from My seller page (owner or manager; JPG, PNG or WEBP under 2 MB, checked by its real bytes). It shows on their public seller page and in its AutoDealer structured data; staff can take one down from Sellers to review
- **Saved-car alerts:** signed-in buyers get an email when a car they saved drops in price (by ₦50,000 or more, never twice for the same price), gets new photos (at most weekly) or is sold (once, with up to 3 similar cars). The seller who made the change is not emailed; buyers switch it off in Account > Saved cars (`server/lib/car-alerts.js`, migration 012)
- **Recently viewed:** the homepage shows up to 4 cars the visitor opened (still for sale, newest first), kept in their browser only (`kc-viewed`, max 12). A swipe row on phones; a Clear button empties it
- **Save-search prompt:** on a filtered car list, a small card offers an email alert after 20 seconds or a long scroll. It shows once per search per visit, never over the cookie bar, and "No thanks" hides it for the visit. Signed-out visitors sign in and come back with `?kcsave=1`, which saves the search for them (`SaveSearchPrompt` in `client/src/pages/Cars.jsx`)
- **Installable site (PWA):** `/manifest.webmanifest` (`server/lib/pwa.js`), app icons in `client/public/img/icons`, and a service worker (`client/sw.js`, built into `dist/sw.js` with the build version, served `no-cache`). The worker keeps code and fonts, up to 120 photos and the last 30 public pages for offline use, shows `offline.html` otherwise, and never touches `/api`, sign-in, account, dealer or staff pages. Interested visitors (3 minutes on the site, 3 pages this visit, or a return visit on another day) get an "Add to home screen" card, and "Get the app" in the phone menu and footer opens it any time. Phones that already have the app are never asked: opening from the icon, Chrome's installed-app check (`related_applications`), the install event, or "I've added it" on iPhone all set `kc-installed`, which hides the card and the links: an Install button on Android and desktop Chrome, the Share steps on iPhone Safari. Once a visit, never over the cookie bar or save-search card, 30 days quiet after "Not now". Signing out clears the kept pages (`client/src/components/InstallApp.jsx`)
- **Pay Small Small figures:** one rule everywhere: the headline estimate is the minimum deposit from Settings over 24 months (`bnplFrom` in core.jsx, `bnplPlan` on the server). Every estimate shows the total paid and the extra over the cash price; the FAQ wording quotes the live Settings figures
- **Trust details from Settings:** CAC number, returns policy and what the inspection covers are filled in under Settings and appear in the footer, FAQs and business markup only once set (`settingsFaq` in pagecopy.js). The swap fee is stated as a % of the higher car value everywhere
- **Light car pages (what crawlers and slow phones see):** breadcrumbs, every photo, a Specifications table, a WhatsApp link that names the car, Pay Small Small total, and richer `Car` markup (mileage, engine, owners when given). Search descriptions end on whole sentences
- **Links that leave the site** open in a new tab, everywhere (one rule in `client/src/main.jsx`, and `newTabOutside` in `server/render.js` for the light pages)
- **Admin dashboard** for cars, swaps, content and site settings. Staff can list a car with mileage "To be confirmed" (tick the box under Mileage) while the owner sends a dashboard photo; buyers see "To be confirmed" and no mileage goes into the structured data. Dealers must always enter a number
- **SEO:** server-rendered pages, JSON-LD structured data and an XML sitemap
- **Image handling:** uploads resized and converted to WebP
- **Car addresses with stock numbers:** every car address ends in `-kc<id>`, old addresses answer with a 301, and the page title matches the H1 (migration 017)
- **Price guides** at `/car-prices/<year>-<make>-<model>`: checked price ranges with sources, verified model specs, a Pay Small Small estimate and matching cars for sale (`server/lib/price-guides.js`, migration 018)
- **Brand, model and city hubs** at `/cars/toyota`, `/cars/toyota/camry` and `/cars/toyota/lagos`, with figures worked out from the cars in stock (`server/lib/hubs.js`)
- **Buyer insights:** searches, searches that found nothing and WhatsApp taps per car, shown to the seller (`server/lib/insights.js`, migration 014)
- **Monthly seller reports:** an email on the 1st with last month's views, taps, requests and most-viewed cars; sellers can switch it off (`server/lib/dealer-report.js`, migration 015)
- **Report this listing:** buyers report a car, staff hide it in one click and review it (`server/lib/reports.js`)
- **Boosts:** plans from 7 days to a year, VAT added, a Featured badge and first place in the Recommended order (`server/lib/boosts.js`, `/boost-plans`)
- **Car location:** staff can place a car away from its seller's city (migration 016)

</details>

## Tech stack

| Layer | Tools |
| --- | --- |
| Front end | React 18, esbuild |
| Back end | Node.js, Express 5 |
| Database | MySQL (mysql2); tables are created on first start, later changes are numbered files in `server/migrations` |
| Testing | Node's test runner (API), Playwright (browser), TypeScript `checkJs`, GitHub Actions |
| Security | Helmet, rate limiting, CSRF protection, bcrypt password hashing, JWT sessions, Zod input validation |
| Hosting | DirectAdmin Node.js app (LiteSpeed) behind Cloudflare; Docker Compose for local runs |

## Project structure

- `app.js`: start file for DirectAdmin "Setup Node.js App"
- `server/`: Express API, MySQL data layer, security, server-rendered SEO; `server/lib/categories.js` holds the car categories
- `client/`: React source (`client/src/lib/rank.js` is the Recommended order); build with `node client/build.js` (outputs to `dist/`)
- `seed/`: cars, blog posts and pages imported from the old WordPress site, loaded when the database is empty
- `uploads/public`: car, blog and swap photos; swap papers (staff only) are kept outside the app folder

## Categories and car order

- Categories live in one file, `server/lib/categories.js`, used by both the website and the server (homepage rows, `/cars/<category>` pages, sitemap, `llms.txt` and IndexNow). To add one (for example "7-seaters"), add an entry with a `slug`, `name`, `h1`, `intro`, `faq` question and a `test` that says which cars belong. Set `page: false` for a homepage-only row.
- Category pages with no car in stock (for example Electric & hybrid today) still open, but are marked `noindex` and left out of the sitemap until a car arrives.
- The "Recommended" order is worked out in the browser (`client/src/lib/rank.js`) from a random visitor ID kept in the browser and today's date in Lagos. Pages are sent with `Cache-Control: private, no-cache`, so Cloudflare never serves one visitor's order to another. Search engines see every car in the page HTML regardless of order.
- Links with `?sort=price-desc` (and the other sorts) still work; the default needs no `sort` in the address.

## Running it

**With Docker (one command):** `docker compose up --build`, then open http://localhost:3000. MySQL 8.4 starts alongside the app, and the first start loads the real stock, guides and pages. To try the admin console, add a staff address: `ADMIN_PATH=team-local-1234 docker compose up --build`, then make a staff user with `docker compose exec app node server/tools-make-staff.js <email> admin`.

**Without Docker:**

1. Copy `.env.example` to `.env` and fill in your MySQL details.
2. Install and build: `npm ci` (exact versions from package-lock.json), then `node client/build.js`.
3. Start: `node app.js`.
4. Restart after a deploy with `bash scripts/restart-app.sh <app folder> <site>/api/health`, not only `touch tmp/restart.txt`: LiteSpeed can leave old copies of the app running (old code, open database connections; the host allows 8 per user). The script waits for the new copy to answer, then stops the old ones; the app stops cleanly on SIGTERM.
5. Checks, the same ones CI runs:
   - `npm run typecheck`: TypeScript checks the server's JavaScript (no build step)
   - `npm test`: 96 API tests on a temporary SQLite database (no MySQL or internet needed)
   - `npm run e2e`: Playwright browser tests on a phone and a desktop screen (browse to a car, Pay Small Small sums, sign in)

Real credentials live only in `.env` and server environment variables, never in this repository.

## Deploys and signed commits

- Changes are tested on a private staging copy first, then moved to the live site; the live database is backed up before every update.
- Commits made on the server are signed with the server's GPG key (Korrect Cars Dev, info@korrectcars.com), so GitHub shows them as Verified.
