import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import {
  capacityNoteKey,
  occupancyLevelKey,
  scheduleText,
  siteTitle,
  zoneLabel,
  type SiteProperties,
} from "@smart-parking/shared";
import { useColors } from "./theme";

/** The head of a site card, as on the site: zone with its color, name, address, close button. */
export function SiteCardHeader({ p, onClose }: { p: SiteProperties; onClose: () => void }) {
  const { t } = useTranslation();
  const c = useColors();
  const { title, subtitle } = siteTitle(p);
  const paid = p.zone !== null;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {paid && p.color && (
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: p.color }} />
          )}
          <Text style={{ color: c.accent, fontSize: 12, fontWeight: "700" }}>
            {(paid ? zoneLabel(p.zone, p.zoneName, t) : t("site.free")).toUpperCase()}
          </Text>
        </View>
        <Text style={{ color: c.text, fontSize: 20, fontWeight: "800" }}>{title}</Text>
        {subtitle && <Text style={{ color: c.textMuted, fontSize: 14 }}>{subtitle}</Text>}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("site.close")}
        onPress={onClose}
        style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      >
        <Text style={{ color: c.textMuted, fontSize: 22 }}>✕</Text>
      </Pressable>
    </View>
  );
}

function Fact({ label, value, note }: { label: string; value: string | number; note?: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 90, gap: 2 }}>
      <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
        {label.toUpperCase()}
      </Text>
      <Text style={{ color: c.text, fontSize: 14, fontWeight: "700" }}>{value}</Text>
      {note && <Text style={{ color: c.textMuted, fontSize: 12 }}>{note}</Text>}
    </View>
  );
}

/**
 * The body of a site card, as SiteDetails on the site: the price and whether it is paid now, the
 * occupancy in numbers and in words, the cars in the app and the facts (places, schedule).
 */
export function SiteFacts({ p }: { p: SiteProperties }) {
  const { t } = useTranslation();
  const c = useColors();
  const percent =
    p.occupancy === null ? null : Math.round(Math.min(1, Math.max(0, p.occupancy)) * 100);
  const level = occupancyLevelKey(p.occupancy);
  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 8,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: c.border,
          paddingVertical: 8,
        }}
      >
        <Text style={{ color: c.text, fontSize: 22, fontWeight: "800" }}>
          {p.rateUahPerHour === null
            ? t("site.free")
            : t("legend.perHour", { rate: p.rateUahPerHour })}
        </Text>
        {p.rateUahPerHour !== null && (
          <Text style={{ color: c.textMuted, fontSize: 13 }}>
            {p.paidNow ? t("site.paidNow") : t("site.notPaidNow")}
          </Text>
        )}
      </View>

      {percent !== null && (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700" }}>
              {t("site.occupancy").toUpperCase()}
            </Text>
            <Text style={{ color: c.text, fontSize: 13, fontWeight: "700" }}>
              {percent}%
              {level && <Text style={{ color: c.textMuted, fontWeight: "400" }}> {t(level)}</Text>}
            </Text>
          </View>
          <View
            accessibilityLabel={`${percent}%`}
            style={{ height: 6, borderRadius: 3, backgroundColor: c.border }}
          >
            <View
              style={{
                height: 6,
                borderRadius: 3,
                width: `${percent}%`,
                backgroundColor: c.accent,
              }}
            />
          </View>
        </View>
      )}
      {p.liveSessions > 0 && (
        <Text style={{ color: c.textMuted, fontSize: 12 }}>
          {t("site.liveSessions", { n: p.liveSessions })}
        </Text>
      )}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <Fact label={t("site.capacity")} value={p.capacity} note={t(capacityNoteKey(p.quality))} />
        <Fact label={t("site.disabled")} value={p.capacityDisabled} />
        {p.evPlaces > 0 && <Fact label={t("site.ev")} value={p.evPlaces} />}
      </View>
      {p.scheduleText && (
        <Text style={{ color: c.textMuted, fontSize: 13 }}>
          {t("site.schedule")}: {scheduleText(p.scheduleText, t)} · {t("site.scheduleFree")}
        </Text>
      )}
    </View>
  );
}
