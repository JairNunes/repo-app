# Observability

The API reports to New Relic. The choice of tool is recorded in [RFC 0003](../rfc/0003-observability-tool.md). This folder holds:

- [`dashboards/`](dashboards): JSON definitions of the four dashboards.
- [`alerts/`](alerts): the three alerts, written as YAML specs.
- [`nrql-queries.md`](nrql-queries.md): ad-hoc queries for investigation.
- [`kubernetes-integration.md`](kubernetes-integration.md): how to install `nri-bundle` on the cluster.

None of these files contains an account ID, an API key or a license key.

## What is wired in the code

**APM agent (Node.js).** The `newrelic` package, configured in [`newrelic.js`](../../newrelic.js). The container starts with `node -r newrelic dist/src/main` ([`Dockerfile`](../../Dockerfile)). The license key comes from the `NEW_RELIC_LICENSE_KEY` environment variable. Distributed tracing is on and SQL is recorded obfuscated.

**Log forwarding.** Enabled in `newrelic.js` (`application_logging.forwarding.enabled`). In production the Winston logs are JSON ([`winston.config.ts`](../../src/shared/logging/winston.config.ts)). A Winston format adds `correlationId` to the lines written inside a request context. The request log line adds `method`, `path`, `statusCode`, `responseTime` and `userAgent` ([`http-logger.middleware.ts`](../../src/shared/logging/http-logger.middleware.ts)).

**Custom events.** Sent by [`CustomMetricsService`](../../src/shared/observability/custom-metrics.service.ts):

| Event | Emitted today | Where |
|---|---|---|
| `ServiceOrderCreated` | Yes | `CreateServiceOrderUseCase` |
| `ServiceOrderStatusChanged` | Yes, for three transitions | start diagnosis, finalize, deliver |
| `AuthenticationSuccess`, `AuthenticationFailure` | No | method exists, nothing calls it |
| `ServiceOrderError` | No | method exists, nothing calls it |

**Kubernetes integration.** The `nri-bundle` Helm chart covers nodes, pods, cluster events and container logs through Fluent Bit. Setup is in [`kubernetes-integration.md`](kubernetes-integration.md).

**Deployment markers.** The `deploy-eks` job in [`ci-cd.yml`](../../.github/workflows/ci-cd.yml) calls the New Relic API at the end of a deploy to mark the release, when the `NEW_RELIC_API_KEY` and `NEW_RELIC_APP_ID` secrets are set. This lets a regression in APM be matched to a specific deploy.

## Dashboards

| Dashboard | File |
|---|---|
| Service order volume | [`dashboards/01-service-order-volume.json`](dashboards/01-service-order-volume.json) |
| Average time per status | [`dashboards/02-time-per-status.json`](dashboards/02-time-per-status.json) |
| Errors and failures | [`dashboards/03-errors-and-failures.json`](dashboards/03-errors-and-failures.json) |
| Kubernetes resources | [`dashboards/04-kubernetes-resources.json`](dashboards/04-kubernetes-resources.json) |

The files were written to be imported through the New Relic UI or with Terraform. They carry no account ID, so set your own account when importing. Display titles are in English. The NRQL queries are unchanged from the original files, so a few column aliases inside them are still in Portuguese.

## Alerts

| Alert | Threshold | Severity | File |
|---|---|---|---|
| Service order failure | `ServiceOrderError` > 0 in 5 minutes | Critical | [`alerts/01-service-order-failure.yaml`](alerts/01-service-order-failure.yaml) |
| High latency | p95 > 2s for 5 minutes | Warning | [`alerts/02-high-latency.yaml`](alerts/02-high-latency.yaml) |
| Health check failed | Synthetic monitor on `/health` != 200 for 2 minutes | Critical | [`alerts/03-health-check.yaml`](alerts/03-health-check.yaml) |

The YAML files describe each alert (query, threshold, duration, severity) as a readable spec. They are not in a format that New Relic imports. Create the conditions in the UI following them.

## Limits

- The service order failure alert and the "Integration failures" and "Auth" widgets depend on events that the code does not emit yet (see the table above), so they stay empty.
- `ServiceOrderStatusChanged` is sent without `durationMinutes`, so the first widget of the time-per-status dashboard has no data.
- Only log records carry `correlationId`. Custom events and transactions are not tagged with it.
- `userId` and `userType` are in the log records of protected routes, written by `CombinedAuthGuard`. Records of public routes have neither.

## Initial setup

1. Create a New Relic account.
2. Get a license key (Settings, API keys, Ingest license).
3. Get a user API key (Settings, API keys, User key).
4. After the first deploy, get the App ID (Explorer, APM, the app, in the URL).
5. Store them as GitHub Secrets: `NEW_RELIC_LICENSE_KEY`, `NEW_RELIC_API_KEY`, `NEW_RELIC_APP_ID`.
6. Import the four dashboards (Dashboards, Import, JSON).
7. Create the alerts following [`alerts/`](alerts).
