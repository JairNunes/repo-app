# ADR 0004: The token type decides which routes a caller can use

- Status: Accepted
- Date: December 2026

## Context

Two issuers sign JWTs with the same secret ([RFC 0002](../rfc/0002-customer-authentication-strategy.md)): this API signs admin tokens (`type: "admin"`) and the Auth Lambda signs customer tokens (`type: "customer"`). The API verified signature and expiry and stopped there. A review of the code found two gaps:

1. The admin controllers used the plain Passport JWT guard. A customer token, obtained with nothing more than a national ID, was accepted on every `/admin` route. The guard that checks the token type existed but was not applied, and the JWT strategy treated a token without a type as admin.
2. `POST /service-orders/:id/external-update`, the route that stands in for an e-mail link or a webhook, had no authentication. Anyone who knew an order ID could approve, finalize or deliver it.

## Decision

Authorization has two parts, each in the layer that has the information to decide.

**The token type is checked by the guard.** Every protected route uses [`CombinedAuthGuard`](../../src/shared/guards/combined-auth.guard.ts). It accepts admin tokens only, unless the route lists other types with `@AllowUserTypes`. The JWT strategy rejects a token whose type is missing or unknown instead of assuming admin.

| Case | Answer |
|---|---|
| No token, bad signature, expired, no known type | 401 |
| Valid token of a type the route does not accept | 403 |

**Ownership is checked by the use case.** `external-update` now requires a token and accepts both types:

| Caller | Allowed |
|---|---|
| Admin | Any action on any order |
| Customer | `approve` or `reject`, only on an order whose `customerId` is the token subject |

A customer who asks for a shop action (`start-diagnosis`, `finalize`, `deliver`) gets 403. A customer who names an order that belongs to someone else gets 404, the same answer as for an order that does not exist, so the response does not confirm that the ID is real. The controller turns the token into an "actor" and the rule lives in [`update-status-external.use-case.ts`](../../src/application/use-cases/update-status-external.use-case.ts), where the order is loaded anyway.

**Public routes are an explicit list.** A test walks every controller reachable from `AppModule` and fails when a route has no guard and is not on the list (`POST /auth/login`, `GET /health`, `GET /service-orders/:id/status`).

## Consequences

- A customer token is useless on `/admin` routes. This was the intent of RFC 0002 and is now enforced.
- To approve a quote from an e-mail link, the customer has to log in by national ID first. That is one more step than a link that works on its own.
- There is no machine caller today. A real webhook integration would need its own credential (see the alternatives), because an admin token is tied to a person.
- Log records of protected routes now carry `userId` and `userType`, which the guard writes to the correlation store.
- `GET /service-orders/:id/status` stays public and asks for the customer's document number. A document number is not a secret, so this protects against guessing order IDs and little else. It returns only the status, the plate and a date.

## Alternatives considered

- **A signed link token for the e-mail.** An HMAC over order ID, action and expiry would let the customer approve with one click and no login. It is the better experience, and it needs an issuer, an expiry policy and single-use storage. Not built: nothing sends that e-mail yet (`Customer` has no e-mail column).
- **An API key for webhooks.** A second kind of credential to issue, store and rotate, for a caller that does not exist yet.
- **Removing the route.** The admin routes already cover the same transitions, but then a customer could not approve a quote at all.
- **Roles and permissions with a library (CASL or similar).** Two caller types and one mixed route do not justify it.

## Implementation status

Checked against the code when this record was written:

- The six admin controllers use `CombinedAuthGuard`. The plain `JwtAuthGuard` was removed.
- [`jwt.strategy.ts`](../../src/modules/auth/jwt.strategy.ts) rejects tokens without a subject or a known type.
- Tests: [`combined-auth.guard.spec.ts`](../../src/shared/guards/combined-auth.guard.spec.ts) and [`jwt.strategy.spec.ts`](../../src/modules/auth/jwt.strategy.spec.ts) (unit), [`service-orders.authorization.spec.ts`](../../src/modules/service-orders/service-orders.authorization.spec.ts) (HTTP, real guard and use case, fake repositories) and [`route-protection.spec.ts`](../../src/shared/guards/route-protection.spec.ts) (the list of public routes).
- [`test/app.e2e-spec.ts`](../../test/app.e2e-spec.ts) checks the same rules against the whole application and a real database: a customer token on an admin route, an external update without a token, another customer's order, a shop action, and a customer approving their own quote. CI does not run that suite, it has to be run by hand.
