import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorKey } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { useMe } from "../../src/auth";
import { SettingsSection } from "../../src/SettingsSection";
import { useColors } from "../../src/theme";
import { Button, ErrorText, Field } from "../../src/ui";

export default function ProfileTab() {
  const { t } = useTranslation();
  const c = useColors();
  const queryClient = useQueryClient();
  const me = useMe();
  const router = useRouter();
  const [plate, setPlate] = useState("");
  const vehicles = useQuery({
    queryKey: ["vehicles"],
    queryFn: accountApi.fetchVehicles,
    enabled: me.data !== undefined && me.data !== null,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["vehicles"] });
  const add = useMutation({
    mutationFn: () => accountApi.addVehicle(plate),
    onSuccess: () => {
      setPlate("");
      return refresh();
    },
  });
  const activate = useMutation({ mutationFn: accountApi.activateVehicle, onSuccess: refresh });

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
      >
        {me.data ? (
          <View style={{ gap: 2 }}>
            <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{me.data.name}</Text>
            <Text style={{ color: c.textMuted }}>{t(`account.role.${me.data.role}`)}</Text>
          </View>
        ) : (
          <GuestCard />
        )}

        {me.data && (
          <>
            <Text style={{ color: c.text, fontSize: 18, fontWeight: "800" }}>
              {t("vehicles.title")}
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 13 }}>{t("vehicles.activeHint")}</Text>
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
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 16 }}>
                  {vehicle.plate}
                </Text>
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
          </>
        )}

        <Button
          title={t("support.title")}
          icon="call"
          variant="ghost"
          onPress={() => router.push("/support")}
        />
        <SettingsSection />
      </ScrollView>
    </SafeAreaView>
  );
}

/** A guest: what an account gives and the way to get one. */
function GuestCard() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 18, padding: 16, gap: 10 }}>
      <Text style={{ color: c.text, fontSize: 22, fontWeight: "800" }}>{t("auth.guestTitle")}</Text>
      <Text style={{ color: c.textMuted }}>{t("auth.guestText")}</Text>
      <Button title={t("nav.login")} onPress={() => router.push("/login")} />
      <Button title={t("nav.register")} variant="ghost" onPress={() => router.push("/register")} />
    </View>
  );
}
