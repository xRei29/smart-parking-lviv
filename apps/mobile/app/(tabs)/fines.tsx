import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDateTime, type Fine } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { formatUah } from "../../src/format";
import { useOnline } from "../../src/network";
import { PaymentSheet } from "../../src/PaymentSheet";
import { useColors } from "../../src/theme";
import { Button } from "../../src/ui";

export default function FinesTab() {
  const { t } = useTranslation();
  const c = useColors();
  const online = useOnline();
  const [paying, setPaying] = useState<Fine | null>(null);
  const fines = useQuery({ queryKey: ["fines"], queryFn: accountApi.fetchMyFines });
  const escalation = fines.data?.escalation;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{t("fines.title")}</Text>

        {escalation && (
          <View style={{ backgroundColor: c.surface, borderRadius: 16, padding: 16, gap: 10 }}>
            <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
              {t("fines.ladderTitle").toUpperCase()}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {escalation.steps.map((amount, index) => {
                const current =
                  Math.min(escalation.priorCount, escalation.steps.length - 1) === index;
                return (
                  <View
                    key={amount}
                    style={{
                      flex: 1,
                      alignItems: "center",
                      paddingVertical: 10,
                      borderRadius: 10,
                      borderWidth: 1.5,
                      borderColor: current ? c.accent : c.border,
                      backgroundColor: current ? c.accentSoft : "transparent",
                    }}
                  >
                    <Text style={{ color: c.text, fontWeight: "700" }}>{amount}</Text>
                  </View>
                );
              })}
            </View>
            <Text style={{ color: c.textMuted }}>
              {escalation.priorCount === 0
                ? t("fines.noPrior")
                : t("fines.prior", { n: escalation.priorCount })}
              {" · "}
              {t("fines.nextFine", { amount: formatUah(escalation.nextAmountUah) })}
            </Text>
          </View>
        )}

        {fines.data?.fines.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("fines.empty")}</Text>
        )}
        {fines.data?.fines.map((fine) => (
          <View
            key={fine.id}
            style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 3 }}
          >
            <Text style={{ color: c.text, fontWeight: "700" }}>
              {t("fines.number", { id: fine.id })} · {fine.plate}
            </Text>
            <Text style={{ color: c.textMuted }}>{fine.site.name}</Text>
            <Text style={{ color: c.textMuted }}>
              {t("fines.issued", { date: formatDateTime(fine.issuedAt) })}
            </Text>
            {fine.note && (
              <Text style={{ color: c.textMuted }}>{t("fines.note", { note: fine.note })}</Text>
            )}
            {fine.status === "PAID" ? (
              <Text style={{ color: c.accent, fontWeight: "700" }}>{t("fines.paid")}</Text>
            ) : (
              <>
                <Text style={{ color: c.text, fontSize: 18, fontWeight: "800" }}>
                  {t("fines.toPay", { amount: formatUah(fine.amountDueUah) })}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  {fine.discounted
                    ? t("fines.discount", { date: formatDateTime(fine.discountUntil) })
                    : t("fines.noDiscount")}
                </Text>
                <Button
                  title={t("payments.pay", { amount: formatUah(fine.amountDueUah) })}
                  disabled={!online}
                  onPress={() => setPaying(fine)}
                />
              </>
            )}
          </View>
        ))}
      </ScrollView>
      {paying && (
        <PaymentSheet
          target={{ kind: "fine", id: paying.id }}
          amountUah={paying.amountDueUah}
          label={t("payments.forFine", { id: paying.id })}
          onClose={() => setPaying(null)}
        />
      )}
    </SafeAreaView>
  );
}
