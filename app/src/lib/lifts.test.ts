import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addSet,
  best,
  currentExercise,
  isRecord,
  lastTime,
  record,
  recordsIn,
  score,
  setsText,
  suggest,
  undoLastSet,
  workoutDone,
  workoutFor,
  type LiftLog,
} from "./lifts.ts";
import { readLifts, mergeLifts } from "./sync.ts";
import { PLAN } from "./train.ts";

const push = PLAN.find((p) => p.move === "push")!;

test("each day has two versions that swap weekly, at home and in the gym", () => {
  const a = workoutFor(push, "gym", 1).map((e) => e.id);
  const b = workoutFor(push, "gym", 2).map((e) => e.id);
  assert.deepEqual(a, ["bench-press", "overhead-press", "triceps-pushdown"]);
  assert.notDeepEqual(a, b);
  assert.deepEqual(workoutFor(push, "gym", 3).map((e) => e.id), a);
  // At home the first move still climbs with the weeks, like the old plan.
  assert.equal(workoutFor(push, "home", 1)[0]!.reps, 8);
  assert.equal(workoutFor(push, "home", 3)[0]!.reps, 12);
  assert.equal(workoutFor(push, "home", 3)[1]!.reps, 8);
  // IDs are what the log is stored under, so none may repeat inside a workout.
  for (const place of ["home", "gym"] as const)
    for (const session of PLAN)
      for (const week of [1, 2]) {
        const ids = workoutFor(session, place, week).map((e) => e.id);
        assert.equal(new Set(ids).size, ids.length);
      }
});

test("sets are logged in order, capped at the plan, and can be undone", () => {
  const w = workoutFor(push, "gym", 1);
  const bench = w[0]!;
  let s = addSet(undefined, bench, { r: 8, w: 185.2 });
  assert.deepEqual(s.ex["bench-press"], [{ r: 8, w: 185 }]);
  for (let i = 0; i < 5; i++) s = addSet(s, bench, { r: 8, w: 185 });
  assert.equal(s.ex["bench-press"]!.length, 4); // no fifth set
  assert.equal(currentExercise(w, s)!.id, "overhead-press");
  assert.equal(workoutDone(w, s), false);
  s = undoLastSet(s, "bench-press");
  assert.equal(currentExercise(w, s)!.id, "bench-press");
  // Bodyweight moves keep no weight at all.
  const home = workoutFor(push, "home", 1)[0]!;
  assert.deepEqual(addSet(undefined, home, { r: 12, w: 50 }).ex.pushup, [{ r: 12 }]);
  for (const e of w) for (let i = 0; i < e.sets; i++) s = addSet(s, e, { r: 8, w: 100 });
  assert.equal(workoutDone(w, s), true);
});

const log: LiftLog = {
  "2026-11-08:push": { ex: { "bench-press": [{ r: 8, w: 175 }, { r: 8, w: 175 }, { r: 7, w: 175 }] } },
  "2026-11-22:push": { ex: { "bench-press": [{ r: 8, w: 185 }, { r: 8, w: 185 }, { r: 6, w: 185 }], pushup: [{ r: 20 }] } },
  "2026-11-29:push": { ex: { "bench-press": [{ r: 5, w: 190 }] } },
};

test("last time and the record look only at earlier workouts", () => {
  assert.deepEqual(lastTime(log, "bench-press", "2026-11-29:push"), log["2026-11-22:push"]!.ex["bench-press"]);
  assert.equal(lastTime(log, "bench-press", "2026-11-08:push"), null);
  assert.equal(lastTime(log, "deadlift", "2026-11-29:push"), null);
  assert.deepEqual(record(log, "bench-press", "2026-11-29:push"), { r: 8, w: 185 });
});

test("a record is a better set, by estimated strength with weight and by reps without", () => {
  assert.ok(score({ r: 8, w: 185 }) > score({ r: 5, w: 190 })); // more reps at nearly the weight wins
  assert.equal(isRecord(log, "bench-press", "2026-11-29:push", { r: 5, w: 190 }), false);
  assert.equal(isRecord(log, "bench-press", "2026-11-29:push", { r: 8, w: 190 }), true);
  assert.equal(isRecord(log, "bench-press", "2026-11-29:push", { r: 8, w: 185 }), false); // matching isn't beating
  assert.equal(isRecord(log, "pushup", "2026-11-29:push", { r: 21 }), true);
  assert.equal(isRecord(log, "deadlift", "2026-11-29:push", { r: 5, w: 300 }), false); // first time: nothing to beat
  assert.deepEqual(best([{ r: 6, w: 185 }, { r: 8, w: 185 }]), { r: 8, w: 185 });
  assert.equal(best([]), null);
  const done: LiftLog = { ...log, "2026-11-29:push": { ex: { "bench-press": [{ r: 9, w: 185 }], "overhead-press": [{ r: 8, w: 95 }] } } };
  assert.equal(recordsIn(done, "2026-11-29:push", workoutFor(push, "gym", 1)), 1);
});

test("the next set is pre-filled from what they just did, then from last time, then from the plan", () => {
  const bench = workoutFor(push, "gym", 1)[0]!;
  const before = [{ r: 8, w: 185 }, { r: 7, w: 185 }];
  assert.deepEqual(suggest(bench, [], before), { reps: 8, weight: 185 });
  assert.deepEqual(suggest(bench, [{ r: 9, w: 190 }], before), { reps: 9, weight: 190 });
  assert.deepEqual(suggest(bench, [], null), { reps: 8, weight: 0 });
  assert.deepEqual(suggest(workoutFor(push, "home", 1)[0]!, [], [{ r: 20 }]), { reps: 20, weight: 0 });
});

test("sets read back as short text", () => {
  assert.equal(setsText([{ r: 8, w: 185 }, { r: 8, w: 185 }, { r: 7, w: 185 }], "lb"), "185 lb × 8, 8, 7");
  assert.equal(setsText([{ r: 8, w: 185 }, { r: 6, w: 195 }], "kg"), "185 kg × 8, 195 kg × 6");
  assert.equal(setsText([{ r: 12 }, { r: 10 }], "lb"), "12, 10");
  assert.equal(setsText([], "lb"), "");
});

test("a lift log from the server is cleaned, and the newer copy of a workout wins", () => {
  const read = readLifts({
    "2026-11-29:push": { ex: { "bench-press": [{ r: 8.4, w: 185.26 }, { r: "x" }, { r: 999, w: -5 }], "BAD ID!": [{ r: 1 }] }, t: 5 },
    "not-a-key": { ex: {} },
    "2026-11-29:legs": "nope",
  })!;
  assert.deepEqual(read, { "2026-11-29:push": { ex: { "bench-press": [{ r: 8, w: 185.5 }, { r: 200, w: 0 }] }, t: 5 } });
  assert.equal(readLifts("x"), null);
  const merged = mergeLifts({ a: { ex: { x: [{ r: 1 }] }, t: 2 } }, { a: { ex: { x: [{ r: 9 }] }, t: 1 }, b: { ex: {}, t: 1 } });
  assert.deepEqual(merged.a!.ex.x, [{ r: 1 }]);
  assert.ok(merged.b);
});
