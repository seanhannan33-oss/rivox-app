// What goes to and from Apple Health, as plain data. Pure logic, no native imports,
// so the mapping can be tested without a phone.

export const READ_TYPES = ["HKQuantityTypeIdentifierBodyMass", "HKQuantityTypeIdentifierStepCount", "HKWorkoutTypeIdentifier"] as const;
export const WRITE_TYPES = [
  "HKQuantityTypeIdentifierDietaryProtein",
  "HKQuantityTypeIdentifierDietaryEnergyConsumed",
  "HKQuantityTypeIdentifierDietaryCarbohydrates",
  "HKQuantityTypeIdentifierDietaryFatTotal",
  "HKQuantityTypeIdentifierDietaryCaffeine",
  "HKWorkoutTypeIdentifier",
] as const;

/** Bumped whenever the lists above change, so people are asked again for the new types before we touch them. */
export const HEALTH_VERSION = 1;

export type Nutrient = "protein" | "kcal" | "carbs" | "fat" | "caffeine";

export const NUTRIENTS: Record<Nutrient, { type: (typeof WRITE_TYPES)[number]; unit: "g" | "kcal" | "mg" }> = {
  protein: { type: "HKQuantityTypeIdentifierDietaryProtein", unit: "g" },
  kcal: { type: "HKQuantityTypeIdentifierDietaryEnergyConsumed", unit: "kcal" },
  carbs: { type: "HKQuantityTypeIdentifierDietaryCarbohydrates", unit: "g" },
  fat: { type: "HKQuantityTypeIdentifierDietaryFatTotal", unit: "g" },
  caffeine: { type: "HKQuantityTypeIdentifierDietaryCaffeine", unit: "mg" },
};

export type Amounts = Partial<Record<Nutrient, number>>;

/** The samples to save for one logged item. Zeroes and nonsense are left out. */
export function samplesFor(amounts: Amounts): { nutrient: Nutrient; type: string; unit: string; value: number }[] {
  return (Object.keys(NUTRIENTS) as Nutrient[])
    .filter((n) => {
      const v = amounts[n];
      return typeof v === "number" && Number.isFinite(v) && v > 0 && v < 100_000;
    })
    .map((n) => ({ nutrient: n, type: NUTRIENTS[n].type, unit: NUTRIENTS[n].unit, value: amounts[n]! }));
}

/** What a Fuel entry sends to Health. Protein always, the rest only when the food came with them. */
export function amountsOfFood(item: { grams: number; kcal?: number; carbs?: number; fat?: number }): Amounts {
  return { protein: item.grams, kcal: item.kcal, carbs: item.carbs, fat: item.fat };
}

/** The key one caffeine log is remembered under, so taking it off in the app takes it out of Health too. */
export const caffeineKey = (day: string, source: string, nth: number) => `caf:${day}:${source}:${nth}`;

/** Which saved samples belong to which thing in the app: key -> [type, uuid] pairs. */
export type HealthMap = Record<string, [string, string][]>;

/** Keeps the map from growing forever: fuel and caffeine keys older than the cutoff day are dropped. */
export function pruneMap(map: HealthMap, keep: (key: string) => boolean): HealthMap {
  const out: HealthMap = {};
  for (const [k, v] of Object.entries(map)) if (keep(k)) out[k] = v;
  return out;
}

export function readMap(value: unknown): HealthMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: HealthMap = {};
  for (const [k, v] of Object.entries(value)) {
    if (!Array.isArray(v)) continue;
    const pairs = v.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string");
    if (pairs.length > 0) out[k] = pairs;
  }
  return out;
}

const KG_PER_LB = 0.45359237;
export const lbToKg = (lb: number) => Math.round(lb * KG_PER_LB * 10) / 10;

export function workoutLine(count: number, minutes: number): string {
  if (count === 0) return "No workouts in Health today.";
  return `${count} ${count === 1 ? "workout" : "workouts"}, ${Math.round(minutes)} min.`;
}
