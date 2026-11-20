import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { errorKey, formatTime, type Order } from "@smart-parking/shared";
import { accountApi } from "./api";
import { useMe } from "./auth";
import { formatDuration, formatUah } from "./format";
import { useOnline } from "./network";
import { MAX_MIN, MIN_MIN, QUICK_HOURS, STEP_MIN, clampDuration } from "./lib/order";
import { PaymentSheet } from "./PaymentSheet";
import { useColors } from "./theme";
import { Button, ErrorText } from "./ui";

interface Props {
  siteId: number;
  /** Set to buy more time for a running session; the new time starts at `from`. */
  extend?: { sessionId: number; from: Date };
  /** Called after the payment succeeded and its window was closed. */
  onPaid?: () => void;
}

/** "How long do you need?": pick the time, see the server's price, pay, and only then park. */
export function OrderPanel({ siteId, extend, onPaid }: Props) {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const me = useMe();
  const online = useOnline();
  const [duration, setDuration] = useState(60);
  const [order, setOrder] = useState<Order | null>(null);
  const from = extend?.from;

  const quote = useQuery({
    queryKey: ["quote", siteId, duration, from?.getTime() ?? "now"],
    queryFn: () => accountApi.fetchQuote(siteId, duration, from),
    enabled: Boolean(me.data),
    staleTime: 30_000,
  });
  const make = useMutation({
    mutationFn: () =>
      extend
        ? accountApi.extendSession(extend.sessionId, duration)
        : accountApi.createOrder(siteId, duration),
    onSuccess: setOrder,
  });

  const maxStay = quote.data?.quote.maxStayMin ?? null;
  const longest = extend ? MAX_MIN : Math.min(MAX_MIN, maxStay ?? MAX_MIN);
  const fee = quote.data?.quote.feeUah ?? null;
  const until = new Date((from ?? new Date()).getTime() + duration * 60_000);
  const choose = (minutes: number) => {
    make.reset();
    setDuration(minutes);
  };
  const step = (delta: number) => choose(clampDuration(duration + delta, longest));

  const round = {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
          {(extend ? t("order.extendTitle") : t("order.title")).toUpperCase()}
        </Text>
        <Text style={{ color: c.textMuted }}>
          {t("order.until", { time: formatTime(until.toISOString()) })}
        </Text>
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: c.muted,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: c.border,
          padding: 4,
        }}
      >
        <Pressable
          accessibilityLabel={t("order.less")}
          disabled={duration <= MIN_MIN}
          onPress={() => step(-STEP_MIN)}
          style={[round, { opacity: duration <= MIN_MIN ? 0.4 : 1 }]}
        >
          <Text style={{ color: c.text, fontSize: 26 }}>−</Text>
        </Pressable>
        <Text style={{ color: c.text, fontSize: 22, fontWeight: "800" }}>
          {formatDuration(duration)}
        </Text>
        <Pressable
          accessibilityLabel={t("order.more")}
          disabled={duration >= longest}
          onPress={() => step(STEP_MIN)}
          style={[round, { opacity: duration >= longest ? 0.4 : 1 }]}
        >
          <Text style={{ color: c.text, fontSize: 26 }}>+</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: "row", gap: 8 }}>
        {QUICK_HOURS.map((hours) => {
          const active = duration === hours * 60;
          return (
            <Pressable
              key={hours}
              accessibilityState={{ selected: active }}
              disabled={hours * 60 > longest}
              onPress={() => choose(hours * 60)}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 12,
                borderWidth: 1,
                alignItems: "center",
                justifyContent: "center",
                borderColor: active ? c.accent : c.border,
                backgroundColor: active ? c.accentSoft : "transparent",
                opacity: hours * 60 > longest ? 0.4 : 1,
              }}
            >
              <Text style={{ color: active ? c.text : c.textMuted, fontWeight: "600" }}>
                {t("units.hour", { n: hours })}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {maxStay !== null && !extend && (
        <Text style={{ color: c.textMuted, fontSize: 12 }}>
          {t("order.maxStay", { time: formatDuration(maxStay) })}
        </Text>
      )}

      {!me.data ? (
        <Button title={t("order.loginToPay")} onPress={() => router.push("/login")} />
      ) : (
        <>
          <Text style={{ color: c.textMuted }}>
            {online && quote.isPending && t("account.loading")}
            {quote.isError && t("errors.generic")}
            {fee === 0 && t("session.quoteFreeNow")}
          </Text>
          <Button
            title={
              make.isPending
                ? t("order.preparing")
                : t(extend ? "order.extendPay" : "order.pay", {
                    amount: fee === null ? "…" : formatUah(fee),
                  })
            }
            disabled={!online || fee === null || fee <= 0}
            loading={make.isPending}
            onPress={() => make.mutate()}
          />
          {!online && <ErrorText>{t("offline.needsNetwork")}</ErrorText>}
          {make.isError && <ErrorText>{t(errorKey(make.error))}</ErrorText>}
          {fee !== null && fee > 0 && (
            <Text style={{ color: c.textMuted, fontSize: 12 }}>{t("order.noRefund")}</Text>
          )}
        </>
      )}

      {order && (
        <PaymentSheet
          target={{ kind: "order", id: order.id }}
          amountUah={order.amountUah}
          label={t("order.paymentFor", {
            site: order.site.name,
            duration: formatDuration(order.durationMin),
          })}
          onClose={() => setOrder(null)}
          onPaid={() => {
            if (onPaid) onPaid();
            else router.replace("/(tabs)/session");
          }}
        />
      )}
    </View>
  );
}
