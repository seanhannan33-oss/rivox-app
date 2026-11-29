import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays } from "./days";
import { eraseAmounts, writeAmounts } from "./health";
import { amountsOfFood } from "./healthPlan";
import { MAX_MEALS, mealFrom, pruneFuel, recentItems, type FuelDays, type FuelItem, type Profile, type SavedMeal } from "./fuel";

interface Saved {
  profile: Profile | null;
  days: FuelDays;
  /** Meals they saved to log again with one tap. */
  meals: SavedMeal[];
}

export const fuelStorageKey = (email: string) => `rivox.fuel.v1.${email}`;
const keyFor = fuelStorageKey;

/** Protein log and body-weight target. Kept on this phone only: nothing here is sent to the server. */
export function useFuel(email: string | null, today: string) {
  const [saved, setSaved] = useState<Saved | null>(null);
  // Bumped to read the phone's copy again, after another screen has added to it.
  const [stamp, setStamp] = useState(0);
  const reload = useCallback(() => setStamp((n) => n + 1), []);

  useEffect(() => {
    if (!email) return;
    let alive = true;
    (async () => {
      let value: Saved = { profile: null, days: {}, meals: [] };
      try {
        const raw = await AsyncStorage.getItem(keyFor(email));
        const v = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
        if (v && typeof v === "object" && v.days && typeof v.days === "object") {
          value = { profile: v.profile ?? null, days: v.days, meals: Array.isArray(v.meals) ? v.meals : [] };
        }
      } catch {
        // Unreadable data: start fresh rather than crash.
      }
      if (alive) setSaved(value);
    })();
    return () => {
      alive = false;
    };
  }, [email, stamp]);

  const change = useCallback(
    (fn: (prev: Saved) => Saved) => {
      if (!email) return;
      setSaved((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        const pruned = { ...next, days: pruneFuel(next.days, addDays(today, -120)) };
        AsyncStorage.setItem(keyFor(email), JSON.stringify(pruned)).catch(() => {});
        return pruned;
      });
    },
    [email, today],
  );

  const setProfile = useCallback((profile: Profile) => change((p) => ({ ...p, profile })), [change]);

  const newId = (at: number) => `${at}-${Math.random().toString(36).slice(2, 8)}`;

  const addMany = useCallback(
    (items: FuelItem[]) =>
      change((p) => {
        const at = Date.now();
        const fresh = items.map((item, i) => ({ ...item, id: newId(at + i), at: at + i }));
        // Mirror to Apple Health when they've connected it. Does nothing otherwise.
        for (const e of fresh) void writeAmounts(email, `fuel:${e.id}`, amountsOfFood(e), new Date(e.at));
        return { ...p, days: { ...p.days, [today]: [...(p.days[today] ?? []), ...fresh] } };
      }),
    [change, today, email],
  );
  const add = useCallback((item: FuelItem) => addMany([item]), [addMany]);

  const saveMeal = useCallback(
    (name: string) =>
      change((p) => {
        const meal = mealFrom(name, p.days[today] ?? [], newId(Date.now()));
        return meal ? { ...p, meals: [meal, ...p.meals.filter((m) => m.name !== meal.name)].slice(0, MAX_MEALS) } : p;
      }),
    [change, today],
  );
  const removeMeal = useCallback((id: string) => change((p) => ({ ...p, meals: p.meals.filter((m) => m.id !== id) })), [change]);

  const remove = useCallback(
    (id: string) => {
      void eraseAmounts(email, `fuel:${id}`);
      change((p) => ({ ...p, days: { ...p.days, [today]: (p.days[today] ?? []).filter((e) => e.id !== id) } }));
    },
    [change, today, email],
  );

  const recent = useMemo(() => (saved ? recentItems(saved.days) : []), [saved]);

  return {
    ready: saved !== null,
    profile: saved?.profile ?? null,
    entries: saved?.days[today] ?? [],
    yesterday: saved?.days[addDays(today, -1)] ?? [],
    meals: saved?.meals ?? [],
    recent,
    setProfile,
    add,
    addMany,
    remove,
    saveMeal,
    removeMeal,
    reload,
  };
}
