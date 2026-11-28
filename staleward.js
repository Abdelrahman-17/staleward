#!/usr/bin/env node
// Usage: node staleward.js <runbook.md|dir> --inventory <file> [--json] [--fail-on-missing]
const fs = require('fs'), path = require('path');
const G = require('./core.js');
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const has = (n) => args.includes(n);
const target = args.find(a => !a.startsWith('--') && a !== opt('--inventory'));
const invPath = opt('--inventory');
if (!target || !invPath) { console.error('usage: staleward <runbook.md|dir> --inventory <file> [--json] [--fail-on-missing]'); process.exit(2); }
const files = [];
(function walk(p) { const st = fs.statSync(p); if (st.isDirectory()) fs.readdirSync(p).forEach(f => walk(path.join(p, f))); else if (/\.(md|markdown|txt|adoc|rst)$/i.test(p)) files.push(p); })(target);
const inv = fs.readFileSync(invPath, 'utf8');
let missing = 0; const out = [];
for (const f of files) {
  const r = G.check(fs.readFileSync(f, 'utf8'), inv);
  const bad = r.results.filter(x => x.status === 'missing');
  missing += bad.length;
  out.push({ file: f, summary: r.summary, missing: bad.map(x => ({ type: x.type, kind: x.kind || null, value: x.value, lines: x.lines, note: x.note, did_you_mean: x.fix })) });
}
if (has('--json')) console.log(JSON.stringify(out, null, 2));
else for (const o of out) {
  console.log(`${o.file}: ${o.summary.missing} missing, ${o.summary.ok} ok, ${o.summary.unchecked} unchecked`);
  o.missing.forEach(m => console.log(`  line ${m.lines.join(',')}: ${m.kind || m.type} "${m.value}" ${m.note}${m.did_you_mean ? ` (did you mean "${m.did_you_mean}"?)` : ''}`));
}
process.exit(has('--fail-on-missing') && missing ? 1 : 0);
