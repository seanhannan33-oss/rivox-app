import { useEffect, useState } from "react";
import { Image, ImageBackground, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Body, Button, Label, Screen } from "../../components/ui";
import { earliestStart } from "../../lib/days";
import {
  addSet,
  best,
  clampReps,
  clampWeight,
  currentExercise,
  isRecord,
  lastTime,
  recordsIn,
  setText,
  setsDone,
  setsText,
  suggest,
  undoLastSet,
  workoutDone,
  workoutFor,
  type Exercise,
  type LiftLog,
  type Place,
  type WeightUnit,
} from "../../lib/lifts";
import {
  PLAN,
  REST_SECONDS,
  SETS,
  clock,
  comingUp,
  daysToNextDrop,
  sessionKey,
  stateOf,
  upNext,
  weekNumber,
  weekStart,
  weekdayOf,
  type DayState,
} from "../../lib/train";
import { useDayLog } from "../../lib/useDayLog";
import { writeWorkout } from "../../lib/health";
import { useLifts } from "../../lib/useLifts";
import { useTrainLog } from "../../lib/useTrainLog";
import { useRankLabel } from "../../components/Ranks";
import { useSession } from "../../session";
import { membersOnly } from "../../components/MembersOnly";
import { fonts, onPhoto, radius, themed, useColors } from "../../theme";

const STATE_TEXT: Record<DayState, string> = {
  done: "DONE",
  today: "TODAY",
  owed: "YOU OWE THIS ONE",
  ahead: "NO EXCUSES YET",
};

export default membersOnly(Train);

function Train() {
  const rankLabel = useRankLabel();
  const s = useS();
  const { access, email } = useSession();
  const { today, firstDay } = useDayLog();
  const { ready: logReady, log, update } = useTrainLog(today);
  const { ready: liftsReady, lifts, update: updateLifts, prefs, setPrefs } = useLifts(today);
  const ready = logReady && liftsReady;
  const [pickingPlace, setPickingPlace] = useState(false);

  const start = earliestStart([access?.details?.no_curfew?.startedAt, access?.details?.pouches?.startedAt]) ?? firstDay;
  const week = weekNumber(start, today);
  const thisWeek = weekStart(today);
  const wd = weekdayOf(today);
  const drop = daysToNextDrop(today);
  const place = prefs.place;
  const unit = prefs.unit;

  const session = upNext(log, today);
  const key = session ? sessionKey(thisWeek, session.move) : null;
  const workout = session && place ? workoutFor(session, place, week) : [];
  const logged = key ? lifts[key] : undefined;
  const current = currentExercise(workout, logged);

  // A session finished today gets a recap, so the work doesn't just vanish off the screen.
  const finished = PLAN.find((p) => log[sessionKey(thisWeek, p.move)]?.doneOn === today) ?? null;
  const finishedKey = finished ? sessionKey(thisWeek, finished.move) : null;
  const finishedWorkout = finished && place ? workoutFor(finished, place, week) : [];

  // Rest timer. Stored as an end time so it stays right if the screen re-renders or the app naps.
  const [restEnds, setRestEnds] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (restEnds === null) return;
    const t = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(t);
  }, [restEnds]);
  const restLeft = restEnds === null ? 0 : (restEnds - nowMs) / 1000;
  const resting = restEnds !== null && restLeft > 0;
  useEffect(() => {
    if (restEnds !== null && restLeft <= 0) setRestEnds(null);
  }, [restEnds, restLeft]);

  function logSet(e: Exercise, reps: number, weight: number) {
    if (!key || !session) return;
    const next = addSet(logged, e, { r: reps, w: weight });
    updateLifts(key, () => next);
    if (workoutDone(workout, next)) {
      // Every set of every move is in: the day is done.
      update(key, () => ({ sets: SETS, reps: workout[0]!.reps, doneOn: today }));
      if (place) void writeWorkout(email, place, new Date(next.s ?? Date.now()), new Date());
      setRestEnds(null);
    } else {
      setNowMs(Date.now());
      setRestEnds(Date.now() + REST_SECONDS * 1000);
    }
  }

  // Undo takes back the most recent set, whichever move it was on.
  const lastWithSets = [...workout].reverse().find((e) => setsDone(logged, e.id).length > 0) ?? null;

  const next = comingUp(today);

  return (
    <Screen bottomInset={false} flush>
      <ImageBackground source={require("../../../assets/brand/banner-train.jpg")} style={s.banner} resizeMode="cover">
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
        <Label>THE 5 A.M. CLUB</Label>

        {!ready ? null : place === null || pickingPlace ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>WHERE DO YOU TRAIN?</Text>
            <Body style={s.cardBody}>Same three days either way. At the gym you log the weight on the bar.</Body>
            <View style={s.pick}>
              <View style={s.half}>
                <Button
                  title="AT HOME"
                  variant={place === "home" ? "primary" : "outline"}
                  onPress={() => {
                    setPrefs({ place: "home" });
                    setPickingPlace(false);
                  }}
                />
              </View>
              <View style={s.half}>
                <Button
                  title="AT A GYM"
                  variant={place === "gym" ? "primary" : "outline"}
                  onPress={() => {
                    setPrefs({ place: "gym" });
                    setPickingPlace(false);
                  }}
                />
              </View>
            </View>
            <View style={s.unitRow}>
              <Text style={s.note}>Weights in</Text>
              {(["lb", "kg"] as const).map((u) => (
                <Pressable
                  key={u}
                  onPress={() => setPrefs({ unit: u })}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: unit === u }}
                  style={[s.unitChip, unit === u && s.unitChipOn]}
                >
                  <Text style={[s.unitChipText, unit === u && s.unitChipTextOn]}>{u.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : session && key ? (
          <>
            <Text style={s.h1}>{session.name.toUpperCase()} DAY.</Text>
            <Text style={[s.h1, s.yellow]}>{workout.length} MOVES.</Text>

            {workout.map((e) => (
              <ExerciseCard
                key={e.id}
                exercise={e}
                lifts={lifts}
                sessionKeyNow={key}
                unit={unit}
                active={current?.id === e.id}
                resting={resting}
                restLeft={restLeft}
                onSkipRest={() => setRestEnds(null)}
                onLog={(reps, weight) => logSet(e, reps, weight)}
              />
            ))}

            <View style={s.under}>
              <Text style={s.note}>{REST_SECONDS} seconds rest between sets. Beat last time.</Text>
              {lastWithSets ? (
                <Pressable
                  onPress={() => updateLifts(key, (prev) => undoLastSet(prev, lastWithSets.id))}
                  accessibilityRole="button"
                  hitSlop={8}
                >
                  <Text style={s.undo}>Undo last set</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        ) : (
          <>
            <Text style={s.h1}>{finished ? `${finished.name.toUpperCase()} DAY.` : "NOTHING DUE."}</Text>
            <Text style={[s.h1, s.yellow]}>{finished ? "DONE." : next ? "REST." : "WEEK DONE."}</Text>
            {finished && finishedKey ? (
              <Recap workout={finishedWorkout} lifts={lifts} sessionKeyNow={finishedKey} unit={unit} />
            ) : null}
            <Body style={s.what}>
              {next
                ? `Next up: ${next.dayLabel}, ${next.name.toLowerCase()}. Eat, sleep, show up.`
                : `That's the week. New one drops in ${drop} ${drop === 1 ? "day" : "days"}.`}
            </Body>
          </>
        )}

        <View style={s.weekHead}>
          <Label>WEEK {week} · DROPPED SUNDAY</Label>
          <Text style={s.nextDrop}>
            NEXT DROP IN {drop} {drop === 1 ? "DAY" : "DAYS"}
          </Text>
        </View>
        {PLAN.map((p) => {
          const st = stateOf(p, log[sessionKey(thisWeek, p.move)], wd);
          return (
            <View key={p.move} style={[s.day, st === "today" && s.dayToday]}>
              <Text style={s.dayText}>
                {p.dayLabel} · {p.name}
              </Text>
              <Text style={[s.dayState, st === "done" && s.yellow, st === "today" && s.yellow, st === "owed" && s.pink]}>
                {STATE_TEXT[st]}
              </Text>
            </View>
          );
        })}

        {place !== null && !pickingPlace ? (
          <Pressable onPress={() => setPickingPlace(true)} accessibilityRole="button" style={s.placeRow}>
            <Text style={s.safety}>
              Training {place === "gym" ? `at a gym, in ${unit}` : "at home"}. <Text style={s.placeLink}>Change</Text>
            </Text>
          </Pressable>
        ) : null}

        <Text style={s.footer}>WIND DOWN WHEN YOU'RE DEAD.</Text>
        <Text style={s.safety}>
          New to training, or coming back from an injury? Talk to your doctor before you start. Stop if something hurts.
        </Text>
      </View>
    </Screen>
  );
}

/** One move: what to do, what they did last time, the sets so far, and the box to log the next one. */
function ExerciseCard({
  exercise: e,
  lifts,
  sessionKeyNow,
  unit,
  active,
  resting,
  restLeft,
  onSkipRest,
  onLog,
}: {
  exercise: Exercise;
  lifts: LiftLog;
  sessionKeyNow: string;
  unit: WeightUnit;
  active: boolean;
  resting: boolean;
  restLeft: number;
  onSkipRest: () => void;
  onLog: (reps: number, weight: number) => void;
}) {
  const s = useS();
  const colors = useColors();
  const done = setsDone(lifts[sessionKeyNow], e.id);
  const before = lastTime(lifts, e.id, sessionKeyNow);
  const top = best(done);
  const record = top !== null && isRecord(lifts, e.id, sessionKeyNow, top);
  const complete = done.length >= e.sets;

  // Pre-fill the next set, and again each time a set goes in.
  const [repsText, setRepsText] = useState("");
  const [weightText, setWeightText] = useState("");
  const stamp = `${e.id}:${done.length}:${before ? before.length : 0}`;
  useEffect(() => {
    const hint = suggest(e, done, before);
    setRepsText(String(hint.reps));
    setWeightText(hint.weight > 0 ? String(hint.weight) : "");
    // Only when the set count changes: typing must not be overwritten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);

  const reps = clampReps(Number(repsText));
  const weight = clampWeight(Number(weightText.replace(",", ".")));

  return (
    <View style={[s.move, active && s.moveActive]}>
      <View style={s.moveHead}>
        <Text style={s.moveName}>{e.name}</Text>
        <Text style={[s.moveTarget, complete && s.yellow]}>{complete ? "DONE" : `${e.sets} × ${e.reps}`}</Text>
      </View>
      {active ? <Text style={s.moveCue}>{e.cue}</Text> : null}
      {before && !complete ? <Text style={s.last}>Last time: {setsText(before, unit)}</Text> : null}

      {done.length > 0 ? (
        <View style={s.chips} accessibilityLabel={`${done.length} of ${e.sets} sets done`}>
          {done.map((set, i) => (
            <View key={i} style={s.chip}>
              <Text style={s.chipText}>{setText(set, unit)}</Text>
            </View>
          ))}
          {record ? (
            <View style={[s.chip, s.chipRecord]}>
              <Text style={s.chipRecordText}>NEW RECORD</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {active ? (
        resting ? (
          <Pressable
            onPress={onSkipRest}
            accessibilityRole="button"
            accessibilityLabel={`Resting. ${Math.ceil(restLeft)} seconds left. Tap to skip.`}
            style={s.rest}
          >
            <Text style={s.restClock}>REST {clock(restLeft)}</Text>
            <Text style={s.restSkip}>Tap to skip. Or breathe. Your call.</Text>
          </Pressable>
        ) : (
          <>
            <View style={s.inputs}>
              {e.weighted ? (
                <View style={s.field}>
                  <TextInput
                    style={s.input}
                    value={weightText}
                    onChangeText={(t) => setWeightText(t.replace(/[^0-9.,]/g, "").slice(0, 6))}
                    placeholder="0"
                    placeholderTextColor={colors.border}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    selectTextOnFocus
                    accessibilityLabel={`Weight in ${unit === "lb" ? "pounds" : "kilograms"}`}
                  />
                  <Text style={s.fieldName}>{unit.toUpperCase()}</Text>
                </View>
              ) : null}
              <View style={s.field}>
                <TextInput
                  style={s.input}
                  value={repsText}
                  onChangeText={(t) => setRepsText(t.replace(/[^0-9]/g, "").slice(0, 3))}
                  placeholder="0"
                  placeholderTextColor={colors.border}
                  keyboardType="number-pad"
                  returnKeyType="done"
                  selectTextOnFocus
                  accessibilityLabel="Reps"
                />
                <Text style={s.fieldName}>REPS</Text>
              </View>
            </View>
            <Button title={`LOG SET ${done.length + 1}`} disabled={reps === 0} onPress={() => onLog(reps, weight)} />
          </>
        )
      ) : null}
    </View>
  );
}

/** What they did today, once the session is finished. */
function Recap({ workout, lifts, sessionKeyNow, unit }: { workout: Exercise[]; lifts: LiftLog; sessionKeyNow: string; unit: WeightUnit }) {
  const s = useS();
  const rows = workout.map((e) => ({ e, sets: setsDone(lifts[sessionKeyNow], e.id) })).filter((r) => r.sets.length > 0);
  if (rows.length === 0) return null;
  const records = recordsIn(lifts, sessionKeyNow, workout);
  return (
    <View style={s.recap}>
      {records > 0 ? (
        <Text style={s.recapRecords}>
          {records} NEW {records === 1 ? "RECORD" : "RECORDS"}.
        </Text>
      ) : null}
      {rows.map(({ e, sets }) => (
        <View key={e.id} style={s.recapRow}>
          <Text style={s.recapName}>{e.name}</Text>
          <Text style={s.recapSets}>{setsText(sets, unit)}</Text>
        </View>
      ))}
    </View>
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
  h1: { fontFamily: fonts.headline, color: colors.text, fontSize: 52, lineHeight: 54 },
  yellow: { color: colors.accent },
  pink: { color: colors.alert },
  what: { marginTop: 10 },
  card: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 18,
    marginTop: 16,
  },
  cardTitle: { fontFamily: fonts.headline, color: colors.text, fontSize: 26 },
  cardBody: { marginTop: 6 },
  pick: { flexDirection: "row", gap: 10, marginTop: 16 },
  half: { flex: 1 },
  unitRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16 },
  unitChip: { minWidth: 52, minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  unitChipOn: { backgroundColor: colors.yellow, borderColor: colors.outline },
  unitChipText: { fontFamily: fonts.headline, color: colors.muted, fontSize: 14 },
  unitChipTextOn: { color: colors.ink },
  move: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 12,
  },
  moveActive: { borderWidth: 2, borderColor: colors.outline },
  moveHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  moveName: { fontFamily: fonts.headline, color: colors.text, fontSize: 22, flexShrink: 1 },
  moveTarget: { fontFamily: fonts.bold, color: colors.muted, fontSize: 13, letterSpacing: 0.5 },
  moveCue: { fontFamily: fonts.body, color: colors.secondary, fontSize: 14, lineHeight: 20, marginTop: 4 },
  last: { fontFamily: fonts.bold, color: colors.accent, fontSize: 13, marginTop: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  chip: { borderRadius: radius.sm, backgroundColor: colors.yellow, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontFamily: fonts.headline, color: colors.ink, fontSize: 14 },
  chipRecord: { backgroundColor: colors.pink },
  chipRecordText: { fontFamily: fonts.headline, color: "#FFFFFF", fontSize: 13, letterSpacing: 0.5 },
  inputs: { flexDirection: "row", gap: 10, marginTop: 12, marginBottom: 12 },
  field: { flex: 1 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    textAlign: "center",
    minHeight: 60,
  },
  fieldName: { fontFamily: fonts.bold, color: colors.muted, fontSize: 10, letterSpacing: 1, textAlign: "center", marginTop: 4 },
  recap: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 16,
  },
  recapRecords: { fontFamily: fonts.headline, color: colors.alert, fontSize: 22, marginBottom: 6 },
  recapRow: { paddingVertical: 6 },
  recapName: { fontFamily: fonts.medium, color: colors.text, fontSize: 15 },
  recapSets: { fontFamily: fonts.bold, color: colors.accent, fontSize: 13, marginTop: 2 },
  placeRow: { paddingVertical: 12 },
  placeLink: { fontFamily: fonts.bold, color: colors.accent },

  sets: { flexDirection: "row", gap: 8, marginTop: 20, marginBottom: 16 },
  set: {
    flex: 1,
    alignItems: "center",
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingVertical: 12,
  },
  setDone: { backgroundColor: colors.yellow, borderColor: colors.outline },
  setNext: { borderColor: colors.outline, borderWidth: 2 },
  setReps: { fontFamily: fonts.headline, color: colors.text, fontSize: 26 },
  setRepsDone: { color: colors.ink },
  setLabel: { fontFamily: fonts.bold, color: colors.muted, fontSize: 10, letterSpacing: 1, marginTop: 2 },
  setLabelDone: { color: colors.ink },
  rest: {
    marginTop: 12,
    minHeight: 56,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.pink,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
  },
  restClock: { fontFamily: fonts.headline, color: colors.alert, fontSize: 22 },
  restSkip: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, marginTop: 2 },
  under: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, gap: 12 },
  note: { fontFamily: fonts.medium, color: colors.secondary, fontSize: 13, flexShrink: 1 },
  undo: { fontFamily: fonts.bold, color: colors.muted, fontSize: 13 },
  weekHead: { marginTop: 36, marginBottom: 10 },
  nextDrop: { fontFamily: fonts.headline, color: colors.text, fontSize: 20, marginTop: 4 },
  day: {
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
  dayToday: { borderColor: colors.outline },
  dayText: { fontFamily: fonts.medium, color: colors.text, fontSize: 15 },
  dayState: { fontFamily: fonts.bold, color: colors.muted, fontSize: 11, letterSpacing: 1 },
  footer: { fontFamily: fonts.headline, color: colors.muted, fontSize: 18, textAlign: "center", marginTop: 28 },
  safety: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: "center", marginTop: 10 },
}),
);
