import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSignOut } from "../src/auth";
import { useColors } from "../src/theme";
import { Button } from "../src/ui";

/** The administrator works on the website: the app only says so and lets them sign out. */
export default function StaffSite() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const signOut = useSignOut();
  return (
    <SafeAreaView style={{ flex: 1, padding: 24, justifyContent: "center", gap: 16 }}>
      <View style={{ gap: 12 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
          {t("staff.siteOnlyTitle")}
        </Text>
        <Text style={{ color: c.textMuted, lineHeight: 22 }}>{t("staff.siteOnlyText")}</Text>
      </View>
      <Button
        title={t("account.logout")}
        loading={signOut.isPending}
        onPress={() => {
          router.replace("/welcome");
          signOut.mutate();
        }}
      />
    </SafeAreaView>
  );
}
