import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_BEDTIME } from "./caffeine";

const key = (email: string) => `rivox.bedtime.v1.${email}`;

/** When they go to bed, in minutes after midnight. A setting on this phone, used only to work out last call. */
export function useBedtime(email: string | null) {
  const [bedtime, setState] = useState(DEFAULT_BEDTIME);

  useEffect(() => {
    if (!email) return;
    let alive = true;
    AsyncStorage.getItem(key(email))
      .then((raw) => {
        const n = Number(raw);
        if (alive && raw !== null && Number.isInteger(n) && n >= 0 && n < 1440) setState(n);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [email]);

  const setBedtime = useCallback(
    (minutes: number) => {
      setState(minutes);
      if (email) AsyncStorage.setItem(key(email), String(minutes)).catch(() => {});
    },
    [email],
  );

  return { bedtime, setBedtime };
}
