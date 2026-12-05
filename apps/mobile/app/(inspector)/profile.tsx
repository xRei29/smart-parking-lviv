import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMe } from "../../src/auth";
import { SettingsSection } from "../../src/SettingsSection";
import { useColors } from "../../src/theme";

export default function InspectorProfile() {
  const { t } = useTranslation();
  const c = useColors();
  const me = useMe();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{me.data?.name}</Text>
        <Text style={{ color: c.textMuted }}>{t("account.role.inspector")}</Text>
        <SettingsSection />
      </ScrollView>
    </SafeAreaView>
  );
}
