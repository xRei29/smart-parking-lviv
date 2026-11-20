import { useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatTime } from "@smart-parking/shared";
import { newestUpdate } from "./lib/offline";
import { useOnline } from "./network";
import { useColors } from "./theme";

/** "No connection. Showing data from 15:42." — only while the phone is offline. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const c = useColors();
  const online = useOnline();
  const queryClient = useQueryClient();
  const cache = queryClient.getQueryCache();
  const newest = useSyncExternalStore(
    (onChange) => cache.subscribe(onChange),
    () => newestUpdate(cache.getAll().map((query) => query.state.dataUpdatedAt)),
  );
  if (online) return null;
  return (
    <SafeAreaView
      edges={["top"]}
      style={{ backgroundColor: c.dangerBg, paddingHorizontal: 16, paddingBottom: 10 }}
    >
      <Text style={{ color: c.dangerText, fontWeight: "600" }}>
        {newest > 0
          ? t("offline.banner", { time: formatTime(new Date(newest).toISOString()) })
          : t("offline.bannerNoData")}
      </Text>
    </SafeAreaView>
  );
}
