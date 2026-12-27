# 0005. Car lots belong to a dealer, not separate dealers

Status: Accepted · recorded 27 Dec 2026

## Context

Some dealers run several yards, sometimes in different states. They want one account, one verified badge and one team, with each car shown at the yard where it stands.

## Decision

A dealer can add up to 10 car lots (`dealer_lots`, migration 020). Each car may point to one lot (`cars.lot_id`). A lot can have its own phone or WhatsApp number; otherwise the dealer's number is used. Team members can be linked to some lots and then see only those lots' cars; the owner sees all.

## Why

- Verification (CAC papers, phone) happens once, per business.
- Buyers see the right address and number for the car they want.
- Staff can hide one lot without pausing the whole dealer.

## Costs

- Lot addresses are not checked. Buyers can report a wrong place (report reason `place`), and staff can hide the lot.
- Every dealer query has to respect lot scope (`memberLots`), which adds a check to each dealer route.

## Revisit when

A dealer needs more than 10 lots (staff can raise `dealers.lot_limit`), or lots need their own verification.
