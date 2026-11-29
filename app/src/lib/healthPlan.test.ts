import assert from "node:assert/strict";
import { test } from "node:test";
import { amountsOfFood, caffeineKey, lbToKg, pruneMap, readMap, samplesFor, workoutLine } from "./healthPlan.ts";

test("a logged food becomes one Health sample per number it carries", () => {
  assert.deepEqual(
    samplesFor(amountsOfFood({ grams: 42, kcal: 219, carbs: 2, fat: 4 })).map((s) => [s.type, s.unit, s.value]),
    [
      ["HKQuantityTypeIdentifierDietaryProtein", "g", 42],
      ["HKQuantityTypeIdentifierDietaryEnergyConsumed", "kcal", 219],
      ["HKQuantityTypeIdentifierDietaryCarbohydrates", "g", 2],
      ["HKQuantityTypeIdentifierDietaryFatTotal", "g", 4],
    ],
  );
  // A quick add or a photo only knows protein. Zero carbs isn't written as a sample.
  assert.deepEqual(samplesFor(amountsOfFood({ grams: 20 })).map((s) => s.nutrient), ["protein"]);
  assert.deepEqual(samplesFor(amountsOfFood({ grams: 45, kcal: 240, carbs: 0, fat: 5 })).map((s) => s.nutrient), ["protein", "kcal", "fat"]);
  assert.deepEqual(samplesFor({ caffeine: 60 }).map((s) => [s.type, s.unit, s.value]), [["HKQuantityTypeIdentifierDietaryCaffeine", "mg", 60]]);
  assert.deepEqual(samplesFor({ protein: NaN, kcal: -5 }), []);
});

test("each caffeine log has its own key so the right one comes back out", () => {
  assert.equal(caffeineKey("2026-11-28", "energy", 2), "caf:2026-11-28:energy:2");
  assert.notEqual(caffeineKey("2026-11-28", "energy", 1), caffeineKey("2026-11-28", "energy", 2));
});

test("the record of what was saved is cleaned and trimmed", () => {
  const map = readMap({ a: [["T", "u1"], ["bad"], "x"], b: "nope", c: [] });
  assert.deepEqual(map, { a: [["T", "u1"]] });
  assert.deepEqual(readMap(null), {});
  assert.deepEqual(pruneMap({ a: [["T", "1"]], b: [["T", "2"]] }, (k) => k === "b"), { b: [["T", "2"]] });
});

test("small helpers", () => {
  assert.equal(lbToKg(200), 90.7);
  assert.equal(workoutLine(0, 0), "No workouts in Health today.");
  assert.equal(workoutLine(1, 42.4), "1 workout, 42 min.");
  assert.equal(workoutLine(2, 75), "2 workouts, 75 min.");
});
