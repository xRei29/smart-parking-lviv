import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useColors } from "./theme";
import { Button } from "./ui";

/** After this many seconds the screen suggests to check the connection and the server address. */
const SLOW_AFTER_MS = 6000;

/**
 * The screen of the first seconds: the logo, the name and a spinner (it follows the system
 * splash screen). When the server is slow, it says so and offers the address of the server.
 */
export function LoadingScreen() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.bg, alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ alignItems: "center", gap: 18, padding: 24 }}>
        <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 26,
            backgroundColor: c.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: c.accentInk, fontSize: 54, fontWeight: "800" }}>P</Text>
        </View>
        <Text style={{ color: c.text, fontSize: 22, fontWeight: "800" }}>Smart Parking Lviv</Text>
        <ActivityIndicator color={c.accent} size="large" />
        <Text style={{ color: c.textMuted }}>{t("loading.text")}</Text>
        {slow && (
          <View style={{ gap: 12, alignItems: "center", maxWidth: 320 }}>
            <Text style={{ color: c.textMuted, textAlign: "center" }}>{t("loading.slow")}</Text>
            <Button
              title={t("server.title")}
              variant="ghost"
              onPress={() => router.push("/server")}
            />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
