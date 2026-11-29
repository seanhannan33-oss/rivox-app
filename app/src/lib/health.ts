// The bridge to Apple Health. Everything here runs on the phone and stays on the phone:
// nothing read from Health is ever sent to our server.
//
// Rules this file keeps so the app can't crash:
//  - the native module is loaded lazily, so Expo Go, Android and the web never touch it
//  - nothing is read or written until the person has been asked for these exact types
//  - every call is wrapped: a Health error is swallowed and the app carries on
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { HEALTH_VERSION, READ_TYPES, WRITE_TYPES, pruneMap, readMap, samplesFor, type Amounts, type HealthMap } from "./healthPlan";

type HK = typeof import("@kingstinct/react-native-healthkit");

let cached: HK | null | undefined;
function hk(): HK | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (Platform.OS !== "ios") return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@kingstinct/react-native-healthkit") as HK;
    if (mod.isHealthDataAvailable()) cached = mod;
  } catch {
    // Not in this build (Expo Go), or Health isn't on this device.
  }
  return cached;
}

const flagKey = (email: string) => `rivox.health.v1.${email}`;
const mapKey = (email: string) => `rivox.healthmap.v1.${email}`;
export const healthStorageKeys = (email: string) => [flagKey(email), mapKey(email)];

/** Whether this phone and this build can talk to Health at all. */
export function healthAvailable(): boolean {
  return hk() !== null;
}

const connected = new Map<string, boolean>();

export async function isConnected(email: string | null): Promise<boolean> {
  if (!email || !hk()) return false;
  const known = connected.get(email);
  if (known !== undefined) return known;
  const raw = await AsyncStorage.getItem(flagKey(email)).catch(() => null);
  const on = raw === String(HEALTH_VERSION);
  connected.set(email, on);
  return on;
}

/** Shows Apple's own permission sheet. They choose what to share there, type by type. */
export async function connectHealth(email: string): Promise<boolean> {
  const mod = hk();
  if (!mod) return false;
  try {
    await mod.requestAuthorization({ toRead: [...READ_TYPES], toShare: [...WRITE_TYPES] });
    await AsyncStorage.setItem(flagKey(email), String(HEALTH_VERSION));
    connected.set(email, true);
    return true;
  } catch {
    return false;
  }
}

/** Stops reading and writing. What's already in Health stays there: it's theirs to keep or delete in the Health app. */
export async function disconnectHealth(email: string): Promise<void> {
  connected.set(email, false);
  await AsyncStorage.multiRemove(healthStorageKeys(email)).catch(() => {});
}

async function loadMap(email: string): Promise<HealthMap> {
  try {
    const raw = await AsyncStorage.getItem(mapKey(email));
    return raw ? readMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

// One change to the map at a time, so two quick taps can't overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => {});
  return next;
}

/** Saves one logged item to Health and remembers which samples it made, under `key`. */
export function writeAmounts(email: string | null, key: string, amounts: Amounts, when: Date = new Date()): Promise<void> {
  return inOrder(async () => {
    const mod = hk();
    if (!email || !mod || !(await isConnected(email))) return;
    const made: [string, string][] = [];
    for (const s of samplesFor(amounts)) {
      try {
        const sample = await mod.saveQuantitySample(s.type as never, s.unit as never, s.value, when, when);
        if (sample?.uuid) made.push([s.type, sample.uuid]);
      } catch {
        // They may have said no to this one type. Skip it and carry on.
      }
    }
    if (made.length === 0) return;
    const map = await loadMap(email);
    map[key] = [...(map[key] ?? []), ...made];
    // Keep roughly the last 3,000 items: enough to undo anything recent.
    const keys = Object.keys(map);
    const keep = new Set(keys.slice(-3000));
    await AsyncStorage.setItem(mapKey(email), JSON.stringify(pruneMap(map, (k) => keep.has(k)))).catch(() => {});
  });
}

/** Takes back what `writeAmounts` saved under `key`. Only ever deletes samples this app made. */
export function eraseAmounts(email: string | null, key: string): Promise<void> {
  return inOrder(async () => {
    const mod = hk();
    if (!email || !mod || !(await isConnected(email))) return;
    const map = await loadMap(email);
    const pairs = map[key];
    if (!pairs) return;
    for (const [type, uuid] of pairs) {
      try {
        await mod.deleteObjects(type as never, { uuid });
      } catch {
        // Already gone, or permission withdrawn.
      }
    }
    delete map[key];
    await AsyncStorage.setItem(mapKey(email), JSON.stringify(map)).catch(() => {});
  });
}

/** Records a finished Train session as a strength workout. */
export async function writeWorkout(email: string | null, place: "home" | "gym", start: Date, end: Date): Promise<void> {
  const mod = hk();
  if (!email || !mod || !(await isConnected(email))) return;
  try {
    const type = place === "gym" ? mod.WorkoutActivityType.traditionalStrengthTraining : mod.WorkoutActivityType.functionalStrengthTraining;
    const from = end.getTime() - start.getTime() > 60_000 ? start : new Date(end.getTime() - 20 * 60_000);
    await mod.saveWorkoutSample(type, [], from, end);
  } catch {
    // Not allowed, or Health is busy. The session is still logged in the app.
  }
}

export interface HealthToday {
  steps: number | null;
  workouts: number;
  workoutMinutes: number;
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

/** Steps and workouts so far today, from every app and device that writes to Health. */
export async function readToday(email: string | null): Promise<HealthToday | null> {
  const mod = hk();
  if (!email || !mod || !(await isConnected(email))) return null;
  const out: HealthToday = { steps: null, workouts: 0, workoutMinutes: 0 };
  const from = startOfToday();
  const now = new Date();
  try {
    const stats = await mod.queryStatisticsForQuantity("HKQuantityTypeIdentifierStepCount", ["cumulativeSum"], {
      filter: { date: { startDate: from, endDate: now } },
      unit: "count",
    });
    const steps = stats.sumQuantity?.quantity;
    if (typeof steps === "number" && Number.isFinite(steps)) out.steps = Math.round(steps);
  } catch {
    // Left as "not shared".
  }
  try {
    const workouts = await mod.queryWorkoutSamples({ filter: { date: { startDate: from, endDate: now } }, limit: 50 });
    for (const w of workouts) {
      const json = w.toJSON();
      const seconds = json.duration?.unit === "s" || !json.duration?.unit ? json.duration?.quantity ?? 0 : (new Date(json.endDate).getTime() - new Date(json.startDate).getTime()) / 1000;
      out.workouts += 1;
      out.workoutMinutes += seconds / 60;
      w.dispose();
    }
  } catch {
    // Left at zero.
  }
  return out;
}

/** Their most recent weight in Health, in pounds. Null if there isn't one or they didn't share it. */
export async function readWeightLb(email: string | null): Promise<number | null> {
  const mod = hk();
  if (!email || !mod || !(await isConnected(email))) return null;
  try {
    const sample = await mod.getMostRecentQuantitySample("HKQuantityTypeIdentifierBodyMass", "lb");
    const lb = sample?.quantity;
    return typeof lb === "number" && Number.isFinite(lb) && lb > 0 ? Math.round(lb * 10) / 10 : null;
  } catch {
    return null;
  }
}
