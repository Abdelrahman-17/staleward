# DB failover runbook (orders-db)

1. Check the primary: `ssh 10.0.4.21` and run `pg_isready`.
2. Confirm the replica `orders-replica-2.prod.internal` is in sync.
3. Promote it: `aws rds promote-read-replica --db-instance-identifier orders-replica-2`
4. Point traffic at the new primary: edit `aws_route53_record.orders_db` in terraform.
5. Restart the app: `kubectl -n payments rollout restart deployment/orders-api`
6. Flush the cache: `kubectl -n payments exec deploy/redis-cache -- redis-cli flushall`
7. Check the queue worker: `kubectl -n payments logs svc/orders-worker`
8. If it fails, instance i-0a1b2c3d4e5f60718 is the old bastion.

## Database failover (extra reference types)
1. `aws rds failover-db-cluster --db-cluster-identifier orders-aurora-old`
2. Restore from `s3://orders-backups-2023` if the snapshot is gone.
3. `docker restart orders-cache` on the bastion.
