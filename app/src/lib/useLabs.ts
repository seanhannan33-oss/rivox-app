import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { MAX_ENTRIES, clampNote, newestFirst, readLabs, type LabEntry, type TUnit } from "./labs";

export const labsStorageKey = (email: string) => `rivox.labs.v1.${email}`;

/** The member's own lab results. Kept on this phone only: nothing here is ever sent to the server. */
export function useLabs(email: string | null) {
  const [entries, setEntries] = useState<LabEntry[] | null>(null);

  useEffect(() => {
    if (!email) return;
    let alive = true;
    (async () => {
      let value: LabEntry[] = [];
      try {
        const raw = await AsyncStorage.getItem(labsStorageKey(email));
        value = raw ? readLabs(JSON.parse(raw)) : [];
      } catch {
        // Unreadable: start empty rather than crash.
      }
      if (alive) setEntries(value);
    })();
    return () => {
      alive = false;
    };
  }, [email]);

  const save = useCallback(
    (fn: (prev: LabEntry[]) => LabEntry[]) => {
      if (!email) return;
      setEntries((prev) => {
        if (!prev) return prev;
        const next = newestFirst(fn(prev)).slice(0, MAX_ENTRIES);
        AsyncStorage.setItem(labsStorageKey(email), JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [email],
  );

  const add = useCallback(
    (day: string, total: number, unit: TUnit, note: string) =>
      save((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, day, total, unit, note: clampNote(note) }]),
    [save],
  );
  const remove = useCallback((id: string) => save((prev) => prev.filter((e) => e.id !== id)), [save]);

  return { ready: entries !== null, entries: entries ?? [], add, remove };
}
