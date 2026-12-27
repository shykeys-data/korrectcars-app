# 0003. API tests run on SQLite

Status: Accepted, to revisit · recorded 27 Dec 2026

## Context

The API tests need a database. GitHub's free checks and local machines have no MySQL by default.

## Decision

`server/db.js` switches to SQLite when `DB_DRIVER=sqlite`. The API tests (`npm test`) and browser tests (Playwright, `e2e/serve.js`) run on a fresh SQLite file. Migrations write SQL both databases accept.

## Why

- Tests start in seconds with no setup, on any machine and in GitHub.
- Every push runs the full API and browser suites.

## Costs

- MySQL-only behaviour (date objects, strict modes, locking) shows up only on staging, not in the tests.
- Each migration has to work on both databases.

## Revisit when

Next on the fix plan: add a MySQL 8 service to the GitHub check so the API tests run on both. Keep SQLite for quick local runs.
