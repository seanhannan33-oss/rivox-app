// Caffeine for the day and when to stop. Pure logic.
import type { DayEntry } from "./days";

/** What's on each product's label, a typical figure for coffee, and 200 mg as the baseline for an energy drink. */
export const SOURCES = [
  { key: "pouches", name: "Pouch", plural: "pouches", mg: 60, ours: true },
  { key: "gum", name: "Gum", plural: "pieces of gum", mg: 40, ours: true },
  { key: "coffee", name: "Coffee", plural: "coffees", mg: 95, ours: false },
  { key: "energy", name: "Energy drink", plural: "energy drinks", mg: 200, ours: false },
] as const;
export type SourceKey = (typeof SOURCES)[number]["key"];

/** The amount a day the FDA has cited as not generally associated with negative effects for most adults. */
export const DAILY_GUIDE_MG = 400;
/** Stop this long before bed. A common rule of thumb, since caffeine lingers for hours. */
export const HOURS_BEFORE_BED = 8;
export const DEFAULT_BEDTIME = 22 * 60 + 30;

type DrinkKey = "coffee" | "energy";
const isDrink = (key: SourceKey): key is DrinkKey => key === "coffee" || key === "energy";

/** How many of a source they've logged today. */
export function count(e: DayEntry | undefined, key: SourceKey): number {
  if (isDrink(key)) return (e?.drinks ?? []).filter((d) => d.k === key).length;
  return Math.max(0, e?.[key] ?? 0);
}

/** Their own numbers for coffee and energy drinks, since a cold brew isn't a diner coffee. Pouches and gum are fixed by the label. */
export interface DrinkMg {
  coffee: number;
  energy: number;
}
export const DEFAULT_DRINK_MG: DrinkMg = { coffee: 95, energy: 200 };
export const DRINK_STEP = 5;

export const clampDrinkMg = (n: number) => (Number.isFinite(n) ? Math.max(10, Math.min(500, Math.round(n / DRINK_STEP) * DRINK_STEP)) : 0);

/** Milligrams the next one of a source will be logged at. */
export function mgOf(key: SourceKey, drinks: DrinkMg = DEFAULT_DRINK_MG): number {
  if (isDrink(key)) return drinks[key];
  return SOURCES.find((s) => s.key === key)!.mg;
}

/** Each coffee and energy drink counts at the amount it was logged with, so changing the setting later doesn't rewrite the morning. */
export function totalMg(e: DayEntry | undefined): number {
  const fixed = SOURCES.filter((s) => !isDrink(s.key)).reduce((sum, s) => sum + count(e, s.key) * s.mg, 0);
  return fixed + (e?.drinks ?? []).reduce((sum, d) => sum + d.mg, 0);
}

/** Logs one more, or takes the most recent one off. A drink is logged at the amount passed in. */
export function bump(e: DayEntry | undefined, key: SourceKey, by: 1 | -1, drinks: DrinkMg = DEFAULT_DRINK_MG): DayEntry {
  const base = e ?? {};
  if (!isDrink(key)) return { ...base, [key]: Math.max(0, Math.min(40, count(e, key) + by)) };
  const list = base.drinks ?? [];
  if (by === 1) return list.length >= 40 ? base : { ...base, drinks: [...list, { k: key, mg: drinks[key] }] };
  const last = list.map((d) => d.k).lastIndexOf(key);
  return last === -1 ? base : { ...base, drinks: list.filter((_, i) => i !== last) };
}

/** "150 + 95 mg" for a drink logged at different amounts, "190 mg" otherwise. Empty when none. */
export function drinkAmounts(e: DayEntry | undefined, key: DrinkKey): string {
  const mgs = (e?.drinks ?? []).filter((d) => d.k === key).map((d) => d.mg);
  if (mgs.length === 0) return "";
  const same = mgs.every((m) => m === mgs[0]);
  return same ? `${mgs.reduce((a, c) => a + c, 0)} mg` : `${mgs.join(" + ")} mg`;
}

/** "2 pouches, 1 coffee" */
export function breakdown(e: DayEntry | undefined): string {
  return SOURCES.filter((s) => count(e, s.key) > 0)
    .map((s) => `${count(e, s.key)} ${count(e, s.key) === 1 ? s.name.toLowerCase() : s.plural}`)
    .join(", ");
}

const DAY = 24 * 60;
const wrap = (m: number) => ((m % DAY) + DAY) % DAY;

/** Minutes after midnight for the last caffeine of the day, from a bedtime in minutes after midnight. */
export function lastCall(bedtime: number): number {
  return wrap(bedtime - HOURS_BEFORE_BED * 60);
}

/**
 * True between last call and bedtime. Works when bedtime is after midnight:
 * a 12:30 am bedtime means last call at 4:30 pm, and 11 pm still counts as past it.
 */
export function pastLastCall(nowMinutes: number, bedtime: number): boolean {
  const sinceCall = wrap(nowMinutes - lastCall(bedtime));
  return sinceCall < HOURS_BEFORE_BED * 60;
}

export function clockText(minutes: number): string {
  const m = wrap(minutes);
  const h = Math.floor(m / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** Half-hour steps between 8 pm and 3 am, which covers anyone with a job. */
export function shiftBedtime(bedtime: number, by: 30 | -30): number {
  const earliest = 20 * 60;
  const latest = 27 * 60;
  const asLate = bedtime < 12 * 60 ? bedtime + DAY : bedtime; // 1 am is "25:00" for comparing
  return wrap(Math.max(earliest, Math.min(latest, asLate + by)));
}

export const minutesNow = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function line(mg: number, past: boolean): string {
  if (mg === 0) return "Nothing yet. Suspicious.";
  if (mg > DAILY_GUIDE_MG) return `Over ${DAILY_GUIDE_MG} mg. That's the day's lot. Water from here.`;
  if (past) return "Past last call. Your sleep is going to send the bill.";
  if (mg >= DAILY_GUIDE_MG - 60) return "Nearly at the line. Make the next one count.";
  return `${DAILY_GUIDE_MG - mg} mg of room left today.`;
}
