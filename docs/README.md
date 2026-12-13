# Documentation

Design records and operational notes for the Auto Repair Shop API. The project overview is in the [main README](../README.md).

Each ADR and RFC ends with an "Implementation status" section that says where the code matches the decision and where it does not yet.

## Architecture decision records (ADR)

- [ADR 0001: Synchronous HTTP communication between services](adr/0001-synchronous-http-communication.md)
- [ADR 0002: HPA on CPU and memory, 2 to 10 replicas](adr/0002-hpa-on-cpu-and-memory.md)
- [ADR 0003: A single API Gateway in front of everything](adr/0003-single-api-gateway.md)
- [ADR 0004: The token type decides which routes a caller can use](adr/0004-token-type-authorization.md)

## Requests for comments (RFC)

- [RFC 0001: Cloud provider choice](rfc/0001-cloud-provider-choice.md)
- [RFC 0002: Customer authentication by CPF](rfc/0002-customer-authentication-strategy.md)
- [RFC 0003: Observability tool](rfc/0003-observability-tool.md)

## Architecture

- [Request lifecycle](architecture/request-lifecycle.md): sequence diagrams for creating a service order and for the customer notification.
- [Data model](architecture/data-model.md): entity-relationship diagram and the reasons behind it.

## Observability

- [Overview](observability/README.md): what the code sends to New Relic, and what it does not send yet.
- [Dashboards](observability/dashboards): four JSON definitions.
- [Alerts](observability/alerts): three YAML specs.
- [NRQL queries](observability/nrql-queries.md)
- [Kubernetes integration](observability/kubernetes-integration.md)
