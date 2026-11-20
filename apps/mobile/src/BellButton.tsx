import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { accountApi } from "./api";
import { useColors } from "./theme";

/** The bell with a counter of unread notifications; opens the list. */
export function BellButton() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const list = useQuery({
    queryKey: ["notifications"],
    queryFn: accountApi.fetchNotifications,
    refetchInterval: 60_000,
  });
  const unread = list.data?.unread ?? 0;
  return (
    <Pressable
      accessibilityLabel={unread > 0 ? t("bell.labelUnread", { n: unread }) : t("bell.label")}
      onPress={() => router.push("/notifications")}
      style={{
        width: 50,
        height: 50,
        borderRadius: 16,
        backgroundColor: c.surface,
        borderColor: c.border,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Ionicons name="notifications-outline" size={22} color={c.text} />
      {unread > 0 && (
        <View
          style={{
            position: "absolute",
            top: 6,
            right: 6,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            backgroundColor: c.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: c.accentInk, fontSize: 11, fontWeight: "800" }}>{unread}</Text>
        </View>
      )}
    </Pressable>
  );
}
