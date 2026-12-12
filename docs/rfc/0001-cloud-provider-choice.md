# RFC 0001: Cloud provider choice

- Status: Accepted
- Date: May 2026
- Author: Jair Nunes

## Context

The previous version of the system ran as a single repository, with the API and PostgreSQL deployed together in one cluster. The next step was a cloud architecture with fixed requirements:

- a serverless function that authenticates customers by CPF (the Brazilian national ID number);
- an API gateway in front of the system;
- a managed database (PostgreSQL can no longer be a pod in the cluster);
- a Kubernetes cluster with horizontal pod autoscaling;
- an observability tool (Datadog or New Relic).

The decision is which cloud to run on.

## Options considered

Prices and free-tier terms below are the ones I found when writing this RFC. Check the vendors for current values.

**AWS.** Lambda, API Gateway HTTP API, RDS PostgreSQL and EKS. The free tier covers Lambda (1M requests per month), API Gateway (1M calls per month) and RDS `db.t2.micro` for the first 12 months. The EKS control plane has no free tier and costs about US$73 per month.

**GCP.** Cloud Functions, API Gateway, Cloud SQL and GKE Autopilot. US$300 of credit for 90 days. Autopilot includes one free zonal cluster, which removes the control plane cost.

**Azure.** Functions, API Management, Database for PostgreSQL and AKS. The AKS control plane is free. US$200 of credit for 30 days.

## Decision

AWS, in region `us-east-1`. The reasons are pragmatic:

- Most of the reference material and tutorials I consulted use AWS, which cuts research time when I get stuck on something specific.
- SAM (Serverless Application Model) sets up Lambda plus API Gateway in a few lines of YAML, with no need to provision each piece by hand.
- I already use AWS in my daily work, so there is no learning curve.
- New Relic integrates with Lambda through a Layer and with EKS through a Helm chart.

The downside is the cost of the EKS control plane. The way around it is simple: bring the whole environment up only when it is needed for a demo, then tear it down. The estimated total cost is in the range of US$5 to 10. The free AKS control plane was tempting, but the saving does not pay for the time to learn a stack I would not use afterwards.

The cold start of a Node.js Lambda inside a VPC is between 1 and 3 seconds. That is acceptable for this workload, so I do not pay for provisioned concurrency.

## Consequences

- The four repositories provision in `us-east-1`.
- Terraform handles RDS and EKS. SAM handles the Lambdas and the API Gateway.
- ECR replaces `actions/upload-artifact`, which the previous pipeline used to distribute the Docker image.
- AWS credentials come from GitHub Secrets (`AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`). OIDC would be cleaner and was left out of scope.

## Implementation status

Checked against the code when this record was restored:

- Because the AWS environment is not kept running, the jobs that push to ECR and deploy to EKS in [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml) run only when the workflow is started by hand with the `deploy` input set to true.
