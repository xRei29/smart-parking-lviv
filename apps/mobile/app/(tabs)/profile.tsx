import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorKey } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { useMe, useSignOut } from "../../src/auth";
import { getThemeChoice, savePrefs, type ThemeChoice } from "../../src/prefs";
import { useColors } from "../../src/theme";
import { Button, ErrorText, Field } from "../../src/ui";

export default function ProfileTab() {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const signOut = useSignOut();
  const [plate, setPlate] = useState("");
  const [scheme, setScheme] = useState<ThemeChoice>(getThemeChoice);
  const vehicles = useQuery({ queryKey: ["vehicles"], queryFn: accountApi.fetchVehicles });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["vehicles"] });
  const add = useMutation({
    mutationFn: () => accountApi.addVehicle(plate),
    onSuccess: () => {
      setPlate("");
      return refresh();
    },
  });
  const activate = useMutation({ mutationFn: accountApi.activateVehicle, onSuccess: refresh });

  const lang = (code: "uk" | "en", title: string) => (
    <Pressable
      onPress={() => void savePrefs({ lang: code })}
      style={{
        flex: 1,
        minHeight: 44,
        borderRadius: 12,
        borderWidth: 1.5,
        alignItems: "center",
        justifyContent: "center",
        borderColor: i18n.language === code ? c.accent : c.border,
        backgroundColor: i18n.language === code ? c.accentSoft : "transparent",
      }}
    >
      <Text style={{ color: c.text, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{me.data?.name}</Text>

        <Text style={{ color: c.text, fontSize: 18, fontWeight: "800" }}>
          {t("vehicles.title")}
        </Text>
        {vehicles.data?.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("vehicles.empty")}</Text>
        )}
        {vehicles.data?.map((vehicle) => (
          <View
            key={vehicle.id}
            style={{
              backgroundColor: c.surface,
              borderRadius: 14,
              padding: 14,
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text style={{ color: c.text, fontWeight: "700", fontSize: 16 }}>{vehicle.plate}</Text>
            {vehicle.active ? (
              <Text style={{ color: c.accent, fontWeight: "700" }}>{t("vehicles.active")}</Text>
            ) : (
              <Pressable
                onPress={() => activate.mutate(vehicle.id)}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <Text style={{ color: c.accent, fontWeight: "600" }}>
                  {t("vehicles.makeActive")}
                </Text>
              </Pressable>
            )}
          </View>
        ))}
        <Field
          label={t("vehicles.plate")}
          value={plate}
          onChangeText={setPlate}
          autoCapitalize="characters"
          placeholder={t("vehicles.platePlaceholder")}
        />
        {add.isError && <ErrorText>{t(errorKey(add.error))}</ErrorText>}
        <Button
          title={t("vehicles.add")}
          loading={add.isPending}
          disabled={plate.trim().length < 4}
          onPress={() => add.mutate()}
        />

        <Text style={{ color: c.text, fontSize: 18, fontWeight: "800", marginTop: 8 }}>
          Language / Мова
        </Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          {lang("uk", "Українська")}
          {lang("en", "English")}
        </View>

        <Text style={{ color: c.text, fontSize: 18, fontWeight: "800", marginTop: 8 }}>
          {i18n.language === "en" ? "Theme" : "Тема"}
        </Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          {(["system", "light", "dark"] as ThemeChoice[]).map((choice) => (
            <Pressable
              key={choice}
              onPress={() => {
                setScheme(choice);
                void savePrefs({ theme: choice });
              }}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 12,
                borderWidth: 1.5,
                alignItems: "center",
                justifyContent: "center",
                borderColor: scheme === choice ? c.accent : c.border,
                backgroundColor: scheme === choice ? c.accentSoft : "transparent",
              }}
            >
              <Text style={{ color: c.text, fontWeight: "600" }}>
                {
                  {
                    system: i18n.language === "en" ? "System" : "Системна",
                    light: i18n.language === "en" ? "Light" : "Світла",
                    dark: i18n.language === "en" ? "Dark" : "Темна",
                  }[choice]
                }
              </Text>
            </Pressable>
          ))}
        </View>

        <Button
          title={t("account.logout")}
          variant="ghost"
          loading={signOut.isPending}
          onPress={() => {
            router.replace("/welcome");
            signOut.mutate();
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
