import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDemoSignIn } from "../src/auth";
import { useColors } from "../src/theme";
import { ErrorBox } from "../src/ErrorBox";
import { getServerUrl } from "../src/serverUrl";
import { Button } from "../src/ui";

export default function Welcome() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const demo = useDemoSignIn();
  return (
    <SafeAreaView style={{ flex: 1, padding: 24, justifyContent: "space-between" }}>
      <View style={{ marginTop: 64, gap: 16 }}>
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 18,
            backgroundColor: c.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: c.accentInk, fontSize: 34, fontWeight: "800" }}>P</Text>
        </View>
        <Text style={{ color: c.text, fontSize: 34, fontWeight: "800" }}>
          {t("landing.heroTitle")}
        </Text>
        <Text style={{ color: c.textMuted, fontSize: 16, lineHeight: 24 }}>
          {t("landing.heroText")}
        </Text>
      </View>
      <View style={{ gap: 12 }}>
        {demo.isError && <ErrorBox error={demo.error} />}
        <Button title={t("nav.login")} onPress={() => router.push("/login")} />
        <Button
          title={t("nav.register")}
          variant="ghost"
          onPress={() => router.push("/register")}
        />
        <Button
          title={t("auth.demoDriver")}
          variant="ghost"
          loading={demo.isPending}
          onPress={() => demo.mutate(undefined, { onSuccess: () => router.replace("/") })}
        />
        <Button
          title={t("auth.browseMap")}
          variant="ghost"
          onPress={() => router.push("/(tabs)")}
        />
        <Text
          accessibilityRole="link"
          onPress={() => router.push("/server")}
          style={{ color: c.textMuted, fontSize: 12, textAlign: "center", padding: 8 }}
        >
          {t("server.current", { url: getServerUrl() })} · {t("server.title")}
        </Text>
      </View>
    </SafeAreaView>
  );
}
