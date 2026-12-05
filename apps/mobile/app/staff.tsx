import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useStaffSignIn } from "../src/auth";
import { ErrorBox } from "../src/ErrorBox";
import { TwoFactorForm } from "../src/TwoFactorForm";
import { useColors } from "../src/theme";
import { BackButton, Button, Field, SwitchLink } from "../src/ui";

/** The inspector sign-in: a password, then the code of the authenticator app if it is on. */
export default function StaffLogin() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const signIn = useStaffSignIn();
  const [password, setPassword] = useState("");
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
            onDone={() => router.replace("/")}
          />
        ) : (
          <>
            <Text style={{ color: c.text, fontSize: 28, fontWeight: "800" }}>
              {t("staff.title")}
            </Text>
            <Text style={{ color: c.textMuted }}>{t("staff.text")}</Text>
            <Field
              label={t("auth.password")}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
            />
            {signIn.isError && <ErrorBox error={signIn.error} />}
            <Button
              title={t("auth.submitLogin")}
              loading={signIn.isPending}
              disabled={!password}
              onPress={() =>
                signIn.mutate(password, {
                  onSuccess: (result) => (result.requires2fa ? undefined : router.replace("/")),
                })
              }
            />
            <SwitchLink
              text={t("staff.notStaff")}
              link={t("staff.regular")}
              onPress={() => router.replace("/login")}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
