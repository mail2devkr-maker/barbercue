import test from "node:test";
import assert from "node:assert/strict";
import {
  autoProjectName, pickStandby, cleanupPlan, decide, describeDbUrl, hoursUntilNextWindowEnd, hoursUntilNextWindowStart, quiesceSessions, COUNT_ALL_SQL, COUNT_BUSY_SQL, TERMINATE_IDLE_SQL, inSwitchWindow, istDay, istMinutes, newDatabaseName, prismaUrl, usageOf, usageRow, usedShare,
} from "./lib.mjs";

const at = (iso) => new Date(iso);
// 00:00 IST = 18:30 UTC (previous day); 05:30 IST = 00:00 UTC.
const IN_WINDOW = at("2026-11-20T21:00:00Z"); // 02:30 IST 21 Nov
const DAYTIME = at("2026-11-20T06:30:00Z"); // 12:00 IST

function usage(cuHours, { name = "P", burnPerDay = 6, hoursToReset = 200 } = {}) {
  return { id: name, name, cuHours, pct: cuHours / 100, burnPerHour: burnPerDay / 24, resetAt: "2026-12-01T00:00:00.000Z", hoursToReset };
}

test("IST clock and the 00:00-05:30 start window", () => {
  assert.equal(istMinutes(at("2026-11-20T20:30:00Z")), 120);
  assert.equal(inSwitchWindow(at("2026-11-20T18:29:00Z")), false); // 23:59 IST
  assert.equal(inSwitchWindow(at("2026-11-20T18:30:00Z")), true); // 00:00 IST
  assert.equal(inSwitchWindow(at("2026-11-20T23:59:00Z")), true); // 05:29 IST
  assert.equal(inSwitchWindow(at("2026-11-21T00:00:00Z")), false); // 05:30 IST
  assert.equal(hoursUntilNextWindowStart(at("2026-11-20T06:30:00Z")), 12); // 12:00 IST -> 00:00
  assert.equal(hoursUntilNextWindowStart(IN_WINDOW), 0);
  assert.equal(istDay(at("2026-11-20T20:30:00Z")), "2026-11-21");
});

test("horizon: next window end is tomorrow when already switching now", () => {
  assert.equal(hoursUntilNextWindowEnd(at("2026-11-20T22:00:00Z")), 26); // 03:30 IST -> tomorrow 05:30
  assert.equal(hoursUntilNextWindowEnd(at("2026-11-20T06:30:00Z")), 17.5); // 12:00 IST -> 05:30
});

test("usageOf reads Neon compute_time_seconds as CU-hours and the burn rate", () => {
  const u = usageOf({ id: "p", name: "BarberCue", compute_time_seconds: 342602, consumption_period_start: "2026-11-01T00:00:00Z", quota_reset_at: "2026-12-01T00:00:00Z" },
    at("2026-11-15T12:00:00Z"));
  assert.ok(Math.abs(u.cuHours - 95.17) < 0.01);
  assert.ok(Math.abs(u.pct - 0.9517) < 0.001);
  assert.equal(u.resetAt, "2026-12-01T00:00:00.000Z");
  assert.ok(u.burnPerHour > 0.27 && u.burnPerHour < 0.28);
  assert.throws(() => usageOf({ id: "x", consumption_period_start: "2026-11-01" }, at("2026-11-02T00:00:00Z")));
});

test("below threshold: ok, and a warning from 75%", () => {
  assert.equal(decide({ active: usage(40), other: usage(1), now: IN_WINDOW, autoswitch: true }).action, "ok");
  assert.equal(decide({ active: usage(80), other: usage(1), now: DAYTIME, autoswitch: true }).action, "warn");
});

test("over 90% inside the window with a fresh standby: switch", () => {
  const d = decide({ active: usage(91), other: usage(2), now: IN_WINDOW, autoswitch: true });
  assert.equal(d.action, "switch");
});

test("high burn switches BEFORE 90% when it would run out before the next window", () => {
  const d = decide({ active: usage(85, { burnPerDay: 20 }), other: usage(2), now: IN_WINDOW, autoswitch: true });
  assert.equal(d.action, "switch");
});

test("over 90% in the daytime waits for the window", () => {
  assert.equal(decide({ active: usage(91), other: usage(2), now: DAYTIME, autoswitch: true }).action, "wait-window");
});

test("auto-switch OFF never switches", () => {
  assert.equal(decide({ active: usage(95), other: usage(2), now: IN_WINDOW, autoswitch: false }).action, "blocked");
});

test("a half-used standby is replaced by a NEW project; a short-lived one is used with a warning", () => {
  const n = decide({ active: usage(95), other: usage(55), now: IN_WINDOW, autoswitch: true });
  assert.equal(n.action, "switch");
  assert.equal(n.target, "new");
  assert.equal(decide({ active: usage(95), other: usage(55), now: IN_WINDOW, autoswitch: true, allowNewProject: false }).action, "blocked");
  assert.equal(decide({ active: usage(95), other: null, now: IN_WINDOW, autoswitch: true }).target, "new");
  assert.equal(decide({ active: usage(95, { burnPerDay: 1 }), other: usage(55), now: DAYTIME, autoswitch: true }).action, "wait-window");
  const d = decide({ active: usage(95), other: usage(40, { hoursToReset: 300 }), now: IN_WINDOW, autoswitch: true });
  assert.equal(d.action, "switch");
  assert.equal(d.target, "existing");
  assert.ok(d.reasons.some((r) => r.startsWith("WARNING")));
});

test("no pointless switch when the allowance resets before it can run out", () => {
  const d = decide({ active: usage(91, { hoursToReset: 10 }), other: usage(2), now: IN_WINDOW, autoswitch: true });
  assert.equal(d.action, "warn");
});

test("cleanup keeps the live copy and ONE previous guard copy, never anything else", () => {
  const names = ["neondb", "fastque_final_20261023", "fastque_live_20261115", "fq_guard_202612012100", "fq_guard_202611202100",
    "fq_guard_202611102100", "fq_guard_x", "postgres"];
  assert.deepEqual(cleanupPlan(names, "fq_guard_202612012100"), ["fq_guard_202611102100"]);
  assert.deepEqual(cleanupPlan(names, "fastque_live_20261115"), ["fq_guard_202611202100", "fq_guard_202611102100"]);
  assert.deepEqual(cleanupPlan(names, ""), []);
  assert.deepEqual(cleanupPlan(["neondb", "fastque_live_20261115"], "fastque_live_20261115"), []);
});

test("names and URLs", () => {
  assert.equal(newDatabaseName(at("2026-11-20T21:05:00Z")), "fq_guard_202611202105");
  assert.deepEqual(describeDbUrl("postgresql://neondb_owner:secret@ep-silent-meadow-b3orxmoc.c-4.ap-southeast-1.aws.neon.tech/fastque_live_20261115?sslmode=require"), {
    user: "neondb_owner", host: "ep-silent-meadow-b3orxmoc.c-4.ap-southeast-1.aws.neon.tech", endpoint: "ep-silent-meadow-b3orxmoc", database: "fastque_live_20261115",
  });
  // 3 Dec 2026: DATABASE_URL moved to the pooler while DIRECT_DATABASE_URL stayed direct, and the guard refused to run.
  const pooled = describeDbUrl("postgresql://u:p@ep-a-pooler.c-3.neon.tech/db?sslmode=require&pgbouncer=true");
  assert.equal(pooled.endpoint, describeDbUrl("postgresql://u:p@ep-a.c-3.neon.tech/db?sslmode=require").endpoint);
  assert.notEqual(pooled.endpoint, describeDbUrl("postgresql://u:p@ep-b.c-3.neon.tech/db").endpoint);
  assert.equal(prismaUrl("postgresql://u:p@ep-a.c-3.neon.tech/db?sslmode=require&channel_binding=require"), "postgresql://u:p@ep-a.c-3.neon.tech/db?sslmode=require");
  assert.throws(() => prismaUrl("postgresql://u:p@ep-a-pooler.c-3.neon.tech/db"));
});

test("standby choice and auto project names", () => {
  assert.equal(pickStandby([usage(60, { name: "A" }), usage(3, { name: "B" }), usage(40, { name: "C" })]).name, "B");
  assert.equal(pickStandby([]), null);
  assert.equal(autoProjectName(at("2026-11-20T21:00:00Z")), "FastQue Prod Auto 2026-11-21");
});

test("URGENT: outside the window, switch at once when the allowance would run out before the next night", () => {
  // 12:00 IST, 96 CU-h used, burning 6/day: 2 CU-h left = 8 h < 12 h to midnight + 6 h margin.
  const d = decide({ active: usage(96), other: usage(2), now: DAYTIME, autoswitch: true });
  assert.equal(d.action, "switch");
  assert.equal(d.urgent, true);
  // Over 90% but plenty of time (slow burn): still waits for the night window.
  const w = decide({ active: usage(91, { burnPerDay: 1 }), other: usage(2), now: DAYTIME, autoswitch: true });
  assert.equal(w.action, "wait-window");
  // Urgent but auto-switch OFF: never switches.
  assert.equal(decide({ active: usage(96), other: usage(2), now: DAYTIME, autoswitch: false }).action, "blocked");
});

// 30 Dec 2026: the live project had sent out 1.2 GB in 4.3 days. Neon also suspends the compute at 5 GB of outgoing data.
const data = (u, gb, perDay) => ({ ...u, transferGb: gb, transferPct: gb / 5, transferPerHour: perDay / 24 });

test("outgoing data: a project made in the middle of a period is measured from its first day", () => {
  const u = usageOf({ id: "p", name: "Auto", compute_time_seconds: 96201, data_transfer_bytes: 1215494280, consumption_period_start: "2026-12-01T00:00:00Z", created_at: "2026-12-25T18:30:54Z" },
    at("2026-12-30T02:00:00Z"));
  assert.equal(u.transferGb.toFixed(2), "1.22");
  assert.equal((u.transferPerHour * 24).toFixed(2), "0.28"); // not 0.04, which is what 1.2 GB since 1 December would give
  assert.equal((u.burnPerHour * 24).toFixed(1), "6.2");
  assert.match(usageRow(u, true), /1\.22 GB of 5/);
  // Resets on 1 January, so there is nothing to do yet.
  assert.equal(decide({ active: u, other: usage(2), now: at("2026-12-30T02:00:00Z"), autoswitch: true }).action, "ok");
});

test("outgoing data: the first hours of a new project never look like a month's use", () => {
  const u = usageOf({ id: "p", name: "Auto", compute_time_seconds: 7200, data_transfer_bytes: 150e6, consumption_period_start: "2026-12-01T00:00:00Z", created_at: "2026-12-10T18:30:00Z" },
    at("2026-12-10T19:30:00Z"));
  assert.equal(decide({ active: u, other: usage(2), now: at("2026-12-10T19:30:00Z"), autoswitch: true }).action, "ok");
});

test("outgoing data: over 90% switches although compute is low, and says why", () => {
  const d = decide({ active: data(usage(40, { burnPerDay: 2 }), 4.6, 0.3), other: usage(2), now: IN_WINDOW, autoswitch: true });
  assert.equal(d.action, "switch");
  assert.match(d.reasons[0], /92\.0% of the outgoing data/);
  assert.equal(decide({ active: data(usage(40, { burnPerDay: 2 }), 4.6, 0.3), other: usage(2), now: IN_WINDOW, autoswitch: false }).action, "blocked");
});

test("outgoing data: urgent in the daytime, a warning from 75%, and no switch when it resets in time", () => {
  const urgent = decide({ active: data(usage(40, { burnPerDay: 2 }), 4.8, 0.3), other: usage(2), now: DAYTIME, autoswitch: true });
  assert.equal(urgent.action, "switch");
  assert.equal(urgent.urgent, true);
  const warn = decide({ active: data(usage(40, { burnPerDay: 2 }), 3.9, 0.1), other: usage(2), now: DAYTIME, autoswitch: true });
  assert.equal(warn.action, "warn");
  assert.match(warn.reasons[0], /78\.0% of the outgoing data/);
  assert.equal(decide({ active: data(usage(40, { hoursToReset: 10 }), 4.6, 0.3), other: usage(2), now: IN_WINDOW, autoswitch: true }).action, "warn");
});

test("compute and outgoing data together: the one that runs out first decides, and a standby low on data is not used", () => {
  const d = decide({ active: data(usage(91), 4.7, 0.05), other: usage(2), now: IN_WINDOW, autoswitch: true });
  assert.equal(d.action, "switch");
  assert.match(d.reasons[0], /91\.0% \(/);
  const tired = data(usage(2, { name: "tired" }), 4, 0.1);
  assert.equal(decide({ active: usage(95), other: tired, now: IN_WINDOW, autoswitch: true }).target, "new");
  assert.equal(pickStandby([tired, usage(30, { name: "fresh" })]).name, "fresh");
  assert.equal(usedShare(tired), 0.8);
});

test("quiesceSessions: pooled idle connections are closed, so the freeze no longer fails (14 Dec 2026)", async () => {
  let idle = 9;
  const calls = [];
  const sql = async (q) => {
    calls.push(q);
    if (q === COUNT_BUSY_SQL) return "0";
    if (q === TERMINATE_IDLE_SQL) { const n = idle; idle = 0; return String(n); }
    if (q === COUNT_ALL_SQL) return String(idle);
    throw new Error("unexpected query");
  };
  const r = await quiesceSessions(sql, async () => {});
  assert.equal(r.endedIdle, 9);
  assert.equal(idle, 0);
});

test("quiesceSessions: waits for real in-flight work, never kills it", async () => {
  let busy = 2;
  let killed = false;
  const sql = async (q) => {
    if (q === COUNT_BUSY_SQL) { const b = busy; busy = Math.max(0, busy - 1); return String(b); }
    if (q === TERMINATE_IDLE_SQL) { killed = true; return "0"; }
    return "0";
  };
  await quiesceSessions(sql, async () => {});
  assert.equal(killed, true); // only after busy reached 0
  // Work that never finishes: fail, and never terminate anything.
  let terminated = false;
  const stuck = async (q) => { if (q === TERMINATE_IDLE_SQL) terminated = true; return q === COUNT_BUSY_SQL ? "1" : "1"; };
  await assert.rejects(quiesceSessions(stuck, async () => {}, { busyTries: 3 }), /busy client session/);
  assert.equal(terminated, false);
});

test("quiesceSessions: fails if sessions keep coming back", async () => {
  const sql = async (q) => (q === COUNT_BUSY_SQL ? "0" : q === TERMINATE_IDLE_SQL ? "1" : "3");
  await assert.rejects(quiesceSessions(sql, async () => {}, { settleTries: 2 }), /3 client session/);
});
