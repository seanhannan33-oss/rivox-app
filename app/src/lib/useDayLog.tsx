import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { useSession } from "../session";
import { putCheckin } from "../api";
import { badgeEarnedToday, checkedIn, dateKey, prune, savesLine, streakInfo, type DayEntry } from "./days";
import { mergeDays, readDays, type DaysDoc } from "./sync";
import { useSyncedDoc } from "./useSyncedDoc";

export const daysStorageKey = (email: string) => `rivox.days.v1.${email}`;
const emptyDays = (): DaysDoc => ({ firstDay: dateKey(new Date()), log: {} });

interface DayLogValue {
  ready: boolean;
  today: string;
  /** The first day they used the app. Screens prefer the real subscription date when they have one. */
  firstDay: string;
  entry: DayEntry;
  streak: number;
  /** Longest run ever. Badges are earned on this. */
  best: number;
  /** The badge today's check-in earned, if it did. */
  earnedToday: number | null;
  /** Streak saves in hand. */
  saves: number;
  /** A line about saves, when there's something to say. */
  savesNote: string | null;
  /** Members who've checked in today, this one included. Null until the server answers. */
  crowd: number | null;
  /** Their points balance, from the server. Null until it answers. */
  points: number | null;
  update: (change: (entry: DayEntry | undefined) => DayEntry) => void;
}

const DayLogContext = createContext<DayLogValue | null>(null);

/** One shared copy of the member's check-ins, so every tab sees the same thing at the same time. */
export function DayLogProvider({ children }: { children: ReactNode }) {
  const { email, token } = useSession();
  const [today, setToday] = useState(() => dateKey(new Date()));

  // Roll over to a new day if the app sits open past midnight or comes back from the background.
  useEffect(() => {
    const tick = () => setToday(dateKey(new Date()));
    const timer = setInterval(tick, 60_000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") tick();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  const { ready, doc, change } = useSyncedDoc<DaysDoc>({
    email,
    token,
    part: "days",
    storageKey: daysStorageKey,
    empty: emptyDays,
    read: readDays,
    merge: mergeDays,
  });

  const update = useCallback(
    (fn: (entry: DayEntry | undefined) => DayEntry) =>
      change((prev) => ({
        ...prev,
        log: prune({ ...prev.log, [today]: { ...fn(prev.log[today]), t: Date.now() } }, today),
      })),
    [change, today],
  );

  // Tell the server whether they're checked in today, and get the real count back.
  // One yes/no per day is all that's sent. Runs on load, on change, and on a new day.
  const done = doc ? checkedIn(doc.log[today]) : null;
  const [crowd, setCrowd] = useState<number | null>(null);
  const [points, setPoints] = useState<number | null>(null);
  useEffect(() => {
    if (!token || done === null) return;
    let alive = true;
    putCheckin(token, today, done)
      .then((res) => {
        if (!alive) return;
        setCrowd(res.count);
        if (typeof res.points === "number") setPoints(Math.max(0, res.points));
      })
      .catch(() => {
        // No signal: the count just doesn't show.
      });
    return () => {
      alive = false;
    };
  }, [token, today, done]);

  const info = useMemo(
    () => (doc ? streakInfo(doc.log, today) : { streak: 0, best: 0, saves: 0, saved: [] }),
    [doc, today],
  );

  const value = useMemo<DayLogValue>(
    () => ({
      ready,
      today,
      firstDay: doc?.firstDay ?? today,
      entry: doc?.log[today] ?? {},
      streak: info.streak,
      best: info.best,
      saves: info.saves,
      savesNote: savesLine(info, today),
      earnedToday: doc ? badgeEarnedToday(doc.log, today) : null,
      crowd,
      points,
      update,
    }),
    [ready, today, doc, info, crowd, points, update],
  );

  return <DayLogContext.Provider value={value}>{children}</DayLogContext.Provider>;
}

/** The same, but null for someone without a subscription, who has no check-ins to share. */
export function useDayLogIfMember(): DayLogValue | null {
  return useContext(DayLogContext);
}

export function useDayLog(): DayLogValue {
  const v = useContext(DayLogContext);
  if (!v) throw new Error("useDayLog must be used inside DayLogProvider");
  return v;
}
