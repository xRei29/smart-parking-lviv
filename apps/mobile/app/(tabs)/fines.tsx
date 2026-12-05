import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  SUPPORT,
  currentLadderStep,
  formatDateTime,
  ladderStepLabel,
  ladderSteps,
  type Escalation,
  type Fine,
} from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { formatUah } from "../../src/format";
import { useOnline } from "../../src/network";
import { PaymentSheet } from "../../src/PaymentSheet";
import { useColors } from "../../src/theme";
import { Button } from "../../src/ui";

const dateOnly = (iso: string): string => formatDateTime(iso).slice(0, 10);

/** How the fine grows with repeated violations, and where the driver stands now (as on the site). */
function FineLadder({ escalation }: { escalation: Escalation }) {
  const { t } = useTranslation();
  const c = useColors();
  const steps = ladderSteps(escalation.steps);
  // the step the NEXT fine would fall on
  const current = currentLadderStep(escalation);
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 16, padding: 16, gap: 10 }}>
      <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
        {t("fines.ladderTitle").toUpperCase()}
      </Text>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: "800" }}>
        {t("fines.nextFine", { amount: formatUah(escalation.nextAmountUah) })}
      </Text>
      <Text style={{ color: c.textMuted }}>
        {escalation.priorCount === 0
          ? t("fines.noPrior")
          : t("fines.prior", { n: escalation.priorCount })}
        {escalation.resetsAt && ` · ${t("fines.resets", { date: dateOnly(escalation.resetsAt) })}`}
      </Text>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {steps.map((step, i) => {
          const label = ladderStepLabel(steps, i);
          return (
            <View
              key={step.first}
              accessibilityState={{ selected: i === current }}
              style={{
                flex: 1,
                alignItems: "center",
                paddingVertical: 8,
                paddingHorizontal: 2,
                borderRadius: 10,
                borderWidth: 1.5,
                borderColor: i === current ? c.accent : c.border,
                backgroundColor:
                  i === current ? c.accentSoft : i < current ? c.muted : "transparent",
              }}
            >
              <Text style={{ color: c.text, fontWeight: "800", fontSize: 16 }}>{step.amount}</Text>
              <Text style={{ color: c.textMuted, fontSize: 12, textAlign: "center" }}>
                {t(label.key, label.params)}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export default function FinesTab() {
  const { t } = useTranslation();
  const c = useColors();
  const online = useOnline();
  const router = useRouter();
  const [paying, setPaying] = useState<Fine | null>(null);
  const fines = useQuery({ queryKey: ["fines"], queryFn: accountApi.fetchMyFines });
  const escalation = fines.data?.escalation;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{t("fines.title")}</Text>

        {fines.isPending && <Text style={{ color: c.textMuted }}>{t("account.loading")}</Text>}
        {fines.isError && (
          <View style={{ gap: 8 }}>
            <Text style={{ color: c.dangerText }}>{t("account.loadError")}</Text>
            <Button
              title={t("account.retry")}
              variant="ghost"
              onPress={() => void fines.refetch()}
            />
          </View>
        )}
        {escalation && <FineLadder escalation={escalation} />}

        {fines.data?.fines.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("fines.empty")}</Text>
        )}
        {fines.data?.fines.map((fine) => (
          <View
            key={fine.id}
            style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 3 }}
          >
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
                  {t("fines.number", { id: fine.id }).toUpperCase()}
                </Text>
                <Text style={{ color: c.text, fontWeight: "700" }}>{fine.site.name}</Text>
              </View>
              <Text
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 12,
                  overflow: "hidden",
                  fontSize: 12,
                  fontWeight: "800",
                  color: fine.status === "ISSUED" ? c.dangerText : c.successText,
                  backgroundColor: fine.status === "ISSUED" ? c.dangerBg : c.successBg,
                }}
              >
                {fine.status === "ISSUED" ? t("fines.unpaid") : t("fines.paid")}
              </Text>
            </View>
            <Text style={{ color: c.textMuted }}>
              {fine.plate} · {t("fines.issued", { date: formatDateTime(fine.issuedAt) })}
            </Text>
            {fine.note && (
              <Text style={{ color: c.textMuted }}>{t("fines.note", { note: fine.note })}</Text>
            )}
            {fine.status === "ISSUED" && (
              <View
                style={{
                  borderTopWidth: 1,
                  borderColor: c.border,
                  marginTop: 8,
                  paddingTop: 10,
                  gap: 4,
                }}
              >
                <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
                  {formatUah(fine.amountDueUah)}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 13 }}>
                  {fine.discounted
                    ? t("fines.discount", { date: dateOnly(fine.discountUntil) })
                    : t("fines.noDiscount")}
                  {fine.discounted &&
                    ` · ${t("fines.fullAmount", { amount: formatUah(fine.amountUah) })}`}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 13 }}>
                  {t("fines.dueUntil", { date: dateOnly(fine.dueAt) })}
                </Text>
                <View style={{ marginTop: 6 }}>
                  <Button
                    title={t("payments.pay", { amount: formatUah(fine.amountDueUah) })}
                    disabled={!online}
                    onPress={() => setPaying(fine)}
                  />
                </View>
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push("/support")}
                  style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }}
                >
                  <Ionicons
                    name="call"
                    size={16}
                    color={c.accent}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text
                    style={{ color: c.accent, fontWeight: "700", textDecorationLine: "underline" }}
                  >
                    {t("fines.appeal", { phone: SUPPORT.phone })}
                  </Text>
                </Pressable>
              </View>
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
