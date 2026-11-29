import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Body, Button, ErrorText, Headline, Label, Screen } from "../components/ui";
import { dateKey } from "../lib/days";
import { REFERENCE, changeOf, changeWord, chartOf, dayText, parseDay, parseValue, referenceText, shortDay, valueText, type TUnit } from "../lib/labs";
import { useLabs } from "../lib/useLabs";
import { useSession } from "../session";
import { fonts, radius, themed, useColors } from "../theme";

const UNITS: TUnit[] = ["ng/dL", "nmol/L"];

/**
 * A logbook for the member's own blood tests. It shows their numbers and the
 * difference between them. It never says what a number means, and it stays on the phone.
 */
export default function Labs() {
  const s = useS();
  const colors = useColors();
  const router = useRouter();
  const { email } = useSession();
  const { ready, entries, add, remove } = useLabs(email);
  const today = dateKey(new Date());

  const [unit, setUnit] = useState<TUnit>("ng/dL");
  const [value, setValue] = useState("");
  const [day, setDay] = useState(dayText(today));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Show the chart in whichever unit their latest result used.
  const shown: TUnit = entries[0]?.unit ?? unit;
  const chart = chartOf(entries, shown);
  const change = changeOf(entries, shown);
  const latest = entries.find((e) => e.unit === shown) ?? null;

  function submit() {
    const total = parseValue(value, unit);
    const when = parseDay(day, today);
    if (total === null) return setError(`That doesn't look like a result in ${unit}. Check the number and the unit.`);
    if (when === null) return setError("Enter the date of the blood draw as month/day/year. It can't be in the future.");
    add(when, total, unit, note);
    setValue("");
    setNote("");
    setDay(dayText(today));
    setError(null);
  }

  return (
    <Screen>
      <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={s.back}>
        <Text style={s.backText}>‹ Back</Text>
      </Pressable>
      <Label>YOUR BLOODWORK</Label>
      <Headline>TESTOSTERONE.</Headline>
      <Body style={s.intro}>
        Type in total testosterone from your own lab tests and watch it over time. It stays on this phone. We never see
        it.
      </Body>

      {!ready ? null : (
        <>
          {latest ? (
            <View style={s.card}>
              <Label>LATEST · {dayText(latest.day)}</Label>
              <View style={s.latestRow}>
                <Text style={s.latest}>{valueText(latest)}</Text>
                <Text style={s.latestUnit}>{latest.unit}</Text>
              </View>
              {change.sinceLast !== null ? (
                <Text style={s.change}>{changeWord(change.sinceLast, shown)} your last test.</Text>
              ) : (
                <Text style={s.muted}>Add your next test to see the change.</Text>
              )}
              {change.sinceFirst !== null ? <Text style={s.change}>{changeWord(change.sinceFirst, shown)} your first.</Text> : null}

              {chart.length > 1 ? (
                <View style={s.chart} accessibilityLabel={`Your last ${chart.length} results, oldest to newest`}>
                  {chart.map(({ entry, height }) => (
                    <View key={entry.id} style={s.col}>
                      <Text style={s.colValue}>{valueText(entry)}</Text>
                      <View style={s.barWrap}>
                        <View style={[s.bar, { height: `${Math.round(height * 100)}%` }, entry.id === latest.id && s.barLatest]} />
                      </View>
                      <Text style={s.colDay}>{shortDay(entry.day)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={s.ref}>
            <Label>FOR REFERENCE</Label>
            <Text style={s.refRange}>{referenceText(shown)}</Text>
            <Text style={s.refNote}>
              The range found in {REFERENCE.who} in one large study ({REFERENCE.source}). Ranges differ by age, by lab
              and by test, so the range printed on your own lab report is the one that applies to your result.
            </Text>
          </View>

          <Label style={s.section}>ADD A RESULT</Label>
          <View style={s.row}>
            <TextInput
              style={[s.input, s.grow]}
              value={value}
              onChangeText={(t) => {
                setValue(t.replace(/[^0-9.,]/g, "").slice(0, 6));
                setError(null);
              }}
              placeholder="Total T"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              returnKeyType="done"
              accessibilityLabel={`Total testosterone in ${unit}`}
            />
            <View style={s.units} accessibilityRole="radiogroup">
              {UNITS.map((u) => (
                <Pressable
                  key={u}
                  onPress={() => setUnit(u)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: unit === u }}
                  style={[s.unit, unit === u && s.unitOn]}
                >
                  <Text style={[s.unitText, unit === u && s.unitTextOn]}>{u}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={s.row}>
            <TextInput
              style={[s.input, s.dateInput]}
              value={day}
              onChangeText={(t) => {
                setDay(t.replace(/[^0-9/.-]/g, "").slice(0, 10));
                setError(null);
              }}
              placeholder="MM/DD/YYYY"
              placeholderTextColor={colors.muted}
              keyboardType="numbers-and-punctuation"
              returnKeyType="done"
              accessibilityLabel="Date of the blood draw, month day year"
            />
            <TextInput
              style={[s.input, s.grow, s.noteInput]}
              value={note}
              onChangeText={(t) => setNote(t.slice(0, 60))}
              placeholder="Note (lab, time of day)"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              accessibilityLabel="Optional note"
            />
          </View>
          <ErrorText>{error}</ErrorText>
          <View style={s.gap}>
            <Button title="SAVE RESULT" onPress={submit} disabled={value.trim() === ""} />
          </View>

          {entries.length > 0 ? (
            <>
              <Label style={s.section}>EVERY RESULT</Label>
              {entries.map((e) => (
                <View key={e.id} style={s.item}>
                  <View style={s.itemText}>
                    <Text style={s.itemValue}>
                      {valueText(e)} <Text style={s.itemUnit}>{e.unit}</Text>
                    </Text>
                    <Text style={s.itemSub}>
                      {dayText(e.day)}
                      {e.note ? ` · ${e.note}` : ""}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      Alert.alert("Remove this result?", `${valueText(e)} ${e.unit} from ${dayText(e.day)}.`, [
                        { text: "Keep it", style: "cancel" },
                        { text: "Remove", style: "destructive", onPress: () => remove(e.id) },
                      ])
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Remove the result from ${dayText(e.day)}`}
                    hitSlop={10}
                    style={s.x}
                  >
                    <Text style={s.xText}>×</Text>
                  </Pressable>
                </View>
              ))}
            </>
          ) : null}
        </>
      )}

      <Text style={s.fine}>
        This is a logbook, not a diagnosis. The app doesn't interpret your results or tell you what they should be.
        Levels vary with the time of day, the lab and the test used, so compare like with like. Talk to your doctor about
        what your numbers mean and before changing anything because of them.
      </Text>
    </Screen>
  );
}

const useS = themed((colors) =>
  StyleSheet.create({
    back: { paddingVertical: 8, marginBottom: 8, alignSelf: "flex-start" },
    backText: { fontFamily: fonts.bold, color: colors.accent, fontSize: 14 },
    intro: { marginTop: 10 },
    card: {
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      padding: 16,
      marginTop: 18,
    },
    latestRow: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 4 },
    latest: { fontFamily: fonts.headline, color: colors.accent, fontSize: 56, lineHeight: 60 },
    latestUnit: { fontFamily: fonts.bold, color: colors.muted, fontSize: 14 },
    change: { fontFamily: fonts.bold, color: colors.text, fontSize: 14, marginTop: 2 },
    muted: { fontFamily: fonts.body, color: colors.muted, fontSize: 13, marginTop: 2 },
    chart: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: 16 },
    col: { flex: 1, alignItems: "center" },
    colValue: { fontFamily: fonts.bold, color: colors.secondary, fontSize: 10, marginBottom: 4 },
    barWrap: { height: 90, alignSelf: "stretch", justifyContent: "flex-end" },
    bar: { backgroundColor: colors.border, borderRadius: 4 },
    barLatest: { backgroundColor: colors.yellow },
    colDay: { fontFamily: fonts.body, color: colors.muted, fontSize: 9, marginTop: 4 },
    ref: { borderLeftWidth: 3, borderLeftColor: colors.border, paddingLeft: 14, marginTop: 18 },
    refRange: { fontFamily: fonts.headline, color: colors.text, fontSize: 20, marginTop: 4 },
    refNote: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
    section: { marginTop: 26, marginBottom: 10 },
    row: { flexDirection: "row", gap: 8, marginBottom: 8 },
    grow: { flex: 1 },
    input: {
      minHeight: 54,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      color: colors.text,
      fontFamily: fonts.headline,
      fontSize: 22,
      paddingHorizontal: 14,
    },
    dateInput: { width: 150, fontSize: 17 },
    noteInput: { fontFamily: fonts.medium, fontSize: 14 },
    units: { flexDirection: "row", borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
    unit: { alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
    unitOn: { backgroundColor: colors.yellow },
    unitText: { fontFamily: fonts.bold, color: colors.muted, fontSize: 12 },
    unitTextOn: { color: colors.ink },
    gap: { marginTop: 6 },
    item: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 56,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      paddingHorizontal: 14,
      paddingVertical: 10,
      marginBottom: 8,
    },
    itemText: { flex: 1 },
    itemValue: { fontFamily: fonts.headline, color: colors.text, fontSize: 20 },
    itemUnit: { fontFamily: fonts.bold, color: colors.muted, fontSize: 12 },
    itemSub: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, marginTop: 2 },
    x: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
    xText: { fontFamily: fonts.bold, color: colors.muted, fontSize: 22, lineHeight: 24 },
    fine: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 22 },
  }),
);
