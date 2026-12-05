import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  type CameraRef,
  type GeoJSONSourceRef,
  type MapRef,
  type PressEvent,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Keyboard,
  type NativeSyntheticEvent,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  CLUSTER_ZOOM,
  averageOccupancyColorFor,
  clusterProperties,
  colorExpression,
  dominantZoneColor,
  groupColor,
  hasOccupancy,
  isLine,
  isLineOrPolygon,
  isOfficial,
  isOsm,
  isPoint,
  isPolygon,
  isSelected,
  lineWidth,
  mapColors,
  occupancyLabel,
  requestBbox,
  routeCollection,
  toPointCollection,
  type Bounds,
  type ColorMode,
  type Place,
  type Plan,
  type PlannerStop,
  type SiteFeature,
} from "@smart-parking/shared";
import { publicApi } from "./api";
import { withoutNulls } from "./lib/mapExpression";
import { useColors } from "./theme";

const STYLES = {
  light: "https://tiles.openfreemap.org/styles/liberty",
  dark: "https://tiles.openfreemap.org/styles/fiord",
};
const LVIV: [number, number] = [24.0297, 49.8397];
/** As on the site: the whole centre with clusters; a tap on a cluster or zooming in shows lines. */
const START_ZOOM = 13;
/** Below this zoom the view is wider than a city: no request for parking sites. */
const MIN_SITES_ZOOM = 10;
/** Close enough to see the lines of the sites around a searched address. */
const PLACE_ZOOM = 16;
/** Search while typing, as on the site: from 3 letters, 400 ms after the last one. */
const SEARCH_MIN_CHARS = 3;
const SEARCH_DELAY_MS = 400;
/**
 * Layers a tap looks in. The visible lines are here too: the native map of Android does not draw a
 * layer with zero opacity, so it never finds anything in it (the "hit" layer is almost, not fully,
 * transparent for that reason).
 */
const SITE_LAYERS = [
  "sites-hit",
  "sites-lines",
  "sites-lines-osm",
  "sites-polygon-outline",
  "sites-fill",
  "sites-points",
  "clusters",
  "cluster-single",
];
/** Half the side of the box around the finger, in points. */
const TAP_SLOP = 20;
const FONT = ["Noto Sans Bold"];
const OCCUPANCY_LABEL_FILTER = withoutNulls([
  "all",
  hasOccupancy,
  ["!=", ["geometry-type"], "Polygon"],
]) as never;
const EMPTY = { type: "FeatureCollection" as const, features: [] };

/** The part of the map height the route panel takes at most (the map shows a plan above it). */
export const SHEET_SHARE = 0.6;

/** Ask the map to show a box (a counter makes repeated requests for one box work). */
export interface FitRequest {
  bounds: Bounds;
  seq: number;
}

/** Ask the map to fly to a point (a counter makes repeated requests for one point work). */
export interface FlyRequest {
  center: [number, number];
  zoom: number;
  seq: number;
}

interface Props {
  selected: SiteFeature | null;
  onSelect: (site: SiteFeature | null) => void;
  /** How sites are colored: by zone or by occupancy. */
  colorMode: ColorMode;
  /** Buttons at the right of the search pill (route, layers, the bell of a driver). */
  topRight?: ReactNode;
  /** Something under the search pill (the card of the layers). */
  below?: ReactNode;
  /** A place chosen in the search; the map flies there anyway. */
  onPlace?: (place: Place) => void;
  /** The stops of the planner (numbered pins). */
  stops?: PlannerStop[];
  /** The chosen plan: its walking routes and "P" markers are drawn. */
  plan?: Plan | null;
  /** True while the user is adding a stop: a tap on the map drops it. */
  picking?: boolean;
  onPickPoint?: (lat: number, lng: number) => void;
  fit?: FitRequest | null;
  /** Where the car of the active session stands ("You are here"). */
  parkedAt?: [number, number] | null;
  /** Where the phone is (a blue dot), after the driver asked for it. */
  myLocation?: [number, number] | null;
  fly?: FlyRequest | null;
}

/**
 * The map of the parking sites with an address search on top, drawn as on the site: clusters with
 * a number at the city zoom, the real lines closer. A tap on a site selects it (the screen shows its
 * panel); the sites are asked from the server for the visible area only.
 */
export function SitesMap(props: Props) {
  const { selected, onSelect, colorMode, stops = [], plan = null, picking = false } = props;
  const { t } = useTranslation();
  const c = useColors();
  const theme = c.dark ? "dark" : "light";
  const colors = mapColors(theme);
  // the height of the map: the panel at the bottom covers a part of it
  const [height, setHeight] = useState(0);
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const pointsRef = useRef<GeoJSONSourceRef>(null);
  const [bbox, setBbox] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  // what the address search says when it has no list to show
  const [searchNote, setSearchNote] = useState<string | null>(null);
  // the text of a chosen place stays in the field; it must not start a new search
  const chosenRef = useRef<string | null>(null);
  // the last camera: a new map style (light/dark theme) comes back to it, not to the city start
  const viewRef = useRef<{ center: [number, number]; zoom: number } | null>(null);

  const sites = useQuery({
    queryKey: ["sites", bbox],
    queryFn: () => publicApi.fetchSites(bbox!),
    enabled: bbox !== null,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const zones = useQuery({
    queryKey: ["zones"],
    queryFn: () => publicApi.fetchZones(),
    staleTime: 5 * 60_000,
  });

  const features = useMemo(() => sites.data?.features ?? [], [sites.data]);
  const points = useMemo(() => toPointCollection(features), [features]);
  const routes = useMemo(() => routeCollection(plan, theme), [plan, theme]);
  const zoneList = useMemo(() => zones.data ?? [], [zones.data]);
  const counters = useMemo(() => clusterProperties(zoneList.map((z) => z.code)), [zoneList]);
  const ringColor = useMemo(
    () =>
      colorMode === "occupancy"
        ? averageOccupancyColorFor(colors.noData)
        : dominantZoneColor(zoneList, colors.free),
    [colorMode, zoneList, colors.noData, colors.free],
  );

  const color = useMemo(
    () => withoutNulls(colorExpression(colorMode, theme)) as never,
    [colorMode, theme],
  );

  // Show the stops and the parkings of the chosen plan, above the panel at the bottom.
  const fit = props.fit;
  useEffect(() => {
    if (!fit) return;
    const { west, south, east, north } = fit.bounds;
    cameraRef.current?.fitBounds([west, south, east, north], {
      padding: { top: 130, bottom: Math.round(height * SHEET_SHARE) + 30, left: 50, right: 50 },
      duration: 1000,
    });
    // only a new request moves the map
  }, [fit]);

  const fly = props.fly;
  useEffect(() => {
    if (!fly) return;
    cameraRef.current?.flyTo({ center: fly.center, zoom: fly.zoom, duration: 800 });
  }, [fly]);

  const onRegion = (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const [west, south, east, north] = event.nativeEvent.bounds;
    const [lng, lat] = event.nativeEvent.center;
    viewRef.current = { center: [lng, lat], zoom: event.nativeEvent.zoom };
    if (event.nativeEvent.zoom < MIN_SITES_ZOOM) return;
    setBbox(requestBbox({ west, south, east, north }));
  };

  const zoomIntoCluster = async (clusterId: number, center: [number, number]) => {
    const zoom = await pointsRef.current?.getClusterExpansionZoom(clusterId);
    cameraRef.current?.easeTo({ center, zoom: Math.min((zoom ?? CLUSTER_ZOOM) + 0.5, 18) });
  };

  const onPress = async (event: NativeSyntheticEvent<PressEvent>) => {
    Keyboard.dismiss();
    setResults([]);
    setSearchNote(null);
    if (picking) {
      const [lng, lat] = event.nativeEvent.lngLat;
      props.onPickPoint?.(lat, lng);
      return;
    }
    const [x, y] = event.nativeEvent.point;
    // a small box around the finger is easier to hit than a thin line
    const found = await mapRef.current?.queryRenderedFeatures(
      [
        [x - TAP_SLOP, y - TAP_SLOP],
        [x + TAP_SLOP, y + TAP_SLOP],
      ],
      { layers: SITE_LAYERS },
    );
    const hit = found?.[0];
    const clusterId = hit?.properties?.["cluster_id"] as number | undefined;
    if (clusterId !== undefined && hit?.geometry.type === "Point") {
      void zoomIntoCluster(clusterId, hit.geometry.coordinates as [number, number]);
      return;
    }
    const id = hit?.properties?.["id"] as number | undefined;
    onSelect(features.find((f) => f.properties.id === id) ?? null);
  };

  // Search while typing: 400 ms after the last letter. Only the answer for the text that is in the
  // field now is shown; an older, slower answer is dropped.
  const searchSeq = useRef(0);
  const runSearch = async (text: string) => {
    const seq = ++searchSeq.current;
    setSearchNote(t("search.loading"));
    try {
      const answer = await publicApi.fetchGeocode(text);
      if (seq !== searchSeq.current) return;
      // one street comes back as several pieces with the same name: one line is enough
      const unique = answer.results.filter(
        (place, i, all) => all.findIndex((other) => other.label === place.label) === i,
      );
      setResults(unique.slice(0, 5));
      if (answer.degraded) setSearchNote(t("search.degraded"));
      else setSearchNote(answer.results.length === 0 ? t("search.empty") : null);
    } catch {
      if (seq === searchSeq.current) setSearchNote(t("search.degraded"));
    }
  };
  useEffect(() => {
    const text = query.trim();
    if (text.length < SEARCH_MIN_CHARS || text === chosenRef.current) {
      searchSeq.current += 1;
      setResults([]);
      setSearchNote(null);
      return;
    }
    const timer = setTimeout(() => void runSearch(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // a new text is the only reason to search again
  }, [query]);

  const goTo = (place: Place) => {
    Keyboard.dismiss();
    setResults([]);
    setSearchNote(null);
    chosenRef.current = props.onPlace ? null : place.label;
    setQuery(props.onPlace ? "" : place.label);
    cameraRef.current?.flyTo({
      center: [place.lng, place.lat],
      zoom: PLACE_ZOOM,
      duration: 800,
      // the route panel opens at the bottom: the place stays above it
      padding: props.onPlace ? { bottom: Math.round(height * SHEET_SHARE) } : undefined,
    });
    props.onPlace?.(place);
  };

  const selectedFilter = isSelected(selected?.properties.id ?? null);
  const width = (scale: number) => lineWidth(scale) as never;

  return (
    <View
      style={{ flex: 1, backgroundColor: c.bg }}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
    >
      <Map
        ref={mapRef}
        style={{ flex: 1 }}
        mapStyle={STYLES[theme]}
        onRegionDidChange={onRegion}
        onDidFinishLoadingMap={() => {
          const view = viewRef.current;
          cameraRef.current?.flyTo({
            center: view?.center ?? LVIV,
            zoom: view?.zoom ?? START_ZOOM,
            duration: 0,
          });
        }}
        onPress={onPress}
      >
        <Camera ref={cameraRef} initialViewState={{ center: LVIV, zoom: START_ZOOM }} />

        {/* City zoom: one point per site, grouped into clusters (a number and a colored ring). */}
        <GeoJSONSource
          ref={pointsRef}
          id="site-points"
          data={points}
          cluster
          clusterRadius={55}
          clusterMaxZoom={CLUSTER_ZOOM - 1}
          clusterProperties={counters as never}
        >
          <Layer
            id="clusters"
            type="circle"
            maxzoom={CLUSTER_ZOOM}
            filter={["has", "point_count"]}
            paint={{
              "circle-color": colors.clusterFill,
              "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26, 150, 32],
              "circle-stroke-color": ringColor as never,
              "circle-stroke-width": 6,
            }}
          />
          <Layer
            id="cluster-count"
            type="symbol"
            maxzoom={CLUSTER_ZOOM}
            filter={["has", "point_count"]}
            layout={{
              "text-field": ["get", "point_count_abbreviated"],
              "text-font": FONT,
              "text-size": 13,
              "text-allow-overlap": true,
            }}
            paint={{
              "text-color": colors.labelText,
              "text-halo-color": colors.clusterFill,
              "text-halo-width": 1,
            }}
          />
          <Layer
            id="cluster-single"
            type="circle"
            maxzoom={CLUSTER_ZOOM}
            filter={["!", ["has", "point_count"]]}
            paint={{
              "circle-color": color,
              "circle-radius": 7,
              "circle-stroke-color": colors.markerStroke,
              "circle-stroke-width": 2,
            }}
          />
        </GeoJSONSource>

        {/* Street zoom: the real geometry of every site. */}
        <GeoJSONSource id="sites" data={sites.data ?? EMPTY}>
          <Layer
            id="sites-fill"
            type="fill"
            minzoom={CLUSTER_ZOOM}
            filter={isPolygon as never}
            paint={{ "fill-color": color, "fill-opacity": 0.3 }}
          />
          <Layer
            id="sites-polygon-outline"
            type="line"
            minzoom={CLUSTER_ZOOM}
            filter={isPolygon as never}
            paint={{ "line-color": color, "line-width": 1.5 }}
          />
          {/* Free parking (OpenStreetMap): thin dashed lines. */}
          <Layer
            id="sites-lines-osm"
            type="line"
            minzoom={CLUSTER_ZOOM}
            filter={["all", isLine, isOsm] as never}
            layout={{ "line-cap": "butt" }}
            paint={{
              "line-color": color,
              "line-width": width(0.7),
              "line-dasharray": [2, 1.5],
              "line-opacity": 0.85,
            }}
          />
          {/* Official lots: solid, wide lines with a casing. */}
          <Layer
            id="sites-lines-casing"
            type="line"
            minzoom={CLUSTER_ZOOM}
            filter={["all", isLine, isOfficial] as never}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": colors.casing, "line-width": width(1.9) }}
          />
          <Layer
            id="sites-lines"
            type="line"
            minzoom={CLUSTER_ZOOM}
            filter={["all", isLine, isOfficial] as never}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": color, "line-width": width(1.4) }}
          />
          <Layer
            id="sites-points"
            type="circle"
            minzoom={CLUSTER_ZOOM}
            filter={isPoint as never}
            paint={{
              "circle-color": color,
              "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 16, 7],
              "circle-stroke-color": colors.markerStroke,
              "circle-stroke-width": 1.5,
            }}
          />
          {/* Wide invisible lines: thin streets are easy to tap. */}
          <Layer
            id="sites-hit"
            type="line"
            minzoom={CLUSTER_ZOOM}
            filter={isLineOrPolygon as never}
            paint={{ "line-color": "#000000", "line-opacity": 0.01, "line-width": 18 }}
          />
          {/* Percent labels in the occupancy mode. The layer is always there and only hidden:
              a layer that comes and goes makes the native map mix up the layers after it. */}
          <Layer
            id="sites-occupancy-label"
            type="symbol"
            minzoom={14.5}
            filter={OCCUPANCY_LABEL_FILTER}
            layout={{
              visibility: colorMode === "occupancy" ? "visible" : "none",
              "symbol-placement": "line-center",
              "text-field": occupancyLabel as never,
              "text-font": FONT,
              "text-size": 12,
              "text-allow-overlap": false,
            }}
            paint={{
              "text-color": colors.labelText,
              "text-halo-color": colors.labelHalo,
              "text-halo-width": 2,
            }}
          />
          <Layer
            id="selected-line-casing"
            type="line"
            filter={["all", isLineOrPolygon, selectedFilter] as never}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": colors.casing, "line-width": 14 }}
          />
          <Layer
            id="selected-line"
            type="line"
            filter={["all", isLineOrPolygon, selectedFilter] as never}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": colors.selected, "line-width": 9 }}
          />
          <Layer
            id="selected-point"
            type="circle"
            filter={["all", isPoint, selectedFilter] as never}
            paint={{
              "circle-color": colors.selected,
              "circle-radius": 11,
              "circle-stroke-color": colors.markerStroke,
              "circle-stroke-width": 3,
            }}
          />
        </GeoJSONSource>

        {/* Walking routes of the chosen plan, one color per parking. */}
        <GeoJSONSource id="plan-routes" data={routes}>
          <Layer
            id="plan-routes-casing"
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": colors.casing, "line-width": 8 }}
          />
          <Layer
            id="plan-routes-line"
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": ["get", "color"], "line-width": 5 }}
          />
        </GeoJSONSource>

        {(plan?.groups ?? []).map((group, index) => (
          <Marker
            key={`parking-${group.parking.siteId}-${index}`}
            lngLat={[group.parking.lng, group.parking.lat]}
            anchor="center"
          >
            <View
              accessibilityLabel={t("plan.parking", { n: index + 1, name: group.parking.name })}
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                borderWidth: 2,
                borderColor: colors.markerStroke,
                backgroundColor: groupColor(index, theme),
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: colors.parkingMarkerText, fontWeight: "800", fontSize: 16 }}>
                P
              </Text>
            </View>
          </Marker>
        ))}

        {stops.map((stop, index) => (
          <Marker key={`stop-${stop.id}`} lngLat={[stop.lng, stop.lat]} anchor="center">
            <View
              accessibilityLabel={t("planner.pinLabel", { n: index + 1, label: stop.label })}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                borderWidth: 2.5,
                borderColor: colors.markerStroke,
                backgroundColor: colors.stopPin,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: colors.stopPinText, fontWeight: "800", fontSize: 14 }}>
                {index + 1}
              </Text>
            </View>
          </Marker>
        ))}

        {props.myLocation && (
          <Marker lngLat={props.myLocation} anchor="center">
            <View
              accessibilityLabel={t("map.myLocationDot")}
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                borderWidth: 3,
                borderColor: "#FFFFFF",
                backgroundColor: "#1A73E8",
                elevation: 4,
              }}
            />
          </Marker>
        )}

        {props.parkedAt && (
          <Marker lngLat={props.parkedAt} anchor="bottom">
            <View
              accessibilityLabel={t("session.youAreHere")}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 14,
                borderWidth: 2,
                borderColor: colors.markerStroke,
                backgroundColor: c.accent,
              }}
            >
              <Ionicons
                name="car"
                size={16}
                color={c.accentInk}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={{ color: c.accentInk, fontWeight: "800", fontSize: 13 }}>
                {t("session.youAreHere")}
              </Text>
            </View>
          </Marker>
        )}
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
              onChangeText={(text) => {
                chosenRef.current = null;
                setQuery(text);
              }}
              onSubmitEditing={() => {
                const text = query.trim();
                if (text.length >= SEARCH_MIN_CHARS) void runSearch(text);
              }}
              accessibilityLabel={t("search.label")}
              returnKeyType="search"
              placeholder={t("planner.title")}
              placeholderTextColor={c.textMuted}
              style={{ color: c.text, minHeight: 50, fontSize: 16 }}
            />
          </View>
          {props.topRight}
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
        {searchNote && results.length === 0 && <MapNote text={searchNote} />}
        {sites.isError ? (
          <MapNote
            text={`${t("panel.error")} · ${t("panel.retry")}`}
            onPress={() => void sites.refetch()}
          />
        ) : (
          sites.isPending && bbox !== null && <MapNote text={t("panel.loading")} />
        )}
        {props.below}
      </SafeAreaView>
    </View>
  );
}

/** A short line under the search pill (searching, nothing found, the sites did not load). */
function MapNote({ text, onPress }: { text: string; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      disabled={!onPress}
      onPress={onPress}
      style={{
        alignSelf: "flex-start",
        backgroundColor: c.surface,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 8,
        maxWidth: "100%",
      }}
    >
      <Text style={{ color: onPress ? c.accent : c.textMuted, fontSize: 13, fontWeight: "600" }}>
        {text}
      </Text>
    </Pressable>
  );
}

/** A round button next to the search pill (route, layers), with an optional counter. */
export function MapChip(props: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  count?: number;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ expanded: props.active ?? false }}
      onPress={props.onPress}
      style={{
        width: 50,
        height: 50,
        borderRadius: 16,
        backgroundColor: props.active ? c.accent : c.surface,
        borderColor: props.active ? c.accent : c.border,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {props.icon}
      {props.count !== undefined && props.count > 0 && (
        <View
          style={{
            position: "absolute",
            top: 4,
            right: 4,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 4,
            backgroundColor: props.active ? c.surface : c.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              color: props.active ? c.accent : c.accentInk,
              fontSize: 12,
              fontWeight: "800",
            }}
          >
            {props.count}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
