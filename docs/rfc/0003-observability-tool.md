# RFC 0003: Observability tool

- Status: Accepted
- Date: May 2026
- Author: Jair Nunes

## Context

Two tools were allowed: Datadog or New Relic. One had to be chosen, and it had to cover APM, structured logs, dashboards (service order volume, average time per status, errors), alerts and monitoring of Kubernetes resources.

## Options considered

Free-tier terms below are the ones I found when writing this RFC. Check the vendors for current values.

**New Relic.** Free tier with 100 GB of ingest per month and one free user. Full APM in the free tier. Logs with native forwarding from `nest-winston`. Kubernetes integration through the `nri-bundle` Helm chart. Custom events with `recordCustomEvent`, queryable in NRQL. No limit on dashboards and alerts in the free tier.

**Datadog.** Free tier limited to one monitored host and five dashboards. APM only after the 14-day trial. Logs with 5 days of retention in the free tier. A more polished UI and more mature enterprise features (incident management, security monitoring).

## Decision

New Relic.

Datadog limits the free tier to five dashboards and the project already needs four (volume, time per status, errors, Kubernetes resources). That leaves no room for investigation dashboards. APM in the free tier and 100 GB of ingest comfortably cover the traffic this project generates.

NRQL looks like SQL and is easier to think in when building an ad-hoc dashboard. `nri-bundle` already ships the Prometheus agent, Fluent Bit and kube-state-metrics in a single chart, so there is no need to install four separate things in the cluster.

## Consequences

- The API installs `newrelic` and `nest-winston`.
- `newrelic.js` at the repository root turns on `application_logging.forwarding`, which sends the Winston logs to New Relic Logs.
- The start command becomes `node -r newrelic dist/src/main`.
- `CustomMetricsService` in `src/shared/observability/` wraps the agent and exposes one method per event type (`ServiceOrderCreated`, `ServiceOrderStatusChanged`, `AuthenticationSuccess` and so on).
- The EKS cluster installs `nri-bundle` with Helm. Instructions are in [`../observability/kubernetes-integration.md`](../observability/kubernetes-integration.md).
- The four dashboards are versioned as JSON in [`../observability/dashboards/`](../observability/dashboards) (importable through the UI or Terraform). The three alerts are YAML files in [`../observability/alerts/`](../observability/alerts).
- The license key, the user API key and the app ID go into GitHub Secrets.
- Migrating from New Relic to Datadog later is laborious, because NRQL is not DQL. Keeping the dashboards as JSON helps to document the intent, even though a direct port is not possible.

## Implementation status

Checked against the code when this record was restored:

- Two event types are emitted today: `ServiceOrderCreated` and `ServiceOrderStatusChanged`. The methods for the authentication and error events exist in [`CustomMetricsService`](../../src/shared/observability/custom-metrics.service.ts) but are not called yet. Details are in the [observability overview](../observability/README.md).
