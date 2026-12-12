# ADR 0001: Synchronous HTTP communication between services

- Status: Accepted
- Date: May 2026

## Context

The system has four communication points between components:

1. Client to API Gateway: HTTPS, no alternative.
2. API Gateway to the Lambda functions: native AWS integration.
3. API Gateway to the load balancer (NLB) of the EKS cluster: HTTP proxy.
4. The NestJS API to the notification Lambda, when a service order changes status.

Only the last one is a real choice. The options are a direct HTTP call, a queue (SQS), an event bus (EventBridge), or publishing to SNS straight from the API and skipping the Lambda.

## Decision

Everything is synchronous HTTP. No queue and no event bus.

The notification is a fire-and-forget HTTP POST. The API sends the call with a 3-second timeout and continues without waiting for the response. If the Lambda is down, the API logs a warning and the customer still sees the order as `Finalized`.

```ts
this.http.post(this.endpoint, payload, { headers })
  .pipe(timeout(3000), catchError(err => { this.logger.warn(...); return of(null); }))
```

The code is in [`src/shared/services/notification-client.ts`](../../src/shared/services/notification-client.ts).

## Consequences

- The code is direct to read. Whoever wants to understand the flow reads the use case and sees the HTTP call. There is no queue configuration or event source to look up.
- The `correlationId` travels in the request header, so in New Relic the logs can be filtered by `correlationId` to see the original request together with the call to the Lambda.
- The price is silent failure. If the notification Lambda is down, the customer gets no e-mail but the order is marked `Finalized` anyway. The planned mitigation is a `ServiceOrderError` custom event in New Relic that feeds the service order failure alert.
- When to revisit: volume above roughly 1,000 orders per day, lost notifications turning into real complaints, or a second consumer for these events (analytics, CRM). At that point, move to SNS directly or to EventBridge.

## Alternatives considered

- **Publish to SNS directly from the API.** It removes the Lambda hop, but a dedicated notification function was a fixed requirement of the project, so taking it out of the path was not an option.
- **SQS between the API and the Lambda.** It adds automatic retries and a dead-letter queue. The extra moving parts were not justified for a low-volume system where the Lambda cold start is already acceptable.
- **EventBridge.** It would make sense with several consumers, which is not the case.

## Implementation status

Checked against the code when this record was restored:

- The call is made by [`FinalizeServiceOrderUseCase`](../../src/application/use-cases/finalize-service-order.use-case.ts) and [`DeliverServiceOrderUseCase`](../../src/application/use-cases/deliver-service-order.use-case.ts).
- The `ServiceOrderError` event has a method in [`CustomMetricsService`](../../src/shared/observability/custom-metrics.service.ts), but no code path calls it yet. A failed notification is only visible as a warning in the logs.
