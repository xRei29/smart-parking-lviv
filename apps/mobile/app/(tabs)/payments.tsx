import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDateTime, paymentsCsv } from "@smart-parking/shared";
import { accountApi } from "../../src/api";
import { formatUah } from "../../src/format";
import { cardText, paymentTarget, receiptMessage } from "../../src/receiptText";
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
              {cardText({ cardBrand: card.brand, cardLast4: card.last4 })}
              {card.isDefault ? `  (${t("cards.default")})` : ""}
            </Text>
            <View style={{ flexDirection: "row", gap: 20 }}>
              {!card.isDefault && link(t("cards.makeDefault"), () => makeDefault.mutate(card.id))}
              {link(t("cards.removeShort"), () => remove.mutate(card.id))}
            </View>
          </View>
        ))}

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 12,
          }}
        >
          <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
            {t("payments.history")}
          </Text>
          {payments.data &&
            payments.data.length > 0 &&
            link(t("payments.exportCsv"), () => {
              // no files on the phone: the table goes to "Share" as text (mail, messenger, notes)
              void Share.share({
                title: "payments.csv",
                message: paymentsCsv(payments.data),
              });
            })}
        </View>
        {payments.isPending && <Text style={{ color: c.textMuted }}>{t("account.loading")}</Text>}
        {payments.isError && <Text style={{ color: c.dangerText }}>{t("account.loadError")}</Text>}
        {payments.data?.length === 0 && (
          <Text style={{ color: c.textMuted }}>{t("payments.empty")}</Text>
        )}
        {payments.data?.map((payment) => {
          const failed = payment.status === "FAILED";
          const what = paymentTarget(payment, t);
          const card = cardText(payment);
          return (
            <View
              key={payment.id}
              style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 2 }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ color: c.text, fontWeight: "700", flex: 1 }}>{what}</Text>
                <Text
                  style={{
                    color: failed ? c.textMuted : c.text,
                    fontWeight: "700",
                    textDecorationLine: failed ? "line-through" : "none",
                  }}
                >
                  {formatUah(payment.amountUah)}
                </Text>
              </View>
              <Text style={{ color: failed ? c.dangerText : c.textMuted }}>
                {formatDateTime(payment.createdAt)} · {t(statusText[payment.status])}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>
                {payment.receiptNo}
                {card ? ` · ${card}` : ""}
              </Text>
              {payment.status === "SUCCEEDED" &&
                link(t("pay.shareReceipt"), () => {
                  void Share.share({ message: receiptMessage(payment, what, t) });
                })}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
