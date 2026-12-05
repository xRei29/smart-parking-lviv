import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View, ActivityIndicator } from "react-native";
import type { ParkingSession } from "@smart-parking/shared";
import { formatCountdown } from "./lib/order";
import { useColors } from "./theme";
import { useLeave, useNow } from "./useActiveSession";

/**
 * The running session over the map: how much paid time is left, where and which car, and the two
 * things a driver does on the street: "I have left" (frees the place) and "Extend".
 */
export function ActiveSessionBar({
  session,
  onExtend,
  onShowSite,
}: {
  session: ParkingSession;
  onExtend: () => void;
  onShowSite: () => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const now = useNow();
  const { leave, leaving, failed } = useLeave(session);
  const left = new Date(session.paidUntil).getTime() - now;
  const expired = left <= 0;

  return (
    <View
      style={{
        position: "absolute",
        left: 12,
        right: 12,
        bottom: 12,
        backgroundColor: expired ? c.dangerBg : c.surface,
        borderColor: expired ? c.dangerText : c.border,
        borderWidth: 1,
        borderRadius: 20,
        padding: 14,
        gap: 10,
        elevation: 6,
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={onShowSite}
        style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={{
              color: expired ? c.dangerText : c.textMuted,
              fontSize: 12,
              fontWeight: "700",
            }}
          >
            {(expired ? t("session.expiredEyebrow") : t("session.leftEyebrow")).toUpperCase()}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Ionicons
              name="car"
              size={16}
              color={expired ? c.dangerText : c.text}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                color: expired ? c.dangerText : c.text,
                fontSize: 15,
                fontWeight: "700",
              }}
            >
              {session.site.address ?? session.site.name}
            </Text>
          </View>
          <Text style={{ color: expired ? c.dangerText : c.textMuted, fontSize: 13 }}>
            {session.plate}
          </Text>
        </View>
        <Text
          style={{
            color: expired ? c.dangerText : c.text,
            fontSize: expired ? 18 : 24,
            fontWeight: "800",
            fontVariant: ["tabular-nums"],
          }}
        >
          {expired ? t("session.expiredTitle") : formatCountdown(left)}
        </Text>
      </Pressable>
      {failed && (
        <Text style={{ color: c.dangerText, fontSize: 13 }}>{t("session.stopError")}</Text>
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <BarButton
          label={leaving ? t("session.stopping") : t("reminders.actionLeft")}
          primary={expired}
          busy={leaving}
          onPress={leave}
        />
        <BarButton label={t("reminders.actionExtend")} primary={!expired} onPress={onExtend} />
      </View>
    </View>
  );
}

function BarButton(props: {
  label: string;
  primary: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.busy}
      onPress={props.onPress}
      style={{
        flex: 1,
        minHeight: 46,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: props.primary ? c.accent : c.border,
        backgroundColor: props.primary ? c.accent : c.surface,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 6,
        paddingHorizontal: 8,
      }}
    >
      {props.busy && <ActivityIndicator color={props.primary ? c.accentInk : c.text} />}
      <Text
        numberOfLines={1}
        style={{ color: props.primary ? c.accentInk : c.text, fontWeight: "700", fontSize: 14 }}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}
