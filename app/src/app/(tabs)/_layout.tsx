import { useRouter } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect, type ReactNode } from "react";
import { listenForPushes, pushAvailable } from "../../lib/push";
import { DayLogProvider } from "../../lib/useDayLog";
import { useSession } from "../../session";
import { fonts, useColors } from "../../theme";

export default function TabsLayout() {
  const colors = useColors();
  const router = useRouter();
  const { status } = useSession();
  const member = status === "member";
  // Without a subscription the shop is the app, so open there.
  useEffect(() => {
    if (!member) router.replace("/shop");
    // Only on arrival: after that they can look at the locked tabs if they want.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Tapping an alert opens the tab it was about.
  useEffect(() => {
    if (!pushAvailable()) return;
    let stop: (() => void) | undefined;
    let alive = true;
    listenForPushes((tab) => router.navigate(tab === "today" ? "/" : "/shop"))
      .then((cleanup) => {
        if (alive) stop = cleanup;
        else cleanup();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, [router]);

  return (
    <Members on={member}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border },
        tabBarLabelStyle: { fontFamily: fonts.headline, fontSize: 14, letterSpacing: 0.5 },
        tabBarIconStyle: { display: "none" },
        tabBarLabelPosition: "beside-icon",
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "TODAY" }} />
      <Tabs.Screen name="train" options={{ title: "TRAIN" }} />
      <Tabs.Screen name="fuel" options={{ title: "FUEL" }} />
      <Tabs.Screen name="shop" options={{ title: "SHOP" }} />
    </Tabs>
    </Members>
  );
}

/** Check-ins, streaks and points only exist for subscribers, so only they get the shared copy. */
function Members({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <DayLogProvider>{children}</DayLogProvider> : <>{children}</>;
}
