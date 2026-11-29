import { CameraView, useCameraPermissions } from "expo-camera";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError, errorMessage, fetchBarcode } from "../api";
import { Body, Button, Headline } from "../components/ui";
import { useSession } from "../session";
import { fonts, radius, themed, useColors } from "../theme";

/** Point the camera at a barcode. The picture never leaves the phone: only the number under the bars is looked up. */
export default function Scan() {
  const s = useS();
  const colors = useColors();
  const router = useRouter();
  const { token, signOut } = useSession();
  const [permission, ask] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lock = useRef(false);

  async function found(code: string) {
    if (lock.current || !token || !/^\d{8,14}$/.test(code)) return;
    lock.current = true; // the camera fires many times for one barcode
    setBusy(true);
    setNote(null);
    try {
      const { food } = await fetchBarcode(token, code);
      router.replace({ pathname: "/food", params: { food: JSON.stringify(food) } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await signOut();
        return;
      }
      setNote(errorMessage(err));
      setBusy(false);
      setTimeout(() => {
        lock.current = false; // give them a second to move off the same barcode
      }, 2500);
    }
  }

  return (
    <View style={s.root}>
      <SafeAreaView style={s.flex}>
        <View style={s.top}>
          <Pressable onPress={() => router.replace("/food")} accessibilityRole="button" hitSlop={10}>
            <Text style={s.back}>‹ Search by name instead</Text>
          </Pressable>
          <Headline style={s.h1}>SCAN IT.</Headline>
        </View>

        {!permission ? (
          <View style={s.center}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : !permission.granted ? (
          <View style={s.center}>
            <Body style={s.centerText}>
              {permission.canAskAgain
                ? "The camera reads the barcode. No photo is taken or sent anywhere."
                : "The camera is blocked for Rivox. Switch it on in your phone's Settings."}
            </Body>
            <View style={s.btn}>
              {permission.canAskAgain ? (
                <Button title="ALLOW THE CAMERA" onPress={() => void ask()} />
              ) : (
                <Button title="OPEN SETTINGS" variant="outline" onPress={() => void Linking.openSettings()} />
              )}
            </View>
          </View>
        ) : (
          <View style={s.cameraWrap}>
            <CameraView
              style={s.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"] }}
              onBarcodeScanned={busy ? undefined : ({ data }) => void found(data)}
            />
            <View style={s.frame} pointerEvents="none" />
          </View>
        )}

        <View style={s.bottom}>
          {busy ? (
            <View style={s.status}>
              <ActivityIndicator color={colors.accent} />
              <Text style={s.statusText}>Looking it up</Text>
            </View>
          ) : (
            <Text style={s.statusText}>{note ?? "Hold the barcode inside the box."}</Text>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

const useS = themed((colors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    top: { paddingHorizontal: 24, paddingTop: 12 },
    back: { fontFamily: fonts.bold, color: colors.accent, fontSize: 14, paddingVertical: 8 },
    h1: { marginTop: 4, marginBottom: 12 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
    centerText: { textAlign: "center" },
    btn: { marginTop: 18, alignSelf: "stretch" },
    cameraWrap: { flex: 1, marginHorizontal: 16, borderRadius: radius.md, overflow: "hidden", backgroundColor: "#000" },
    camera: { flex: 1 },
    frame: {
      position: "absolute",
      left: "10%",
      right: "10%",
      top: "35%",
      height: "26%",
      borderWidth: 3,
      borderColor: colors.yellow,
      borderRadius: radius.md,
    },
    bottom: { minHeight: 76, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
    status: { flexDirection: "row", alignItems: "center", gap: 10 },
    statusText: { fontFamily: fonts.medium, color: colors.text, fontSize: 15, textAlign: "center" },
  }),
);
