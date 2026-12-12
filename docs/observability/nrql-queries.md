# NRQL queries for ad-hoc investigation

A collection of queries for debugging and one-off analysis. Paste them into the New Relic Query Builder.

Some queries read event types that the code does not emit yet (`AuthenticationSuccess`, `AuthenticationFailure`). See the event table in the [observability overview](README.md).

## Volume

```sql
-- Service orders created today vs yesterday
SELECT count(*) FROM ServiceOrderCreated SINCE today COMPARE WITH 1 day ago

-- Peak of service orders in the last week
SELECT max(rate(count(*), 1 hour)) FROM ServiceOrderCreated TIMESERIES 1 hour SINCE 7 days ago

-- Distribution by hour of the day
SELECT count(*) FROM ServiceOrderCreated FACET hourOf(timestamp) SINCE 30 days ago
```

## Performance

```sql
-- p50, p95, p99 per endpoint
SELECT percentile(duration, 50, 95, 99) FROM Transaction FACET name SINCE 1 hour ago

-- Top 10 slowest endpoints
SELECT average(duration) FROM Transaction FACET name SINCE 24 hours ago LIMIT 10

-- Lambda cold starts (only if the Lambda functions report to New Relic)
SELECT count(*), average(duration) FROM AwsLambdaInvocation WHERE coldStart = true SINCE 24 hours ago
```

## Auth

```sql
-- Auth failure rate
SELECT count(*) FROM AuthenticationFailure FACET reason SINCE 24 hours ago

-- CPF login vs e-mail login
SELECT count(*) FROM AuthenticationSuccess FACET type SINCE 7 days ago
```

## Errors

```sql
-- Top errors by correlationId
SELECT uniques(correlationId), latest(error.message) FROM TransactionError SINCE 1 hour ago LIMIT 50

-- Errors grouped by endpoint
SELECT count(*) FROM TransactionError FACET name SINCE 24 hours ago
```

## Database

```sql
-- Slowest queries
SELECT average(duration) FROM Datastore FACET datastore.operation SINCE 1 hour ago LIMIT 20

-- Throughput per table
SELECT count(*) FROM Datastore FACET datastore.target SINCE 1 hour ago
```

## Kubernetes

```sql
-- Restarting pods
SELECT latest(restartCount) FROM K8sContainerSample WHERE namespace='auto-repair-shop' FACET containerName SINCE 30 minutes ago

-- HPA decisions
SELECT max(numReplicas), min(numReplicas) FROM K8sHpaSample WHERE namespace='auto-repair-shop' SINCE 6 hours ago

-- OOMKilled events
SELECT * FROM K8sEvent WHERE reason='OOMKilling' SINCE 24 hours ago
```

## Correlation by correlationId

```sql
-- Replace the value below with the real correlationId
SELECT * FROM Log, Transaction, ServiceOrderCreated, ServiceOrderStatusChanged
WHERE correlationId = '00000000-0000-0000-0000-000000000000'
SINCE 24 hours ago
```

Today only `Log` records carry `correlationId`, so this query returns log lines. The other event types are in the query for when they are tagged too.
