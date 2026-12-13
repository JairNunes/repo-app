# RFC 0002: Customer authentication by CPF

- Status: Accepted
- Date: May 2026
- Author: Jair Nunes

CPF is the Brazilian national ID number for individuals.

## Context

A fixed requirement of the project: customers authenticate through a serverless function, using their CPF. The API already has an admin login with e-mail and password, built on Passport and JWT.

The new flow has to receive the CPF, validate it, check that the customer exists in the database and return a token. It also has to coexist with the admin authentication that is already running.

## Options considered

**Standalone Lambda that issues a JWT.** The customer sends the CPF. The Lambda validates it, queries the `Customer` table in RDS and signs a JWT with the same `JWT_SECRET` the main API uses. The payload carries `type: "customer"` to tell it apart from an admin token.

**Lambda plus AWS Cognito.** Cognito issues the token. The Lambda works as a custom auth challenge that validates the CPF before Cognito lets the user in. It is the more complete option, but it adds a user pool, an identity pool, app clients and a hosted UI to manage.

**Lambda Authorizer (REQUEST type).** The Lambda becomes the authorizer of the API Gateway. It receives the token on every request and answers allow or deny. It does not issue any token.

## Decision

A standalone Lambda that issues the JWT.

Cognito is overkill here: there is no MFA, no e-mail confirmation and no hosted UI in scope. For a project of this size it costs more than it gives: more complexity, less clarity. A Lambda Authorizer only authorizes and does not issue tokens, and the requirement was a serverless function that issues the token.

Sharing `JWT_SECRET` between the API and the Lambda is what makes everything fit without contortions. The API already validates JWTs with Passport, so it is enough to extend the strategy to read the `type` field from the payload. A combined guard (`CombinedAuthGuard`) reads `type` and decides whether a route accepts admin, customer or both. The default is admin, which preserves the behavior that already existed.

There is no refresh token and no MFA. The token expires in 24 hours and the customer sends the CPF again. In a real production system I would send an SMS or OTP before issuing the token and add rate limiting per CPF at the API Gateway. Both are explicitly out of scope.

## Consequences

- The main API gains `CombinedAuthGuard` in `src/shared/guards/`, and `jwt.strategy.ts` reads one more field from the payload.
- `auth.service.ts` now signs admin tokens with `type: "admin"`, for consistency.
- The Lambda lives in `repo-lambda-auth` next to the notification Lambda. Good cohesion: both are the serverless part of the system.
- The secret is managed in the GitHub Secrets of both repositories. Rotating it means updating both places.
- For production, consider KMS (asymmetric keys) or a JWKS endpoint.

## Implementation status

Checked against the code when this record was restored:

- [`jwt.strategy.ts`](../../src/modules/auth/jwt.strategy.ts) reads `type` and `cpf` from the payload, and [`auth.service.ts`](../../src/modules/auth/auth.service.ts) signs admin tokens with `type: "admin"`.
- [`CombinedAuthGuard`](../../src/shared/guards/combined-auth.guard.ts) and its `@AllowUserTypes` decorator are applied to every admin controller since December 2026, so admin routes answer 403 to a token with `type: "customer"`. Until then the controllers used a guard that checked only signature and expiry. The details are in [ADR 0004](../adr/0004-token-type-authorization.md).
