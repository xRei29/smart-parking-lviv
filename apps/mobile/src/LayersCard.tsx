import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { mapColors, OCCUPANCY_STOPS, type ColorMode } from "@smart-parking/shared";
import { publicApi } from "./api";
import { useColors } from "./theme";

/** "Layers": how the sites are colored (by zone or by occupancy) and the legend, as on the site. */
export function LayersCard({
  value,
  onChange,
}: {
  value: ColorMode;
  onChange: (mode: ColorMode) => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const colors = mapColors(c.dark ? "dark" : "light");
  const zones = useQuery({
    queryKey: ["zones"],
    queryFn: () => publicApi.fetchZones(),
    staleTime: 5 * 60_000,
  });

  const option = (mode: ColorMode) => {
    const on = value === mode;
    return (
      <Pressable
        key={mode}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        onPress={() => onChange(mode)}
        style={{
          flex: 1,
          minHeight: 44,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: on ? c.accent : "transparent",
        }}
      >
        <Text style={{ color: on ? c.accentInk : c.text, fontWeight: "700" }}>
          {t(`colorMode.${mode}`)}
        </Text>
      </Pressable>
    );
  };

  // a dashed border of one side is not drawn on Android, so the dashes are small blocks
  const bar = (color: string, dashed = false) =>
    dashed ? (
      <View style={{ width: 32, flexDirection: "row", justifyContent: "space-between" }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ width: 6, height: 3, backgroundColor: color }} />
        ))}
      </View>
    ) : (
      <View style={{ width: 32, height: 6, borderRadius: 3, backgroundColor: color }} />
    );

  return (
    <View
      style={{
        alignSelf: "flex-end",
        width: 300,
        maxWidth: "100%",
        backgroundColor: c.surface,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 18,
        padding: 14,
        gap: 10,
      }}
    >
      <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
        {t("colorMode.title").toUpperCase()}
      </Text>
      <View
        accessibilityRole="radiogroup"
        style={{
          flexDirection: "row",
          gap: 4,
          backgroundColor: c.muted,
          borderRadius: 14,
          padding: 3,
        }}
      >
        {option("zone")}
        {option("occupancy")}
      </View>

      <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
        {(value === "occupancy" ? t("legend.occupancyTitle") : t("legend.title")).toUpperCase()}
      </Text>
      {value === "occupancy" ? (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden" }}>
            {OCCUPANCY_STOPS.map(([at, color]) => (
              <View key={at} style={{ flex: 1, backgroundColor: color }} />
            ))}
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              0% — {t("legend.occupancyLow")}
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              100% — {t("legend.occupancyHigh")}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {bar(colors.noData)}
            <Text style={{ color: c.text, fontSize: 13 }}>{t("legend.occupancyNone")}</Text>
          </View>
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          {zones.data?.map((zone) => (
            <View key={zone.code} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              {bar(zone.color)}
              <Text style={{ color: c.text, fontSize: 13, flex: 1 }}>
                {zone.name} — {t("legend.perHour", { rate: zone.rateUahPerHour })}
              </Text>
            </View>
          ))}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {bar(colors.free, true)}
            <Text style={{ color: c.text, fontSize: 13, flex: 1 }}>
              {t("legend.free")} ({t("legend.freeHint")})
            </Text>
          </View>
          {zones.isError && (
            <Text style={{ color: c.textMuted, fontSize: 12 }}>{t("panel.error")}</Text>
          )}
        </View>
      )}
      <Text style={{ color: c.textMuted, fontSize: 12 }}>{t("legend.cluster")}</Text>
    </View>
  );
}
