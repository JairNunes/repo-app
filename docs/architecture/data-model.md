# Data model

The schema is defined in [`prisma/schema.prisma`](../../prisma/schema.prisma) and created by the migration in [`prisma/migrations`](../../prisma/migrations). It runs on PostgreSQL: a container locally, RDS on AWS.

```mermaid
erDiagram
    User {
        uuid id PK
        string email UK
        string password
        datetime createdAt
    }

    Customer {
        uuid id PK
        string name
        string document UK "CPF or CNPJ"
        datetime createdAt
    }

    Vehicle {
        uuid id PK
        uuid customerId FK
        string plate
        string make
        string model
        int year
        datetime createdAt
    }

    ServiceOrder {
        uuid id PK
        uuid customerId FK
        uuid vehicleId FK
        enum status
        int totalCentsSnapshot
        datetime createdAt
        datetime updatedAt
        datetime diagnosisStartedAt
        datetime executionStartedAt
        datetime finalizedAt
        datetime deliveredAt
    }

    ServiceOrderService {
        uuid id PK
        uuid serviceOrderId FK
        uuid serviceId FK
        int quantity
        int unitPriceCentsSnapshot
    }

    ServiceOrderPart {
        uuid id PK
        uuid serviceOrderId FK
        uuid partId FK
        int quantity
        int unitPriceCentsSnapshot
    }

    Service {
        uuid id PK
        string name
        int priceCents
        datetime createdAt
    }

    Part {
        uuid id PK
        string name
        int priceCents
        int stockQuantity
        datetime createdAt
    }

    Customer ||--o{ Vehicle : owns
    Customer ||--o{ ServiceOrder : requests
    Vehicle ||--o{ ServiceOrder : "is serviced in"
    ServiceOrder ||--o{ ServiceOrderService : contains
    ServiceOrder ||--o{ ServiceOrderPart : contains
    Service ||--o{ ServiceOrderService : "is priced in"
    Part ||--o{ ServiceOrderPart : "is priced in"
```

`status` is one of `Received`, `InDiagnosis`, `AwaitingApproval`, `InExecution`, `Finalized`, `Delivered`. CPF and CNPJ are the Brazilian ID numbers for people and companies.

## Why the relationships look like this

**Customer 1:N Vehicle.** A customer can have several vehicles. A plate is unique per customer (`@@unique([customerId, plate])`), so the same plate can be registered again under another customer.

**Customer 1:N ServiceOrder and Vehicle 1:N ServiceOrder.** Each order belongs to one customer and one vehicle. This gives traceability from both sides: all orders of a customer, or the full history of a vehicle. There is no composite key because the order is an entity with its own identity.

**ServiceOrder N:M Service and ServiceOrder N:M Part, through join tables.** Two separate join tables and not one, because services and parts mean different things: parts have stock control, services do not. The `quantity` and `unitPriceCentsSnapshot` columns freeze the price of the order when it is created. If the shop raises the price of a service tomorrow, an order from yesterday keeps the agreed value. Without the snapshot the order could not be audited.

**User stands alone.** The admin table has no foreign key to `Customer`. They are two different domains: internal user and end customer. Mixing them in one polymorphic table would create nulls and conditionals everywhere. The `type` claim in the JWT tells them apart.

**Status as an enum.** The six states are fixed and defined by the business. They are not configurable by the admin. A `Status` table would add joins with no gain. Changing the states needs a new migration, which is acceptable because the workflow is stable.

**One timestamp column per transition.** `diagnosisStartedAt`, `executionStartedAt`, `finalizedAt` and `deliveredAt` are dedicated columns instead of a `StatusTransition` audit table. The average execution time is a direct subtraction (`finalizedAt - executionStartedAt`, see [`service-order.repository.ts`](../../src/infrastructure/repositories/service-order.repository.ts)). An audit table would add a row per transition and need window queries. If the domain grows (new states, rollbacks), move to an audit table.

**Money in integer cents.** Every monetary value is an `Int` in cents, not a decimal amount. This avoids floating-point precision problems (`0.1 + 0.2` is not `0.3` in floats), and sums of integers are exact. Clients format the value for display: `15000` is shown as R$ 150.00.

## Indexes

The migration creates the primary keys and these unique indexes:

- `User(email)`
- `Customer(document)`, also used by the Auth Lambda in [repo-lambda-auth](https://github.com/JairNunes/repo-lambda-auth) to look a customer up
- `Vehicle(customerId, plate)`
- `ServiceOrderService(serviceOrderId, serviceId)`
- `ServiceOrderPart(serviceOrderId, partId)`

There is no secondary index yet. The list of active orders filters `ServiceOrder` by `status` without one, which is fine at this data size and is the first index to add when it grows.
