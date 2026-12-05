import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { useVerifyTwoFactor } from "./auth";
import { ErrorBox } from "./ErrorBox";
import { useColors } from "./theme";
import { Button, Field } from "./ui";

/** The second step of a staff sign-in: the code of the authenticator app (or a recovery code). */
export function TwoFactorForm(props: {
  challengeToken: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const verify = useVerifyTwoFactor();
  const [code, setCode] = useState("");
  return (
    <View style={{ gap: 16 }}>
      <Text style={{ color: c.text, fontSize: 28, fontWeight: "800" }}>{t("twoFactor.title")}</Text>
      <Text style={{ color: c.textMuted }}>{t("twoFactor.text")}</Text>
      <Field
        label={t("twoFactor.code")}
        value={code}
        onChangeText={setCode}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="default"
      />
      <Text style={{ color: c.textMuted, fontSize: 13 }}>{t("twoFactor.recoveryHint")}</Text>
      {verify.isError && <ErrorBox error={verify.error} />}
      <Button
        title={t("twoFactor.confirm")}
        loading={verify.isPending}
        disabled={code.trim().length < 6}
        onPress={() =>
          verify.mutate(
            { challengeToken: props.challengeToken, code: code.trim() },
            { onSuccess: props.onDone },
          )
        }
      />
      <Button title={t("staff.cancel")} variant="ghost" onPress={props.onCancel} />
    </View>
  );
}
