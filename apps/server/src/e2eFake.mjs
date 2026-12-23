// Fake api.github.com / github.com. Logs one line per request with the account it was made for.
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs';
const DIR = process.env.FAKE_DIR; const LOG = DIR + '/requests.jsonl';
const log = (o) => fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), ...o }) + '\n');
const state = {}; // account -> { done, total, perTick }
const streams = {};
const of = (a) => (state[a] ??= { done: 3, total: 3 });
const iso = '2026-12-01T00:00:00Z';
const actor = { __typename: 'User', id: 'U1', login: 'demo', name: 'Demo', avatarUrl: 'https://avatars.githubusercontent.com/u/1' };
const conn = (nodes = []) => ({ nodes, totalCount: nodes.length, filteredCount: 0, pageInfo: { hasNextPage: false, endCursor: null, hasPreviousPage: false, startCursor: null } });
const T = (n) => `2026-12-22T0${n}:00:00Z`;
const bot = (login) => ({ __typename: 'Bot', id: login, login, avatarUrl: 'https://avatars.githubusercontent.com/u/2' });
const rv = (state, who = 'review-bot', writer = true, isMinimized = false) => ({ state, who, writer, isMinimized });
const A = 'APPROVED', C = 'COMMENTED', X = 'CHANGES_REQUESTED', D = 'DISMISSED';
const CASES = { 78: ['Add keyboard shortcuts to the board', []] };
const REL = 'https://github.com/acme/widgets/releases/download';
const BODY = `Adds shortcuts for moving cards.\n\n### Image from a private release\n\n![release image](${REL}/release%2Fv1/board%20%231.png)\n\n### Image from a public release\n\n![public image](https://github.com/acme/public/releases/download/v1/pub.png)\n\n### Image from the repository\n\n![repository image](https://github.com/acme/widgets/raw/${'c'.repeat(40)}/repo.png)\n`;
const PNG = { release: fs.readFileSync(DIR + '/release.png'), repo: fs.readFileSync(DIR + '/repo.png'), pub: fs.readFileSync(DIR + '/pub.png') };
// Only this login belongs to the private repository; everyone else gets GitHub's 404.
const MEMBER = 'work';
const HEAD = fs.readFileSync(DIR + '/head-oid', 'utf8').trim();
import { spawn } from 'node:child_process';
const reviewsOf = (n) => (CASES[n]?.[1] ?? []).map((r, i) => ({ __typename: 'PullRequestReview', id: `RV${n}-${i}`, state: r.state, isMinimized: r.isMinimized, writer: r.writer, author: bot(r.who), submittedAt: T(i + 1), createdAt: T(i + 1), body: '', url: '', lastEditedAt: null, reactionGroups: [] }));
const newest = (list) => [...new Map(list.map((r) => [r.author.login, r])).values()];
// As observed on github.com: latestReviews is each reviewer's newest review of any state;
// latestOpinionatedReviews is each writer's newest verdict, less a dismissed one.
const reviewFields = (n) => ({
  latestReviews: () => conn(newest(reviewsOf(n))),
  latestOpinionatedReviews: () => conn(newest(reviewsOf(n).filter((r) => r.writer && r.state !== C)).filter((r) => r.state !== D)),
  reviews: (a) => conn(reviewsOf(n).filter((r) => !a.states || a.states.includes(r.state)).slice(-(a.last ?? 100))),
});
function pr(acct, owner, name, number) {
  const s = of(acct); const runs = Array.from({ length: s.total }, (_, i) => ({ __typename: 'CheckRun', name: `ci-${i + 1}`, status: i < s.done ? 'COMPLETED' : 'IN_PROGRESS', conclusion: i < s.done ? 'SUCCESS' : null, startedAt: iso, completedAt: i < s.done ? new Date().toISOString() : null, detailsUrl: null, checkSuite: { workflowRun: null }, isRequired: false }));
  const running = s.total - s.done;
  const counts = [{ state: 'SUCCESS', count: s.done }, { state: 'IN_PROGRESS', count: running }].filter((c) => c.count);
  const rollup = { state: running ? 'PENDING' : 'SUCCESS', contexts: { ...conn(runs), checkRunCountsByState: counts, statusContextCountsByState: [] } };
  return { __typename: 'PullRequest', repository: { id: 'REPO', name, nameWithOwner: `${owner}/${name}` }, id: `PR${number}`, number, title: CASES[number]?.[0] ?? `Change ${number}`, url: `https://github.com/${owner}/${name}/pull/${number}`, body: BODY, state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, additions: 1, deletions: 0, changedFiles: 1, createdAt: iso, updatedAt: iso, mergedAt: null, mergeCommit: null, mergedBy: null, closedAt: null, headRefName: 'feat/x', baseRefName: 'main', headRefOid: HEAD, isCrossRepository: false, maintainerCanModify: true, headRepositoryOwner: { __typename: 'User', login: owner }, headRepository: { name, nameWithOwner: `${owner}/${name}`, viewerPermission: 'WRITE' }, headRef: { id: 'R1' }, author: actor, autoMergeRequest: null, viewerCanUpdate: true, viewerDidAuthor: true, viewerCanUpdateBranch: false, isInMergeQueue: false, mergeQueueEntry: null, reviewRequests: conn(), labels: conn(), comments: conn(), ...reviewFields(number), statusCheckRollup: rollup, reviewThreads: conn(), timelineItems: conn(), commits: conn([{ commit: { oid: HEAD, statusCheckRollup: rollup } }]), stack: null, stackEntry: null, baseRef: { compare: { behindBy: 0 }, rules: conn(), refUpdateRule: null, target: { oid: 'b'.repeat(40) } } };
}
// Just enough GraphQL: aliases, arguments, fragments, @include/@skip.
function parse(src) {
  const T = src.match(/"(?:[^"\\]|\\.)*"|\.\.\.|[A-Za-z_]\w*|\$\w+|-?\d+|[{}()\[\]:!=@|]/g); let i = 0; const peek = () => T[i]; const next = () => T[i++];
  const value = () => { const t = next(); if (t === '[') { const a = []; while (peek() !== ']') a.push(value()); next(); return a; } if (t === '{') { const o = {}; while (peek() !== '}') { const k = next(); next(); o[k] = value(); } next(); return o; } if (t[0] === '$') return { $: t.slice(1) }; if (t[0] === '"') return JSON.parse(t); if (/^-?\d/.test(t)) return +t; if (t === 'true') return true; if (t === 'false') return false; if (t === 'null') return null; return t; };
  const args = () => { const o = {}; if (peek() === '(') { next(); while (peek() !== ')') { const k = next(); next(); o[k] = value(); } next(); } return o; };
  const dirs = () => { const d = []; while (peek() === '@') { next(); const n = next(); d.push([n, args()]); } return d; };
  const set = () => { next(); const out = []; while (peek() !== '}') { if (peek() === '...') { next(); if (peek() === 'on') { next(); const on = next(); const d = dirs(); out.push({ on, d, s: set() }); } else if (peek() === '@' || peek() === '{') { const d = dirs(); out.push({ d, s: set() }); } else { const f = next(); out.push({ f, d: dirs() }); } } else { let n = next(), a = n; if (peek() === ':') { next(); n = next(); } const g = args(); const d = dirs(); out.push({ n, a, g, d, s: peek() === '{' ? set() : null }); } } next(); return out; };
  const doc = { frags: {} };
  while (i < T.length) { const k = next(); if (k === 'fragment') { const n = next(); next(); const on = next(); doc.frags[n] = { on, s: set() }; } else if (k === '{') { i--; doc.op = set(); } else { doc.kind = k; if (/^\w/.test(peek()) ) doc.name = next(); while (peek() !== '{') next(); doc.op = set(); } }
  return doc;
}
const missing = new Set();
function run(doc, vars, root) {
  const val = (v) => v && typeof v === 'object' && '$' in v ? vars[v.$] : v;
  const go = (sel, obj, out) => { for (const x of sel) { if ((x.d ?? []).some(([n, a]) => (n === 'include') !== Boolean(val(a.if)))) continue;
    if (x.f || !x.n) { const fr = x.f ? doc.frags[x.f] : x; if (fr.on && obj.__typename && ['User', 'Bot', 'Team', 'CheckRun', 'StatusContext', 'Mannequin', 'Organization'].includes(fr.on) && fr.on !== obj.__typename) continue; go(fr.s, obj, out); continue; }
    let v = obj[x.n]; if (typeof v === 'function') v = v(Object.fromEntries(Object.entries(x.g).map(([k, a]) => [k, val(a)])));
    if (v === undefined && x.n === '__typename') v = 'Object';
    if (v === undefined) { missing.add(x.n); v = null; }
    const one = (y) => y && x.s ? go(x.s, y, {}) : y; const r = Array.isArray(v) ? v.map(one) : one(v);
    out[x.a] = r && out[x.a] && !Array.isArray(r) && typeof r === 'object' ? { ...out[x.a], ...r } : Array.isArray(r) && Array.isArray(out[x.a]) ? r.map((e, j) => e && typeof e === 'object' ? { ...out[x.a][j], ...e } : e) : r; } return out; };
  return go(doc.op, root, {});
}
const tls = { key: fs.readFileSync(DIR + '/srv.key'), cert: fs.readFileSync(DIR + '/srv.crt') };
const onRequest = async (req, res) => {
  const host = req.headers.host; const who = (req.headers.authorization ?? '').replace(/^(bearer|token) /i, '').replace(/^gho_/, '') || 'anon';
  const note = (status) => log({ k: 'media', host, path: req.url, acct: who, accept: req.headers.accept, status });
  const png = (b) => { note(200); res.writeHead(200, { 'content-type': 'image/png', 'content-length': b.length }); res.end(b); };
  const gone = () => { note(404); res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"message":"Not Found"}'); };
  if (host === 'release-assets.githubusercontent.com') return who === 'anon' && req.url === '/42?sig=ok' ? png(PNG.release) : who === 'anon' && req.url === '/7?sig=ok' ? png(PNG.pub) : gone();
  if (host === 'raw.githubusercontent.com') return who === MEMBER ? png(PNG.repo) : gone();
  if (host === 'github.com' && req.url === '/acme/public/releases/download/v1/pub.png') { note(302); res.writeHead(302, { location: 'https://release-assets.githubusercontent.com/7?sig=ok' }); return res.end(); }
  if (host === 'github.com' && req.url.includes('/releases/download/')) return gone(); // a token does not help here, as on github.com
  if (host === 'api.github.com' && req.url.startsWith('/repos/acme/public/releases')) return gone();
  if (host === 'api.github.com' && req.url === '/repos/acme/widgets/releases/tags/release%2Fv1') { if (who !== MEMBER) return gone(); note(200); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ assets: [{ id: 41, name: 'other.png' }, { id: 42, name: 'board #1.png' }] })); }
  if (host === 'api.github.com' && req.url === '/repos/acme/widgets/releases/assets/42') { if (who !== MEMBER || req.headers.accept !== 'application/octet-stream') return gone(); note(302); res.writeHead(302, { location: 'https://release-assets.githubusercontent.com/42?sig=ok' }); return res.end(); }
  if (req.url.startsWith('/acme/widgets.git')) {
    const u = new URL(req.url, 'https://x'); log({ k: 'git', op: req.method + ' ' + u.pathname });
    const p = spawn('git', ['http-backend'], { env: { ...process.env, GIT_PROJECT_ROOT: DIR + '/srv', GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '', GIT_PROTOCOL: req.headers['git-protocol'] ?? '' } });
    req.pipe(p.stdin); const out = []; p.stdout.on('data', (c) => out.push(c));
    p.on('close', () => { const b = Buffer.concat(out); const i = b.indexOf('\r\n\r\n'); const h = Object.fromEntries(b.subarray(0, i).toString().split('\r\n').map((l) => l.split(/: (.*)/).slice(0, 2))); const st = parseInt(h.Status ?? '200'); delete h.Status; res.writeHead(st, h); res.end(b.subarray(i + 4)); });
    return;
  }
  let raw = ''; for await (const c of req) raw += c;
  const token = (req.headers.authorization ?? '').replace(/^(bearer|token) /i, ''); const acct = token.replace(/^gh[ou]_/, '') || 'anon';
  const head = { 'content-type': 'application/json', 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4900', 'x-ratelimit-used': '100', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600), 'x-ratelimit-resource': req.url === '/graphql' ? 'graphql' : 'core' };
  const send = (c, o) => { res.writeHead(c, head); res.end(o === undefined ? '' : JSON.stringify(o)); };
  if (req.url === '/graphql') {
    const b = JSON.parse(raw); let doc; try { doc = parse(b.query); } catch (e) { log({ acct, k: 'parse-error', e: String(e) }); return send(500, {}); }
    const before = missing.size;
    const data = run(doc, b.variables ?? {}, { rateLimit: { cost: 1 }, viewer: { ...actor, databaseId: 1 }, nodes: () => [], repository: (a) => ({ id: 'REPO', name: a.name, nameWithOwner: `${a.owner}/${a.name}`, url: `https://github.com/${a.owner}/${a.name}`, isPrivate: false, viewerPermission: 'WRITE', mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true, autoMergeAllowed: false, defaultBranchRef: { name: 'main' }, ref: null, pullRequest: (p) => pr(acct, a.owner, a.name, p.number), pullRequests: () => conn(Object.keys(CASES).map((n) => pr(acct, 'acme', 'widgets', +n))) }), search: () => ({ ...conn(Object.keys(CASES).map((n) => pr(acct, 'acme', 'widgets', +n))), issueCount: 1 }) });
    log({ acct, k: 'graphql', reads: ['latestReviews','latestOpinionatedReviews','reviews('].filter((f) => b.query.includes(f)), op: b.operationName ?? doc.name, prs: Object.keys(data).filter((k) => /repository$/.test(k)).length, ...(missing.size > before && { missing: [...missing] }) });
    return send(200, { data });
  }
  const path = req.url.split('?')[0]; log({ acct, k: 'rest', op: `${req.method} ${path.replace(/\d+/g, 'N')}` });
  if (path === '/event-subscriptions' && req.method === 'POST') return of(acct).refuse ? send(403, { message: 'Forbidden' }) : send(201, { id: 1, events_url: 'https://api.github.com/events/' + acct });
  if (path.startsWith('/event-subscriptions/')) return send(204);
  if (path.startsWith('/events/')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': hi\n\n'); (streams[acct] ??= new Set()).add(res); const t = setInterval(() => res.write(': ka\n\n'), 10000); res.on('close', () => { clearInterval(t); streams[acct].delete(res); log({ acct, k: 'sse-close' }); }); return; }
  if (path.endsWith('/actions/runs')) return send(200, { total_count: 0, workflow_runs: [] });
  if (path === '/user') return send(200, { id: 1, login: 'demo', name: 'Demo' });
  if (path === '/rate_limit') return send(200, { resources: { core: { limit: 5000, remaining: 4900, used: 100, reset: 2e9 }, graphql: { limit: 5000, remaining: 4900, used: 100, reset: 2e9 } } });
  send(404, { message: 'Not Found' });
};
https.createServer(tls, onRequest).listen(8443, '127.0.0.1'); fs.rmSync(process.env.FAKE_SOCK, { force: true }); http.createServer(onRequest).listen(process.env.FAKE_SOCK);
http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); const a = u.searchParams.get('acct');
  if (u.pathname === '/set') { Object.assign(of(a), JSON.parse(u.searchParams.get('v'))); log({ acct: a, k: 'set', ...of(a) }); }
  if (u.pathname === '/drop') { for (const s of streams[a] ?? []) { s.write('event: github.stream.end\ndata: {"outcome":"subscription_ended"}\n\n'); s.end(); } }
  res.end(JSON.stringify({ state, streams: Object.fromEntries(Object.entries(streams).map(([k, v]) => [k, v.size])) })); }).listen(8099, '127.0.0.1');
