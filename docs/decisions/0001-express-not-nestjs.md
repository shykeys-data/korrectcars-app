# 0001. Express 5 for the API, not NestJS

Status: Accepted · recorded 27 Dec 2026

## Context

The team's playbook names NestJS for the API layer. Korrect Cars is one app, run by one small team, on DirectAdmin's Node.js hosting (LiteSpeed lsnode) with limited memory per account.

## Decision

Use Express 5 with plain modules: one route file per area (`server/routes`), shared checks in `server/lib`, zod schemas for every input (`server/lib/validate.js`).

## Why

- Express starts fast and uses little memory on shared hosting.
- Express 5 passes errors from async routes to the error handler, which covers most of what NestJS's structure adds for an app this size.
- Less framework code means fewer upgrades and a smaller attack surface.

## Costs

- No built-in modules, dependency injection or OpenAPI generation. We keep structure by convention (see `docs/ARCHITECTURE.md`) and will write `openapi.yaml` by hand.
- Express 5 does not accept inline regex in route paths, so we use plain parameters such as `:action` and check them in the handler.

## Revisit when

The API serves more than one app (a mobile app or an embedded partner checkout) or the team grows past three developers.
