#!/usr/bin/env node
// Stand-in signed-in `codex`: one ChatGPT login with usage and no credit of its own.
import readline from "node:readline"; import fs from "node:fs";
const CR = `${process.env.CODEX_HOME}/credits`, credits = () => { try { return +fs.readFileSync(CR, "utf8"); } catch { return 0; } };
if (process.argv.includes("--version")) { console.log("codex-cli 0.180.0"); process.exit(0); }
if (!process.argv.includes("app-server")) { console.log("[]"); process.exit(0); }
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"), now = () => Math.floor(Date.now() / 1000); let n = 0;
const thread = (id, cwd) => ({ id, sessionId: id, cliVersion: "0.180.0", ephemeral: false, modelProvider: "openai", projectId: null, source: "appServer", status: { type: "idle" }, preview: "", cwd, createdAt: 1, updatedAt: 1, turns: [] });
const opened = (id, cwd) => ({ thread: thread(id, cwd), model: "gpt-5.4", modelProvider: "openai", cwd, approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: { type: "workspaceWrite" } });
const turn = (id, status) => ({ id, items: [], itemsView: "notLoaded", status, error: null, startedAt: now(), completedAt: status === "inProgress" ? null : now(), durationMs: null });
readline.createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.method === undefined || m.id === undefined) return; const ok = (result) => send({ id: m.id, result }), p = m.params ?? {};
  switch (m.method) {
    case "initialize": return ok({ userAgent: "T3 Code/0.180.0 (Windows 10; x86_64) test (T3 Code; 0.1.0)", codexHome: process.env.CODEX_HOME ?? process.cwd(), platformFamily: "windows", platformOs: "windows" });
    case "account/read": return ok({ account: { type: "chatgpt", email: "login@example.com", planType: "pro" }, requiresOpenaiAuth: true });
    case "account/rateLimits/read": return ok({ rateLimits: { limitId: "codex", limitName: null, primary: { usedPercent: 80, windowDurationMins: 300, resetsAt: now() + 9000 }, secondary: { usedPercent: 60, windowDurationMins: 10080, resetsAt: now() + 300000 }, credits: null, planType: "pro" }, ...(credits() ? { rateLimitResetCredits: { availableCount: credits(), credits: [{ id: "login-own", grantedAt: now() - 100, expiresAt: now() + 200000, resetType: "codexRateLimits", status: "available" }] } } : {}) });
    case "account/rateLimitResetCredit/consume": fs.appendFileSync(CR + ".log", "login redeemed its own credit\n"); fs.writeFileSync(CR, "0"); return ok({ outcome: "reset" });
    case "config/read": return ok({ config: {}, origins: {} });
    case "model/list": return ok({ data: [{ id: "gpt-5.4", model: "gpt-5.4", displayName: "GPT-5.4", description: "", hidden: false, isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "" }], defaultReasoningEffort: "medium" }], nextCursor: null });
    case "skills/list": return ok({ data: [] }); case "mcpServerStatus/list": case "thread/list": case "thread/turns/list": return ok({ data: [], nextCursor: null });
    case "thread/start": return ok(opened(`fake-${process.pid}-${++n}`, p.cwd)); case "thread/resume": return ok(opened(p.threadId, p.cwd ?? process.cwd()));
    case "thread/read": return ok({ thread: thread(p.threadId, process.cwd()) }); case "thread/unsubscribe": return ok({ status: "notLoaded" }); case "thread/goal/get": case "thread/goal/set": return ok({ goal: null });
    case "turn/start": { const id = `turn-${process.pid}-${++n}`, threadId = p.threadId; ok({ turn: turn(id, "inProgress") }); send({ method: "turn/started", params: { threadId, turn: turn(id, "inProgress") } }); send({ method: "item/started", params: { threadId, turnId: id, startedAtMs: Date.now(), item: { type: "agentMessage", id: `m${id}`, text: "" } } }); send({ method: "item/completed", params: { threadId, turnId: id, completedAtMs: Date.now(), item: { type: "agentMessage", id: `m${id}`, text: "Done." } } }); return send({ method: "turn/completed", params: { threadId, turn: turn(id, "completed") } }); }
    default: return ok({});
  } });
