import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDateTime, formatTime, type ParkingSession } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { formatUah } from "../../src/format";
import { formatCountdown, usedShare } from "../../src/lib/order";
import { OrderPanel } from "../../src/OrderPanel";
import { useColors } from "../../src/theme";
import { Button } from "../../src/ui";

/** A clock that ticks every second; the countdown is local, so it works without internet. */
function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function ActiveSession({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const c = useColors();
  const queryClient = useQueryClient();
  const now = useNow();
  const paidUntil = new Date(session.paidUntil).getTime();
  const left = paidUntil - now;
  const expired = left <= 0;
  const stop = useMutation({
    mutationFn: () => accountApi.stopSession(session.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const confirmStop = () =>
    Alert.alert(t("session.stop"), t("session.stopWarning"), [
      { text: t("pay.cancel"), style: "cancel" },
      { text: t("session.stopConfirm"), style: "destructive", onPress: () => stop.mutate() },
    ]);

  const row = (label: string, value: string) => (
    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 }}>
      <Text style={{ color: c.textMuted }}>{label}</Text>
      <Text style={{ color: c.text, fontWeight: "600" }}>{value}</Text>
    </View>
  );

  return (
    <View style={{ gap: 14 }}>
      <View
        style={{
          backgroundColor: expired ? c.dangerBg : c.surface,
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 20,
          padding: 20,
          gap: 6,
        }}
      >
        <Text
          style={{ color: expired ? c.dangerText : c.textMuted, fontSize: 12, fontWeight: "700" }}
        >
          {(expired ? t("session.expiredEyebrow") : t("session.leftEyebrow")).toUpperCase()}
        </Text>
        <Text
          style={{
            color: expired ? c.dangerText : c.text,
            fontSize: 48,
            fontWeight: "800",
            fontVariant: ["tabular-nums"],
          }}
        >
          {expired ? t("session.expiredTitle") : formatCountdown(left)}
        </Text>
        <Text style={{ color: expired ? c.dangerText : c.textMuted }}>
          {expired
            ? t("session.expiredText", { time: formatTime(session.paidUntil) })
            : t("session.paidUntil", { time: formatTime(session.paidUntil) })}
        </Text>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: c.muted, marginTop: 8 }}>
          <View
            style={{
              height: 6,
              borderRadius: 3,
              backgroundColor: expired ? c.dangerText : c.accent,
              width: `${Math.round(usedShare(new Date(session.startedAt).getTime(), paidUntil, now) * 100)}%`,
            }}
          />
        </View>
      </View>

      <View style={{ backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: 16 }}>
        {row(t("session.vehicle"), session.plate)}
        {row(t("session.site"), session.site.address ?? session.site.name)}
        {row(t("session.startedAt"), formatDateTime(session.startedAt))}
        {row(t("session.paidTotal"), formatUah(session.feeUah))}
      </View>

      <View style={{ backgroundColor: c.surface, borderRadius: 16, padding: 16 }}>
        <OrderPanel
          siteId={session.site.id}
          extend={{ sessionId: session.id, from: new Date(Math.max(paidUntil, Date.now())) }}
          onPaid={() => queryClient.invalidateQueries({ queryKey: ["sessions"] })}
        />
      </View>

      <Button
        title={t("session.stop")}
        variant="ghost"
        loading={stop.isPending}
        onPress={confirmStop}
      />
    </View>
  );
}

export default function SessionTab() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const active = useQuery({
    queryKey: ["sessions", "active"],
    queryFn: accountApi.fetchActiveSessions,
    refetchInterval: 30_000,
  });
  const history = useQuery({
    queryKey: ["sessions", "history"],
    queryFn: accountApi.fetchSessionHistory,
  });
  const sessions = active.data ?? [];

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{t("session.title")}</Text>
        {active.isPending && <Text style={{ color: c.textMuted }}>{t("account.loading")}</Text>}
        {active.isError && <Text style={{ color: c.dangerText }}>{t("account.loadError")}</Text>}
        {sessions.map((session) => (
          <ActiveSession key={session.id} session={session} />
        ))}
        {active.data && sessions.length === 0 && (
          <View style={{ gap: 12 }}>
            <Text style={{ color: c.textMuted }}>{t("session.none")}</Text>
            <Button title={t("overview.findParking")} onPress={() => router.navigate("/(tabs)")} />
          </View>
        )}

        <Text style={{ color: c.text, fontSize: 18, fontWeight: "800", marginTop: 8 }}>
          {t("session.history")}
        </Text>
        {history.data?.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("session.noHistory")}</Text>
        )}
        {history.data?.map((session) => (
          <View
            key={session.id}
            style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 2 }}
          >
            <Text style={{ color: c.text, fontWeight: "700" }}>
              {session.site.address ?? session.site.name}
            </Text>
            <Text style={{ color: c.textMuted }}>
              {session.plate} · {formatDateTime(session.startedAt)}
            </Text>
            <Text style={{ color: c.text }}>{formatUah(session.feeUah)}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
