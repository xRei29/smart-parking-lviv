import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDateTime } from "@smart-parking/shared";
import { accountApi } from "../src/api";
import { notificationText } from "../src/notificationText";
import { useColors } from "../src/theme";

export default function Notifications() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["notifications"], queryFn: accountApi.fetchNotifications });
  const markRead = useMutation({
    mutationFn: accountApi.markNotificationsRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
  // opening the list counts as reading it
  useEffect(() => {
    if (list.data && list.data.unread > 0) markRead.mutate();
  }, [list.data?.unread]);

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{t("bell.title")}</Text>
          <Pressable
            onPress={() => router.back()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: c.accent, fontWeight: "600" }}>{t("site.close")}</Text>
          </Pressable>
        </View>
        {list.data?.notifications.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("bell.empty")}</Text>
        )}
        {list.data?.notifications.map((n) => (
          <Pressable
            key={n.id}
            onPress={() => router.replace("/(tabs)/session")}
            style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 4 }}
          >
            <Text style={{ color: c.text }}>{notificationText(n, t)}</Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>{formatDateTime(n.createdAt)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
