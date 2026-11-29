import assert from "node:assert/strict";
import { test } from "node:test";
import { referenceText, changeOf, changeWord, chartOf, dayText, newestFirst, parseDay, parseValue, readLabs, shortDay, valueText, type LabEntry } from "./labs.ts";

test("values are accepted across the whole real range and typos are refused", () => {
  assert.equal(parseValue("612", "ng/dL"), 612);
  assert.equal(parseValue(" 612.4 ", "ng/dL"), 612);
  assert.equal(parseValue("21,3", "nmol/L"), 21.3);
  assert.equal(parseValue("", "ng/dL"), null);
  assert.equal(parseValue("abc", "ng/dL"), null);
  assert.equal(parseValue("0", "ng/dL"), null);
  assert.equal(parseValue("61200", "ng/dL"), null);
  assert.equal(parseValue("612", "nmol/L"), null); // almost certainly the wrong unit picked
});

test("dates are typed month first and can't be in the future", () => {
  assert.equal(parseDay("11/28/2026", "2026-11-28"), "2026-11-28");
  assert.equal(parseDay("3/5/26", "2026-11-28"), "2026-03-05");
  assert.equal(parseDay("11-29-2026", "2026-11-28"), null); // tomorrow
  assert.equal(parseDay("2/30/2026", "2026-11-28"), null); // not a day
  assert.equal(parseDay("13/1/2026", "2026-11-28"), null);
  assert.equal(parseDay("yesterday", "2026-11-28"), null);
  assert.equal(dayText("2026-03-05"), "3/5/2026");
  assert.equal(shortDay("2026-03-05"), "Mar '26");
});

const e = (day: string, total: number, unit: LabEntry["unit"] = "ng/dL"): LabEntry => ({ id: day, day, total, unit, note: "" });

test("the list is newest first and the chart is oldest first, one unit at a time", () => {
  const all = [e("2026-06-01", 500), e("2026-09-01", 600), e("2026-03-01", 400), e("2026-07-01", 20.5, "nmol/L")];
  assert.deepEqual(newestFirst(all).map((x) => x.day), ["2026-09-01", "2026-07-01", "2026-06-01", "2026-03-01"]);
  const chart = chartOf(all, "ng/dL");
  assert.deepEqual(chart.map((c) => c.entry.day), ["2026-03-01", "2026-06-01", "2026-09-01"]);
  assert.equal(chart[2]!.height, 1); // tallest bar is the highest number shown, nothing more
  assert.equal(chart[0]!.height, 0.75);
  assert.equal(chartOf(all, "nmol/L").length, 1);
  assert.deepEqual(chartOf([], "ng/dL"), []);
  assert.equal(valueText(e("x", 20.5, "nmol/L")), "20.5");
  assert.equal(valueText(e("x", 612)), "612");
});

test("stored entries are cleaned on the way back in", () => {
  const read = readLabs([
    { id: "a", day: "2026-11-01", total: 612, unit: "ng/dL", note: "  Quest,   8am " },
    { id: "b", day: "bad", total: 1, unit: "ng/dL" },
    { id: "c", day: "2026-11-01", total: 99999, unit: "ng/dL" },
    { id: "d", day: "2026-11-01", total: 5, unit: "mg" },
    "junk",
  ]);
  assert.deepEqual(read, [{ id: "a", day: "2026-11-01", total: 612, unit: "ng/dL", note: "Quest, 8am" }]);
  assert.deepEqual(readLabs("nope"), []);
});

test("the change between tests is plain subtraction, in one unit", () => {
  const all = [e("2026-03-01", 400), e("2026-06-01", 500), e("2026-09-01", 584), e("2026-07-01", 20.5, "nmol/L")];
  assert.deepEqual(changeOf(all, "ng/dL"), { sinceLast: 84, sinceFirst: 184 });
  assert.deepEqual(changeOf(all.slice(0, 2), "ng/dL"), { sinceLast: 100, sinceFirst: null }); // two tests: one comparison
  assert.deepEqual(changeOf(all, "nmol/L"), { sinceLast: null, sinceFirst: null });
  assert.equal(changeWord(84, "ng/dL"), "Up 84 from");
  assert.equal(changeWord(-12, "ng/dL"), "Down 12 from");
  assert.equal(changeWord(0, "ng/dL"), "Same as");
  assert.equal(changeWord(1.25, "nmol/L"), "Up 1.3 from");
});

test("the published reference range reads the same in either unit", () => {
  assert.equal(referenceText("ng/dL"), "264 to 916 ng/dL");
  assert.equal(referenceText("nmol/L"), "about 9.2 to 31.8 nmol/L");
});
