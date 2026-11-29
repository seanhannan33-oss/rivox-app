// Protein tracking. Pure logic, no React Native imports.

export type Unit = "lb" | "kg";

export interface Profile {
  weight: number;
  unit: Unit;
  /** Daily protein target in grams. */
  target: number;
}

export interface FuelEntry {
  id: string;
  /** ms since epoch. */
  at: number;
  /** Grams of protein. */
  grams: number;
  label: string;
  source: "photo" | "quick" | "food" | "scan" | "meal";
  /** Set when the food came from search or a barcode, where the full numbers are known. */
  kcal?: number;
  carbs?: number;
  fat?: number;
  /** How much they ate, in words: "150 g" or "2 servings". */
  portion?: string;
}

/** What a logged item is, without when it was logged. This is what a saved meal keeps. */
export type FuelItem = Omit<FuelEntry, "id" | "at">;

export interface SavedMeal {
  id: string;
  name: string;
  items: FuelItem[];
}

export interface FoodMacros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** A food from search or a barcode. Numbers are per 100 g. */
export interface Food {
  id: string;
  name: string;
  brand: string;
  per100: FoodMacros;
  serving: { grams: number; label: string } | null;
}

/**
 * 0.8 g of protein per pound of body weight, a common middle-of-the-road
 * target for men who train. Rounded to the nearest 5 and kept in a sane range.
 */
export const GRAMS_PER_LB = 0.8;
const KG_TO_LB = 2.20462;

export function weightOk(weight: number, unit: Unit): boolean {
  if (!Number.isFinite(weight)) return false;
  const lb = unit === "kg" ? weight * KG_TO_LB : weight;
  return lb >= 80 && lb <= 500;
}

export function targetFor(weight: number, unit: Unit): number {
  const lb = unit === "kg" ? weight * KG_TO_LB : weight;
  const raw = Math.round((lb * GRAMS_PER_LB) / 5) * 5;
  return Math.max(80, Math.min(250, raw));
}

export const total = (entries: FuelEntry[]) => entries.reduce((n, e) => n + e.grams, 0);

export type Slot = "BREAKFAST" | "LUNCH" | "SNACK" | "DINNER";
export const SLOTS: Slot[] = ["BREAKFAST", "LUNCH", "SNACK", "DINNER"];

/** Which meal a log falls under, by the clock on their phone. */
export function slotFor(at: number): Slot {
  const d = new Date(at);
  const h = d.getHours() + d.getMinutes() / 60;
  if (h < 10.5) return "BREAKFAST";
  if (h < 15) return "LUNCH";
  if (h < 17.5) return "SNACK";
  return "DINNER";
}

export function bySlot(entries: FuelEntry[]): Record<Slot, number> {
  const out: Record<Slot, number> = { BREAKFAST: 0, LUNCH: 0, SNACK: 0, DINNER: 0 };
  for (const e of entries) out[slotFor(e.at)] += e.grams;
  return out;
}

export function statusLine(sum: number, target: number): string {
  const short = target - sum;
  if (sum === 0) return "Nothing logged. Your muscles noticed.";
  if (short > 0) return `${short} g short. Fix it.`;
  if (short === 0) return "Number hit. Do it again tomorrow.";
  return `${-short} g over. Nobody's mad.`;
}

export function clampGrams(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(300, Math.round(n)));
}

export function timeLabel(at: number): string {
  const d = new Date(at);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "am" : "pm"}`;
}

export type FuelDays = Record<string, FuelEntry[]>;

export function pruneFuel(days: FuelDays, cutoffKey: string): FuelDays {
  const out: FuelDays = {};
  for (const [k, v] of Object.entries(days)) if (k >= cutoffKey && v.length > 0) out[k] = v;
  return out;
}

/** How much of a food they ate. Kept in a sane range so a typo can't log a kilo of butter. */
export function clampAmount(grams: number): number {
  if (!Number.isFinite(grams)) return 0;
  return Math.max(0, Math.min(2000, Math.round(grams)));
}

/** A food and an amount, as something to log. */
export function portionOf(food: Food, grams: number, source: "food" | "scan"): FuelItem {
  const g = clampAmount(grams);
  const k = g / 100;
  const servings = food.serving ? g / food.serving.grams : 0;
  const whole = food.serving && Math.abs(servings - Math.round(servings)) < 0.01 && servings >= 1;
  return {
    grams: clampGrams(food.per100.protein * k),
    kcal: Math.round(food.per100.kcal * k),
    carbs: Math.round(food.per100.carbs * k),
    fat: Math.round(food.per100.fat * k),
    label: food.brand ? `${food.name}, ${food.brand}` : food.name,
    portion: whole ? `${Math.round(servings)} × ${food.serving!.label}` : `${g} g`,
    source,
  };
}

export interface DayMacros {
  kcal: number;
  carbs: number;
  fat: number;
  /** How many of the day's entries had full numbers. Photos and quick adds only carry protein. */
  counted: number;
}

export function macroTotals(entries: FuelEntry[]): DayMacros {
  const out: DayMacros = { kcal: 0, carbs: 0, fat: 0, counted: 0 };
  for (const e of entries) {
    if (e.kcal === undefined) continue;
    out.kcal += e.kcal;
    out.carbs += e.carbs ?? 0;
    out.fat += e.fat ?? 0;
    out.counted += 1;
  }
  return out;
}

const itemOf = ({ id: _id, at: _at, ...item }: FuelEntry): FuelItem => item;

/** The last few different foods they logged from search or a scan, newest first, for one-tap logging again. */
export function recentItems(days: FuelDays, limit = 8): FuelItem[] {
  const seen = new Set<string>();
  const out: FuelItem[] = [];
  const all = Object.keys(days)
    .sort()
    .reverse()
    .flatMap((k) => [...(days[k] ?? [])].reverse());
  for (const e of all) {
    if (e.source !== "food" && e.source !== "scan") continue;
    const key = `${e.label}|${e.portion ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(itemOf(e));
    if (out.length >= limit) break;
  }
  return out;
}

/** A day's entries as a meal to save. Empty names get a plain one. */
export function mealFrom(name: string, entries: FuelEntry[], id: string): SavedMeal | null {
  if (entries.length === 0) return null;
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 30) || "My usual";
  return { id, name: clean, items: entries.map((e) => ({ ...itemOf(e), source: "meal" as const })) };
}

export const mealProtein = (meal: SavedMeal) => meal.items.reduce((n, i) => n + i.grams, 0);
export const MAX_MEALS = 12;
