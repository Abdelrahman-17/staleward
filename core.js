// Staleward core: find runbook references that point at things your inventory no longer has.
(function (root) {
  const IP = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
  const AWSID = /\b(?:i|vol|sg|subnet|vpc|snap|ami|eni|rtb|igw|nat)-[0-9a-f]{8,17}\b/g;
  const ARN = /\barn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d*:[^\s`'")]+/g;
  const K8S_KIND = '(?:deploy(?:ment)?s?|svc|service|statefulsets?|sts|daemonsets?|ds|cronjobs?|jobs?|configmaps?|cm|secrets?|ingress|ing|pods?|pvc|nodes?|namespaces?|ns)';
  const K8S_REF = new RegExp('\\b(' + K8S_KIND + ')[/ ]([a-z0-9][a-z0-9.-]{1,62})(?![a-z0-9.-]*\\()', 'gi');
  const TF_ADDR = /\b((?:module\.[a-z0-9_-]+\.)*[a-z]+_[a-z0-9_]+\.[a-z][a-z0-9_-]*)\b/g;
  const HOST = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:internal|local|corp|lan|svc|cluster\.local|com|net|io|org|dev|cloud|aws|amazonaws\.com)\b/gi;
  const FLAG_NAME = /--(?:db-instance-identifier|db-cluster-identifier|cluster-name|cluster|function-name|table-name|queue-name|stream-name|load-balancer-name|service-name|name)[ =]["']?([A-Za-z0-9][A-Za-z0-9._-]{2,62})["']?/g;
  const S3_BUCKET = /\bs3:\/\/([a-z0-9][a-z0-9.-]{2,62})/g;
  const DOCKER_REF = /\bdocker (?:compose )?(?:restart|stop|start|logs|exec(?: -[a-z]+)*|rm|kill|inspect|attach)(?: -[a-z]+(?: \d+)?)* ([a-z0-9][a-z0-9_.-]{2,62})\b/g;
  const NS_FLAG = /(?:-n|--namespace)[ =]([a-z0-9][a-z0-9-]*)/g;
  const KIND_NORM = { deploy: 'deployment', deployment: 'deployment', deployments: 'deployment', deploys: 'deployment', svc: 'service', service: 'service', sts: 'statefulset', statefulset: 'statefulset', statefulsets: 'statefulset', ds: 'daemonset', daemonset: 'daemonset', daemonsets: 'daemonset', cronjob: 'cronjob', cronjobs: 'cronjob', job: 'job', jobs: 'job', cm: 'configmap', configmap: 'configmap', configmaps: 'configmap', secret: 'secret', secrets: 'secret', ing: 'ingress', ingress: 'ingress', pod: 'pod', pods: 'pod', pvc: 'pvc', node: 'node', nodes: 'node', ns: 'namespace', namespace: 'namespace', namespaces: 'namespace' };
  const STOP = new Set(['the', 'and', 'for', 'name', 'names', 'your', 'that', 'this', 'with', 'from', 'all', 'any', 'each', 'is', 'are', 'was', 'then', 'not', 'logs', 'status', 'to', 'in', 'of', 'on', 'a', 'an', 'it', 'if', 'or']);

  function lineOf(text, idx) { return text.slice(0, idx).split('\n').length; }

  function extractRefs(text) {
    const refs = [];
    const seen = new Set();
    const add = (type, value, idx, extra) => {
      const key = type + '|' + value + '|' + (extra && extra.kind || '');
      if (seen.has(key)) { const r = refs.find(x => x.key === key); r.lines.push(lineOf(text, idx)); return; }
      seen.add(key);
      refs.push(Object.assign({ key, type, value, lines: [lineOf(text, idx)] }, extra || {}));
    };
    let m;
    for (const re of [ARN]) { re.lastIndex = 0; while ((m = re.exec(text))) add('arn', m[0].replace(/[.,;]$/, ''), m.index); }
    AWSID.lastIndex = 0; while ((m = AWSID.exec(text))) add('awsid', m[0], m.index);
    IP.lastIndex = 0; while ((m = IP.exec(text))) { if (m[0].split('.').every(n => +n <= 255)) add('ip', m[0], m.index); }
    K8S_REF.lastIndex = 0; while ((m = K8S_REF.exec(text))) {
      const kind = KIND_NORM[m[1].toLowerCase()]; const name = m[2].replace(/[.-]+$/, '');
      if (!kind || STOP.has(name.toLowerCase()) || name.length < 3) continue;
      // a bare "pod foo" in prose is weak; require "/" for pods/jobs/nodes
      if (m[0].includes(' ') && ['pod', 'job', 'node', 'secret', 'namespace'].includes(kind)) continue;
      add('k8s', name, m.index, { kind });
    }
    FLAG_NAME.lastIndex = 0; while ((m = FLAG_NAME.exec(text))) add('name', m[1], m.index, { kind: 'resource name' });
    S3_BUCKET.lastIndex = 0; while ((m = S3_BUCKET.exec(text))) add('name', m[1], m.index, { kind: 's3 bucket' });
    DOCKER_REF.lastIndex = 0; while ((m = DOCKER_REF.exec(text))) { if (!STOP.has(m[1])) add('name', m[1], m.index, { kind: 'container' }); }
    NS_FLAG.lastIndex = 0; while ((m = NS_FLAG.exec(text))) add('k8s', m[1], m.index, { kind: 'namespace' });
    TF_ADDR.lastIndex = 0; while ((m = TF_ADDR.exec(text))) { if (/^(aws|google|azurerm|kubernetes|helm|cloudflare|digitalocean|random|null)_/.test(m[1].split('.').slice(-2)[0])) add('tf', m[1], m.index); }
    HOST.lastIndex = 0; while ((m = HOST.exec(text))) { const h = m[0].toLowerCase(); if (!/^(?:\d+\.)+\d+$/.test(h)) add('host', h, m.index); }
    return refs;
  }

  function parseInventory(text) {
    const inv = { names: new Set(), kinds: {}, ips: new Set(), ids: new Set(), tf: new Set(), hosts: new Set(), count: 0, format: [] };
    const addName = (n, kind) => { if (!n) return; n = String(n).toLowerCase(); inv.names.add(n); if (kind) { (inv.kinds[kind] = inv.kinds[kind] || new Set()).add(n); } inv.count++; };
    const trimmed = text.trim();
    let json = null;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) { try { json = JSON.parse(trimmed); } catch (e) { json = null; } }
    const classify = (v) => {
      v = String(v).trim(); if (!v) return;
      if (v.startsWith('arn:')) { inv.ids.add(v); const last = v.split(/[/:]/).pop(); addName(last, null); return; }
      if (new RegExp('^' + AWSID.source + '$').test(v)) { inv.ids.add(v); return; }
      if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(v)) { inv.ips.add(v); return; }
      if (/\./.test(v) && !/\s/.test(v)) { inv.hosts.add(v.toLowerCase()); addName(v.split('.')[0], null); return; }
      addName(v, null);
    };
    if (json) {
      inv.format.push('json');
      const walk = (o, ctx) => {
        if (Array.isArray(o)) return o.forEach(x => walk(x, ctx));
        if (!o || typeof o !== 'object') return;
        if (o.address && o.type && o.name && (o.values || o.mode)) { inv.tf.add(String(o.address).replace(/\[[^\]]*\]/g, '')); addName(o.name, null); }
        if (o.type && o.name && o.instances) { const addr = ((o.module ? 'module.' + o.module + '.' : '') + o.type + '.' + o.name); inv.tf.add(addr); addName(o.name, null); (o.instances || []).forEach(i => walk(i.attributes, ctx)); return; }
        if (o.kind && o.metadata && o.metadata.name) { const k = KIND_NORM[String(o.kind).toLowerCase()] || String(o.kind).toLowerCase(); addName(o.metadata.name, k); if (o.metadata.namespace) addName(o.metadata.namespace, 'namespace'); }
        for (const [k, v] of Object.entries(o)) {
          if (typeof v === 'string') {
            if (['name', 'id', 'arn', 'private_ip', 'public_ip', 'private_dns', 'public_dns', 'dns_name', 'fqdn', 'hostname', 'address', 'endpoint'].includes(k) || /(_ip|_dns|_name|_id|_arn)$/.test(k)) classify(v);
          } else if (v && typeof v === 'object') {
            if (k === 'tags' || k === 'tags_all') { if (v.Name) classify(v.Name); }
            walk(v, ctx);
          }
        }
      };
      walk(json, {});
    }
    // line-based forms
    if (!json || inv.count === 0) {
      const lines = text.split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim(); if (!line || line.startsWith('#')) continue;
        let m;
        if ((m = line.match(/^([a-z0-9.]+)\/([a-z0-9][a-z0-9.-]*)$/i))) { // kubectl get -o name
          const kind = KIND_NORM[m[1].split('.')[0].toLowerCase()] || m[1].split('.')[0].toLowerCase(); addName(m[2], kind); inv.format.includes('kubectl-name') || inv.format.push('kubectl-name'); continue;
        }
        if ((m = line.match(/^(?:(\S+)\s+)?([a-z]+(?:\.[a-z0-9.]+)?)\/([a-z0-9][a-z0-9.-]*)\s+/i)) && /\s{2,}|\s\d/.test(line)) { // kubectl get all
          const kind = KIND_NORM[m[2].split('.')[0].toLowerCase()] || m[2].split('.')[0].toLowerCase(); addName(m[3], kind); if (m[1] && !m[1].includes('/')) addName(m[1], 'namespace'); inv.format.includes('kubectl-table') || inv.format.push('kubectl-table'); continue;
        }
        if (/^[a-z0-9_.-]+\s*(?:aws_|google_|azurerm_|kubernetes_)/.test(line) === false && /^(?:module\.[\w-]+\.)*[a-z]+_[a-z0-9_]+\.[\w-]+(?:\[.*\])?$/.test(line)) { inv.tf.add(line.replace(/\[.*\]$/, '')); addName(line.split('.').pop().replace(/\[.*\]$/, ''), null); inv.format.includes('tf-list') || inv.format.push('tf-list'); continue; }
        // plain list or table: classify every token
        inv.format.includes('plain') || inv.format.push('plain');
        const toks = line.split(/[\s,;]+/);
        const first = toks[0];
        if (toks.length > 1 && /^[a-z0-9][a-z0-9-]*$/.test(first) && toks.slice(1).some(t => /^\d+\/\d+$|^Running$|^Active$|^ClusterIP$/.test(t))) { addName(first, null); continue; }
        toks.forEach(t => t && classify(t.replace(/^["']|["'],?$/g, '')));
      }
    }
    return inv;
  }

  function lev(a, b) { if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let prev = Array.from({ length: n + 1 }, (_, i) => i); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }

  function suggest(name, pool) {
    let best = null, bd = 99; const maxd = Math.max(2, Math.floor(name.length / 4));
    for (const p of pool) { const d = lev(name, p); if (d < bd && d > 0) { bd = d; best = p; } }
    if (best && bd <= maxd) return best;
    // prefix/suffix rename e.g. api -> api-v2
    for (const p of pool) { if (p !== name && (p.startsWith(name + '-') || name.startsWith(p + '-'))) return p; }
    return null;
  }

  function check(runbook, inventoryText) {
    const refs = extractRefs(runbook);
    const inv = parseInventory(inventoryText);
    const results = [];
    const allNames = [...inv.names];
    for (const r of refs) {
      let status = 'unchecked', note = '', fix = null;
      if (r.type === 'ip') { status = inv.ips.has(r.value) ? 'ok' : (inv.ips.size ? 'missing' : 'unchecked'); if (status === 'missing') note = 'IP not in inventory'; }
      else if (r.type === 'awsid' || r.type === 'arn') { status = inv.ids.has(r.value) ? 'ok' : (inv.ids.size ? 'missing' : 'unchecked'); if (status === 'missing') note = 'ID not in inventory'; }
      else if (r.type === 'tf') { const known = inv.tf.has(r.value) || [...inv.tf].some(a => a.endsWith('.' + r.value)); status = known ? 'ok' : (inv.tf.size ? 'missing' : 'unchecked'); if (status === 'missing') { note = 'Terraform address not in state'; fix = suggest(r.value.split('.').pop(), [...inv.tf].map(a => a.split('.').pop())); } }
      else if (r.type === 'k8s') {
        const pool = inv.kinds[r.kind];
        const has = pool ? pool.has(r.value.toLowerCase()) : inv.names.has(r.value.toLowerCase());
        if (has) status = 'ok';
        else if (inv.names.size) { status = 'missing'; note = r.kind + ' not in inventory'; fix = suggest(r.value.toLowerCase(), pool ? [...pool] : allNames); }
      }
      else if (r.type === 'name') {
        const v = r.value.toLowerCase();
        const known = inv.names.has(v) || inv.hosts.has(v) || [...inv.ids].some(x => x.toLowerCase().endsWith(':' + v) || x.toLowerCase().endsWith('/' + v));
        if (known) status = 'ok';
        else if (inv.names.size || inv.ids.size) { status = 'missing'; note = r.kind + ' not in inventory'; fix = suggest(v, allNames); }
      }
      else if (r.type === 'host') {
        const h = r.value; const short = h.split('.')[0];
        if (inv.hosts.has(h) || inv.names.has(h)) status = 'ok';
        else if (inv.hosts.size || inv.names.size) { const sameZone = [...inv.hosts].some(x => x.split('.').slice(1).join('.') === h.split('.').slice(1).join('.')); if (sameZone || inv.names.has(short)) { status = inv.names.has(short) ? 'ok' : 'missing'; if (status === 'missing') { note = 'host in a zone you listed, but not in inventory'; fix = suggest(h, [...inv.hosts]); } } else status = 'unchecked'; }
      }
      results.push(Object.assign({}, r, { status, note, fix }));
    }
    const mentioned = new Set(refs.map(r => r.value.toLowerCase()));
    const undocumented = allNames.filter(n => !mentioned.has(n) && n.length > 2 && !/^(default|kube-system|kube-public|kube-node-lease)$/.test(n)).slice(0, 50);
    const sum = { missing: 0, ok: 0, unchecked: 0 };
    results.forEach(r => sum[r.status]++);
    return { results, summary: sum, inventory: { count: inv.count, ips: inv.ips.size, ids: inv.ids.size, tf: inv.tf.size, hosts: inv.hosts.size, format: inv.format }, undocumented };
  }

  const api = { extractRefs, parseInventory, check };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Staleward = api;
})(typeof window !== 'undefined' ? window : globalThis);
