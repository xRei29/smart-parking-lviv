import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorKey } from "@smart-parking/shared";
import { useSignIn } from "../src/auth";
import { useColors } from "../src/theme";
import { BackButton, Button, ErrorText, Field, SwitchLink } from "../src/ui";

export default function Login() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const signIn = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 24, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <BackButton />
        <Text style={{ color: c.text, fontSize: 28, fontWeight: "800" }}>
          {t("auth.loginTitle")}
        </Text>
        <Text style={{ color: c.textMuted }}>{t("auth.loginText")}</Text>
        <Field
          label={t("auth.email")}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <Field
          label={t("auth.password")}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
        />
        {signIn.isError && <ErrorText>{t(errorKey(signIn.error))}</ErrorText>}
        <Button
          title={t("auth.submitLogin")}
          loading={signIn.isPending}
          disabled={!email || !password}
          onPress={() =>
            signIn.mutate({ email, password }, { onSuccess: () => router.replace("/(tabs)") })
          }
        />
        <SwitchLink
          text={t("auth.noAccount")}
          link={t("nav.register")}
          onPress={() => router.replace("/register")}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
