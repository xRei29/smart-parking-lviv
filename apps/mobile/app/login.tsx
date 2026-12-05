import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSignIn } from "../src/auth";
import { ErrorBox } from "../src/ErrorBox";
import { TwoFactorForm } from "../src/TwoFactorForm";
import { useColors } from "../src/theme";
import { BackButton, Button, Field, SwitchLink } from "../src/ui";

export default function Login() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const signIn = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // the password was right and the account asks for a code from the authenticator app
  const challenge = signIn.data?.requires2fa ? signIn.data.challengeToken : null;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 24, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <BackButton />
        {challenge ? (
          <TwoFactorForm
            challengeToken={challenge}
            onCancel={() => {
              signIn.reset();
              setPassword("");
            }}
            // the start screen sends each role to its own part of the app
            onDone={() => router.replace("/")}
          />
        ) : (
          <>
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
            {signIn.isError && <ErrorBox error={signIn.error} />}
            <Button
              title={t("auth.submitLogin")}
              loading={signIn.isPending}
              disabled={!email || !password}
              onPress={() =>
                signIn.mutate(
                  { email, password },
                  { onSuccess: (result) => (result.requires2fa ? undefined : router.replace("/")) },
                )
              }
            />
            <SwitchLink
              text={t("auth.noAccount")}
              link={t("nav.register")}
              onPress={() => router.replace("/register")}
            />
            <SwitchLink
              text={t("staff.link")}
              link={t("account.role.inspector")}
              onPress={() => router.replace("/staff")}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
