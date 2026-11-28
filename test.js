const G = require('./core.js'); const fs = require('fs'); let fail = 0;
const t = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };
const rb = fs.readFileSync('samples/runbook.md', 'utf8');
// 1. plain/kubectl-name inventory
let r = G.check(rb, fs.readFileSync('samples/inventory.txt', 'utf8'));
const st = (v) => (r.results.find(x => x.value === v) || {}).status;
t(st('10.0.4.21') === 'missing', 'stale IP flagged');
t(st('orders-api') === 'ok', 'live deployment ok');
t(st('orders-worker') === 'missing' && r.results.find(x => x.value === 'orders-worker').fix === 'orders-worker-v2', 'renamed service flagged with suggestion');
t(st('i-0a1b2c3d4e5f60718') === 'missing', 'stale instance id flagged');
t(st('aws_route53_record.orders_db') === 'ok', 'tf address ok');
t(r.summary.missing === 7, 'exactly 7 missing, got ' + r.summary.missing);
t(st('orders-replica-2') === 'missing', 'RDS identifier in --db-instance-identifier flag flagged');
t(st('orders-aurora-old') === 'missing' && r.results.find(x => x.value === 'orders-aurora-old').fix === 'orders-aurora', 'cluster flag flagged with suggestion');
t(st('orders-backups-2023') === 'missing', 's3 bucket flagged');
t(st('orders-cache') === 'ok', 'docker container in inventory ok');
{ const q = G.check('run `docker logs web` and then `aws s3 ls s3://my-bucket-1`', 'web\nmy-bucket-1\n'); t(q.summary.missing === 0 && q.summary.ok === 2, 'container and bucket ok when present'); }
{ const q = G.check('prose: the name flag --name is described here', 'foo\n'); t(q.results.length === 0, 'bare --name with no value is not a reference'); }
{ const q = G.check('ssh 10.0.0.5 and docker logs web', ''); t(q.summary.missing === 0, 'empty inventory => nothing marked missing'); }
// 2. terraform state JSON
r = G.check(rb, fs.readFileSync('samples/tfstate.json', 'utf8'));
t(r.inventory.tf >= 3 && r.inventory.ids >= 1 && r.inventory.ips === 1, 'tfstate parsed: ' + JSON.stringify(r.inventory));
t(st('i-0a1b2c3d4e5f60718') === 'missing' && st('10.0.4.21') === 'missing', 'tfstate: stale ids/ips flagged');
t(st('aws_route53_record.orders_db') === 'ok', 'tfstate: tf address ok');
t(st('orders-replica-2.prod.internal') === 'missing', 'tfstate: unknown host in listed zone flagged');
// 3. kubectl table
r = G.check(rb, fs.readFileSync('samples/kubectl-table.txt', 'utf8'));
t(st('orders-api') === 'ok' && st('redis-cache') === 'ok' && st('payments') === 'ok', 'kubectl table: names + namespace ok');
t(st('orders-worker') === 'missing', 'kubectl table: missing service flagged');
// 4. no false positives on prose
r = G.check('Check the logs and restart the service. Use the dashboard.', 'deployment.apps/foo');
t(r.results.length === 0, 'no refs in plain prose');
// 5. nothing checkable => unchecked not missing
r = G.check('ssh 192.168.9.9', 'deployment.apps/foo');
t(r.results[0].status === 'unchecked', 'unrelated inventory type => unchecked, not missing');
process.exit(fail ? 1 : 0);
