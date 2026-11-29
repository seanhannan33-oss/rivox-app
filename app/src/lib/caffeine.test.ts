import assert from "node:assert/strict";
import { test } from "node:test";
import { breakdown, bump, clampDrinkMg, mgOf, clockText, lastCall, line, pastLastCall, shiftBedtime, totalMg } from "./caffeine.ts";

test("the day's caffeine adds up across pouches, gum and coffee", () => {
  assert.equal(totalMg(undefined), 0);
  assert.equal(totalMg({ pouches: 2, gum: 1, coffee: 1 }), 255);
  assert.equal(breakdown({ pouches: 2, gum: 1, coffee: 3 }), "2 pouches, 1 gum, 3 coffees");
  assert.equal(breakdown({}), "");
  assert.equal(totalMg({ energy: 1, pouches: 1 }), 260);
  assert.equal(breakdown({ energy: 2 }), "2 energy drinks");
  assert.deepEqual(bump({ caps: true }, "gum", 1), { caps: true, gum: 1 });
  assert.deepEqual(bump({ gum: 0 }, "gum", -1), { gum: 0 });
});

test("last call is eight hours before bed, including bedtimes past midnight", () => {
  assert.equal(clockText(lastCall(22 * 60 + 30)), "2:30 pm");
  assert.equal(clockText(lastCall(30)), "4:30 pm"); // 12:30 am bedtime
  assert.equal(pastLastCall(14 * 60, 22 * 60 + 30), false);
  assert.equal(pastLastCall(14 * 60 + 30, 22 * 60 + 30), true);
  assert.equal(pastLastCall(22 * 60 + 29, 22 * 60 + 30), true);
  assert.equal(pastLastCall(7 * 60, 22 * 60 + 30), false); // next morning
  assert.equal(pastLastCall(23 * 60, 30), true);
  assert.equal(pastLastCall(15, 30), true); // quarter past midnight, bed at half past
  assert.equal(pastLastCall(9 * 60, 30), false);
});

test("bedtime moves in half hours between 8 pm and 3 am", () => {
  assert.equal(clockText(shiftBedtime(22 * 60 + 30, 30)), "11:00 pm");
  assert.equal(clockText(shiftBedtime(23 * 60 + 30, 30)), "12:00 am");
  assert.equal(clockText(shiftBedtime(0, -30)), "11:30 pm");
  assert.equal(clockText(shiftBedtime(20 * 60, -30)), "8:00 pm");
  assert.equal(clockText(shiftBedtime(3 * 60, 30)), "3:00 am");
  assert.equal(clockText(12 * 60), "12:00 pm");
});

test("the line under the number fits the situation", () => {
  assert.match(line(0, false), /Nothing yet/);
  assert.equal(line(120, false), "280 mg of room left today.");
  assert.match(line(120, true), /Past last call/);
  assert.match(line(360, false), /Nearly/);
  assert.match(line(460, true), /Over 400/);
});

test("coffee and energy drinks use their own numbers when set, pouches and gum never change", () => {
  const mine = { coffee: 150, energy: 300 };
  assert.equal(totalMg({ pouches: 1, gum: 1, coffee: 1, energy: 1 }, mine), 550);
  assert.equal(mgOf("pouches", mine), 60);
  assert.equal(mgOf("energy", mine), 300);
  assert.equal(mgOf("coffee"), 95);
  assert.equal(clampDrinkMg(163), 165);
  assert.equal(clampDrinkMg(2), 10);
  assert.equal(clampDrinkMg(9000), 500);
});
