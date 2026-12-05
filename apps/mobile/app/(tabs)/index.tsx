import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import type { ColorMode, ParkingSession, SiteFeature } from "@smart-parking/shared";
import { ActiveSessionBar } from "../../src/ActiveSessionBar";
import { useMe } from "../../src/auth";
import { BellButton } from "../../src/BellButton";
import { LayersCard } from "../../src/LayersCard";
import { OrderPanel } from "../../src/OrderPanel";
import { PlannerSheet } from "../../src/PlannerSheet";
import { getColorModeChoice, savePrefs } from "../../src/prefs";
import { SiteCardHeader, SiteFacts } from "../../src/SiteCard";
import { MapChip, SHEET_SHARE, SitesMap, type FlyRequest } from "../../src/SitesMap";
import { useColors } from "../../src/theme";
import { Button } from "../../src/ui";
import { useActiveSessions, useLeave, useParkedSite } from "../../src/useActiveSession";
import { useMyLocation, type MyLocation } from "../../src/useMyLocation";
import { usePlanner } from "../../src/usePlanner";
import { useSiteProperties } from "../../src/useSite";

/**
 * The driver map, as on the site: a tap on a site opens its panel with the choice of time and the
 * payment; "Route" opens the planner (several stops -> the best parking); "Layers" colors the
 * sites by zone or by occupancy. A running session is a bar at the bottom ("I have left",
 * "Extend") and a car on the map.
 */
export default function MapTab() {
  const { t } = useTranslation();
  const c = useColors();
  const [selected, setSelected] = useState<SiteFeature | null>(null);
  const [routeOpen, setRouteOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>(getColorModeChoice);
  const planner = usePlanner();
  const p = useSiteProperties(selected);
  const routeScroll = useRef<ScrollViewInstance>(null);
  const router = useRouter();
  const me = useMe();
  const active = useActiveSessions();
  const session = active.data?.[0] ?? null;
  const parked = useParkedSite(session);
  const location = useMyLocation();
  const [fly, setFly] = useState<FlyRequest | null>(null);

  // "My location": the blue dot and the map at street zoom around it.
  const showMyLocation = async () => {
    const point = await location.locate();
    if (point) setFly((last) => ({ center: point, zoom: 16, seq: (last?.seq ?? 0) + 1 }));
  };
  // "Add my location" in the route: the same position as a stop.
  const addMyLocation = async () => {
    const point = await location.locate();
    if (point) planner.addPoint(point[1], point[0], t("map.myLocation"));
  };

  const changeColorMode = (mode: ColorMode) => {
    setColorMode(mode);
    void savePrefs({ colorMode: mode });
  };

  const openRoute = () => {
    setLayersOpen(false);
    setSelected(null);
    setRouteOpen(true);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <SitesMap
        selected={selected}
        onSelect={(site) => {
          setSelected(site);
          setLayersOpen(false);
          if (site) setRouteOpen(false);
        }}
        colorMode={colorMode}
        stops={planner.stops}
        plan={planner.plan}
        picking={planner.picking}
        onPickPoint={planner.pickPoint}
        onPlace={(place) => {
          planner.choosePlace(place);
          openRoute();
        }}
        fit={planner.fit}
        parkedAt={parked.point}
        myLocation={location.point}
        fly={fly}
        topRight={
          <>
            <MapChip
              icon={
                <Ionicons
                  name="navigate-outline"
                  size={22}
                  color={routeOpen ? c.accentInk : c.text}
                />
              }
              label={t("map.route")}
              active={routeOpen}
              count={planner.stops.length}
              onPress={() => (routeOpen ? setRouteOpen(false) : openRoute())}
            />
            <MapChip
              icon={
                <Ionicons
                  name="layers-outline"
                  size={22}
                  color={layersOpen ? c.accentInk : c.text}
                />
              }
              label={t("map.layers")}
              active={layersOpen}
              onPress={() => setLayersOpen((value) => !value)}
            />
            {me.data?.role === "driver" && <BellButton />}
          </>
        }
        below={
          <>
            <View style={{ alignSelf: "flex-end" }}>
              <MapChip
                icon={
                  <Ionicons
                    name={location.status === "locating" ? "hourglass-outline" : "locate"}
                    size={22}
                    color={c.text}
                  />
                }
                label={t("map.myLocation")}
                onPress={() => void showMyLocation()}
              />
            </View>
            <LocationNote location={location} />
            {layersOpen && <LayersCard value={colorMode} onChange={changeColorMode} />}
          </>
        }
      />

      {planner.picking && (
        <View
          style={{
            position: "absolute",
            left: 16,
            right: 16,
            bottom: 20,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            backgroundColor: c.surface,
            borderColor: c.accent,
            borderWidth: 2,
            borderRadius: 26,
            paddingLeft: 18,
          }}
        >
          <Text style={{ color: c.text, fontWeight: "700", flex: 1 }}>{t("map.pickHint")}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("map.cancelPick")}
            onPress={planner.stopPicking}
            style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: c.textMuted, fontSize: 20 }}>✕</Text>
          </Pressable>
        </View>
      )}

      {routeOpen && !planner.picking && (
        <BottomSheet
          title={t("map.route")}
          closeLabel={t("map.closePanel")}
          onClose={() => setRouteOpen(false)}
          maxHeight={`${SHEET_SHARE * 100}%`}
          scrollRef={routeScroll}
        >
          <PlannerSheet
            planner={planner}
            onAddMyLocation={() => void addMyLocation()}
            locating={location.status === "locating"}
            onResults={(y) => routeScroll.current?.scrollTo({ y, animated: true })}
          />
        </BottomSheet>
      )}

      {!routeOpen && selected && p && (
        <BottomSheet onClose={() => setSelected(null)} closeLabel={t("site.close")} bare>
          <SiteCardHeader p={p} onClose={() => setSelected(null)} />
          <SiteFacts p={p} />
          {session?.site.id === p.id ? (
            <ParkedHere session={session} />
          ) : (
            // a parking session makes sense only where there is a tariff
            p.zone !== null && <OrderPanel key={p.id} siteId={p.id} />
          )}
        </BottomSheet>
      )}

      {session && !routeOpen && !selected && !planner.picking && (
        <ActiveSessionBar
          session={session}
          onExtend={() => router.navigate("/(tabs)/session")}
          onShowSite={() => parked.site && setSelected(parked.site)}
        />
      )}
    </View>
  );
}

/** What went wrong with "My location": no permission (with a way to the settings) or no fix. */
function LocationNote({ location }: { location: MyLocation }) {
  const { t } = useTranslation();
  const c = useColors();
  if (location.status !== "denied" && location.status !== "error") return null;
  const denied = location.status === "denied";
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: c.surface,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 14,
        padding: 12,
        gap: 8,
      }}
    >
      <Text style={{ color: c.text, fontSize: 14 }}>
        {denied ? t("map.locationDenied") : t("map.locationError")}
      </Text>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 16 }}>
        {denied && (
          <Pressable
            accessibilityRole="button"
            onPress={() => void Linking.openSettings()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: c.accent, fontWeight: "700" }}>{t("map.locationSettings")}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={location.dismiss}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ color: c.textMuted, fontWeight: "700" }}>{t("site.close")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** In the card of the site where the car already stands: no new order, but "I have left". */
function ParkedHere({ session }: { session: ParkingSession }) {
  const { t } = useTranslation();
  const c = useColors();
  const router = useRouter();
  const { leave, leaving, failed } = useLeave(session);
  return (
    <View style={{ backgroundColor: c.accentSoft, borderRadius: 16, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons
          name="car"
          size={20}
          color={c.text}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <Text style={{ flex: 1, color: c.text, fontWeight: "800", fontSize: 16 }}>
          {t("session.parkedHere")} · {session.plate}
        </Text>
      </View>
      {failed && <Text style={{ color: c.dangerText }}>{t("session.stopError")}</Text>}
      <Button
        title={leaving ? t("session.stopping") : t("session.stop")}
        loading={leaving}
        onPress={leave}
      />
      <Button
        title={t("reminders.actionExtend")}
        variant="ghost"
        onPress={() => router.navigate("/(tabs)/session")}
      />
    </View>
  );
}

/** A panel at the bottom of the map with a close button; its content scrolls. */
function BottomSheet(props: {
  /** No header row: the content has its own close button (the site card). */
  bare?: boolean;
  title?: string;
  closeLabel: string;
  maxHeight?: `${number}%`;
  scrollRef?: React.Ref<ScrollViewInstance>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const c = useColors();
  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        maxHeight: props.maxHeight ?? "72%",
        backgroundColor: c.surface,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderColor: c.border,
        borderWidth: 1,
      }}
    >
      {!props.bare && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: props.title ? "space-between" : "flex-end",
            paddingLeft: 20,
            paddingRight: 8,
            paddingTop: 6,
          }}
        >
          {props.title && (
            <Text style={{ color: c.accent, fontSize: 12, fontWeight: "800" }}>
              {props.title.toUpperCase()}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={props.closeLabel}
            onPress={props.onClose}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: c.textMuted, fontSize: 22 }}>✕</Text>
          </Pressable>
        </View>
      )}
      <ScrollView
        ref={props.scrollRef}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: props.bare ? 14 : 0,
          paddingBottom: 20,
          gap: 10,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {props.children}
      </ScrollView>
    </View>
  );
}
