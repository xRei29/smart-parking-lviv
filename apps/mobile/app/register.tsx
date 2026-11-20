import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorKey } from "@smart-parking/shared";
import { useSignUp } from "../src/auth";
import { useColors } from "../src/theme";
import { BackButton, Button, ErrorText, Field, SwitchLink } from "../src/ui";

export default function Register() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const signUp = useSignUp();
  const [name, setName] = useState("");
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
          {t("auth.registerTitle")}
        </Text>
        <Text style={{ color: c.textMuted }}>{t("auth.registerText")}</Text>
        <Field label={t("auth.name")} value={name} onChangeText={setName} autoComplete="name" />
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
          autoComplete="new-password"
        />
        <Text style={{ color: c.textMuted, fontSize: 13 }}>{t("auth.passwordHint")}</Text>
        {signUp.isError && <ErrorText>{t(errorKey(signUp.error))}</ErrorText>}
        <Button
          title={t("auth.submitRegister")}
          loading={signUp.isPending}
          disabled={!name || !email || password.length < 8}
          onPress={() =>
            signUp.mutate({ email, name, password }, { onSuccess: () => router.replace("/(tabs)") })
          }
        />
        <SwitchLink
          text={t("auth.haveAccount")}
          link={t("nav.login")}
          onPress={() => router.replace("/login")}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
