import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../session";
import { addDays } from "./days";
import { pruneLifts, type LiftLog, type LiftSession, type Place, type WeightUnit } from "./lifts";
import { mergeLifts, readLifts } from "./sync";
import { useSyncedDoc } from "./useSyncedDoc";

export const liftsStorageKey = (email: string) => `rivox.lifts.v1.${email}`;
const prefsKey = (email: string) => `rivox.trainprefs.v1.${email}`;
const emptyLifts = (): LiftLog => ({});

export interface TrainPrefs {
  /** Null until they've said where they train. */
  place: Place | null;
  unit: WeightUnit;
}

/** Every set they've logged: on the phone first, mirrored to the server so a new phone keeps their records. */
export function useLifts(today: string) {
  const { email, token } = useSession();
  const { ready, doc, change } = useSyncedDoc<LiftLog>({
    email,
    token,
    part: "lifts",
    storageKey: liftsStorageKey,
    empty: emptyLifts,
    read: readLifts,
    merge: mergeLifts,
  });

  const update = useCallback(
    (key: string, fn: (prev: LiftSession | undefined) => LiftSession) =>
      // Three years of history, so records mean something.
      change((prev) => pruneLifts({ ...prev, [key]: { ...fn(prev[key]), t: Date.now() } }, addDays(today, -1100))),
    [change, today],
  );

  // Where they train and which unit they lift in. A setting for this phone, not something to sync.
  const [prefs, setPrefsState] = useState<TrainPrefs | null>(null);
  useEffect(() => {
    if (!email) return;
    let alive = true;
    (async () => {
      let value: TrainPrefs = { place: null, unit: "lb" };
      try {
        const raw = await AsyncStorage.getItem(prefsKey(email));
        const v = raw ? (JSON.parse(raw) as Partial<TrainPrefs>) : null;
        if (v) value = { place: v.place === "home" || v.place === "gym" ? v.place : null, unit: v.unit === "kg" ? "kg" : "lb" };
      } catch {
        // Unreadable: ask again.
      }
      if (alive) setPrefsState(value);
    })();
    return () => {
      alive = false;
    };
  }, [email]);

  const setPrefs = useCallback(
    (next: Partial<TrainPrefs>) =>
      setPrefsState((prev) => {
        const value = { ...(prev ?? { place: null, unit: "lb" as const }), ...next };
        if (email) AsyncStorage.setItem(prefsKey(email), JSON.stringify(value)).catch(() => {});
        return value;
      }),
    [email],
  );

  return { ready: ready && prefs !== null, lifts: doc ?? {}, update, prefs: prefs ?? { place: null, unit: "lb" as const }, setPrefs };
}
