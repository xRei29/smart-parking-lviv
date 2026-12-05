import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDateTime, formatTime, type ParkingSession } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { formatDuration, formatUah } from "../../src/format";
import { formatCountdown, usedShare } from "../../src/lib/order";
import { OrderPanel } from "../../src/OrderPanel";
import { useColors } from "../../src/theme";
import { Button } from "../../src/ui";
import { useActiveSessions, useLeave, useNow } from "../../src/useActiveSession";

/** Which parts of the session are paid and which are free (night, holidays), folded by default. */
function Intervals({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const c = useColors();
  const [open, setOpen] = useState(false);
  if (session.quote.intervals.length === 0) return null;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text style={{ color: c.accent, fontWeight: "600" }}>
          {open ? "▾" : "▸"} {t("session.breakdown")}
        </Text>
      </Pressable>
      {open &&
        session.quote.intervals.map((interval) => (
          <View
            key={interval.from}
            style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 }}
          >
            <Text style={{ color: c.text }}>
              {formatTime(interval.from)}–{formatTime(interval.to)}
            </Text>
            <Text
              style={{
                color: interval.paid ? c.text : c.textMuted,
                fontWeight: interval.paid ? "600" : "400",
              }}
            >
              {interval.paid ? t("session.intervalPaid") : t("session.intervalFree")}
            </Text>
          </View>
        ))}
    </View>
  );
}

function ActiveSession({ session, onLeft }: { session: ParkingSession; onLeft: () => void }) {
  const { t } = useTranslation();
  const c = useColors();
  const queryClient = useQueryClient();
  const now = useNow();
  const paidUntil = new Date(session.paidUntil).getTime();
  const left = paidUntil - now;
  const expired = left <= 0;
  const { leave, leaving, failed } = useLeave(session, onLeft);
  const stopTitle = leaving ? t("session.stopping") : t("session.stop");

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
        {expired && (
          // nothing is left to pay back, so one tap is enough: "I have left" frees the place
          <View style={{ marginTop: 10 }}>
            <Button title={stopTitle} loading={leaving} onPress={leave} />
          </View>
        )}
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
        <Intervals session={session} />
      </View>

      <View style={{ backgroundColor: c.surface, borderRadius: 16, padding: 16 }}>
        <OrderPanel
          siteId={session.site.id}
          extend={{ sessionId: session.id, from: new Date(Math.max(paidUntil, Date.now())) }}
          onPaid={() => queryClient.invalidateQueries({ queryKey: ["sessions"] })}
        />
      </View>

      {failed && <Text style={{ color: c.dangerText }}>{t("session.stopError")}</Text>}
      {!expired && <Button title={stopTitle} variant="ghost" loading={leaving} onPress={leave} />}
    </View>
  );
}

export default function SessionTab() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const active = useActiveSessions();
  const history = useQuery({
    queryKey: ["sessions", "history"],
    queryFn: accountApi.fetchSessionHistory,
  });
  const sessions = active.data ?? [];
  const [freed, setFreed] = useState(false);

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{t("session.title")}</Text>
        {active.isPending && <Text style={{ color: c.textMuted }}>{t("account.loading")}</Text>}
        {active.isError && <Text style={{ color: c.dangerText }}>{t("account.loadError")}</Text>}
        {freed && sessions.length === 0 && (
          <View style={{ backgroundColor: c.successBg, borderRadius: 14, padding: 14 }}>
            <Text style={{ color: c.successText, fontWeight: "800" }}>{t("session.freed")}</Text>
          </View>
        )}
        {sessions.map((session) => (
          <ActiveSession key={session.id} session={session} onLeft={() => setFreed(true)} />
        ))}
        {active.data && sessions.length === 0 && (
          <View style={{ gap: 12 }}>
            <Text style={{ color: c.textMuted }}>{t("session.none")}</Text>
            <Button title={t("overview.findParking")} onPress={() => router.navigate("/(tabs)")} />
            <Overview />
          </View>
        )}

        <Text style={{ color: c.text, fontSize: 18, fontWeight: "800", marginTop: 8 }}>
          {t("session.history")}
        </Text>
        {history.data?.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("session.noHistory")}</Text>
        )}
        {history.data?.map((session) => (
          <HistoryItem key={session.id} session={session} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function HistoryItem({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const c = useColors();
  const bought = (Date.parse(session.paidUntil) - Date.parse(session.startedAt)) / 60_000;
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 2 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: c.text, fontWeight: "700", flex: 1 }}>{session.site.name}</Text>
        <Text style={{ color: c.text, fontWeight: "700" }}>{formatUah(session.feeUah)}</Text>
      </View>
      <Text style={{ color: c.textMuted }}>
        {session.plate} · {formatDateTime(session.startedAt)}–
        {session.stoppedAt ? formatTime(session.stoppedAt) : ""} ·{" "}
        {t("session.boughtTime", { time: formatDuration(bought) })}
      </Text>
      <Intervals session={session} />
    </View>
  );
}

/** When nothing is running: how many cars are in the garage and what fines are unpaid. */
function Overview() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const vehicles = useQuery({ queryKey: ["vehicles"], queryFn: accountApi.fetchVehicles });
  const fines = useQuery({ queryKey: ["fines"], queryFn: accountApi.fetchMyFines });
  const unpaid = fines.data?.fines.filter((fine) => fine.status === "ISSUED") ?? [];
  const unpaidSum = unpaid.reduce((sum, fine) => sum + fine.amountDueUah, 0);
  const tile = (label: string, value: string, href: "/(tabs)/profile" | "/(tabs)/fines") => (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.navigate(href)}
      style={{
        flex: 1,
        backgroundColor: c.surface,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 16,
        padding: 14,
        gap: 4,
      }}
    >
      <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
        {label.toUpperCase()}
      </Text>
      <Text style={{ color: c.text, fontSize: 22, fontWeight: "800" }}>{value}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {tile(
        t("overview.vehicles"),
        vehicles.data ? String(vehicles.data.length) : "…",
        "/(tabs)/profile",
      )}
      {tile(
        t("overview.unpaid"),
        fines.data ? (unpaid.length ? formatUah(unpaidSum) : "0") : "…",
        "/(tabs)/fines",
      )}
    </View>
  );
}
