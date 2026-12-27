# 0002. MySQL as the database

Status: Accepted · recorded 27 Dec 2026

## Context

The site moved from WordPress, which already ran on the host's MySQL. DirectAdmin includes MySQL and its backups; it offers no managed PostgreSQL.

## Decision

Use MySQL 8 through the `mysql2` driver, with InnoDB tables, `utf8mb4`, prices in whole naira, times in UTC, and numbered migrations in `server/migrations` (never edit one that has shipped).

## Why

- It comes with the hosting at no extra cost and the team already runs it.
- Transactions and foreign keys cover cars, dealers, enquiries and the one-listing-per-VIN register.
- Every hosting provider and VPS image supports it, so the VPS move needs no database change.

## Costs

- The host's MySQL is shared with other customers. On 1 Dec 2026 it hit "Too many connections" and took the site down. The VPS move removes this.
- MySQL returns dates as objects and is stricter than SQLite in some modes, which our SQLite tests can miss (see 0003).

## Revisit when

We need full-text search across many languages or features MySQL lacks; PostgreSQL would then be the first choice.
