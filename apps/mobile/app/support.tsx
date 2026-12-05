import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SUPPORT } from "@smart-parking/shared";
import { useColors } from "../src/theme";
import { Button } from "../src/ui";

const STEPS = ["one", "two", "three"] as const;

/** Contacts and how to appeal a fine, as the "Support" page of the site. */
export default function Support() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const card = {
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 6,
  } as const;
  const eyebrow = { color: c.textMuted, fontSize: 12, fontWeight: "700" } as const;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.accent, fontSize: 12, fontWeight: "700" }}>
              {t("support.eyebrow").toUpperCase()}
            </Text>
            <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
              {t("support.title")}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: c.accent, fontWeight: "600" }}>{t("site.close")}</Text>
          </Pressable>
        </View>
        <Text style={{ color: c.textMuted }}>{t("support.text")}</Text>

        <View style={card}>
          <Text style={eyebrow}>{t("support.hotline").toUpperCase()}</Text>
          <Text style={{ color: c.text, fontSize: 24, fontWeight: "800" }}>{SUPPORT.phone}</Text>
          <Text style={{ color: c.textMuted }}>
            {SUPPORT.hours} · {t("support.free")}
          </Text>
          <View style={{ marginTop: 6 }}>
            <Button
              title={t("support.call")}
              icon="call"
              onPress={() => void Linking.openURL(SUPPORT.phoneHref)}
            />
          </View>
        </View>

        <View style={card}>
          <Text style={eyebrow}>{t("support.email").toUpperCase()}</Text>
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(`mailto:${SUPPORT.email}`)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: c.accent, fontSize: 16, fontWeight: "700" }}>
              {SUPPORT.email}
            </Text>
          </Pressable>
          <Text style={{ color: c.textMuted }}>{t("support.emailText")}</Text>
        </View>

        <Text style={{ color: c.text, fontSize: 18, fontWeight: "800", marginTop: 4 }}>
          {t("support.howTitle")}
        </Text>
        {STEPS.map((step, index) => (
          <View key={step} style={{ flexDirection: "row", gap: 12 }}>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: c.accent,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: c.accentInk, fontWeight: "800" }}>{index + 1}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.text, fontWeight: "700" }}>
                {t(`support.steps.${step}.title`)}
              </Text>
              <Text style={{ color: c.textMuted }}>
                {t(`support.steps.${step}.text`, { days: SUPPORT.answerDays })}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
