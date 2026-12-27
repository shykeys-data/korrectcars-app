# 0004. Public pages rendered as full HTML on the server

Status: Accepted · recorded 27 Dec 2026

## Context

Buyers find cars through Google and, more and more, through AI assistants. Many crawlers, and some AI fetchers, do not run JavaScript. The account areas (staff, dealer, buyer) are behind sign-in and need no indexing.

## Decision

`server/render.js` builds every public page (cars, hubs, price guides, sellers, blog) as complete HTML: title, description, structured data, readable content, and the page data embedded for React to pick up. React then takes over in the browser. Signed-in areas render in React only.

## Why

- Search engines and AI assistants read the full content of every car and guide.
- Pages show content before JavaScript loads, which helps slow mobile networks.
- One Node process serves both, with no separate rendering server.

## Costs

- Each public page's content is described twice: in `render.js` and in its React component. Shared copy lives in shared modules (for example `server/lib/pagecopy.js`) to keep them in step.
- Thin pages need care: hubs with fewer than three cars and sold cars carry `noindex` and no ads.

## Revisit when

The public pages need interactions that make keeping two renderers in step too costly; a React server-rendering setup would then replace `render.js`.
