// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as OS from "node:os"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { freePort, out, sleep, startServer } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("link request card on the Windows desktop app", async () => {
  D.os(); D.build(L); const root = K.tmp("card"), ca = P.join(root, "ca"); FS.mkdirSync(ca); for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];
  const ssl = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe", o = (...x) => { const r = CP.spawnSync(ssl, x, { cwd: ca, encoding: "utf8" }); if (r.status) throw new Error(r.stderr); };
  FS.writeFileSync(P.join(ca, "ext"), "subjectAltName=DNS:web.e2e.test,DNS:lan.e2e.test,DNS:lan2.e2e.test\nextendedKeyUsage=serverAuth\n");
  o("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-keyout", "ca.key", "-out", "ca.crt", "-subj", "/CN=e2e throwaway", "-addext", "keyUsage=critical,keyCertSign,cRLSign"); o("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=web.e2e.test"); o("x509", "-req", "-in", "leaf.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-days", "30", "-extfile", "ext", "-out", "leaf.crt");
  out(`certutil ${CP.spawnSync("certutil", ["-addstore", "-f", "Root", P.join(ca, "ca.crt")], { encoding: "utf8" }).status}`); FS.appendFileSync("C:\\Windows\\System32\\drivers\\etc\\hosts", "\r\n127.0.0.1 web.e2e.test lan.e2e.test lan2.e2e.test\r\n"); process.env.NODE_EXTRA_CA_CERTS = P.join(ca, "ca.crt");
  const ip = Object.values(OS.networkInterfaces()).flat().find((x) => x.family === "IPv4" && !x.internal && !x.address.startsWith("169.254")).address;
  const mk = async (n, host) => { const h = P.join(root, n, "home"); FS.mkdirSync(h, { recursive: true }); return { home: h, ...(await startServer(h, { T3CODE_ENVIRONMENT_LABEL: n, E2E_HOST: host })) }; };
  const [web, lan] = await Promise.all([mk("web-box", "127.0.0.1"), mk("lan-box", "0.0.0.0")]);
  const proj = K.repo(P.join(root, "shop")), ctl = P.join(root, "ctl");
  const settings = { providerInstances: { e2e: { driver: "acpRegistry", displayName: "E2E", enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(import.meta.dirname, "e2eAgent.mjs"), "", ctl] } } } };
  const a = await D.launch(P.join(root, "a"), settings, { T3CODE_ENVIRONMENT_LABEL: "thread-box" }), p = a.page; p.setDefaultTimeout(12_000);
  const ports = [await freePort(), await freePort(), await freePort()];
  const front = CP.spawn(process.execPath, [P.join(import.meta.dirname, "e2eTls.mjs"), ca, `web:${ports[0]}:${web.port}`, `lan:${ports[1]}:${lan.port}`, `lan2:${ports[2]}:${lan.port}`], { stdio: "ignore" });
  const U = { web: `https://web.e2e.test:${ports[0]}`, lan: `https://lan.e2e.test:${ports[1]}`, lan2: `https://lan2.e2e.test:${ports[2]}`, plain: `http://${ip}:${lan.port}` };
  const code = (home) => { const r = D.deskCli(home, ["pair"]); const t = /#token=([^\s\x1b]+)/.exec(r.stdout + r.stderr)?.[1]; if (!t) throw new Error(r.stdout + r.stderr); return decodeURIComponent(t); };
  const rows = () => { const r = D.deskCli(a.home, ["environment", "list", "--json"]); const j = JSON.parse(r.stdout.slice(r.stdout.search(/[[{]/))); return j.links ?? j; };
  const links = () => rows().map((l) => `${l.label}@${(l.urls ?? [l.url]).map((u) => new URL(u).hostname).join("+")} ${l.status}`).join(", ") || "none";
  const unlinkAll = () => { for (const l of rows()) D.deskCli(a.home, ["environment", "unlink", l.environmentId]); };
  // Requests that reached the two machines through their https addresses, without the probes.
  const seen = () => { const f = P.join(ca, "front.log"); const t = FS.existsSync(f) ? FS.readFileSync(f, "utf8").trim().split("\n") : []; FS.writeFileSync(f, ""); const c = {}; for (const x of t.filter((x) => / POST /.test(x))) c[x] = (c[x] ?? 0) + 1; return JSON.stringify(c); };
  const sql = (q) => { const { DatabaseSync } = process.getBuiltinModule("node:sqlite"); const d = new DatabaseSync(P.join(a.home, "userdata", "statev2.sqlite")); d.exec("pragma busy_timeout=8000"); d.exec(q); d.close(); };
  const Dl = () => p.getByRole("dialog").last(), text = async () => (await Dl().innerText()).replace(/\n+/g, " | ").replace(/Agents here can then.*?access\. \| /, "").slice(0, 700);
  // A real request from an agent in a new thread; its card stays after the turn.
  const card = async (hint) => {
    FS.rmSync(ctl, { force: true }); const id = await K.start(a.home, proj, "HOLD", "e2e", "reply-1", "--title", `Link ${hint}`); const port = await K.until(() => FS.existsSync(ctl) && FS.readFileSync(ctl, "utf8"), 60_000, "agent port");
    const call = async (tool, args) => (await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: JSON.stringify({ tool, args }) })).json(); const r = await call("t3_environment_link", { hint, reason: `Run the build on ${hint}.` }); out(`${L} agent asked for ${hint}: ${JSON.stringify(r.result?.structuredContent ?? r).slice(0, 200)}`); await call("END");
    await a.go(`#/${a.environmentId}/${id}`); await p.getByRole("button", { name: /Choose machine|Review link/ }).last().waitFor({ timeout: 20_000 }); await sleep(800); return id;
  };
  const open = async () => { await p.getByRole("button", { name: /Choose machine|Review link/ }).last().click(); await Dl().waitFor(); await sleep(1500); };
  const fill = async (addr, cd) => { const f = Dl().getByPlaceholder("https://machine.tailnet.ts.net"); await f.waitFor(); await f.fill(addr); await sleep(300); await Dl().getByRole("button", { name: "Continue" }).click(); await Dl().getByPlaceholder("Paste the code").fill(cd); await sleep(400); };
  const press = async (n, name = "Link") => { await K.shot(p, `${n}-form`); seen(); await Dl().getByRole("button", { name, exact: true }).click(); await sleep(5500); const still = (await p.getByRole("dialog").count()) > 0; out(`${L} ${n}: after ${name}: dialog ${still ? await text() : "closed"}`); await K.shot(p, `${n}-after`); };
  const state = (n) => out(`${L} ${n}: links ${links()}; posts ${seen()}`);
  const cancel = async () => { if (await p.getByRole("dialog").count()) { await Dl().getByRole("button", { name: "Cancel" }).click().catch(async () => { await Dl().getByRole("button", { name: "Back" }).click(); await Dl().getByRole("button", { name: "Cancel" }).click(); }); await sleep(600); } };
  const T = async (n, f) => { const t = Date.now(); await K.part(p, n, f); await cancel().catch(() => {}); out(`${L} ${n} took ${Math.round((Date.now() - t) / 1000)} s`); };
  try {
    K.must(a.home, ["project", "add", proj]); await a.onboarded(); await K.size(a, 1300, 950);
    await K.part(p, "add", async () => { for (const [n, u, h] of [["web-box", U.web, web.home], ["lan-box", U.plain, lan.home]]) { await a.go("#/settings/connections"); await p.getByRole("button", { name: "Add environment" }).first().click(); await Dl().getByPlaceholder("backend.example.com").fill(`${u}/pair#token=${encodeURIComponent(code(h))}`); await sleep(600); await Dl().getByRole("button", { name: "Add environment" }).click(); await K.until(async () => (await K.text(p)).includes(n), 30_000, `${n} added`); await sleep(3000); } await K.shot(p, "machines"); });
    await T("wrong", async () => { await card("lan-box"); await open(); out(`${L} wrong: opens with ${await text()}`); await K.shot(p, "wrong-open"); await fill(U.web, code(web.home)); await press("wrong"); state("wrong"); });
    if (L === "base") unlinkAll();
    await T("wrong-lan-code", async () => { if (L === "base") await card("lan-box"); await open(); await fill(U.web, code(lan.home)); await press("wrong-lan-code"); state("wrong-lan-code"); });
    // The table is renamed for a moment, so the server really cannot read its links.
    await T("unreadable", async () => { await open(); await fill(U.lan, code(lan.home)); sql("alter table peer_environment_links rename to peer_environment_links_off"); try { await press("unreadable"); out(`${L} unreadable: posts ${seen()}`); } finally { sql("alter table peer_environment_links_off rename to peer_environment_links"); } state("unreadable restored"); if (await p.getByRole("dialog").count()) { await press("readable-again"); state("readable-again"); } });
    unlinkAll();
    await T("other-client", async () => { await card("lan-box"); await open(); await fill(U.lan2, code(lan.home)); const r = D.deskCli(a.home, ["environment", "link", U.lan, "--pairing-code", code(lan.home)]); out(`${L} other-client: linked first by the cli, exit ${r.status}: ${links()}`); await press("other-client"); state("other-client"); const use = Dl().getByRole("button", { name: "Use this link" }); if (await use.count()) { await press("other-client-use", "Use this link"); state("other-client-use"); } });
    unlinkAll();
    await T("another-address", async () => { await card("lan-box"); await open(); await Dl().getByText("Another address…").click(); await sleep(400); await fill(U.web, code(web.home)); await press("another-address"); state("another-address"); });
    unlinkAll();
    await T("known-https", async () => { await card("web-box"); await open(); out(`${L} known-https: address fields ${await Dl().getByPlaceholder("https://machine.tailnet.ts.net").count()}`); await Dl().getByRole("button", { name: "Continue" }).click(); await sleep(1200); out(`${L} known-https: code fields ${await Dl().getByPlaceholder("Paste the code").count()}`); await press("known-https"); state("known-https"); });
  } catch (e) { out(`${L} STOPPED ${String(e.stack ?? e).slice(0, 1200)}`); try { await K.shot(p, "stopped"); } catch {} } finally { await a.close(); front.kill(); await Promise.all([web.stop(), lan.stop()]); }
}, 1_200_000);
