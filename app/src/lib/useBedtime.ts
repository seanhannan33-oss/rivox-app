import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_BEDTIME, DEFAULT_DRINK_MG, clampDrinkMg, type DrinkMg } from "./caffeine";

const key = (email: string) => `rivox.bedtime.v1.${email}`;

interface Prefs {
  /** Minutes after midnight. */
  bedtime: number;
  drinks: DrinkMg;
}
const DEFAULTS: Prefs = { bedtime: DEFAULT_BEDTIME, drinks: DEFAULT_DRINK_MG };

const validBedtime = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 1440;

/** Reads what's stored. Early builds stored only the bedtime, as a bare number. */
export function readCaffeinePrefs(raw: string | null): Prefs {
  if (raw === null) return DEFAULTS;
  try {
    const v = JSON.parse(raw) as unknown;
    if (validBedtime(v)) return { ...DEFAULTS, bedtime: v };
    if (v && typeof v === "object") {
      const o = v as { bedtime?: unknown; drinks?: { coffee?: unknown; energy?: unknown } };
      const drink = (n: unknown, fallback: number) => (typeof n === "number" && clampDrinkMg(n) > 0 ? clampDrinkMg(n) : fallback);
      return {
        bedtime: validBedtime(o.bedtime) ? o.bedtime : DEFAULTS.bedtime,
        drinks: { coffee: drink(o.drinks?.coffee, DEFAULTS.drinks.coffee), energy: drink(o.drinks?.energy, DEFAULTS.drinks.energy) },
      };
    }
  } catch {
    // Unreadable: fall back to the defaults.
  }
  return DEFAULTS;
}

/** Bedtime and their own caffeine numbers for coffee and energy drinks. Settings on this phone only. */
export function useBedtime(email: string | null) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);

  useEffect(() => {
    if (!email) return;
    let alive = true;
    AsyncStorage.getItem(key(email))
      .then((raw) => {
        if (alive) setPrefs(readCaffeinePrefs(raw));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [email]);

  const change = useCallback(
    (fn: (prev: Prefs) => Prefs) =>
      setPrefs((prev) => {
        const next = fn(prev);
        if (email) AsyncStorage.setItem(key(email), JSON.stringify(next)).catch(() => {});
        return next;
      }),
    [email],
  );

  const setBedtime = useCallback((bedtime: number) => change((p) => ({ ...p, bedtime })), [change]);
  const setDrinkMg = useCallback(
    (drink: keyof DrinkMg, mg: number) => change((p) => ({ ...p, drinks: { ...p.drinks, [drink]: clampDrinkMg(mg) } })),
    [change],
  );

  return { bedtime: prefs.bedtime, drinks: prefs.drinks, setBedtime, setDrinkMg };
}
