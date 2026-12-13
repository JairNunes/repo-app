# Request lifecycle

Two sequences: what happens inside the API when an admin creates a service order, and how the customer notification is sent after an order is finalized or delivered.

## Creating a service order

`POST /admin/service-orders`, from the first middleware to the response.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant Mid as Middlewares
    participant Guard as CombinedAuthGuard
    participant UC as CreateServiceOrderUseCase
    participant DB as PostgreSQL
    participant NR as New Relic

    A->>Mid: POST /admin/service-orders with Bearer token and optional X-Correlation-ID
    Mid->>Mid: read the header or generate a UUID v4
    Mid->>Mid: AsyncLocalStorage.run with the correlationId
    Mid->>Mid: set X-Correlation-ID on the response
    Mid->>Guard: canActivate
    Guard->>Guard: verify JWT signature and expiry
    Guard->>Guard: check that the token type is admin
    Guard->>UC: execute with customer document, vehicle, services, parts
    UC->>UC: validate the document and the plate
    UC->>DB: find or create Customer
    UC->>DB: find or create Vehicle
    loop each service and each part
        UC->>DB: read the current price
    end
    UC->>DB: insert ServiceOrder with price snapshots
    DB-->>UC: service order
    UC->>NR: recordCustomEvent ServiceOrderCreated
    UC-->>A: 201 with the order as JSON
    Mid->>NR: log line HTTP request completed, forwarded by the agent
```

Notes:

- "Middlewares" are [`CorrelationIdMiddleware`](../../src/shared/logging/correlation-id.ts) and [`HttpLoggerMiddleware`](../../src/shared/logging/http-logger.middleware.ts), applied to every route in [`app.module.ts`](../../src/app.module.ts), in that order.
- If the request brings `X-Correlation-ID`, the value is reused, which allows propagation between services. Otherwise the middleware generates a UUID v4. The ID stays in `AsyncLocalStorage` for the whole request, so the logger reads it without anything being passed as a parameter.
- The request log line has `method`, `path`, `statusCode` and `responseTime`. Its level follows the status code: `error` for 5xx, `warn` for 4xx, `info` otherwise.
- The use case is [`create-service-order.use-case.ts`](../../src/application/use-cases/create-service-order.use-case.ts). The document (CPF or CNPJ, the Brazilian IDs for people and companies) and the license plate are validated by value objects in [`src/shared/validation`](../../src/shared/validation).
- The New Relic steps only have an effect when the agent is running, which needs `NEW_RELIC_LICENSE_KEY`. Locally the request works the same without it.
- The guard on the admin controllers is [`CombinedAuthGuard`](../../src/shared/guards/combined-auth.guard.ts). It answers 401 to an invalid token and 403 to a valid token of the wrong type (admin only, unless the route lists other types with `@AllowUserTypes`), and it writes `userId` and `userType` to the correlation store. See [ADR 0004](../adr/0004-token-type-authorization.md).

## Notifying the customer

The start diagnosis, finalize and deliver use cases send a `ServiceOrderStatusChanged` custom event. Finalize and deliver also call the notification Lambda:

```mermaid
sequenceDiagram
    participant UC as Finalize or Deliver use case
    participant NC as NotificationClient
    participant LN as Notify Lambda
    participant SNS as SNS topic

    Note over UC: after updateStatus succeeds
    UC->>NC: notifyStatusChange with the payload
    NC->>NC: read the correlation ID and build the headers
    NC-)LN: POST to NOTIFY_LAMBDA_URL with a 3 second timeout
    LN->>SNS: publish
    LN-->>NC: response, ignored
    Note over UC: the response to the admin does not wait for this call
```

Notes:

- The call in [`notification-client.ts`](../../src/shared/services/notification-client.ts) is an RxJS pipeline that is not awaited (fire-and-forget). If the Lambda is slow or down, `catchError` logs a warning and the admin flow continues. The reasoning is in [ADR 0001](../adr/0001-synchronous-http-communication.md).
- If `NOTIFY_LAMBDA_URL` is not set, the client logs a warning and skips the call. This is what happens in the local Docker Compose setup.
- The Lambda and the SNS topic live in [repo-lambda-auth](https://github.com/JairNunes/repo-lambda-auth).
- Known gap: the `Customer` model has no e-mail column, so the payload goes out with an empty `customerEmail`.
