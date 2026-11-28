import * as Linking from "expo-linking";
import { useState } from "react";
import type { ComponentType } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { errorMessage } from "../api";
import { Body, Button, ErrorText, Headline, Label, Screen } from "./ui";
import { LINKS } from "../config";
import { useSession } from "../session";
import { fonts, radius, themed } from "../theme";

const PERKS = [
  "Daily check-ins, streaks and ranks",
  "Training plan and protein tracking",
  "Points toward free tins and money off",
  "Subscriber-only deals on top of the public ones",
  "First tins on every flavor drop",
];

/** Wraps a tab so only subscribers get the real thing. Everyone else sees what they're missing. */
export function membersOnly<P extends object>(Tab: ComponentType<P>) {
  return function Gated(props: P) {
    const { status } = useSession();
    return status === "member" ? <Tab {...props} /> : <MembersOnly />;
  };
}

export function MembersOnly() {
  const s = useS();
  const { email, recheck, signOut, deleteAccount } = useSession();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setNote(null);
    try {
      const access = await recheck(); // if it's active now, the layout lets them in
      if (!access.allowed) setNote("Still nothing on that email.");
    } catch (err) {
      setNote(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete() {
    Alert.alert("Delete your account?", "This removes everything the app holds for this email. It can't be undone.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await deleteAccount(); // signs them out when it's done
          } catch (err) {
            setBusy(false);
            Alert.alert("Couldn't delete", `${errorMessage(err)} Nothing was removed.`);
          }
        },
      },
    ]);
  }

  return (
    <Screen>
      <Headline style={s.top}>NICE TRY.</Headline>
      <Headline style={s.pink}>MEMBERS ONLY.</Headline>
      <Body style={s.intro}>
        The shop is open to everyone. This part comes free with any active Rivox subscription. That email does not have one. Yet.
      </Body>
      {email ? <Text style={s.email}>{email}</Text> : null}

      <View style={s.card}>
        <Text style={s.cardTitle}>NO CURFEW*</Text>
        <Body style={s.cardBody}>90-day supply. $119 every three months. That is $39.67 a bottle.</Body>
        <Button title="GET NO CURFEW" onPress={() => Linking.openURL(LINKS.noCurfew)} />
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>FOCUS POUCHES</Text>
        <Body style={s.cardBody}>Subscribe: $41.94 first box, then 5 tins a month for $31.49.</Body>
        <Button title="GET POUCHES" variant="outline" onPress={() => Linking.openURL(LINKS.pouches)} />
      </View>

      <Label style={s.perksLabel}>WHAT'S BEHIND THE DOOR</Label>
      {PERKS.map((p) => (
        <View key={p} style={s.perk}>
          <View style={s.dot} />
          <Text style={s.perkText}>{p}</Text>
        </View>
      ))}

      <View style={s.again}>
        <Button title="I JUST SUBSCRIBED. CHECK AGAIN" variant="outline" onPress={check} busy={busy} />
        <ErrorText>{note}</ErrorText>
      </View>

      <View style={s.linkRow}>
        <Pressable onPress={signOut} disabled={busy} accessibilityRole="button" hitSlop={10}>
          <Text style={s.link}>Sign out</Text>
        </Pressable>
        <Text style={s.footer}>·</Text>
        <Pressable onPress={confirmDelete} disabled={busy} accessibilityRole="button" hitSlop={10}>
          <Text style={s.link}>Delete my account</Text>
        </Pressable>
      </View>

      <Text style={s.fda}>
        *These statements have not been evaluated by the Food and Drug Administration. This product is not intended to
        diagnose, treat, cure, or prevent any disease.
      </Text>
    </Screen>
  );
}

const useS = themed((colors) =>
  StyleSheet.create({
  top: { marginTop: 24 },
  pink: { color: colors.headlinePink },
  intro: { marginTop: 16 },
  email: { fontFamily: fonts.bold, color: colors.text, fontSize: 14, marginTop: 8 },
  card: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 18,
    marginTop: 20,
  },
  cardTitle: { fontFamily: fonts.headline, color: colors.text, fontSize: 24 },
  cardBody: { marginTop: 6, marginBottom: 16 },
  perksLabel: { marginTop: 32, marginBottom: 12 },
  perk: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent, marginRight: 12 },
  perkText: { fontFamily: fonts.medium, color: colors.text, fontSize: 15, flexShrink: 1 },
  again: { marginTop: 24 },
  linkRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 10, paddingVertical: 18 },
  link: { fontFamily: fonts.bold, color: colors.accent, fontSize: 14 },
  footer: { fontFamily: fonts.body, color: colors.muted, fontSize: 14 },
  fda: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
}),
);
