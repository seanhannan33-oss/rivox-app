import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { connectHealth, disconnectHealth, healthAvailable, isConnected, readToday, type HealthToday } from "../lib/health";
import { workoutLine } from "../lib/healthPlan";
import { fonts, radius, themed } from "../theme";
import { Button, Label } from "./ui";

/** Connect Apple Health, then show today's steps and workouts from every app and watch that writes to it. */
export function HealthCard({ email }: { email: string | null }) {
  const s = useS();
  const [on, setOn] = useState<boolean | null>(null);
  const [today, setToday] = useState<HealthToday | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const connected = await isConnected(email);
    setOn(connected);
    if (connected) setToday(await readToday(email));
  }, [email]);

  // Fresh each time they come back to the tab, so a walk shows up.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Hidden entirely where Health doesn't exist: Android, the web, a build without it.
  if (!healthAvailable() || !email || on === null) return null;

  if (!on) {
    return (
      <View style={s.wrap}>
        <Label style={s.label}>APPLE HEALTH</Label>
        <View style={s.card}>
          <Text style={s.title}>CONNECT APPLE HEALTH</Text>
          <Text style={s.body}>
            Your watch's workouts and steps show up here, and what you log in Rivox lands in Health. You pick what to
            share. It's read on your phone and never sent to us.
          </Text>
          <Button
            title="CONNECT"
            busy={busy}
            onPress={async () => {
              setBusy(true);
              await connectHealth(email);
              await load();
              setBusy(false);
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={s.wrap}>
      <Label style={s.label}>APPLE HEALTH</Label>
      <View style={s.card}>
        <View style={s.row}>
          <View style={s.stat}>
            <Text style={s.big}>{today?.steps != null ? today.steps.toLocaleString() : "—"}</Text>
            <Text style={s.name}>STEPS TODAY</Text>
          </View>
          <View style={s.stat}>
            <Text style={s.big}>{today ? today.workouts : "—"}</Text>
            <Text style={s.name}>WORKOUTS TODAY</Text>
          </View>
        </View>
        <Text style={s.body}>{today ? workoutLine(today.workouts, today.workoutMinutes) : "Reading from Health."}</Text>
        <Text style={s.fine}>
          Seeing dashes? Open the Health app, tap your picture, then Apps, then Rivox, and switch on what you want to
          share.
        </Text>
        <Pressable
          onPress={() =>
            Alert.alert("Disconnect Apple Health?", "Rivox stops reading from and saving to Health. What's already in Health stays there.", [
              { text: "Keep it", style: "cancel" },
              {
                text: "Disconnect",
                style: "destructive",
                onPress: async () => {
                  await disconnectHealth(email);
                  setToday(null);
                  setOn(false);
                },
              },
            ])
          }
          accessibilityRole="button"
          hitSlop={8}
          style={s.linkRow}
        >
          <Text style={s.link}>Disconnect</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useS = themed((colors) =>
  StyleSheet.create({
    wrap: { marginTop: 28 },
    label: { marginBottom: 10 },
    card: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 16 },
    title: { fontFamily: fonts.headline, color: colors.text, fontSize: 20 },
    body: { fontFamily: fonts.body, color: colors.secondary, fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 12 },
    row: { flexDirection: "row", gap: 16 },
    stat: { flex: 1 },
    big: { fontFamily: fonts.headline, color: colors.accent, fontSize: 34, lineHeight: 38 },
    name: { fontFamily: fonts.bold, color: colors.muted, fontSize: 10, letterSpacing: 1, marginTop: 2 },
    fine: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16 },
    linkRow: { alignSelf: "flex-start", paddingTop: 12 },
    link: { fontFamily: fonts.bold, color: colors.muted, fontSize: 13, textDecorationLine: "underline" },
  }),
);
