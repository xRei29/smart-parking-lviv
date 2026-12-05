import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { ApiRequestError, errorKey } from "@smart-parking/shared";
import { getServerUrl } from "./serverUrl";
import { useColors } from "./theme";
import { Button, ErrorText } from "./ui";

/**
 * The reason of a failed request. When there was no connection to the server, it also shows which
 * address the app calls and how to change it: the usual cause is that the computer is now in
 * another network.
 */
export function ErrorBox({ error }: { error: unknown }) {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const offline = error instanceof ApiRequestError && error.status === 0;
  return (
    <View style={{ gap: 8 }}>
      <ErrorText>{t(errorKey(error))}</ErrorText>
      {offline && (
        <>
          <Text style={{ color: c.textMuted, fontSize: 13 }}>
            {t("server.current", { url: getServerUrl() })}
          </Text>
          <Button
            title={t("server.change")}
            variant="ghost"
            onPress={() => router.push("/server")}
          />
        </>
      )}
    </View>
  );
}
