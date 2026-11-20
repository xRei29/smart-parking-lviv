import { useQuery } from "@tanstack/react-query";
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  type CameraRef,
  type MapRef,
  type PressEvent,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Keyboard,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { requestBbox, type Place, type SiteFeature } from "@smart-parking/shared";
import { publicApi } from "../../src/api";
import { BellButton } from "../../src/BellButton";
import { OrderPanel } from "../../src/OrderPanel";
import { useColors } from "../../src/theme";

const STYLES = {
  light: "https://tiles.openfreemap.org/styles/liberty",
  dark: "https://tiles.openfreemap.org/styles/fiord",
};
const LVIV: [number, number] = [24.0297, 49.8397];
const FREE_COLOR = "#6b7280";
/** Below this zoom the view is wider than a city: no request for parking sites. */
const MIN_SITES_ZOOM = 10;
const SITE_LAYERS = ["sites-lines", "sites-fills", "sites-points"];
const LINE_WIDTH = ["interpolate", ["linear"], ["zoom"], 12, 2, 16, 6, 19, 12] as never;

export default function MapTab() {
  const { t } = useTranslation();
  const c = useColors();
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const [bbox, setBbox] = useState<string | null>(null);
  const [selected, setSelected] = useState<SiteFeature | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);

  const sites = useQuery({
    queryKey: ["sites", bbox],
    queryFn: () => publicApi.fetchSites(bbox!),
    enabled: bbox !== null,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });

  const onRegion = (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const [west, south, east, north] = event.nativeEvent.bounds;
    if (event.nativeEvent.zoom < MIN_SITES_ZOOM) return;
    setBbox(requestBbox({ west, south, east, north }));
  };

  const onPress = async (event: NativeSyntheticEvent<PressEvent>) => {
    Keyboard.dismiss();
    setResults([]);
    const [x, y] = event.nativeEvent.point;
    // a small box around the finger is easier to hit than a thin line
    const found = await mapRef.current?.queryRenderedFeatures(
      [
        [x - 14, y - 14],
        [x + 14, y + 14],
      ],
      { layers: SITE_LAYERS },
    );
    const id = found?.[0]?.properties?.id as number | undefined;
    setSelected(sites.data?.features.find((f) => f.properties.id === id) ?? null);
  };

  const search = async () => {
    if (query.trim().length < 2) return;
    Keyboard.dismiss();
    try {
      setResults((await publicApi.fetchGeocode(query.trim())).results.slice(0, 5));
    } catch {
      setResults([]);
    }
  };

  const goTo = (place: Place) => {
    setResults([]);
    setQuery(place.label);
    cameraRef.current?.flyTo({ center: [place.lng, place.lat], zoom: 16, duration: 800 });
  };

  const p = selected?.properties;
  const selectedId = p?.id ?? -1;
  const colorExpr = ["coalesce", ["get", "color"], FREE_COLOR] as never;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Map
        ref={mapRef}
        style={{ flex: 1 }}
        mapStyle={STYLES[scheme]}
        onRegionDidChange={onRegion}
        onDidFinishLoadingMap={() =>
          cameraRef.current?.flyTo({ center: LVIV, zoom: 14, duration: 0 })
        }
        onPress={onPress}
      >
        <Camera ref={cameraRef} initialViewState={{ center: LVIV, zoom: 14 }} />
        <GeoJSONSource id="sites" data={sites.data ?? { type: "FeatureCollection", features: [] }}>
          <Layer
            id="sites-lines"
            type="line"
            filter={["in", ["geometry-type"], ["literal", ["LineString", "MultiLineString"]]]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": colorExpr, "line-width": LINE_WIDTH, "line-opacity": 0.9 }}
          />
          <Layer
            id="sites-fills"
            type="fill"
            filter={["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]]}
            paint={{ "fill-color": colorExpr, "fill-opacity": 0.45 }}
          />
          <Layer
            id="sites-points"
            type="circle"
            filter={["==", ["geometry-type"], "Point"]}
            paint={{ "circle-color": colorExpr, "circle-radius": 8, "circle-stroke-width": 2 }}
          />
          <Layer
            id="sites-selected"
            type="line"
            filter={["==", ["get", "id"], selectedId]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": c.accent, "line-width": 3, "line-gap-width": LINE_WIDTH }}
          />
        </GeoJSONSource>
      </Map>

      <SafeAreaView
        pointerEvents="box-none"
        style={{ position: "absolute", top: 0, left: 0, right: 0, padding: 12, gap: 6 }}
      >
        <View style={{ flexDirection: "row", gap: 8 }} pointerEvents="box-none">
          <View
            style={{
              flex: 1,
              backgroundColor: c.surface,
              borderColor: c.border,
              borderWidth: 1,
              borderRadius: 16,
              paddingHorizontal: 14,
            }}
          >
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => void search()}
              returnKeyType="search"
              placeholder={t("planner.title")}
              placeholderTextColor={c.textMuted}
              style={{ color: c.text, minHeight: 50, fontSize: 16 }}
            />
          </View>
          <BellButton />
        </View>
        {results.length > 0 && (
          <View
            style={{
              backgroundColor: c.surface,
              borderColor: c.border,
              borderWidth: 1,
              borderRadius: 16,
              overflow: "hidden",
            }}
          >
            {results.map((place) => (
              <Pressable
                key={`${place.lat},${place.lng}`}
                onPress={() => goTo(place)}
                style={{ padding: 14, borderBottomColor: c.border, borderBottomWidth: 1 }}
              >
                <Text style={{ color: c.text }}>{place.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </SafeAreaView>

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
          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 10 }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c.accent, fontSize: 12, fontWeight: "700" }}>
                  {(p.zoneName ?? t("site.free")).toUpperCase()}
                </Text>
                <Text style={{ color: c.text, fontSize: 20, fontWeight: "800" }}>
                  {p.address ?? p.name}
                </Text>
              </View>
              <Pressable
                accessibilityLabel={t("site.close")}
                onPress={() => setSelected(null)}
                style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Text style={{ color: c.textMuted, fontSize: 22 }}>✕</Text>
              </Pressable>
            </View>
            <Text style={{ color: c.text }}>
              {p.rateUahPerHour === null
                ? t("site.free")
                : t("legend.perHour", { rate: p.rateUahPerHour })}
              {p.rateUahPerHour !== null &&
                (p.paidNow ? ` · ${t("site.paidNow")}` : ` · ${t("site.notPaidNow")}`)}
            </Text>
            {p.occupancy !== null && (
              <View style={{ gap: 4 }}>
                <Text style={{ color: c.textMuted, fontSize: 13 }}>
                  {t("site.occupancy")}: {Math.round(p.occupancy * 100)}%
                </Text>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.muted }}>
                  <View
                    style={{
                      height: 6,
                      borderRadius: 3,
                      width: `${Math.round(p.occupancy * 100)}%`,
                      backgroundColor: c.accent,
                    }}
                  />
                </View>
              </View>
            )}
            {p.rateUahPerHour !== null ? (
              <OrderPanel key={p.id} siteId={p.id} />
            ) : (
              <Text style={{ color: c.textMuted }}>{t("site.free")}</Text>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
