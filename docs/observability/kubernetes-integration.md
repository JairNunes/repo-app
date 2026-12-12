# New Relic Kubernetes integration

This guide installs the `nri-bundle` Helm chart on the EKS cluster. The chart collects CPU and memory metrics of nodes and pods, cluster events and container logs.

## Prerequisites

- A running EKS cluster (from [`repo-infra-k8s`](https://github.com/JairNunes/repo-infra-k8s)).
- `kubectl` configured (`aws eks update-kubeconfig --name oficina-mecanica-eks`).
- `helm` 3.x installed.
- A New Relic account with a license key (ingest), exported as `NEW_RELIC_LICENSE_KEY` in your shell.

## Installation

```bash
# 1. Add the Helm repository
helm repo add newrelic https://helm-charts.newrelic.com
helm repo update

# 2. Create the namespace
kubectl create namespace newrelic

# 3. Install the bundle
helm install newrelic-bundle newrelic/nri-bundle \
  --namespace newrelic \
  --set global.licenseKey=$NEW_RELIC_LICENSE_KEY \
  --set global.cluster=oficina-mecanica-eks \
  --set newrelic-infrastructure.privileged=true \
  --set ksm.enabled=true \
  --set kubeEvents.enabled=true \
  --set newrelic-prometheus-agent.enabled=true \
  --set logging.enabled=true \
  --set newrelic-logging.lowDataMode=true

# 4. Check the pods
kubectl get pods -n newrelic
```

## What is collected

| Component | Data |
|---|---|
| `newrelic-infrastructure` | Node metrics (CPU, memory, disk, network) |
| `nri-kube-events` | Cluster events (rollouts, restarts, OOMKilled) |
| `nri-metadata-injection` | Labels on logs (namespace, podName, containerName) |
| `kube-state-metrics` (ksm) | Metrics of Kubernetes objects (deployments, replicas, HPA) |
| `newrelic-prometheus-agent` | Prometheus metrics exported in the cluster |
| `newrelic-logging` (Fluent Bit) | Container stdout and stderr, sent to New Relic Logs |

## Verification in New Relic

1. **Explorer, Infrastructure, Kubernetes:** the cluster `oficina-mecanica-eks` should be listed.
2. **Drill down to the namespace `auto-repair-shop`:** pods, deployments and services are visible.
3. **NRQL test:**
   ```sql
   SELECT count(*) FROM K8sPodSample WHERE clusterName = 'oficina-mecanica-eks' SINCE 5 minutes ago
   ```
   It should return a value above 0.

## Kubernetes Resources dashboard

Import [`dashboards/04-kubernetes-resources.json`](dashboards/04-kubernetes-resources.json) through the UI. It covers:

- CPU and memory per pod in the namespace `auto-repair-shop`.
- CPU and memory of the worker nodes.
- Current replicas, which shows the HPA acting.

## Uninstall

```bash
helm uninstall newrelic-bundle -n newrelic
kubectl delete namespace newrelic
```

## Data volume

`nri-bundle` sends around 1 to 3 GB per day for a small cluster. This is an estimate, and it fits in the free tier (100 GB per month when this guide was written).

To send less:

- `newrelic-prometheus-agent.enabled=false`, if Prometheus is not used.
- `newrelic-logging.lowDataMode=true`, already set above.
- `newrelic-pixie.enabled=false`. Pixie sends a lot of data and is off by default.
