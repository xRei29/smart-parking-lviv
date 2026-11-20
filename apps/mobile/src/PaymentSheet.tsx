import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  PayAttempts,
  THREE_DS_CODE,
  TEST_CARDS,
  detectBrand,
  errorKey,
  formatCardNumber,
  formatDateTime,
  formatExpiry,
  tokenize,
  validateCard,
  type CardErrors,
  type CardToken,
  type PayCard,
  type PayTarget,
  type Payment,
} from "@smart-parking/shared";
import { accountApi } from "./api";
import { formatUah } from "./format";
import { useColors } from "./theme";
import { Button, ErrorText, Field } from "./ui";

/** Lives as long as the app: a retry after a network failure must reuse the same key. */
const attempts = new PayAttempts();

type Step =
  | { name: "form" }
  | { name: "processing" }
  | { name: "threeDs"; card: CardToken }
  | { name: "success"; payment: Payment }
  | { name: "failed"; reason: string };

interface Props {
  target: PayTarget;
  amountUah: number;
  /** What is being paid for, in words. */
  label: string;
  onClose: () => void;
  /** Called after the window of a successful payment is closed. */
  onPaid?: () => void;
}

/** The payment window: saved card or card form -> (bank code) -> a clear result. */
export function PaymentSheet({ target, amountUah, label, onClose, onPaid }: Props) {
  const { t } = useTranslation();
  const c = useColors();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>({ name: "form" });
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [errors, setErrors] = useState<CardErrors>({});
  const [remember, setRemember] = useState(false);
  const [choice, setChoice] = useState<number | "new">("new");
  const [code, setCode] = useState("");
  const [codeWrong, setCodeWrong] = useState(false);
  const paid = useRef(false);
  const cards = useQuery({ queryKey: ["cards"], queryFn: accountApi.fetchCards });
  const saved = cards.data?.cards ?? [];
  const slot = `${target.kind}:${target.id}`;
  const busy = step.name === "processing";

  // the default saved card is chosen at once; a new card is typed in on request
  const firstChoice = useRef(true);
  useEffect(() => {
    if (firstChoice.current && cards.data && cards.data.cards.length > 0) {
      firstChoice.current = false;
      setChoice((cards.data.cards.find((card) => card.isDefault) ?? cards.data.cards[0]!).id);
    }
  }, [cards.data]);

  const refresh = () => {
    for (const key of ["sessions", "payments", "fines"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const close = () => {
    if (busy) return;
    if (paid.current) refresh();
    onClose();
    if (paid.current) onPaid?.();
  };

  const charge = async (card: CardToken | { savedCardId: number }) => {
    setStep({ name: "processing" });
    const key = "savedCardId" in card ? `saved:${card.savedCardId}` : card.token;
    const payCard: PayCard =
      "savedCardId" in card ? card : { token: card.token, brand: card.brand, last4: card.last4 };
    try {
      const payment = await accountApi.payTarget(target, attempts.keyFor(slot, key), payCard);
      attempts.settle(slot, key);
      if (payment.status === "SUCCEEDED") {
        paid.current = true;
        if (remember && !("savedCardId" in card)) {
          // the card is remembered only after it has really worked
          await accountApi.saveCard(card).catch(() => undefined);
          void queryClient.invalidateQueries({ queryKey: ["cards"] });
        }
        setStep({ name: "success", payment });
      } else {
        setStep({ name: "failed", reason: payment.failureReason ?? "gateway_error" });
      }
    } catch (error) {
      // An unknown answer (no connection): the same key is used when the person tries again.
      setStep({ name: "failed", reason: errorKey(error) });
    }
  };

  const submit = async () => {
    if (choice !== "new") {
      await charge({ savedCardId: choice });
      return;
    }
    const found = validateCard({ number, expiry, cvv });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setStep({ name: "processing" });
    const card = await tokenize({ number, expiry, cvv });
    if (card.requiresThreeDs) setStep({ name: "threeDs", card });
    else await charge(card);
  };

  const confirmThreeDs = async (card: CardToken) => {
    if (code !== THREE_DS_CODE) {
      setCodeWrong(true);
      return;
    }
    setCodeWrong(false);
    await charge(card);
  };

  const brand = detectBrand(number);
  const eyebrow = { color: c.textMuted, fontSize: 12, fontWeight: "700" as const };
  const reasonText = (reason: string) =>
    reason.startsWith("errors.")
      ? t(reason)
      : t(`pay.reason.${reason}`, { defaultValue: t("pay.reason.other") });

  return (
    <Modal animationType="slide" onRequestClose={close} visible>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <ScrollView
          contentContainerStyle={{ padding: 24, gap: 14 }}
          keyboardShouldPersistTaps="handled"
        >
          {(step.name === "form" || step.name === "processing") && (
            <>
              <Text style={eyebrow}>{t("pay.title").toUpperCase()}</Text>
              <Text style={{ color: c.text, fontSize: 44, fontWeight: "800" }}>
                {formatUah(amountUah)}
              </Text>
              <Text style={{ color: c.textMuted }}>{label}</Text>

              {saved.map((card) => (
                <Pressable
                  key={card.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: choice === card.id }}
                  onPress={() => setChoice(card.id)}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    borderWidth: 1.5,
                    borderColor: choice === card.id ? c.accent : c.border,
                    backgroundColor: c.muted,
                  }}
                >
                  <Text style={{ color: c.text, fontWeight: "600" }}>
                    {card.brand === "visa"
                      ? "Visa"
                      : card.brand === "mastercard"
                        ? "Mastercard"
                        : ""}{" "}
                    •••• {card.last4}
                    {card.isDefault ? `  (${t("cards.default")})` : ""}
                  </Text>
                </Pressable>
              ))}
              {saved.length > 0 && (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected: choice === "new" }}
                  onPress={() => setChoice("new")}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    borderWidth: 1.5,
                    borderColor: choice === "new" ? c.accent : c.border,
                    backgroundColor: c.muted,
                  }}
                >
                  <Text style={{ color: c.text, fontWeight: "600" }}>{t("cards.another")}</Text>
                </Pressable>
              )}

              {choice === "new" && (
                <>
                  <Field
                    label={`${t("card.number")}${brand === "visa" ? "  VISA" : brand === "mastercard" ? "  MASTERCARD" : ""}`}
                    value={number}
                    onChangeText={(text) => setNumber(formatCardNumber(text))}
                    keyboardType="number-pad"
                    autoComplete="cc-number"
                    placeholder="4242 4242 4242 4242"
                  />
                  {errors.number && <ErrorText>{t(errors.number)}</ErrorText>}
                  <View style={{ flexDirection: "row", gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Field
                        label={t("card.expiry")}
                        value={expiry}
                        onChangeText={(text) => setExpiry(formatExpiry(text))}
                        keyboardType="number-pad"
                        placeholder="MM/YY"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field
                        label="CVV"
                        value={cvv}
                        onChangeText={(text) => setCvv(text.replace(/\D/g, "").slice(0, 4))}
                        keyboardType="number-pad"
                        secureTextEntry
                        placeholder="123"
                      />
                    </View>
                  </View>
                  {errors.expiry && <ErrorText>{t(errors.expiry)}</ErrorText>}
                  {errors.cvv && <ErrorText>{t(errors.cvv)}</ErrorText>}
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: remember }}
                    onPress={() => setRemember(!remember)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
                  >
                    <View
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 6,
                        borderWidth: 1.5,
                        borderColor: c.accent,
                        backgroundColor: remember ? c.accent : "transparent",
                      }}
                    />
                    <Text style={{ color: c.text }}>{t("cards.remember")}</Text>
                  </Pressable>
                </>
              )}

              <Button
                title={t("payments.pay", { amount: formatUah(amountUah) })}
                loading={busy}
                onPress={() => void submit()}
              />
              <Button title={t("pay.cancel")} variant="ghost" disabled={busy} onPress={close} />

              {choice === "new" && (
                <View style={{ gap: 4, marginTop: 8 }}>
                  <Text style={eyebrow}>{t("pay.testCards").toUpperCase()}</Text>
                  {TEST_CARDS.map((card) => (
                    <Text key={card.number} style={{ color: c.textMuted, fontSize: 13 }}>
                      {card.number} — {t(`pay.test.${card.key}`)}
                    </Text>
                  ))}
                </View>
              )}
            </>
          )}

          {step.name === "threeDs" && (
            <>
              <Text style={eyebrow}>{t("pay.threeDsEyebrow").toUpperCase()}</Text>
              <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
                {t("pay.threeDsTitle")}
              </Text>
              <Text style={{ color: c.textMuted }}>
                {t("pay.threeDsText", { last4: step.card.last4 })}
              </Text>
              <Field
                label={t("pay.threeDsCode")}
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
              />
              <Text style={{ color: c.textMuted, fontSize: 13 }}>
                {t("pay.threeDsHint", { code: THREE_DS_CODE })}
              </Text>
              {codeWrong && <ErrorText>{t("pay.threeDsWrong")}</ErrorText>}
              <Button
                title={t("pay.threeDsConfirm")}
                onPress={() => void confirmThreeDs(step.card)}
              />
            </>
          )}

          {step.name === "success" && (
            <>
              <Text style={{ color: c.accent, fontSize: 56, fontWeight: "800" }}>✓</Text>
              <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
                {t("pay.successTitle")}
              </Text>
              <Text style={{ color: c.text, fontSize: 36, fontWeight: "800" }}>
                {formatUah(step.payment.amountUah)}
              </Text>
              <Text style={{ color: c.textMuted }}>{label}</Text>
              <Text style={{ color: c.textMuted }}>
                {t("pay.receipt.number")}: {step.payment.receiptNo}
              </Text>
              <Text style={{ color: c.textMuted }}>
                {t("pay.receipt.date")}: {formatDateTime(step.payment.createdAt)}
              </Text>
              {step.payment.cardLast4 && (
                <Text style={{ color: c.textMuted }}>
                  {t("pay.receipt.card")}: •••• {step.payment.cardLast4}
                </Text>
              )}
              <Button
                title={t("pay.shareReceipt")}
                variant="ghost"
                onPress={() =>
                  void Share.share({
                    message: [
                      t("pay.receipt.title"),
                      `${t("pay.receipt.number")}: ${step.payment.receiptNo}`,
                      `${t("pay.receipt.for")}: ${label}`,
                      `${t("pay.receipt.date")}: ${formatDateTime(step.payment.createdAt)}`,
                      `${t("pay.receipt.total")}: ${formatUah(step.payment.amountUah)}`,
                    ].join("\n"),
                  })
                }
              />
              <Button title={t("pay.done")} onPress={close} />
            </>
          )}

          {step.name === "failed" && (
            <>
              <Text style={{ color: c.dangerText, fontSize: 26, fontWeight: "800" }}>
                {t("pay.failedTitle")}
              </Text>
              <ErrorText>{reasonText(step.reason)}</ErrorText>
              <Button title={t("pay.retry")} onPress={() => setStep({ name: "form" })} />
              <Button title={t("pay.close")} variant="ghost" onPress={close} />
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
