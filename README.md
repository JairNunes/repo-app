# Auto Repair Shop API

REST API that runs the service order workflow of an auto repair shop: intake, diagnosis, quote approval, execution and delivery, plus customers, vehicles, services and parts stock.

[![CI](https://github.com/JairNunes/repo-app/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/JairNunes/repo-app/actions/workflows/ci-cd.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)
![NestJS 10](https://img.shields.io/badge/NestJS-10-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Prisma 5](https://img.shields.io/badge/Prisma-5-2D3748?style=flat-square&logo=prisma&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)

## What this project shows

- **Business rules in a domain entity with no framework imports.** [`ServiceOrder`](src/domain/service-orders/service-order.entity.ts) is a state machine with six states. An invalid transition throws a domain error, and one [global filter](src/shared/http/error.filter.ts) maps it to HTTP 422.
- **Use cases depend on ports, not on Prisma.** Repository interfaces sit in [`src/application/ports`](src/application/ports) and are bound to Prisma adapters by injection tokens in [`service-orders.module.ts`](src/modules/service-orders/service-orders.module.ts). Unit tests replace them with mocks ([example](src/application/use-cases/create-service-order.use-case.spec.ts)).
- **A correlation ID follows each request without being passed as an argument.** A [middleware](src/shared/logging/correlation-id.ts) keeps it in `AsyncLocalStorage`, a [Winston format](src/shared/logging/winston.config.ts) adds it to the log lines of that request, and the [notification client](src/shared/services/notification-client.ts) forwards it as a header.
- **A slow dependency does not block the main flow.** The customer notification is an HTTP call that is not awaited and times out after 3 seconds ([code](src/shared/services/notification-client.ts), [ADR 0001](docs/adr/0001-synchronous-http-communication.md)).
- **Health, rollout and scaling rules are in the manifests.** Probes call [`/health`](src/modules/health/health.controller.ts) (database, memory, disk), rolling updates use `maxUnavailable: 0`, and an HPA scales from 2 to 10 pods on CPU and memory ([`k8s/`](k8s)).

## Demo

![Swagger UI of the Auto Repair Shop API](docs/images/swagger.png)

Swagger UI is served at `/docs`, generated from the controllers and DTOs. Main routes:

| Route | Auth | Purpose |
|---|---|---|
| `POST /auth/login` | none | Admin login, returns a JWT |
| `/admin/customers`, `/admin/vehicles`, `/admin/services`, `/admin/parts` | admin JWT | CRUD |
| `POST /admin/service-orders`, then `POST /admin/service-orders/:id/<action>` | admin JWT | Create an order and move it: `start-diagnosis`, `send-for-approval`, `approve`, `reject`, `finalize`, `deliver` |
| `POST /service-orders/:id/external-update` | admin or customer JWT | A customer approves or rejects the quote of their own order. An admin can run any action |
| `GET /service-orders/:id/status?customerDocument=...` | none | A customer checks an order with their document number |

## Architecture

```mermaid
flowchart LR
    client["Client<br/>Swagger UI, Postman, curl"]
    authFn["Auth Lambda<br/>repo-lambda-auth"]
    notifyFn["Notify Lambda<br/>repo-lambda-auth"]
    db[("PostgreSQL")]
    nr["New Relic"]
    subgraph api["NestJS API, this repository"]
        direction TB
        http["HTTP layer<br/>controllers, DTO validation, JWT guard, middlewares"]
        app["Application layer<br/>use cases and repository ports"]
        domain["Domain layer<br/>ServiceOrder entity and status rules"]
        infra["Infrastructure layer<br/>Prisma repositories"]
        http --> app
        app --> domain
        infra -.->|"implements ports"| app
    end

    client -->|"REST with Bearer JWT"| http
    client -->|"customer login by national ID"| authFn
    authFn -->|"reads Customer"| db
    infra --> db
    app -->|"POST on finalize and deliver"| notifyFn
    http -.->|"traces and JSON logs"| nr
    app -.->|"custom events"| nr
```

- A controller in `src/modules` validates the DTO and calls a use case in `src/application`. The use case loads data through repository ports, applies the rules of the entity in `src/domain`, and saves through the Prisma adapters in `src/infrastructure`.
- Two issuers sign JWTs with one shared secret: this API for admins (`type: admin`) and the Auth Lambda for customers (`type: customer`). [`jwt.strategy.ts`](src/modules/auth/jwt.strategy.ts) verifies both, and [`CombinedAuthGuard`](src/shared/guards/combined-auth.guard.ts) decides per route which type gets in: admin only, unless the route says otherwise ([ADR 0004](docs/adr/0004-token-type-authorization.md)).
- When an order is finalized or delivered, the API posts the status change to the Notify Lambda and does not wait for the answer.
- On AWS the same image runs on EKS behind a Network Load Balancer ([`k8s/app-deployment.yaml`](k8s/app-deployment.yaml)), with PostgreSQL on RDS. Locally, Docker Compose runs the API and PostgreSQL.
- Sequence diagrams and the data model are in [`docs/architecture`](docs/architecture).

## Tech stack

- **Runtime and framework:** Node.js 20, TypeScript 5, NestJS 10 on Express, class-validator, Swagger
- **Data:** PostgreSQL 16, Prisma 5
- **Auth:** Passport JWT, bcrypt
- **Observability:** Winston logs, New Relic APM agent, `@nestjs/terminus` health checks
- **Delivery and tests:** multi-stage Docker image, Kubernetes manifests with HPA, GitHub Actions, Jest, Supertest

## Run it locally

Requires Docker with Compose.

```bash
cp .env.example .env                         # then edit .env: set JWT_SECRET and ADMIN_PASSWORD
docker compose up --build                    # API on port 3000, PostgreSQL on port 5432
docker compose exec app node prisma/seed.js  # in a second terminal: admin user and sample data
```

- Compose reads `JWT_SECRET` and `ADMIN_PASSWORD` from `.env` and refuses to start without them ([`docker-compose.yml`](docker-compose.yml)).
- The API container applies the Prisma migrations when it starts ([`Dockerfile`](Dockerfile)). The seed clears existing business data before it inserts.
- Swagger UI: http://localhost:3000/docs. Health check: http://localhost:3000/health.
- To call protected routes, send `POST /auth/login` with the `ADMIN_EMAIL` from `docker-compose.yml` and your `ADMIN_PASSWORD`, then send the token as `Authorization: Bearer <token>`. A Postman collection is in [`postman/`](postman).
- For hot reload, run only the database in Docker (`docker compose up -d db`), then `npm install`, `npx prisma migrate deploy` and `npm run start:dev`.

## Tests

```bash
npm test          # unit tests, no database needed
npm run test:cov  # unit tests with coverage
npm run test:e2e  # HTTP tests against a real database
```

- **Unit:** 17 spec files next to the code: the domain entity, every use case, the document and plate value objects, the correlation ID middleware, the auth guard and the JWT strategy. Repositories are mocked.
- **Authorization:** [`service-orders.authorization.spec.ts`](src/modules/service-orders/service-orders.authorization.spec.ts) sends real HTTP requests through the guard, the JWT strategy and the use case, with fake repositories. [`route-protection.spec.ts`](src/shared/guards/route-protection.spec.ts) walks every controller and fails when a route has no guard and is not on the list of public routes. Both run with `npm test`.
- **Coverage gate:** Jest fails below 60% lines, functions and statements or 40% branches over `domain/`, `application/` and `shared/` ([`package.json`](package.json)). CI runs with `--coverage`.
- **End to end:** [`test/app.e2e-spec.ts`](test/app.e2e-spec.ts) starts the whole app with Supertest, walks an order from creation to delivery and checks what a customer token can and cannot do. It needs a migrated and seeded PostgreSQL and deletes business data, so use a throwaway database. CI does not run it.
- **Smoke:** [`scripts/e2e-smoke.sh`](scripts/e2e-smoke.sh) checks a deployed environment with `curl` and `jq`.

## Project structure

```text
src/
  domain/           ServiceOrder entity and status enum
  application/      use cases and repository ports
  infrastructure/   Prisma service and repository adapters
  modules/          NestJS modules: controllers, DTOs, auth, health, metrics
  shared/           logging, guards, error filter, value objects, New Relic wrapper, notification client
prisma/             schema, migration, seed
test/               end-to-end spec
k8s/                namespace, config map, secret template, deployment, service, HPA
infra/              older Terraform for a self-contained deploy with PostgreSQL in the cluster
docs/               ADRs, RFCs, architecture notes, observability assets
postman/            Postman collection
scripts/            smoke test for a deployed environment
.github/workflows/  CI/CD pipeline
```

## Design decisions and trade-offs

- **Synchronous HTTP, no queue** ([ADR 0001](docs/adr/0001-synchronous-http-communication.md)). The flow is easy to read and trace. The cost: a failed notification is logged and lost, there is no retry.
- **One JWT secret shared by two issuers** ([RFC 0002](docs/rfc/0002-customer-authentication-strategy.md)). No identity provider to run. The cost: rotating the secret touches two deployments, and customer login by national ID has no second factor.
- **Authorization in two layers** ([ADR 0004](docs/adr/0004-token-type-authorization.md)). The guard checks the token type per route and the use case checks that a customer acts on their own order. A test fails when a route is added without a guard and is not on the list of public routes. The cost: a customer has to log in before approving a quote from an e-mail link.
- **Price snapshots in integer cents.** Each order line copies the unit price when the order is created ([`schema.prisma`](prisma/schema.prisma)), so a later price change does not alter existing orders. The cost: totals are stored, not derived.
- **HPA on CPU and memory** ([ADR 0002](docs/adr/0002-hpa-on-cpu-and-memory.md)), **one API Gateway for Lambdas and API** ([ADR 0003](docs/adr/0003-single-api-gateway.md)), **AWS** ([RFC 0001](docs/rfc/0001-cloud-provider-choice.md)) and **New Relic** ([RFC 0003](docs/rfc/0003-observability-tool.md)) each have a record with the alternatives. Index: [`docs/README.md`](docs/README.md).

Known limits:

- `GET /service-orders/:id/status` is public. The order ID and the customer's document number are enough to read the status of an order.
- Approving a quote decrements stock and changes the status inside `prisma.$transaction`, but the repositories do not use the transaction client, so the two writes are not atomic. This is also where a use case imports `PrismaService` directly.
- `Customer` has no e-mail column, so the notification payload carries an empty `customerEmail`.
- Liveness and readiness share `/health`, which includes the database check, so a database outage also restarts pods.

## CI/CD

- **On push and pull request:** in [`ci-cd.yml`](.github/workflows/ci-cd.yml), the `build-and-test` job installs dependencies, applies the migrations to a PostgreSQL service container, then runs lint, unit tests with coverage, and the build.
- **Manual only:** the jobs that build and push the image to Amazon ECR and deploy to Amazon EKS run only when the workflow is started by hand (`workflow_dispatch`) with the `deploy` input set to true. The AWS environment is not kept running, so nothing is deployed on push.

## Related repositories

| Repository | What it holds | How this API uses it |
|---|---|---|
| [repo-lambda-auth](https://github.com/JairNunes/repo-lambda-auth) | Customer login by national ID and the notification Lambda | Verifies its JWTs with the shared `JWT_SECRET`; posts status changes to `NOTIFY_LAMBDA_URL` |
| [repo-infra-k8s](https://github.com/JairNunes/repo-infra-k8s) | Terraform for VPC, EKS and ECR | The pipeline pushes the image to its ECR repository and deploys to its cluster; it also creates the `app-secrets` Secret the pods read |
| [repo-infra-db](https://github.com/JairNunes/repo-infra-db) | Terraform for RDS PostgreSQL | Connects through `DATABASE_URL` |

## Context

Started as a capstone project for a postgraduate program in software architecture (FIAP, 2026). I keep it public as a sample of how I design and build.

## License

MIT. See [LICENSE](LICENSE).
