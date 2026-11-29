import { useEffect, useState } from "react";
import { Alert, Image, ImageBackground, Pressable, StyleSheet, Text, View, TextInput } from "react-native";
import { RankRow, RankUp, useRankLabel } from "../../components/Ranks";
import { Rewards } from "../../components/Rewards";
import { AppearancePicker, Body, Button, Label, Screen } from "../../components/ui";
import {
  checkedIn,
  crowdLine,
  dayLine,
  dayNumber,
  daysUntil,
  earliestStart,
  inDays,
  toggleHabit,
} from "../../lib/days";
import { useDayLog } from "../../lib/useDayLog";
import { errorMessage, fetchLinks, type ProductDetail } from "../../api";
import { useSession } from "../../session";
import { membersOnly } from "../../components/MembersOnly";
import { useRouter } from "expo-router";
import {
  DAILY_GUIDE_MG,
  HOURS_BEFORE_BED,
  DRINK_STEP,
  SOURCES,
  bump,
  count,
  drinkAmounts,
  mgOf,
  clockText,
  lastCall,
  line as caffeineLine,
  minutesNow,
  pastLastCall,
  shiftBedtime,
  totalMg,
} from "../../lib/caffeine";
import { useBedtime } from "../../lib/useBedtime";
import { HealthCard } from "../../components/HealthCard";
import { eraseAmounts, writeAmounts } from "../../lib/health";
import { caffeineKey } from "../../lib/healthPlan";
import { openStore } from "../../components/Shelf";
import { fonts, onPhoto, radius, themed, useColors } from "../../theme";

const HABITS = [
  { id: "sleep", label: "Slept 7 hours" },
  { id: "lift", label: "Lifted something heavy" },
  { id: "sun", label: "Sunlight before screens" },
] as const;


export default membersOnly(Today);

function Today() {
  const s = useS();
  const router = useRouter();
  const { email, token, access, signOut, deleteAccount } = useSession();
  const { ready, entry, streak, savesNote, crowd, today, firstDay, update } = useDayLog();
  const rankLabel = useRankLabel();
  const products = access?.products ?? [];
  const hasNoCurfew = products.includes("no_curfew");
  const hasPouches = products.includes("pouches");

  // Day 1 is the day they subscribed. If Loop didn't give a date, fall back to their first day in the app.
  const noCurfew = access?.details?.no_curfew;
  const pouchSub = access?.details?.pouches;
  const day = dayNumber(earliestStart([noCurfew?.startedAt, pouchSub?.startedAt]) ?? firstDay, today);

  const [deleting, setDeleting] = useState(false);
  function confirmDelete() {
    Alert.alert(
      "Delete your account?",
      "This wipes your check-ins, training log and protein log from this phone and our servers. It can't be undone. Your Rivox subscription is not cancelled.",
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Delete everything",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteAccount(); // signs them out when it's done
            } catch (err) {
              setDeleting(false);
              Alert.alert("Couldn't delete", `${errorMessage(err)} Nothing was removed.`);
            }
          },
        },
      ],
    );
  }

  const { bedtime, drinks, setBedtime, setDrinkMg } = useBedtime(email);
  const mg = totalMg(entry);
  const [editingDrinks, setEditingDrinks] = useState(false);
  // Where to manage the subscription, if the server has been given the link.
  const [portal, setPortal] = useState<string | null>(null);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetchLinks(token)
      .then((l) => {
        if (alive) setPortal(l.portal);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token]);
  // Re-check the clock each minute so "past last call" flips on time.
  const [minute, setMinute] = useState(() => minutesNow(new Date()));
  useEffect(() => {
    const t = setInterval(() => setMinute(minutesNow(new Date())), 60_000);
    return () => clearInterval(t);
  }, []);
  const late = mg > 0 && pastLastCall(minute, bedtime);
  const streakLine = `${streak} day streak.`; // the rank row carries the countdown
  const crowdText = crowdLine(crowd, checkedIn(entry));

  return (
    <Screen bottomInset={false} flush>
      <ImageBackground source={require("../../../assets/brand/banner-today.jpg")} style={s.banner} resizeMode="cover">
        <View style={s.bannerShade} />
        <Image
          source={require("../../../assets/brand/logo.png")}
          style={s.logo}
          resizeMode="contain"
          accessibilityLabel="Rivox Labs"
        />
        <View style={s.pill}>
          <Text style={s.pillText}>{rankLabel}</Text>
        </View>
      </ImageBackground>

      <View style={s.body}>
        <Label>{hasNoCurfew ? "YOUR 90 DAYS" : "ZERO NICOTINE. STILL STANDING."}</Label>
        <View style={s.dayRow}>
          <Text style={s.dayWord}>DAY</Text>
          <Text style={s.dayNum}>{ready ? day : " "}</Text>
        </View>
        <Body>{dayLine(day)}</Body>
        <Text style={s.streak}>{streakLine}</Text>
        {savesNote ? <Text style={s.crowd}>{savesNote}</Text> : null}
        {crowdText ? <Text style={s.crowd}>{crowdText}</Text> : null}

        <RankRow />
        <RankUp />

        {hasNoCurfew ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>FIVE CAPS. WITH FOOD.*</Text>
            <View style={s.cardGap}>
              {entry.caps ? (
                <Pressable
                  onPress={() => update((e) => ({ ...e, caps: false }))}
                  accessibilityRole="button"
                  accessibilityLabel="Caps taken today. Tap to undo."
                  style={s.done}
                >
                  <Text style={s.doneText}>GOOD. NOBODY'S CLAPPING.</Text>
                  <Text style={s.undo}>Tap to undo</Text>
                </Pressable>
              ) : (
                <Button title="TOOK 'EM" onPress={() => update((e) => ({ ...e, caps: true }))} disabled={!ready} />
              )}
            </View>
            <Label style={s.panelLabel}>IN TODAY'S FIVE CAPS</Label>
            <View style={s.panel}>
              <Dose amount="100 mcg" what="EACH: D3, K1, K2" />
              <Dose amount="30 mg" what="ZINC" />
              <Dose amount="10 mg" what="BORON" />
            </View>
          </View>
        ) : null}
        {hasNoCurfew ? (
          <NextBox what="NEXT BOX" detail={noCurfew} today={today} line="You do nothing. We handle it. Try to keep up." portal={portal} />
        ) : null}

        <View style={s.card}>
          <Text style={s.cardTitle}>CAFFEINE TODAY</Text>
          <View style={s.countRow}>
            <Text style={s.count}>{mg} MG</Text>
            <Text style={s.mg}>of {DAILY_GUIDE_MG}</Text>
          </View>
          <View style={s.meter} accessibilityLabel={`${mg} of ${DAILY_GUIDE_MG} milligrams of caffeine today`}>
            <View style={[s.meterFill, { width: `${Math.min(100, Math.round((mg / DAILY_GUIDE_MG) * 100))}%` }, mg > DAILY_GUIDE_MG && s.meterOver]} />
          </View>
          <Text style={[s.caffLine, (late || mg > DAILY_GUIDE_MG) && s.caffWarn]}>{caffeineLine(mg, late)}</Text>

          <View style={s.sources}>
            {SOURCES.map((src) => {
              const n = count(entry, src.key);
              const logged = src.key === "coffee" || src.key === "energy" ? drinkAmounts(entry, src.key) : "";
              return (
                <View key={src.key} style={s.source}>
                  <Pressable
                    onPress={() => {
                      void writeAmounts(email, caffeineKey(today, src.key, n + 1), { caffeine: mgOf(src.key, drinks) });
                      update((e) => bump(e, src.key, 1, drinks));
                    }}
                    disabled={!ready}
                    accessibilityRole="button"
                    accessibilityLabel={`Log one ${src.name.toLowerCase()}, ${mgOf(src.key, drinks)} milligrams`}
                    style={({ pressed }) => [s.sourceBtn, src.ours && s.sourceOurs, pressed && s.pressedSmall]}
                  >
                    <Text style={[s.sourceName, src.ours && s.sourceNameOurs]}>+ {src.name.toUpperCase()}</Text>
                    <Text style={[s.sourceMg, src.ours && s.sourceNameOurs]}>{mgOf(src.key, drinks)} mg</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void eraseAmounts(email, caffeineKey(today, src.key, n));
                      update((e) => bump(e, src.key, -1));
                    }}
                    disabled={n === 0}
                    accessibilityRole="button"
                    accessibilityLabel={`Take one ${src.name.toLowerCase()} off. ${n} logged.`}
                    hitSlop={6}
                    style={s.sourceCount}
                  >
                    <Text style={[s.sourceN, n === 0 && s.sourceNOff]}>{n === 0 ? "0" : `${n}  −`}</Text>
                    {n > 1 && logged ? <Text style={s.sourceLogged}>{logged}</Text> : null}
                  </Pressable>
                </View>
              );
            })}
          </View>

          {editingDrinks ? (
            <View style={s.drinks}>
              {(["coffee", "energy"] as const).map((d) => (
                <View key={d} style={s.drinkRow}>
                  <Text style={s.drinkName}>{d === "coffee" ? "Next coffee" : "Next energy drink"}</Text>
                  <Pressable
                    onPress={() => setDrinkMg(d, drinks[d] - DRINK_STEP)}
                    accessibilityRole="button"
                    accessibilityLabel={`${DRINK_STEP} milligrams less`}
                    hitSlop={6}
                    style={s.bedBtn}
                  >
                    <Text style={s.bedBtnText}>−</Text>
                  </Pressable>
                  <DrinkInput
                    value={drinks[d]}
                    label={`Milligrams of caffeine in ${d === "coffee" ? "your coffee" : "your energy drink"}`}
                    onSet={(n) => setDrinkMg(d, n)}
                  />
                  <Text style={s.drinkUnit}>mg</Text>
                  <Pressable
                    onPress={() => setDrinkMg(d, drinks[d] + DRINK_STEP)}
                    accessibilityRole="button"
                    accessibilityLabel={`${DRINK_STEP} milligrams more`}
                    hitSlop={6}
                    style={s.bedBtn}
                  >
                    <Text style={s.bedBtnText}>+</Text>
                  </Pressable>
                </View>
              ))}
              <Pressable onPress={() => setEditingDrinks(false)} accessibilityRole="button" style={s.drinkDone}>
                <Text style={s.drinkLink}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={() => setEditingDrinks(true)} accessibilityRole="button" style={s.drinkDone}>
              <Text style={s.drinkLink}>Different coffee or can? Change the mg first</Text>
            </Pressable>
          )}

          <View style={s.bedRow}>
            <View style={s.bedText}>
              <Text style={s.lastCall}>LAST CALL {clockText(lastCall(bedtime))}</Text>
              <Text style={s.undo}>
                {HOURS_BEFORE_BED} hours before bed at {clockText(bedtime)}
              </Text>
            </View>
            <Pressable onPress={() => setBedtime(shiftBedtime(bedtime, -30))} accessibilityRole="button" accessibilityLabel="Bedtime half an hour earlier" hitSlop={6} style={s.bedBtn}>
              <Text style={s.bedBtnText}>−</Text>
            </Pressable>
            <Pressable onPress={() => setBedtime(shiftBedtime(bedtime, 30))} accessibilityRole="button" accessibilityLabel="Bedtime half an hour later" hitSlop={6} style={s.bedBtn}>
              <Text style={s.bedBtnText}>+</Text>
            </Pressable>
          </View>
          <Text style={s.caffFine}>
            {DAILY_GUIDE_MG} mg a day is the amount the FDA cites as not generally associated with negative effects for most
            adults. Coffee starts at about 95 mg a cup and an energy drink at 200 mg. Change the number before you log a different one. Each drink keeps the amount it was logged at. Sensitive to caffeine, pregnant, or on medication? Ask your
            doctor what's right for you.
          </Text>
        </View>
        {hasPouches ? (
          <NextBox what="NEXT 5 TINS" detail={pouchSub} today={today} line="Already handled. Try not to run out first." portal={portal} />
        ) : null}

        <Rewards />

        <Label style={s.section}>THE BORING STUFF YOU KEEP SKIPPING</Label>
        {HABITS.map((h) => {
          const on = (entry.habits ?? []).includes(h.id);
          return (
            <Pressable
              key={h.id}
              onPress={() => update((e) => toggleHabit(e, h.id))}
              disabled={!ready}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={h.label}
              style={[s.habit, on && s.habitOn]}
            >
              <Text style={s.habitText}>{h.label}</Text>
              <Text style={[s.habitState, on && s.habitStateOn]}>{on ? "DONE" : "STILL WAITING"}</Text>
            </Pressable>
          );
        })}

        <HealthCard email={email} />

        <Label style={s.section}>YOUR BLOODWORK</Label>
        <Pressable
          onPress={() => router.push("/labs")}
          accessibilityRole="button"
          style={({ pressed }) => [s.labs, pressed && s.labsPressed]}
        >
          <View style={s.labsText}>
            <Text style={s.labsTitle}>TESTOSTERONE LOG</Text>
            <Text style={s.labsSub}>Your lab results over time. Stays on this phone.</Text>
          </View>
          <Text style={s.labsArrow}>›</Text>
        </Pressable>

        <Label style={s.section}>LOOK</Label>
        <AppearancePicker />

        <View style={s.account}>
          <Text style={s.signOutText}>{email}</Text>
          <View style={s.accountRow}>
            <Pressable onPress={signOut} disabled={deleting} accessibilityRole="button" hitSlop={10}>
              <Text style={s.accountLink}>Sign out</Text>
            </Pressable>
            <Text style={s.signOutText}>·</Text>
            <Pressable onPress={confirmDelete} disabled={deleting} accessibilityRole="button" hitSlop={10}>
              <Text style={s.accountLink}>{deleting ? "Deleting" : "Delete my account"}</Text>
            </Pressable>
          </View>
        </View>

        {hasNoCurfew ? (
          <Text style={s.fda}>
            *These statements have not been evaluated by the Food and Drug Administration. This product is not intended
            to diagnose, treat, cure, or prevent any disease.
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

/** Shows only when Loop gave us something true to say. */
function NextBox({
  what,
  detail,
  today,
  line,
  portal,
}: {
  what: string;
  detail: ProductDetail | undefined;
  today: string;
  line: string;
  portal: string | null;
}) {
  const s = useS();
  const colors = useColors();
  const manage = portal ? (
    <Pressable onPress={() => void openStore(portal, colors)} accessibilityRole="link" hitSlop={8} style={s.manage}>
      <Text style={s.manageText}>Skip, delay or swap ›</Text>
    </Pressable>
  ) : null;
  if (!detail) return null;
  if (detail.paused) {
    return (
      <View style={s.nextBox}>
        <Text style={s.nextTitle}>{what} ON HOLD</Text>
        <Text style={s.nextLine}>You paused it. It will be here when you're done hiding.</Text>
        {manage}
      </View>
    );
  }
  if (detail.nextBillingAt === null) return null;
  return (
    <View style={s.nextBox}>
      <Text style={s.nextTitle}>
        {what} BILLS {inDays(daysUntil(detail.nextBillingAt, today))}
      </Text>
      <Text style={s.nextLine}>{line}</Text>
      {manage}
    </View>
  );
}

function Dose({ amount, what }: { amount: string; what: string }) {
  const s = useS();
  return (
    <View style={s.dose}>
      <Text style={s.doseAmount}>{amount}</Text>
      <Text style={s.doseWhat}>{what}</Text>
    </View>
  );
}

/** A number box that saves when they leave it or hit done, and follows the plus and minus buttons. */
function DrinkInput({ value, label, onSet }: { value: number; label: string; onSet: (n: number) => void }) {
  const s = useS();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const save = () => {
    const n = Number(text);
    if (text.trim() !== "" && Number.isFinite(n)) onSet(n);
    else setText(String(value));
  };
  return (
    <TextInput
      style={s.drinkInput}
      value={text}
      onChangeText={(t) => setText(t.replace(/[^0-9]/g, "").slice(0, 3))}
      onBlur={save}
      onSubmitEditing={save}
      keyboardType="number-pad"
      returnKeyType="done"
      selectTextOnFocus
      accessibilityLabel={label}
    />
  );
}

const useS = themed((colors) =>
  StyleSheet.create({
  banner: { height: 104, justifyContent: "center", paddingHorizontal: 24 },
  bannerShade: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: onPhoto.shade },
  logo: { width: 120, height: 42 },
  pill: {
    position: "absolute",
    right: 24,
    top: 38,
    backgroundColor: colors.yellow,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillText: { fontFamily: fonts.bold, color: colors.ink, fontSize: 11, letterSpacing: 1 },
  body: { paddingHorizontal: 24, paddingTop: 24 },
  dayRow: { flexDirection: "row", alignItems: "baseline", marginTop: 4, marginBottom: 8 },
  dayWord: { fontFamily: fonts.headline, color: colors.text, fontSize: 44, marginRight: 12 },
  dayNum: { fontFamily: fonts.headline, color: colors.accent, fontSize: 84, lineHeight: 88 },
  streak: { fontFamily: fonts.bold, color: colors.text, fontSize: 14, marginTop: 10 },
  crowd: { fontFamily: fonts.medium, color: colors.secondary, fontSize: 14, marginTop: 4 },
  card: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 18,
    marginTop: 24,
  },
  cardTitle: { fontFamily: fonts.headline, color: colors.text, fontSize: 26 },
  cardGap: { marginTop: 14 },
  done: {
    minHeight: 56,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.pink,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
  },
  doneText: { fontFamily: fonts.headline, color: colors.alert, fontSize: 18 },
  undo: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, marginTop: 2 },
  panelLabel: { marginTop: 18, marginBottom: 8 },
  panel: { flexDirection: "row", gap: 8 },
  dose: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
  },
  doseAmount: { fontFamily: fonts.headline, color: colors.accent, fontSize: 18 },
  doseWhat: { fontFamily: fonts.bold, color: colors.secondary, fontSize: 10, letterSpacing: 0.6, marginTop: 2 },
  countRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginTop: 10,
    marginBottom: 14,
  },
  count: { fontFamily: fonts.headline, color: colors.text, fontSize: 36 },
  mg: { fontFamily: fonts.bold, color: colors.accent, fontSize: 15 },
  minus: { alignItems: "center", paddingTop: 12, paddingBottom: 2 },
  note: { fontFamily: fonts.body, color: colors.secondary, fontSize: 13, textAlign: "center", marginTop: 12 },
  nextBox: {
    borderLeftWidth: 4,
    borderLeftColor: colors.pink,
    backgroundColor: colors.panel,
    borderRadius: radius.sm,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginTop: 12,
  },
  nextTitle: { fontFamily: fonts.headline, color: colors.text, fontSize: 18 },
  nextLine: { fontFamily: fonts.body, color: colors.secondary, fontSize: 13, marginTop: 4 },
  section: { marginTop: 32, marginBottom: 10 },
  habit: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 52,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  habitOn: { borderColor: colors.outline },
  habitText: { fontFamily: fonts.medium, color: colors.text, fontSize: 15, flexShrink: 1 },
  habitState: { fontFamily: fonts.bold, color: colors.muted, fontSize: 11, letterSpacing: 1, marginLeft: 12 },
  habitStateOn: { color: colors.accent },
  account: { alignItems: "center", paddingVertical: 24 },
  labs: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 16,
  },
  labsPressed: { transform: [{ scale: 0.98 }] },
  labsText: { flex: 1 },
  labsTitle: { fontFamily: fonts.headline, color: colors.text, fontSize: 20 },
  labsSub: { fontFamily: fonts.body, color: colors.secondary, fontSize: 13, marginTop: 2 },
  labsArrow: { fontFamily: fonts.headline, color: colors.accent, fontSize: 28, marginLeft: 10 },
  meter: { height: 10, borderRadius: 5, backgroundColor: colors.bg, overflow: "hidden", marginTop: 4 },
  meterFill: { height: 10, borderRadius: 5, backgroundColor: colors.yellow },
  meterOver: { backgroundColor: colors.pink },
  caffLine: { fontFamily: fonts.bold, color: colors.text, fontSize: 14, marginTop: 8 },
  caffWarn: { color: colors.alert },
  sources: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 4, marginTop: 14 },
  source: { width: "48.5%" },
  sourceBtn: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.outline,
  },
  sourceOurs: { backgroundColor: colors.yellow },
  pressedSmall: { transform: [{ scale: 0.96 }] },
  sourceName: { fontFamily: fonts.headline, color: colors.accent, fontSize: 15 },
  sourceNameOurs: { color: colors.ink },
  sourceMg: { fontFamily: fonts.bold, color: colors.muted, fontSize: 11, marginTop: 1 },
  sourceCount: { minHeight: 40, alignItems: "center", justifyContent: "center" },
  sourceN: { fontFamily: fonts.headline, color: colors.text, fontSize: 16 },
  sourceNOff: { color: colors.muted },
  sourceLogged: { fontFamily: fonts.body, color: colors.muted, fontSize: 11 },
  drinks: { marginTop: 4 },
  drinkRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  drinkName: { flex: 1, fontFamily: fonts.medium, color: colors.text, fontSize: 14 },
  drinkInput: {
    width: 64,
    minHeight: 44,
    textAlign: "center",
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 18,
  },
  drinkUnit: { fontFamily: fonts.bold, color: colors.muted, fontSize: 12, marginRight: 2 },
  drinkDone: { alignItems: "center", paddingVertical: 10 },
  drinkLink: { fontFamily: fonts.bold, color: colors.accent, fontSize: 13 },
  bedRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  bedText: { flex: 1 },
  lastCall: { fontFamily: fonts.headline, color: colors.text, fontSize: 18 },
  bedBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  bedBtnText: { fontFamily: fonts.headline, color: colors.text, fontSize: 22, lineHeight: 26 },
  caffFine: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 12 },
  manage: { alignSelf: "flex-start", paddingTop: 8 },
  manageText: { fontFamily: fonts.bold, color: colors.accent, fontSize: 13 },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  accountLink: { fontFamily: fonts.bold, color: colors.muted, fontSize: 13, textDecorationLine: "underline" },
  signOutText: { fontFamily: fonts.body, color: colors.muted, fontSize: 13 },
  fda: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16 },
}),
);
