import assert from "node:assert/strict";
import { test } from "node:test";
import { bySlot, clampGrams, pruneFuel, slotFor, statusLine, targetFor, timeLabel, total, weightOk, type FuelEntry } from "./fuel.ts";

const at = (h: number, m = 0) => new Date(2026, 10, 26, h, m).getTime();
const e = (h: number, grams: number, m = 0): FuelEntry => ({ id: `${h}${m}`, at: at(h, m), grams, label: "x", source: "quick" });

test("target is 0.8 g per pound, rounded to 5, in either unit", () => {
  assert.equal(targetFor(200, "lb"), 160);
  assert.equal(targetFor(225, "lb"), 180);
  assert.equal(targetFor(183, "lb"), 145);
  assert.equal(targetFor(90.7, "kg"), 160); // about 200 lb
  assert.equal(targetFor(90, "lb"), 80); // floor
  assert.equal(targetFor(450, "lb"), 250); // ceiling
});

test("weight sanity check", () => {
  assert.equal(weightOk(200, "lb"), true);
  assert.equal(weightOk(90, "kg"), true);
  assert.equal(weightOk(20, "lb"), false);
  assert.equal(weightOk(900, "lb"), false);
  assert.equal(weightOk(20, "kg"), false);
  assert.equal(weightOk(NaN, "lb"), false);
});

test("meals fall into slots by the clock", () => {
  assert.equal(slotFor(at(6, 10)), "BREAKFAST");
  assert.equal(slotFor(at(10, 29)), "BREAKFAST");
  assert.equal(slotFor(at(10, 30)), "LUNCH");
  assert.equal(slotFor(at(12, 40)), "LUNCH");
  assert.equal(slotFor(at(15, 15)), "SNACK");
  assert.equal(slotFor(at(17, 30)), "DINNER");
  assert.equal(slotFor(at(23, 59)), "DINNER");
  assert.deepEqual(bySlot([e(6, 31), e(12, 52), e(15, 29), e(7, 10)]), { BREAKFAST: 41, LUNCH: 52, SNACK: 29, DINNER: 0 });
  assert.equal(total([e(6, 31), e(12, 52), e(15, 29)]), 112);
});

test("status line", () => {
  assert.equal(statusLine(112, 180), "68 g short. Fix it.");
  assert.equal(statusLine(180, 180), "Number hit. Do it again tomorrow.");
  assert.equal(statusLine(195, 180), "15 g over. Nobody's mad.");
  assert.match(statusLine(0, 180), /Nothing logged/);
});

test("clamp, time label and prune", () => {
  assert.equal(clampGrams(31.6), 32);
  assert.equal(clampGrams(-5), 0);
  assert.equal(clampGrams(5000), 300);
  assert.equal(clampGrams(NaN), 0);
  assert.equal(timeLabel(at(6, 10)), "6:10 am");
  assert.equal(timeLabel(at(12, 40)), "12:40 pm");
  assert.equal(timeLabel(at(0, 5)), "12:05 am");
  assert.equal(timeLabel(at(15, 15)), "3:15 pm");
  assert.deepEqual(Object.keys(pruneFuel({ "2026-01-01": [e(6, 1)], "2026-11-26": [e(6, 1)], "2026-11-25": [] }, "2026-10-01")), ["2026-11-26"]);
});

import { clampAmount, macroTotals, mealFrom, mealProtein, portionOf, recentItems, type Food, type FuelEntry as Entry } from "./fuel";

const chicken: Food = { id: "usda:1", name: "Chicken breast", brand: "", per100: { kcal: 120, protein: 22.5, carbs: 0, fat: 2.6 }, serving: null };
const barFood: Food = { id: "usda:2", name: "Protein bar", brand: "Acme", per100: { kcal: 367, protein: 33.3, carbs: 36.7, fat: 11.7 }, serving: { grams: 60, label: "1 bar" } };

test("a food and an amount become one log entry with every number scaled", () => {
  assert.deepEqual(portionOf(chicken, 200, "food"), { grams: 45, kcal: 240, carbs: 0, fat: 5, label: "Chicken breast", portion: "200 g", source: "food" });
  assert.deepEqual(portionOf(barFood, 120, "scan"), { grams: 40, kcal: 440, carbs: 44, fat: 14, label: "Protein bar, Acme", portion: "2 × 1 bar", source: "scan" });
  assert.equal(portionOf(barFood, 90, "food").portion, "90 g"); // not a whole number of bars
  assert.equal(clampAmount(99999), 2000);
  assert.equal(clampAmount(Number("")), 0);
  assert.equal(clampAmount(NaN), 0);
});

test("calories and macros add up only over entries that carry them", () => {
  const e = (over: Partial<Entry>): Entry => ({ id: "x", at: 1, grams: 10, label: "x", source: "quick", ...over });
  assert.deepEqual(macroTotals([e({}), e({ kcal: 240, carbs: 0, fat: 5 }), e({ kcal: 440, carbs: 44, fat: 14 })]), { kcal: 680, carbs: 44, fat: 19, counted: 2 });
  assert.deepEqual(macroTotals([e({})]), { kcal: 0, carbs: 0, fat: 0, counted: 0 });
});

test("recent foods: searched and scanned ones only, newest first, no repeats", () => {
  const e = (label: string, at: number, source: Entry["source"] = "food"): Entry => ({ id: label + at, at, grams: 10, label, source, kcal: 100, portion: "100 g" });
  const days = {
    "2026-11-26": [e("Eggs", 1), e("Rice", 2)],
    "2026-11-27": [e("Eggs", 3), e("Quick add", 4, "quick"), e("Yogurt", 5, "scan")],
  };
  assert.deepEqual(recentItems(days).map((i) => i.label), ["Yogurt", "Eggs", "Rice"]);
  assert.equal(recentItems(days, 1).length, 1);
  assert.equal("id" in recentItems(days)[0]!, false);
});

test("a day saves as a meal that can be logged again", () => {
  const entries: Entry[] = [
    { id: "a", at: 1, grams: 45, label: "Chicken breast", source: "food", kcal: 240, portion: "200 g" },
    { id: "b", at: 2, grams: 20, label: "Quick add", source: "quick" },
  ];
  const meal = mealFrom("  Leg   day ", entries, "m1")!;
  assert.equal(meal.name, "Leg day");
  assert.equal(mealProtein(meal), 65);
  assert.deepEqual(meal.items.map((i) => i.source), ["meal", "meal"]);
  assert.equal(mealFrom("", entries, "m2")!.name, "My usual");
  assert.equal(mealFrom("x", [], "m3"), null);
});
