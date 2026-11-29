// What's in each workout and the log of every set. Pure logic, no React Native imports.
import { repsFor, sessionKey, weekStart, type Move, type Session } from "./train";

export type Place = "home" | "gym";
export type WeightUnit = "lb" | "kg";

export interface Exercise {
  /** Stable forever: it's the key the log is stored under. */
  id: string;
  name: string;
  cue: string;
  sets: number;
  /** Reps to aim for. The first home exercise of each day climbs with the weeks instead. */
  reps: number;
  /** True when there's a bar or dumbbell to load. */
  weighted: boolean;
  /** Follows the plan's weekly rep climb. */
  climbs?: boolean;
}

const ex = (id: string, name: string, cue: string, sets: number, reps: number, weighted: boolean, climbs = false): Exercise => ({
  id,
  name,
  cue,
  sets,
  reps,
  weighted,
  climbs,
});

/** Two versions of every day, A and B, swapped each week so it doesn't go stale. */
const LIBRARY: Record<Place, Record<Move, [Exercise[], Exercise[]]>> = {
  home: {
    push: [
      [
        ex("pushup", "Push-ups", "Elbows in, chest to the floor.", 4, 8, false, true),
        ex("pike-pushup", "Pike push-ups", "Hips high, head between your hands.", 3, 8, false),
        ex("chair-dip", "Chair dips", "Shoulders down. Go until your arms hit 90.", 3, 10, false),
      ],
      [
        ex("pushup", "Push-ups", "Elbows in, chest to the floor.", 4, 8, false, true),
        ex("decline-pushup", "Feet-up push-ups", "Feet on a chair. Same rules.", 3, 8, false),
        ex("diamond-pushup", "Close-grip push-ups", "Hands under your chest. Slow down.", 3, 8, false),
      ],
    ],
    pull: [
      [
        ex("pullup", "Rows or pull-ups", "Chest to the bar. Kicking doesn't count.", 4, 5, false, true),
        ex("towel-row", "Towel rows", "Towel around a post, lean back, pull your chest in.", 3, 10, false),
        ex("superman", "Supermans", "Hold the top for a count of two.", 3, 12, false),
      ],
      [
        ex("pullup", "Rows or pull-ups", "Chest to the bar. Kicking doesn't count.", 4, 5, false, true),
        ex("chinup", "Chin-ups", "Palms facing you. Full hang at the bottom.", 3, 5, false),
        ex("reverse-snow-angel", "Reverse snow angels", "Face down, arms off the floor the whole way.", 3, 12, false),
      ],
    ],
    legs: [
      [
        ex("squat", "Squats", "Hips below knees or it didn't happen.", 4, 12, false, true),
        ex("reverse-lunge", "Reverse lunges", "Each leg. Back knee kisses the floor.", 3, 10, false),
        ex("glute-bridge", "Glute bridges", "Squeeze at the top. Don't arch your back.", 3, 15, false),
      ],
      [
        ex("squat", "Squats", "Hips below knees or it didn't happen.", 4, 12, false, true),
        ex("split-squat", "Split squats", "Each leg. Back foot on a chair if you're feeling brave.", 3, 8, false),
        ex("calf-raise", "Calf raises", "All the way up, all the way down.", 3, 20, false),
      ],
    ],
  },
  gym: {
    push: [
      [
        ex("bench-press", "Bench press", "Feet planted. Bar to the chest, no bouncing.", 4, 8, true),
        ex("overhead-press", "Overhead press", "Squeeze your glutes. Bar over your ears at the top.", 3, 8, true),
        ex("triceps-pushdown", "Triceps pushdowns", "Elbows pinned to your sides.", 3, 12, true),
      ],
      [
        ex("incline-db-press", "Incline dumbbell press", "Weight of one dumbbell. Elbows under your wrists.", 4, 10, true),
        ex("db-shoulder-press", "Dumbbell shoulder press", "Weight of one dumbbell. No leaning back.", 3, 10, true),
        ex("dip", "Dips", "Add weight if 10 is easy. Leave it at 0 if not.", 3, 10, true),
      ],
    ],
    pull: [
      [
        ex("barbell-row", "Barbell rows", "Flat back. Pull to your belt.", 4, 8, true),
        ex("lat-pulldown", "Lat pulldowns", "Bar to your collarbone. Don't swing.", 3, 10, true),
        ex("db-curl", "Dumbbell curls", "Weight of one dumbbell. Elbows still.", 3, 12, true),
      ],
      [
        ex("weighted-pullup", "Pull-ups", "Add weight if 8 is easy. Leave it at 0 if not.", 4, 6, true),
        ex("cable-row", "Seated cable rows", "Sit tall. Squeeze your shoulder blades.", 3, 10, true),
        ex("face-pull", "Face pulls", "Rope to your forehead, elbows high.", 3, 15, true),
      ],
    ],
    legs: [
      [
        ex("back-squat", "Squats", "Hips below knees or it didn't happen.", 4, 6, true),
        ex("romanian-deadlift", "Romanian deadlifts", "Soft knees. Push your hips back, bar close.", 3, 8, true),
        ex("leg-press", "Leg press", "Full range. Don't lock your knees.", 3, 12, true),
      ],
      [
        ex("deadlift", "Deadlifts", "Flat back, bar over your laces. Stand up with it.", 4, 5, true),
        ex("db-lunge", "Dumbbell lunges", "Weight of one dumbbell. Each leg.", 3, 10, true),
        ex("leg-curl", "Leg curls", "Slow on the way back.", 3, 12, true),
      ],
    ],
  },
};

/** This week's exercises for a day. Odd weeks get version A, even weeks version B. */
export function workoutFor(session: Session, place: Place, week: number): Exercise[] {
  const [a, b] = LIBRARY[place][session.move];
  return (week % 2 === 1 ? a : b).map((e) => (e.climbs ? { ...e, reps: repsFor(session, week) } : e));
}

export interface SetLog {
  /** Reps done. */
  r: number;
  /** Weight on the bar, in the unit they picked. Missing for bodyweight moves. */
  w?: number;
}

export interface LiftSession {
  /** Sets logged per exercise ID. */
  ex: Record<string, SetLog[]>;
  /** When the first set went in, ms since epoch. Lets a finished session be saved to Apple Health with its real length. */
  s?: number;
  /** When this was last changed, ms since epoch. Used to merge with the server. */
  t?: number;
}
/** Keyed the same way as the training log: "<week start>:<move>". */
export type LiftLog = Record<string, LiftSession>;

export const clampReps = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(200, Math.round(n))) : 0);
/** To the nearest half, so 2.5 lb plates work. */
export const clampWeight = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1500, Math.round(n * 2) / 2)) : 0);

export function setsDone(session: LiftSession | undefined, id: string): SetLog[] {
  return session?.ex[id] ?? [];
}

export function addSet(prev: LiftSession | undefined, e: Exercise, set: SetLog): LiftSession {
  const have = setsDone(prev, e.id);
  if (have.length >= e.sets) return prev ?? { ex: {} };
  const clean: SetLog = e.weighted ? { r: clampReps(set.r), w: clampWeight(set.w ?? 0) } : { r: clampReps(set.r) };
  return { ex: { ...(prev?.ex ?? {}), [e.id]: [...have, clean] }, s: prev?.s ?? Date.now() };
}

export function undoLastSet(prev: LiftSession | undefined, id: string): LiftSession {
  const have = setsDone(prev, id);
  return { ex: { ...(prev?.ex ?? {}), [id]: have.slice(0, -1) }, s: prev?.s };
}

/** The first exercise with sets still to do, or null when the workout is finished. */
export function currentExercise(workout: Exercise[], session: LiftSession | undefined): Exercise | null {
  return workout.find((e) => setsDone(session, e.id).length < e.sets) ?? null;
}

export function workoutDone(workout: Exercise[], session: LiftSession | undefined): boolean {
  return workout.length > 0 && currentExercise(workout, session) === null;
}

/** The most recent earlier workout that included this exercise. */
export function lastTime(log: LiftLog, id: string, beforeKey: string): SetLog[] | null {
  const day = beforeKey.slice(0, 10);
  const keys = Object.keys(log)
    .filter((k) => k.slice(0, 10) < day && (log[k]?.ex[id]?.length ?? 0) > 0)
    .sort();
  const key = keys[keys.length - 1];
  return key ? log[key]!.ex[id]! : null;
}

/**
 * One number to compare sets by. With weight it's the usual estimate of the
 * heaviest single they could lift (weight x (1 + reps / 30)), so 185 x 8 beats
 * 190 x 5. Without weight it's simply the reps.
 */
export function score(set: SetLog): number {
  if (set.r <= 0) return 0;
  return set.w !== undefined && set.w > 0 ? set.w * (1 + set.r / 30) : set.r;
}

export const best = (sets: SetLog[]): SetLog | null =>
  sets.reduce<SetLog | null>((top, s) => (score(s) > (top ? score(top) : 0) ? s : top), null);

/** Their best set ever on this exercise before a given workout. */
export function record(log: LiftLog, id: string, beforeKey: string): SetLog | null {
  const day = beforeKey.slice(0, 10);
  const all = Object.keys(log)
    .filter((k) => k.slice(0, 10) < day)
    .flatMap((k) => log[k]?.ex[id] ?? []);
  return best(all);
}

/** True when this set beats everything they'd done before today. A first-ever set isn't a record: there's nothing to beat. */
export function isRecord(log: LiftLog, id: string, key: string, set: SetLog): boolean {
  const old = record(log, id, key);
  return old !== null && score(set) > score(old) + 1e-9;
}

export function setText(set: SetLog, unit: WeightUnit): string {
  return set.w !== undefined && set.w > 0 ? `${set.w} ${unit} × ${set.r}` : `${set.r}`;
}

/** "185 lb × 8, 8, 7" or "12, 12, 10". */
export function setsText(sets: SetLog[], unit: WeightUnit): string {
  if (sets.length === 0) return "";
  const sameWeight = sets.every((s) => (s.w ?? 0) === (sets[0]!.w ?? 0));
  const w = sets[0]!.w ?? 0;
  if (sameWeight && w > 0) return `${w} ${unit} × ${sets.map((s) => s.r).join(", ")}`;
  return sets.map((s) => setText(s, unit)).join(", ");
}

/** What to pre-fill for the next set: what they just did, else last time's same set, else the plan. */
export function suggest(e: Exercise, done: SetLog[], before: SetLog[] | null): { reps: number; weight: number } {
  const prev = done[done.length - 1];
  const then = before?.[done.length] ?? before?.[before.length - 1];
  return { reps: prev?.r ?? then?.r ?? e.reps, weight: e.weighted ? (prev?.w ?? then?.w ?? 0) : 0 };
}

/** How many records they set in one workout, for the finish line. */
export function recordsIn(log: LiftLog, key: string, workout: Exercise[]): number {
  const session = log[key];
  return workout.filter((e) => {
    const top = best(setsDone(session, e.id));
    return top !== null && isRecord(log, e.id, key, top);
  }).length;
}

export function pruneLifts(log: LiftLog, cutoffDay: string): LiftLog {
  const out: LiftLog = {};
  for (const [k, v] of Object.entries(log)) if (k.slice(0, 10) >= cutoffDay) out[k] = v;
  return out;
}

export const liftKey = (today: string, move: Move) => sessionKey(weekStart(today), move);
