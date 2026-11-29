// A plain logbook for the member's own blood test results. Pure logic.
// It records what they type and shows it back. It never judges a number:
// no ranges, no "low" or "normal", and nothing here is sent to the server.

export type TUnit = "ng/dL" | "nmol/L";

export interface LabEntry {
  id: string;
  /** The day the blood was drawn, YYYY-MM-DD. */
  day: string;
  /** Total testosterone, in the unit they chose. */
  total: number;
  unit: TUnit;
  /** Anything they want to remember: the lab, the time of day. */
  note: string;
}

/** Wide enough for any real result in either unit, tight enough to catch a typo. */
const LIMITS: Record<TUnit, { min: number; max: number; step: number }> = {
  "ng/dL": { min: 1, max: 5000, step: 1 },
  "nmol/L": { min: 0.1, max: 175, step: 0.1 },
};

export function parseValue(text: string, unit: TUnit): number | null {
  const n = Number(text.replace(",", ".").trim());
  if (text.trim() === "" || !Number.isFinite(n)) return null;
  const { min, max, step } = LIMITS[unit];
  if (n < min || n > max) return null;
  return Math.round(n / step) * step === n ? n : Math.round(n * (1 / step)) / (1 / step);
}

/** "11/28/2026" or "11/28/26" -> "2026-11-28". Null if it isn't a real day or is in the future. */
export function parseDay(text: string, today: string): string | null {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(text);
  if (!m) return null;
  const month = Number(m[1]);
  const date = Number(m[2]);
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(year, month - 1, date);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== date) return null;
  const key = `${year}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
  return key > today || year < 1990 ? null : key;
}

export function dayText(key: string): string {
  const [y, m, d] = key.split("-");
  return `${Number(m)}/${Number(d)}/${y}`;
}

export function shortDay(key: string): string {
  const [y, m] = key.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(m) - 1]} '${y!.slice(2)}`;
}

/** Newest first, for the list. */
export function newestFirst(entries: LabEntry[]): LabEntry[] {
  return [...entries].sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? 1 : -1));
}

/**
 * The last few results in one unit, oldest to newest, with a bar height from 0.25 to 1.
 * Heights are relative to the highest bar shown and say nothing about what any number means.
 */
export function chartOf(entries: LabEntry[], unit: TUnit, max = 8): { entry: LabEntry; height: number }[] {
  const same = newestFirst(entries.filter((e) => e.unit === unit)).slice(0, max).reverse();
  const top = Math.max(...same.map((e) => e.total), 0);
  return same.map((entry) => ({ entry, height: top > 0 ? 0.25 + 0.75 * (entry.total / top) : 0.25 }));
}

/**
 * A published reference range, shown as background reading only. It describes a study
 * population, not the member: the app never places their result against it or labels it.
 * Source: Travison TG et al., J Clin Endocrinol Metab 2017;102(4):1161-1173. The 2.5th to
 * 97.5th percentile in healthy, nonobese men aged 19 to 39, measured against the CDC reference method.
 */
export const REFERENCE = {
  low: 264,
  high: 916,
  who: "healthy, nonobese men aged 19 to 39",
  source: "Travison et al., J Clin Endocrinol Metab, 2017",
};
const NMOL_PER_NG_DL = 0.0347;

export function referenceText(unit: TUnit): string {
  if (unit === "ng/dL") return `${REFERENCE.low} to ${REFERENCE.high} ng/dL`;
  return `about ${(REFERENCE.low * NMOL_PER_NG_DL).toFixed(1)} to ${(REFERENCE.high * NMOL_PER_NG_DL).toFixed(1)} nmol/L`;
}

export interface Change {
  /** Latest minus the result before it. */
  sinceLast: number | null;
  /** Latest minus the earliest result. Null when that's the same comparison as sinceLast. */
  sinceFirst: number | null;
}

/** Plain arithmetic between their own results in one unit. No judgement about what the numbers mean. */
export function changeOf(entries: LabEntry[], unit: TUnit): Change {
  const same = newestFirst(entries.filter((e) => e.unit === unit));
  const round = (n: number) => (unit === "nmol/L" ? Math.round(n * 10) / 10 : Math.round(n));
  if (same.length < 2) return { sinceLast: null, sinceFirst: null };
  const latest = same[0]!.total;
  return {
    sinceLast: round(latest - same[1]!.total),
    sinceFirst: same.length > 2 ? round(latest - same[same.length - 1]!.total) : null,
  };
}

/** "Up 84", "Down 12", "Same as". */
export function changeWord(n: number, unit: TUnit): string {
  if (n === 0) return "Same as";
  const size = unit === "nmol/L" ? Math.abs(n).toFixed(1) : String(Math.abs(n));
  return `${n > 0 ? "Up" : "Down"} ${size} from`;
}

export const MAX_ENTRIES = 200;
export const clampNote = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 60);

export function valueText(e: LabEntry): string {
  return e.unit === "nmol/L" ? e.total.toFixed(1) : String(e.total);
}

/** Reads what's stored on the phone. Anything malformed is dropped. */
export function readLabs(value: unknown): LabEntry[] {
  if (!Array.isArray(value)) return [];
  const out: LabEntry[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const e = v as Record<string, unknown>;
    const unit: TUnit | null = e.unit === "ng/dL" || e.unit === "nmol/L" ? e.unit : null;
    if (!unit || typeof e.id !== "string" || typeof e.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.day)) continue;
    const total = typeof e.total === "number" ? parseValue(String(e.total), unit) : null;
    if (total === null) continue;
    out.push({ id: e.id, day: e.day, total, unit, note: typeof e.note === "string" ? clampNote(e.note) : "" });
  }
  return out.slice(0, MAX_ENTRIES);
}
