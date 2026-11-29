import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiError, errorMessage, fetchFoods } from "../api";
import { Body, Button, ErrorText, Headline, Label, Screen } from "../components/ui";
import { dateKey } from "../lib/days";
import { clampAmount, portionOf, type Food, type FuelItem } from "../lib/fuel";
import { useFuel } from "../lib/useFuel";
import { useSession } from "../session";
import { fonts, radius, themed, useColors } from "../theme";

/** A food handed over from the scanner, if that's how they got here. */
function scanned(raw: string | string[] | undefined): Food | null {
  if (typeof raw !== "string") return null;
  try {
    const f = JSON.parse(raw) as Food;
    return f && typeof f.name === "string" && f.per100 ? f : null;
  } catch {
    return null;
  }
}

/** Search for a food, pick how much, log it. */
export default function FoodSearch() {
  const s = useS();
  const colors = useColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ food?: string }>();
  const { token, email, signOut } = useSession();
  const { add, recent } = useFuel(email, dateKey(new Date()));

  const fromScan = scanned(params.food);
  const [picked, setPicked] = useState<{ food: Food; source: "food" | "scan" } | null>(fromScan ? { food: fromScan, source: "scan" } : null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Food[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  // Search a moment after they stop typing, and ignore answers that come back out of order.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !token) {
      setResults(null);
      setBusy(false);
      return;
    }
    const mine = ++latest.current;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetchFoods(token, q);
        if (mine !== latest.current) return;
        setResults(res.foods);
        setError(null);
      } catch (err) {
        if (mine !== latest.current) return;
        if (err instanceof ApiError && err.status === 401) {
          await signOut();
          return;
        }
        setError(errorMessage(err));
      } finally {
        if (mine === latest.current) setBusy(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [query, token, signOut]);

  function log(item: FuelItem) {
    add(item);
    router.back();
  }

  return (
    <Screen>
      <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={s.back}>
        <Text style={s.backText}>‹ Back to Fuel</Text>
      </Pressable>

      {picked ? (
        <Portion
          food={picked.food}
          onAdd={(grams) => log(portionOf(picked.food, grams, picked.source))}
          onCancel={() => setPicked(null)}
        />
      ) : (
        <>
          <Headline>ADD FOOD.</Headline>
          <View style={s.searchRow}>
            <TextInput
              style={s.search}
              value={query}
              onChangeText={(t) => setQuery(t.slice(0, 60))}
              placeholder="Chicken breast, Greek yogurt, a brand"
              placeholderTextColor={colors.muted}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search for a food"
            />
            {busy ? <ActivityIndicator color={colors.accent} style={s.spin} /> : null}
          </View>
          <View style={s.scanRow}>
            <Button title="SCAN A BARCODE" variant="outline" onPress={() => router.replace("/scan")} />
          </View>
          <ErrorText>{error}</ErrorText>

          {results === null ? (
            recent.length > 0 ? (
              <>
                <Label style={s.section}>YOU ATE THESE LATELY</Label>
                {recent.map((item, i) => (
                  <Pressable
                    key={`${item.label}-${i}`}
                    onPress={() => log(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Log ${item.label}, ${item.portion ?? ""}, again`}
                    style={({ pressed }) => [s.row, pressed && s.pressed]}
                  >
                    <View style={s.rowText}>
                      <Text style={s.rowTitle} numberOfLines={2}>
                        {item.label}
                      </Text>
                      <Text style={s.rowSub}>
                        {item.portion} · {item.kcal} kcal
                      </Text>
                    </View>
                    <Text style={s.rowGrams}>{item.grams} g</Text>
                  </Pressable>
                ))}
                <Text style={s.fine}>One tap logs the same amount again.</Text>
              </>
            ) : (
              <Body style={s.section}>Type what you ate. Plain foods and packaged ones are both in here.</Body>
            )
          ) : results.length === 0 ? (
            <Body style={s.section}>Nothing by that name. Try fewer words.</Body>
          ) : (
            <>
              <Label style={s.section}>PROTEIN PER 100 G</Label>
              {results.map((f) => (
                <Pressable
                  key={f.id}
                  onPress={() => setPicked({ food: f, source: "food" })}
                  accessibilityRole="button"
                  accessibilityLabel={`${f.name}${f.brand ? `, ${f.brand}` : ""}. ${f.per100.protein} grams of protein per 100 grams.`}
                  style={({ pressed }) => [s.row, pressed && s.pressed]}
                >
                  <View style={s.rowText}>
                    <Text style={s.rowTitle} numberOfLines={2}>
                      {f.name}
                    </Text>
                    <Text style={s.rowSub} numberOfLines={1}>
                      {f.brand ? `${f.brand} · ` : ""}
                      {f.per100.kcal} kcal
                    </Text>
                  </View>
                  <Text style={s.rowGrams}>{f.per100.protein} g</Text>
                </Pressable>
              ))}
              <Text style={s.fine}>Food data from USDA FoodData Central.</Text>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

/** How much of it did you eat? */
function Portion({ food, onAdd, onCancel }: { food: Food; onAdd: (grams: number) => void; onCancel: () => void }) {
  const s = useS();
  const colors = useColors();
  const [text, setText] = useState(String(food.serving ? Math.round(food.serving.grams) : 100));
  const grams = clampAmount(Number(text));
  const item = portionOf(food, grams, "food");
  const chips: { label: string; grams: number }[] = [
    ...(food.serving
      ? [
          { label: `1 × ${food.serving.label}`, grams: food.serving.grams },
          { label: "2 servings", grams: food.serving.grams * 2 },
        ]
      : []),
    { label: "100 g", grams: 100 },
    { label: "150 g", grams: 150 },
    { label: "200 g", grams: 200 },
  ];

  return (
    <View>
      <Label>HOW MUCH?</Label>
      <Text style={s.foodName}>{food.name}</Text>
      {food.brand ? <Text style={s.rowSub}>{food.brand}</Text> : null}

      <View style={s.amountRow}>
        <TextInput
          style={s.amount}
          value={text}
          onChangeText={(t) => setText(t.replace(/[^0-9]/g, "").slice(0, 4))}
          keyboardType="number-pad"
          returnKeyType="done"
          selectTextOnFocus
          placeholderTextColor={colors.border}
          accessibilityLabel="Amount in grams"
        />
        <Text style={s.amountUnit}>grams</Text>
      </View>
      <View style={s.chips}>
        {chips.map((c) => (
          <Pressable
            key={c.label}
            onPress={() => setText(String(clampAmount(c.grams)))}
            accessibilityRole="button"
            accessibilityState={{ selected: clampAmount(c.grams) === grams }}
            style={[s.chip, clampAmount(c.grams) === grams && s.chipOn]}
          >
            <Text style={[s.chipText, clampAmount(c.grams) === grams && s.chipTextOn]}>{c.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={s.numbers} accessibilityLabel={`${item.grams} grams of protein, ${item.kcal} calories`}>
        <Stat value={`${item.grams} g`} name="PROTEIN" big />
        <Stat value={String(item.kcal)} name="CALORIES" />
        <Stat value={`${item.carbs} g`} name="CARBS" />
        <Stat value={`${item.fat} g`} name="FAT" />
      </View>

      <Button title={grams > 0 ? `LOG ${item.grams} g PROTEIN` : "ENTER AN AMOUNT"} disabled={grams === 0} onPress={() => onAdd(grams)} />
      <Pressable onPress={onCancel} accessibilityRole="button" style={s.linkRow}>
        <Text style={s.link}>Pick something else</Text>
      </Pressable>
      <Text style={s.fine}>Numbers come from public food databases and can be off. Check the label if it matters.</Text>
    </View>
  );
}

function Stat({ value, name, big }: { value: string; name: string; big?: boolean }) {
  const s = useS();
  return (
    <View style={s.stat}>
      <Text style={[s.statValue, big && s.statBig]}>{value}</Text>
      <Text style={s.statName}>{name}</Text>
    </View>
  );
}

const useS = themed((colors) =>
  StyleSheet.create({
    back: { paddingVertical: 8, marginBottom: 8, alignSelf: "flex-start" },
    backText: { fontFamily: fonts.bold, color: colors.accent, fontSize: 14 },
    searchRow: { marginTop: 14, justifyContent: "center" },
    search: {
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      color: colors.text,
      fontFamily: fonts.medium,
      fontSize: 17,
      paddingHorizontal: 14,
      paddingRight: 44,
      minHeight: 54,
    },
    spin: { position: "absolute", right: 14 },
    scanRow: { marginTop: 10 },
    section: { marginTop: 22, marginBottom: 10 },
    row: {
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
    pressed: { transform: [{ scale: 0.98 }] },
    rowText: { flex: 1, paddingRight: 10 },
    rowTitle: { fontFamily: fonts.medium, color: colors.text, fontSize: 15 },
    rowSub: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, marginTop: 2 },
    rowGrams: { fontFamily: fonts.headline, color: colors.accent, fontSize: 18 },
    fine: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
    foodName: { fontFamily: fonts.headline, color: colors.text, fontSize: 26, marginTop: 6 },
    amountRow: { flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 18 },
    amount: {
      minWidth: 130,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      color: colors.text,
      fontFamily: fonts.headline,
      fontSize: 34,
      paddingHorizontal: 16,
      minHeight: 64,
    },
    amountUnit: { fontFamily: fonts.bold, color: colors.muted, fontSize: 14, marginBottom: 14 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
    chip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 12, minHeight: 44, justifyContent: "center" },
    chipOn: { borderColor: colors.accent },
    chipText: { fontFamily: fonts.medium, color: colors.secondary, fontSize: 13 },
    chipTextOn: { color: colors.text },
    numbers: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      padding: 16,
      marginVertical: 18,
    },
    stat: { alignItems: "flex-start" },
    statValue: { fontFamily: fonts.headline, color: colors.text, fontSize: 20 },
    statBig: { color: colors.accent, fontSize: 30 },
    statName: { fontFamily: fonts.bold, color: colors.muted, fontSize: 9, letterSpacing: 0.8, marginTop: 2 },
    linkRow: { alignItems: "center", paddingVertical: 14 },
    link: { fontFamily: fonts.bold, color: colors.accent, fontSize: 14 },
  }),
);
