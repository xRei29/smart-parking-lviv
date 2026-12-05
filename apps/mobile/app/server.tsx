import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import * as Notifications from "expo-notifications";
import { SafeAreaView } from "react-native-safe-area-context";
import { configureReachability } from "../src/network";
import { tokenStore } from "../src/tokenStore";
import {
  checkServer,
  getServerUrl,
  hasCustomServer,
  normalizeServerUrl,
  setServerUrl,
} from "../src/serverUrl";
import { useColors } from "../src/theme";
import { BackButton, Button, ErrorText, Field } from "../src/ui";
import { apiBaseUrl } from "../src/config";

type Check = "idle" | "checking" | "ok" | "fail";

/** Where the app looks for the parking server (it runs on the user's computer). */
export default function ServerScreen() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [text, setText] = useState(getServerUrl());
  const [check, setCheck] = useState<Check>("idle");
  const [saved, setSaved] = useState(false);
  const url = normalizeServerUrl(text);

  const test = async () => {
    if (!url) return;
    setCheck("checking");
    setCheck((await checkServer(url)) ? "ok" : "fail");
  };

  // Another server has other users and sessions: the old sign-in, the cache and the reminders go.
  const apply = async (next: string | null) => {
    await setServerUrl(next);
    configureReachability();
    await tokenStore.set(null);
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
    queryClient.clear();
    setText(getServerUrl());
    setCheck("idle");
    setSaved(true);
    router.replace("/welcome");
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 24, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <BackButton />
        <Text style={{ color: c.text, fontSize: 28, fontWeight: "800" }}>{t("server.title")}</Text>
        <Text style={{ color: c.textMuted, lineHeight: 22 }}>{t("server.hint")}</Text>
        <Field
          label={t("server.title")}
          value={text}
          onChangeText={(value) => {
            setText(value);
            setCheck("idle");
            setSaved(false);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder={t("server.placeholder")}
        />
        {text.trim() !== "" && !url && <ErrorText>{t("server.invalid")}</ErrorText>}
        {check === "ok" && (
          <Text style={{ color: c.accent, fontWeight: "700" }}>✓ {t("server.ok")}</Text>
        )}
        {check === "fail" && <ErrorText>{t("server.fail")}</ErrorText>}
        {saved && <Text style={{ color: c.accent, fontWeight: "700" }}>{t("server.saved")}</Text>}
        <Button
          title={check === "checking" ? t("server.checking") : t("server.check")}
          variant="ghost"
          loading={check === "checking"}
          disabled={!url}
          onPress={() => void test()}
        />
        <Button
          title={t("server.save")}
          disabled={!url}
          onPress={() => url && void apply(url === apiBaseUrl() ? null : url)}
        />
        {hasCustomServer() && (
          <Button title={t("server.reset")} variant="ghost" onPress={() => void apply(null)} />
        )}
        <Text style={{ color: c.textMuted, fontSize: 13 }}>{t("server.signOutNote")}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
