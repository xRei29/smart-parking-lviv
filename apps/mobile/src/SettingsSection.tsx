import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { useMe, useSignOut } from "./auth";
import { getThemeChoice, savePrefs, type ThemeChoice } from "./prefs";
import { getServerUrl } from "./serverUrl";
import { useColors } from "./theme";
import { Button } from "./ui";

/** Language, theme, server address and sign-out: the same for every role. */
export function SettingsSection() {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const signOut = useSignOut();
  const me = useMe();
  const [scheme, setScheme] = useState<ThemeChoice>(getThemeChoice);
  const en = i18n.language === "en";

  const choice = (selected: boolean, title: string, onPress: () => void) => (
    <Pressable
      key={title}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 44,
        borderRadius: 12,
        borderWidth: 1.5,
        alignItems: "center",
        justifyContent: "center",
        borderColor: selected ? c.accent : c.border,
        backgroundColor: selected ? c.accentSoft : "transparent",
      }}
    >
      <Text style={{ color: c.text, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
  const heading = { color: c.text, fontSize: 18, fontWeight: "800" as const, marginTop: 8 };
  const themes: [ThemeChoice, string][] = [
    ["system", en ? "System" : "Системна"],
    ["light", en ? "Light" : "Світла"],
    ["dark", en ? "Dark" : "Темна"],
  ];

  return (
    <View style={{ gap: 14 }}>
      <Text style={heading}>Language / Мова</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {choice(i18n.language === "uk", "Українська", () => void savePrefs({ lang: "uk" }))}
        {choice(en, "English", () => void savePrefs({ lang: "en" }))}
      </View>

      <Text style={heading}>{en ? "Theme" : "Тема"}</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {themes.map(([value, title]) =>
          choice(scheme === value, title, () => {
            setScheme(value);
            void savePrefs({ theme: value });
          }),
        )}
      </View>

      <Text style={{ color: c.textMuted, fontSize: 13 }}>
        {t("server.current", { url: getServerUrl() })}
      </Text>
      <Button title={t("server.change")} variant="ghost" onPress={() => router.push("/server")} />

      {me.data && (
        <Button
          title={t("account.logout")}
          variant="ghost"
          loading={signOut.isPending}
          onPress={() => {
            router.replace("/welcome");
            signOut.mutate();
          }}
        />
      )}
    </View>
  );
}
