import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  formatDateTime,
  formatTime,
  verdictBasics,
  type CheckResult,
  type IssuedFine,
} from "@smart-parking/shared";
import { inspectorApi } from "../../src/api";
import { ErrorBox } from "../../src/ErrorBox";
import { formatUah } from "../../src/format";
import { useOnline } from "../../src/network";
import { useColors } from "../../src/theme";
import { Button, ErrorText, Field } from "../../src/ui";

/** Check a car by its plate; when it is not paid, write a fine (after a confirmation). */
export default function CheckTab() {
  const { t } = useTranslation();
  const c = useColors();
  const queryClient = useQueryClient();
  const online = useOnline();
  const params = useLocalSearchParams<{ plate?: string; siteId?: string; siteName?: string }>();
  const [plate, setPlate] = useState("");
  const [site, setSite] = useState<{ id: number; name: string } | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [issued, setIssued] = useState<IssuedFine | null>(null);

  const check = useMutation({
    mutationFn: (input: { plate: string; siteId: number | null }) =>
      inspectorApi.checkPlate(input.plate, input.siteId),
  });
  const fine = useMutation({
    mutationFn: inspectorApi.issueFine,
    onSuccess: (done) => {
      setIssued(done);
      setConfirming(false);
      // the overdue list of the map and a new check show the fine at once
      void queryClient.invalidateQueries({ queryKey: ["inspector"] });
    },
  });

  // coming from the map: the chosen site and (from the list of overdue cars) the plate
  useEffect(() => {
    if (params.siteId) {
      setSite({ id: Number(params.siteId), name: params.siteName ?? "" });
    }
    if (params.plate) {
      setPlate(params.plate);
      check.mutate({ plate: params.plate, siteId: params.siteId ? Number(params.siteId) : null });
    }
    setIssued(null);
    setConfirming(false);
    fine.reset();
    // only a new tap on the map counts
  }, [params.siteId, params.plate, params.siteName]);

  const result: CheckResult | undefined = check.data;
  const verdict = result ? verdictBasics(result.verdict) : null;
  const tone = !result
    ? null
    : result.verdict === "PAID"
      ? { bg: c.successBg, fg: c.successText }
      : result.verdict === "NOT_PAID"
        ? { bg: c.dangerBg, fg: c.dangerText }
        : { bg: c.muted, fg: c.text };

  const run = () => {
    setIssued(null);
    setConfirming(false);
    fine.reset();
    check.mutate({ plate: plate.trim(), siteId: site?.id ?? null });
  };

  const line = (text: string) => <Text style={{ color: c.text }}>{text}</Text>;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "800" }}>
          {t("inspector.title")}
        </Text>
        <Text style={{ color: c.textMuted }}>
          {site ? t("inspector.siteChosen", { name: site.name }) : t("inspector.noSite")}
        </Text>
        <Field
          label={t("inspector.plate")}
          value={plate}
          onChangeText={setPlate}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder={t("inspector.platePlaceholder")}
          onSubmitEditing={run}
        />
        {!online && <ErrorText>{t("offline.needsNetwork")}</ErrorText>}
        {check.isError && <ErrorBox error={check.error} />}
        <Button
          title={check.isPending ? t("inspector.checking") : t("inspector.check")}
          loading={check.isPending}
          disabled={!online || plate.trim().length < 3}
          onPress={run}
        />

        {result && verdict && tone && (
          <View style={{ gap: 10 }}>
            <View
              style={{ backgroundColor: tone.bg, borderRadius: 16, padding: 18, gap: 4 }}
              accessibilityRole="summary"
            >
              <Text style={{ color: tone.fg, fontSize: 40, fontWeight: "800" }}>
                {verdict.icon} {t(verdict.textKey)}
              </Text>
              <Text style={{ color: tone.fg, fontSize: 18, fontWeight: "700" }}>
                {result.plate}
              </Text>
              <Text style={{ color: tone.fg, fontSize: 12 }}>
                {t("inspector.checkedAt", { time: formatTime(result.checkedAt) })}
              </Text>
            </View>

            <View style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 6 }}>
              {line(
                result.vehicleRegistered ? t("inspector.registered") : t("inspector.notRegistered"),
              )}
              <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700", marginTop: 4 }}>
                {t("inspector.sessions").toUpperCase()}
              </Text>
              {result.activeSessions.length === 0
                ? line(t("inspector.noSessions"))
                : result.activeSessions.map((session) => (
                    <Text key={`${session.siteId}:${session.startedAt}`} style={{ color: c.text }}>
                      {session.siteName} · {formatDateTime(session.startedAt)}
                    </Text>
                  ))}
              {line(t("inspector.unpaidFines", { n: result.unpaidFines }))}
              {line(t("inspector.priorFines", { n: result.priorFines }))}
            </View>

            {issued ? (
              <View style={{ backgroundColor: c.successBg, borderRadius: 14, padding: 14, gap: 4 }}>
                <Text style={{ color: c.successText, fontWeight: "800" }}>
                  {t("inspector.fineDone", {
                    id: issued.id,
                    amount: formatUah(issued.amountUah),
                    plate: issued.plate,
                  })}
                </Text>
                <Text style={{ color: c.successText }}>
                  {t("inspector.fineDue", { date: formatDateTime(issued.dueAt) })}
                </Text>
              </View>
            ) : result.verdict === "NOT_PAID" ? (
              <View style={{ gap: 10 }}>
                <Text style={{ color: c.text, fontWeight: "700" }}>
                  {t("inspector.nextFine", {
                    amount: formatUah(result.nextFineUah),
                    n: result.priorFines + 1,
                  })}
                </Text>
                {!result.site && !site ? (
                  <Text style={{ color: c.textMuted }}>{t("inspector.fineNeedsSite")}</Text>
                ) : !confirming ? (
                  <Button
                    title={t("inspector.fineIssue")}
                    disabled={!online}
                    onPress={() => setConfirming(true)}
                  />
                ) : (
                  <>
                    <Text style={{ color: c.text, fontSize: 18, fontWeight: "800" }}>
                      {t("inspector.fineTitle")}
                    </Text>
                    <Field
                      label={t("inspector.fineNote")}
                      value={note}
                      onChangeText={setNote}
                      maxLength={300}
                    />
                    {fine.isError && <ErrorBox error={fine.error} />}
                    <Button
                      title={t("inspector.fineConfirm", { amount: formatUah(result.nextFineUah) })}
                      loading={fine.isPending}
                      disabled={!online}
                      onPress={() =>
                        fine.mutate({
                          plate: result.plate,
                          siteId: (result.site ?? site)!.id,
                          ...(note.trim() ? { note: note.trim() } : {}),
                        })
                      }
                    />
                    <Button
                      title={t("inspector.fineCancel")}
                      variant="ghost"
                      onPress={() => setConfirming(false)}
                    />
                  </>
                )}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
