// @ts-nocheck -- throwaway e2e proof
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as FileSystem from "effect/FileSystem";
import * as DateTime from "effect/DateTime";
import * as fs from "node:fs";
import { CheckpointId, NodeId, ProviderSessionId, ProviderThreadId, ProviderTurnId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as H from "@t3tools/provider-testing/adapterHarness";
import { makePiRpcConnection } from "./rpc.ts";
const [, , name, version, file, cwd] = process.argv as any;
const { makePiAdapter } = (await import(version === "main" ? "./adapter.ts" : `./adapter.${version}.ts`)) as typeof import("./adapter.ts");
const env = { ...process.env } as any;
const bin = env.PI_BIN;
const out: any = { case: name, version, sizeMB: Math.round(fs.statSync(file).size / 1048576) };
const timed = <A, E, R>(k: string, e: Effect.Effect<A, E, R>) => Effect.gen(function* () {
  const s = performance.now(); const r = yield* Effect.result(e); out[k + "Ms"] = Math.round(performance.now() - s);
  if (r._tag === "Failure") { let c: any = r.failure; const m = []; while (c && m.length < 6) { m.push(`${c._tag ?? c.name}: ${c.detail ?? c.message ?? ""}`.slice(0, 200)); c = c.cause; } out[k] = "FAILED " + m.join(" <- "); return undefined; }
  out[k] = "ok"; return r.success; });
const at = (s: number) => DateTime.makeUnsafe(1.79e12 + s * 1000);
const ref = (nativeId: string, strength: "strong" | "weak" = "strong") => ({ driver: "pi" as any, nativeId, strength });
const ids = (f: string) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => /"id":"([^"]+)"/.exec(l.slice(0, 300))?.[1]);
const program = Effect.gen(function* () {
  if (name === "rpc") {
    const c = yield* makePiRpcConnection({ command: bin, args: ["--mode", "rpc", "--no-extensions", "--session", file], cwd, env });
    yield* Stream.fromQueue(c.events).pipe(Stream.runDrain, Effect.ignore, Effect.forkScoped);
    yield* timed("state", c.request({ type: "get_state" }, 60000));
    yield* timed("full", c.request({ type: "get_entries" }, 15000));
    yield* timed("since", c.request({ type: "get_entries", since: "c1" }, 15000));
    return;
  }
  const real = yield* FileSystem.FileSystem; let mode = name === "slowstop" ? "fail" : "normal"; let chunks = 0, ended = "no";
  const fsx: any = { ...real, stream: (f: any, o: any) => mode === "fail" && f === file ? real.stream(f + ".missing", o) : mode === "slow" ? real.stream(f, o).pipe(Stream.mapEffect((c: any) => { chunks++; return Effect.as(Effect.sleep("350 millis"), c); }), Stream.onExit((e: any) => Effect.sync(() => { ended = e._tag; }))) : real.stream(f, o) };
  const adapter = yield* makePiAdapter({ instanceId: ProviderInstanceId.make("pi"), settings: { enabled: true, binaryPath: bin, launchArgs: "", customModels: [] } as any, environment: env }).pipe(Effect.provideService(FileSystem.FileSystem, fsx));
  const h = yield* H.open(adapter, { threadId: ThreadId.make("t"), providerSessionId: ProviderSessionId.make("s"), model: "default", cwd, runtimeMode: "full-access" });
  const existing: any = { id: ProviderThreadId.make("pt"), driver: "pi", providerInstanceId: "pi", providerSessionId: "s", appThreadId: "t", ownerNodeId: null, nativeThreadRef: ref(file), nativeConversationHeadRef: null, status: "idle", firstRunOrdinal: null, lastRunOrdinal: null, handoffIds: [], forkedFrom: null, pendingBackgroundTasks: [], createdAt: at(0), updatedAt: at(0) };
  const thread = yield* timed("attach", h.ensureThread({ existingProviderThread: existing }));
  if (!thread) return;
  const turns: any[] = [1, 2].map((o) => ({ id: ProviderTurnId.make("turn-" + o), providerThreadId: existing.id, nodeId: NodeId.make("n" + o), runAttemptId: null, nativeTurnRef: o === 1 ? ref("u1") : ref("uncaptured", "weak"), nativeThreadRef: ref(file), ordinal: o, status: "completed", startedAt: at(o * 20 - 10), completedAt: at(o * 20) }));
  if (name === "rollback") {
    const r = yield* timed("rollback", thread.rollback({ type: "provider_turn", checkpointId: CheckpointId.make("c"), appRunOrdinal: 1, providerTurn: turns[0] }, turns));
    if (r) { const k = ids(r.providerThread.nativeThreadRef!.nativeId!); out.kept = [k.includes("u1"), !k.includes("u2"), k.length]; }
  }
  if (name === "fork") {
    const r = yield* timed("fork", thread.fork({ providerTurnId: turns[0].id, sourceProviderTurns: turns }));
    if (r) { const k = ids(r.nativeThreadRef!.nativeId!); out.kept = [k.includes("u1"), !k.includes("u2"), k.length]; }
  }
  if (name === "rewind") {
    const refs = () => h.eventsOf("provider_turn.updated").filter((e) => e.providerTurn.status !== "running").at(-1)?.providerTurn.nativeTurnRef?.strength ?? null;
    const head = () => h.eventsOf("provider_thread.updated").at(-1)?.providerThread.nativeConversationHeadRef?.nativeId ?? null;
    const f = () => ids(file).at(-1);
    for (const text of ["hello", "/back", "after rewind", "later"]) { const r = yield* timed(text, thread.turn(text)); out[text + " ref"] = [r?.terminal.status, refs(), head(), head() === f()]; }
  }
  if (name === "turn" || name === "stop" || name === "slowstop") {
    const done = (id: string) => { const e = h.eventsOf("provider_turn.updated").filter((e) => e.providerTurn.status !== "running").at(-1); out[id] = { status: e?.providerTurn.status, ref: e?.providerTurn.nativeTurnRef, head: h.eventsOf("provider_thread.updated").at(-1)?.providerThread.nativeConversationHeadRef?.nativeId ?? null }; };
    if (name === "turn") {
      yield* timed("turn1", thread.turn("hello")); done("turn1Result");
      yield* timed("turn2", thread.turn("again")); done("turn2Result");
    } else {
      mode = name === "slowstop" ? "slow" : "normal"; const t = yield* thread.startTurn("SLOWTURN"); yield* t.awaitStarted(); yield* Effect.sleep("3 seconds");
      yield* timed("stop", t.interrupt({ requestRuntimeRestart: true }));
      yield* timed("terminal", t.awaitTerminal()); done("stopResult"); out.slowRead = { chunks, ended };
    }
  }
});
const kill = setTimeout(() => { console.log("RESULT", JSON.stringify({ ...out, timeout: true })); process.exit(2); }, 100000);
await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(H.testLayer()) as any) as any).catch((e) => { out.crash = String(e).slice(0, 400); });
clearTimeout(kill); console.log("RESULT", JSON.stringify(out)); process.exit(0);
