# ADR 0003: A single API Gateway in front of everything

- Status: Accepted
- Date: May 2026

## Context

External traffic has two destinations: the Lambda functions (`/auth/cpf`, `/notify/status-change`) and the NestJS API on EKS (`/admin/*`, `/service-orders/*`, `/health`, `/docs`). The question is whether each destination gets its own API Gateway or one gateway serves both.

## Decision

One AWS API Gateway HTTP API with two kinds of integration. The Lambda routes use `AWS_PROXY`. The EKS routes use `HTTP_PROXY` pointing to the NLB of the cluster.

| Path | Integration | Destination |
|---|---|---|
| `POST /auth/cpf` | AWS_PROXY | Auth Lambda |
| `POST /notify/status-change` | AWS_PROXY | Notify Lambda |
| `ANY /admin/{proxy+}` | HTTP_PROXY | NLB of the EKS cluster |
| `ANY /service-orders/{proxy+}` | HTTP_PROXY | NLB of the EKS cluster |
| `GET /health`, `GET /docs` | HTTP_PROXY | NLB of the EKS cluster |

The API Gateway is created by the SAM template of `repo-lambda-auth`. `repo-infra-k8s` references the ID exported by CloudFormation and adds the HTTP routes with Terraform.

## Consequences

- There is provisioning coupling between the repositories. `repo-lambda-auth` creates the gateway and `repo-infra-k8s` has to import its output. The order matters:
  1. `repo-infra-db`: RDS.
  2. `repo-lambda-auth`: gateway and Lambdas.
  3. `repo-infra-k8s`: cluster, plus the HTTP routes on the existing gateway.
  4. `repo-app`: the pipeline builds the image, pushes it to ECR and runs `kubectl apply`.
- It adds 20 to 50 ms of latency (client, API Gateway, NLB, pod). This is an estimate, and it does not matter at this scale.
- Rate limiting, CORS and logging are centralized at the edge.
- A custom domain (Route 53 plus ACM) is easy to add later and is out of scope. The same goes for WAF.

## Alternatives considered

- **Two gateways, one per destination.** No coupling between repositories, but the client has to know two URLs (worse for Postman and for demos), CORS and rate limiting are configured in two places, and the cost doubles (still inside the free tier, but double).
- **NLB exposed directly, without an API Gateway.** It does not meet the project requirement of an API gateway in front of the system.

## Implementation status

Checked against the code when this record was restored:

- The HTTP API and the two Lambda routes are defined in `template.yaml` of [repo-lambda-auth](https://github.com/JairNunes/repo-lambda-auth).
- The `HTTP_PROXY` routes to the NLB are not in the Terraform code of [repo-infra-k8s](https://github.com/JairNunes/repo-infra-k8s), so that part of the decision is not reproducible from code.
- The route table above does not list `POST /auth/login`, the admin login that this API also serves. [`scripts/e2e-smoke.sh`](../../scripts/e2e-smoke.sh) calls it through the gateway URL.
