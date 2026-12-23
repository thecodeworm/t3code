// Stand-in CLIProxyAPI hub: node e2eHub.mjs <port> <state.json> <log>. `refuse` in an account names the management keys that get a 429.
import http from "node:http"; import fs from "node:fs";
const [port, state, log] = process.argv.slice(2), read = () => JSON.parse(fs.readFileSync(state, "utf8"));
http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => {
  const J = (o) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(o)); }, up = (o) => J({ status_code: 200, body: JSON.stringify(o) }), all = read();
  if (q.url.includes("auth-files/models")) return J({ models: [] });
  if (q.url.includes("auth-files")) return J({ files: Object.entries(all).map(([id, a]) => ({ id, auth_index: id, provider: "codex", email: a.email })) });
  if (!q.url.includes("api-call")) return J({});
  const c = JSON.parse(b), a = all[c.auth_index], key = String(q.headers.authorization ?? "").replace(/^Bearer /, ""); if (a?.refuse?.includes(key)) return J({ status_code: 429, body: "{}" }); if (!a) return J({ status_code: 404, body: "{}" });
  if (c.url.endsWith("/consume")) { fs.appendFileSync(log, `by ${key} account ${c.auth_index} credit ${JSON.parse(c.data).credit_id}${a.credits ? "" : " (already spent)"}\n`); if (!a.credits) return up({ code: "no_credit" }); a.credits = 0; a.used = 0; fs.writeFileSync(state, JSON.stringify(all)); return up({ code: "reset" }); }
  if (c.url.endsWith("/rate-limit-reset-credits")) return up({ credits: Array.from({ length: a.credits }, (_, i) => ({ id: `${c.auth_index}-credit-${i}`, status: "available", reset_type: "codex_rate_limits", expires_at: new Date(Date.now() + 3 * 864e5).toISOString() })) });
  const w = (s) => ({ used_percent: a.used, reset_at: Math.floor(Date.now() / 1000) + s / 2, limit_window_seconds: s }); up({ plan_type: "pro", rate_limit: { primary_window: w(18000), secondary_window: w(604800) } });
}); }).listen(+port, "0.0.0.0");
