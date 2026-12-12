# ADR 0002: HPA on CPU and memory, 2 to 10 replicas

- Status: Accepted
- Date: May 2026

## Context

The API pods on the EKS cluster must scale horizontally. This was a fixed requirement of the project. The question was which signal drives the scaling and what the limits are.

## Decision

HPA v2 with two metrics: CPU at 70% and memory at 80%. Replicas between 2 and 10.

Scale-up is aggressive: replicas can double every 30 seconds, with no stabilization window. Scale-down is conservative: wait 5 minutes before reducing, then drop at most 50% per minute.

Reasons for each number:

- `minReplicas: 2` gives high availability. One pod down does not take the service down, and rolling updates have no downtime.
- `maxReplicas: 10` caps the cost if scaling runs away. Ten pods with 256Mi memory requests fit in two `t3.medium` nodes.
- CPU at 70% leaves room to absorb a peak before scaling.
- Memory at 80% because memory is all or nothing: a pod that goes over its limit is OOMKilled.

Why CPU alone is not enough: the New Relic agent plus the Winston buffer have a relevant memory footprint (about 80Mi baseline, an estimate). If log forwarding fills the buffer, memory rises without CPU following, and the pod dies of OOM before a CPU-only HPA reacts.

## Consequences

- Predictable cost: two pods always running as the baseline.
- Resilient to a sudden peak: replicas double in 30 seconds.
- Resilient to a memory leak: the HPA scales before the OOMKill.
- The Kubernetes Resources dashboard in New Relic shows `numReplicas` over time, so the HPA can be seen acting.

To validate on a cluster:

```bash
kubectl get hpa -n auto-repair-shop
kubectl run -i --tty load --image=busybox /bin/sh
# while true; do wget -q -O- http://auto-repair-shop-api/admin/service-orders/all; done
```

## Alternatives considered

- **HPA with one metric (CPU only).** The setup of the previous version. Rejected for the memory scenario described above.
- **VPA.** It adjusts the size of a pod, not the number of pods, so it does not replace the HPA.
- **KEDA.** Event-driven scaling does not apply: there is no queue.

## Implementation status

Checked against the code when this record was restored:

- [`k8s/hpa.yaml`](../../k8s/hpa.yaml) in this repository sets the replica range and both metrics. It has no `behavior` block, so it uses the default Kubernetes scaling behavior.
- The scale-up and scale-down policies described above are in the HPA that Terraform creates in [repo-infra-k8s](https://github.com/JairNunes/repo-infra-k8s) (`modules/k8s-resources/main.tf`).
