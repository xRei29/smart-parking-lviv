import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { ColorMode, SiteFeature } from "@smart-parking/shared";
import { inspectorApi } from "../../src/api";
import { formatDuration } from "../../src/format";
import { LayersCard } from "../../src/LayersCard";
import { getColorModeChoice, savePrefs } from "../../src/prefs";
import { MapChip, SitesMap } from "../../src/SitesMap";
import { SiteCardHeader, SiteFacts } from "../../src/SiteCard";
import { useColors } from "../../src/theme";
import { useSiteProperties } from "../../src/useSite";
import { Button } from "../../src/ui";

/** The inspector map: a tap on a site shows the cars whose paid time has run out there. */
export default function InspectorMap() {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const [selected, setSelected] = useState<SiteFeature | null>(null);
  const p = useSiteProperties(selected);
  const [layersOpen, setLayersOpen] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>(getColorModeChoice);

  const expired = useQuery({
    queryKey: ["inspector", "expired", p?.id],
    queryFn: () => inspectorApi.fetchExpiredCars(p!.id),
    enabled: Boolean(p),
    refetchInterval: 30_000,
  });
  const cars = expired.data?.cars ?? [];

  const check = (plate?: string) =>
    router.navigate({
      pathname: "/(inspector)/check",
      params: { siteId: String(p!.id), siteName: p!.address ?? p!.name, plate: plate ?? "" },
    });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <SitesMap
        selected={selected}
        onSelect={(site) => {
          setSelected(site);
          setLayersOpen(false);
        }}
        colorMode={colorMode}
        topRight={
          <MapChip
            icon={
              <Ionicons name="layers-outline" size={22} color={layersOpen ? c.accentInk : c.text} />
            }
            label={t("map.layers")}
            active={layersOpen}
            onPress={() => setLayersOpen((value) => !value)}
          />
        }
        below={
          layersOpen && (
            <LayersCard
              value={colorMode}
              onChange={(mode) => {
                setColorMode(mode);
                void savePrefs({ colorMode: mode });
              }}
            />
          )
        }
      />

      {selected && p && (
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            maxHeight: "72%",
            backgroundColor: c.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderColor: c.border,
            borderWidth: 1,
          }}
        >
          <ScrollView contentContainerStyle={{ padding: 20, gap: 10 }}>
            <SiteCardHeader p={p} onClose={() => setSelected(null)} />
            <SiteFacts p={p} />
            <Button title={t("inspector.checkHere")} onPress={() => check()} />

            <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: "700", marginTop: 6 }}>
              {t("inspector.expiredTitle").toUpperCase()}
              {expired.data ? ` · ${cars.length}` : ""}
            </Text>
            {expired.isPending && (
              <Text style={{ color: c.textMuted }}>{t("account.loading")}</Text>
            )}
            {expired.isError && (
              <Text style={{ color: c.dangerText }}>{t("account.loadError")}</Text>
            )}
            {expired.data && cars.length === 0 && (
              <Text style={{ color: c.textMuted }}>{t("inspector.expiredNone")}</Text>
            )}
            {cars.map((car) => (
              <View
                key={car.sessionId}
                style={{
                  backgroundColor: c.muted,
                  borderRadius: 12,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: c.text, fontWeight: "800", fontSize: 16 }}>
                    {car.plate}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 13 }}>
                    {t("inspector.overdue", { time: formatDuration(car.overdueMin) })}
                    {car.fined ? ` · ${t("inspector.alreadyFined")}` : ""}
                  </Text>
                </View>
                <Pressable
                  accessibilityLabel={t("inspector.checkPlate", { plate: car.plate })}
                  onPress={() => check(car.plate)}
                  style={{
                    minHeight: 44,
                    justifyContent: "center",
                    paddingHorizontal: 14,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.border,
                  }}
                >
                  <Text style={{ color: c.accent, fontWeight: "700" }}>{t("inspector.check")}</Text>
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
