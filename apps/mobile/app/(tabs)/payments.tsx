import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDateTime } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { formatUah } from "../../src/format";
import { useColors } from "../../src/theme";

export default function PaymentsTab() {
  const { t } = useTranslation();
  const c = useColors();
  const queryClient = useQueryClient();
  const payments = useQuery({ queryKey: ["payments"], queryFn: accountApi.fetchPayments });
  const cards = useQuery({ queryKey: ["cards"], queryFn: accountApi.fetchCards });
  const refreshCards = () => queryClient.invalidateQueries({ queryKey: ["cards"] });
  const remove = useMutation({ mutationFn: accountApi.deleteCard, onSuccess: refreshCards });
  const makeDefault = useMutation({
    mutationFn: accountApi.makeCardDefault,
    onSuccess: refreshCards,
  });

  const link = (title: string, onPress: () => void) => (
    <Pressable onPress={onPress} style={{ minHeight: 44, justifyContent: "center" }}>
      <Text style={{ color: c.accent, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
  const statusText = {
    SUCCEEDED: "payments.succeeded",
    FAILED: "payments.failed",
    PENDING: "payments.pending",
  } as const;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>{t("cards.title")}</Text>
        {cards.data?.cards.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("cards.none")}</Text>
        )}
        {cards.data?.cards.map((card) => (
          <View key={card.id} style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14 }}>
            <Text style={{ color: c.text, fontWeight: "700" }}>
              {card.brand === "visa" ? "Visa" : card.brand === "mastercard" ? "Mastercard" : ""}{" "}
              •••• {card.last4}
              {card.isDefault ? `  (${t("cards.default")})` : ""}
            </Text>
            <View style={{ flexDirection: "row", gap: 20 }}>
              {!card.isDefault && link(t("cards.makeDefault"), () => makeDefault.mutate(card.id))}
              {link(t("cards.removeShort"), () => remove.mutate(card.id))}
            </View>
          </View>
        ))}

        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800", marginTop: 12 }}>
          {t("payments.title")}
        </Text>
        {payments.data?.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("payments.empty")}</Text>
        )}
        {payments.data?.map((payment) => (
          <View
            key={payment.id}
            style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 2 }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: c.text, fontWeight: "700" }}>
                {payment.targetType === "fine"
                  ? t("payments.forFine", { id: payment.targetId })
                  : t("payments.forSession", { id: payment.targetId })}
              </Text>
              <Text style={{ color: c.text, fontWeight: "700" }}>
                {formatUah(payment.amountUah)}
              </Text>
            </View>
            <Text style={{ color: c.textMuted }}>
              {formatDateTime(payment.createdAt)} · {t(statusText[payment.status])}
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              {payment.receiptNo}
              {payment.cardLast4 ? ` · •••• ${payment.cardLast4}` : ""}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
