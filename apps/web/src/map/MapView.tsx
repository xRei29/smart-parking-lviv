import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { MapGeoJSONFeature, MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AttributionControl,
  Layer,
  Map,
  Marker,
  NavigationControl,
  Source,
  type MapEvent,
  type MapRef,
} from "react-map-gl/maplibre";
import { fetchSites, fetchZones, type Plan, type SiteFeature, type SitesResponse } from "../api";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { groupColor, routeCollection, type Bounds } from "../plan/routes";
import type { PlannerStop } from "../plan/stops";
import { requestBbox } from "./bbox";
import {
  averageOccupancyColorFor,
  CLUSTER_ZOOM,
  clusterProperties,
  dominantZoneColor,
  toPointCollection,
} from "./cluster";
import {
  CLICKABLE_LAYERS,
  colorExpression,
  mapColors,
  type MapColors,
  hasOccupancy,
  isLine,
  isLineOrPolygon,
  isOfficial,
  isOsm,
  isPoint,
  isPolygon,
  isSelected,
  lineWidth,
  occupancyLabel,
  type ColorMode,
} from "./layers";
import { useTheme } from "../theme/ThemeProvider";
import { loadMapStyle } from "./mapStyle";

/** Center of Lviv (Rynok square). */
const START_VIEW = { longitude: 24.0315, latitude: 49.8419, zoom: 13 };
const EMPTY: SitesResponse["features"] = [];
/** Created once: a new import() on every render would restart the map. */
const MAPLIBRE = import("maplibre-gl");

export interface MapStatus {
  loading: boolean;
  error: boolean;
  count: number;
  truncated: boolean;
  retry: () => void;
}

/** Ask the map to move to a point (a counter makes repeated moves to one point work). */
export interface FocusRequest {
  lng: number;
  lat: number;
  zoom: number;
  seq: number;
}

/** Ask the map to show a box (a counter makes repeated requests for one box work). */
export interface FitRequest {
  bounds: Bounds;
  seq: number;
}

interface Props {
  /** Where the zoom buttons are (the map page moves them out from under its side card). */
  controls?: "top-right" | "bottom-left";
  colorMode: ColorMode;
  selected: SiteFeature | null;
  onSelect: (site: SiteFeature | null) => void;
  onStatus: (status: MapStatus) => void;
  stops: PlannerStop[];
  /** The plan whose parkings and walking routes are drawn; null = none. */
  plan: Plan | null;
  /** True while the user is adding a stop: a click on the map drops it. */
  picking: boolean;
  onPickPoint: (lat: number, lng: number) => void;
  onStopMove: (id: number, lat: number, lng: number) => void;
  focus: FocusRequest | null;
  fit: FitRequest | null;
}

/** A numbered, draggable pin of a stop. */
function StopMarker({
  stop,
  number,
  label,
  colors,
  onMove,
}: {
  stop: PlannerStop;
  number: number;
  label: string;
  colors: MapColors;
  onMove: (lat: number, lng: number) => void;
}) {
  return (
    <Marker
      longitude={stop.lng}
      latitude={stop.lat}
      anchor="bottom"
      draggable
      onDragEnd={(event) => onMove(event.lngLat.lat, event.lngLat.lng)}
    >
      <svg role="img" aria-label={label} width="34" height="44" viewBox="0 0 34 44">
        <path
          d="M17 1C8.7 1 2 7.5 2 15.6 2 26.5 17 43 17 43s15-16.5 15-27.4C32 7.5 25.3 1 17 1z"
          fill={colors.stopPin}
          stroke={colors.markerStroke}
          strokeWidth="2.5"
        />
        <text
          x="17"
          y="21"
          textAnchor="middle"
          fontSize="14"
          fontWeight="700"
          fill={colors.stopPinText}
        >
          {number}
        </text>
      </svg>
    </Marker>
  );
}

/** Where to park: a colored square with "P" (the color matches the route and the card). */
function ParkingMarker({
  color,
  colors,
  label,
  lat,
  lng,
}: {
  color: string;
  colors: MapColors;
  label: string;
  lat: number;
  lng: number;
}) {
  return (
    <Marker longitude={lng} latitude={lat} anchor="center">
      <div
        role="img"
        aria-label={label}
        style={{
          backgroundColor: color,
          borderColor: colors.markerStroke,
          color: colors.parkingMarkerText,
        }}
        className="flex h-8 w-8 items-center justify-center rounded-lg border-2 text-base font-bold shadow-md"
      >
        P
      </div>
    </Marker>
  );
}

export function MapView({
  controls = "top-right",
  colorMode,
  selected,
  onSelect,
  onStatus,
  stops,
  plan,
  picking,
  onPickPoint,
  onStopMove,
  focus,
  fit,
}: Props) {
  const { t } = useTranslation();
  const mapRef = useRef<MapRef>(null);
  const { resolved: theme } = useTheme();
  const colors = mapColors(theme);
  // The previous style stays on screen while the other theme's style loads: no blank map.
  const style = useQuery({
    queryKey: ["map-style", theme],
    queryFn: () => loadMapStyle(theme),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const zones = useQuery({ queryKey: ["zones"], queryFn: fetchZones, staleTime: 5 * 60_000 });
  const [bbox, setBbox] = useState<string | null>(null);
  const [hovering, setHovering] = useState(false);
  const isDesktop = useIsDesktop();

  const sites = useQuery({
    queryKey: ["sites", bbox],
    queryFn: () => fetchSites(bbox!),
    enabled: bbox !== null,
    // Keep showing the previous sites while the next area is loading: no flicker on pan.
    placeholderData: keepPreviousData,
  });

  const updateBbox = useCallback((event: MapEvent) => {
    const b = event.target.getBounds();
    setBbox(
      requestBbox({
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth(),
      }),
    );
  }, []);

  const features = sites.data?.features ?? EMPTY;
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

  // Only plain values go into the effect dependencies, so it runs when something really changes.
  const loading = style.isPending || sites.isPending || sites.isFetching;
  const error = style.isError || sites.isError;
  const count = features.length;
  const truncated = sites.data?.meta.truncated ?? false;
  const styleFailed = style.isError;
  const { refetch: refetchStyle } = style;
  const { refetch: refetchSites } = sites;
  const retry = useCallback(() => {
    if (styleFailed) void refetchStyle();
    void refetchSites();
  }, [styleFailed, refetchStyle, refetchSites]);

  // Report to the page; the panel shows loading, error and empty states.
  useEffect(() => {
    onStatus({ loading, error, count, truncated, retry });
  }, [onStatus, loading, error, count, truncated, retry]);

  // Fly to a place chosen in the search.
  useEffect(() => {
    if (focus) {
      mapRef.current?.flyTo({ center: [focus.lng, focus.lat], zoom: focus.zoom, duration: 1200 });
    }
  }, [focus]);

  // Show the stops and the parkings of the chosen plan; leave room for the panel.
  useEffect(() => {
    if (!fit) return;
    const { west, south, east, north } = fit.bounds;
    const padding = isDesktop
      ? { top: 60, bottom: 60, left: 420, right: 60 }
      : { top: 70, bottom: Math.round(window.innerHeight * 0.5), left: 40, right: 40 };
    mapRef.current?.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding, maxZoom: 16, duration: 1000 },
    );
    // Only a new request moves the map, not a change of the layout.
  }, [fit]);

  const zoomIntoCluster = useCallback(
    async (feature: MapGeoJSONFeature, map: MapLayerMouseEvent["target"]) => {
      const source = map.getSource("site-points") as
        { getClusterExpansionZoom: (id: number) => Promise<number> } | undefined;
      const clusterId = feature.properties?.["cluster_id"] as number | undefined;
      if (!source || clusterId === undefined || feature.geometry.type !== "Point") return;
      const zoom = await source.getClusterExpansionZoom(clusterId);
      map.easeTo({
        center: feature.geometry.coordinates as [number, number],
        zoom: Math.min(zoom + 0.5, 18),
      });
    },
    [],
  );

  const handleClick = useCallback(
    (event: MapLayerMouseEvent) => {
      if (picking) {
        onPickPoint(event.lngLat.lat, event.lngLat.lng);
        return;
      }
      const hit = event.features?.[0];
      if (hit?.layer.id === "clusters") {
        void zoomIntoCluster(hit, event.target);
        return;
      }
      const id = hit ? Number(hit.properties?.["id"]) : null;
      // Use our typed copy of the feature (map features have flattened properties).
      onSelect(id === null ? null : (features.find((f) => f.properties.id === id) ?? null));
    },
    [picking, features, onSelect, onPickPoint, zoomIntoCluster],
  );

  if (style.isError) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-6 text-center">
        {t("panel.styleError")}
      </div>
    );
  }
  if (!style.data) return <div className="h-full bg-surface-muted" aria-busy="true" />;

  const color = colorExpression(colorMode, theme);
  const selectedFilter = isSelected(selected?.properties.id ?? null);

  return (
    <Map
      ref={mapRef}
      mapLib={MAPLIBRE}
      mapStyle={style.data}
      initialViewState={START_VIEW}
      minZoom={10}
      maxZoom={19}
      onLoad={(event) => {
        updateBbox(event);
        // Development and test builds only: lets the end-to-end tests find a site on the
        // screen. The branch is removed from the production build.
        if (import.meta.env.DEV) {
          (window as unknown as { __smartParkingMap?: unknown }).__smartParkingMap = event.target;
        }
      }}
      onMoveEnd={updateBbox}
      interactiveLayerIds={CLICKABLE_LAYERS}
      onClick={handleClick}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      cursor={picking ? "crosshair" : hovering ? "pointer" : ""}
      attributionControl={false}
      style={{ width: "100%", height: "100%" }}
    >
      <NavigationControl position={controls} showCompass={false} />
      <AttributionControl position="bottom-right" compact />

      {/* Low zoom: one point per site, grouped into clusters (number + ring color). */}
      <Source
        id="site-points"
        type="geojson"
        data={points}
        cluster
        clusterRadius={55}
        clusterMaxZoom={CLUSTER_ZOOM - 1}
        clusterProperties={counters}
      >
        <Layer
          id="clusters"
          type="circle"
          maxzoom={CLUSTER_ZOOM}
          filter={["has", "point_count"]}
          paint={{
            "circle-color": colors.clusterFill,
            "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26, 150, 32],
            "circle-stroke-color": ringColor,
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
            "text-font": ["Noto Sans Bold"],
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
      </Source>

      {/* High zoom: the real geometry of every site. */}
      <Source id="sites" type="geojson" data={{ type: "FeatureCollection", features }}>
        <Layer
          id="sites-fill"
          type="fill"
          minzoom={CLUSTER_ZOOM}
          filter={isPolygon}
          paint={{ "fill-color": color, "fill-opacity": 0.3 }}
        />
        <Layer
          id="sites-polygon-outline"
          type="line"
          minzoom={CLUSTER_ZOOM}
          filter={isPolygon}
          paint={{ "line-color": color, "line-width": 1.5 }}
        />
        {/* Free parking (OpenStreetMap): thin dashed lines. */}
        <Layer
          id="sites-lines-osm"
          type="line"
          minzoom={CLUSTER_ZOOM}
          filter={["all", isLine, isOsm]}
          layout={{ "line-cap": "butt" }}
          paint={{
            "line-color": color,
            "line-width": lineWidth(0.7),
            "line-dasharray": [2, 1.5],
            "line-opacity": 0.85,
          }}
        />
        {/* Official lots: solid, wide lines with a white casing. */}
        <Layer
          id="sites-lines-casing"
          type="line"
          minzoom={CLUSTER_ZOOM}
          filter={["all", isLine, isOfficial]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": colors.casing, "line-width": lineWidth(1.9) }}
        />
        <Layer
          id="sites-lines"
          type="line"
          minzoom={CLUSTER_ZOOM}
          filter={["all", isLine, isOfficial]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": color, "line-width": lineWidth(1.4) }}
        />
        <Layer
          id="sites-points"
          type="circle"
          minzoom={CLUSTER_ZOOM}
          filter={isPoint}
          paint={{
            "circle-color": color,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 16, 7],
            "circle-stroke-color": colors.markerStroke,
            "circle-stroke-width": 1.5,
          }}
        />
        {/* Wide invisible lines: thin streets are easy to tap on a phone. */}
        <Layer
          id="sites-hit"
          type="line"
          minzoom={CLUSTER_ZOOM}
          filter={isLineOrPolygon}
          paint={{ "line-color": "#000000", "line-opacity": 0, "line-width": 18 }}
        />
        {/* Percent labels in the occupancy mode. */}
        {colorMode === "occupancy" && (
          <Layer
            id="sites-occupancy-label"
            type="symbol"
            minzoom={14.5}
            filter={["all", hasOccupancy, ["!=", ["geometry-type"], "Polygon"]]}
            layout={{
              "symbol-placement": "line-center",
              "text-field": occupancyLabel,
              "text-font": ["Noto Sans Bold"],
              "text-size": 12,
              "text-allow-overlap": false,
            }}
            paint={{
              "text-color": colors.labelText,
              "text-halo-color": colors.labelHalo,
              "text-halo-width": 2,
            }}
          />
        )}
        {/* Selected site: a thick blue line (or ring) on top of everything. */}
        <Layer
          id="selected-line-casing"
          type="line"
          filter={["all", isLineOrPolygon, selectedFilter]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": colors.casing, "line-width": 14 }}
        />
        <Layer
          id="selected-line"
          type="line"
          filter={["all", isLineOrPolygon, selectedFilter]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": colors.selected, "line-width": 9 }}
        />
        <Layer
          id="selected-point"
          type="circle"
          filter={["all", isPoint, selectedFilter]}
          paint={{
            "circle-color": colors.selected,
            "circle-radius": 11,
            "circle-stroke-color": colors.markerStroke,
            "circle-stroke-width": 3,
          }}
        />
      </Source>

      {/* Walking routes of the chosen plan, one color per parking. */}
      <Source id="plan-routes" type="geojson" data={routes}>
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
      </Source>

      {plan?.groups.map((group, index) => (
        <ParkingMarker
          key={`${group.parking.siteId}:${index}`}
          color={groupColor(index, theme)}
          colors={colors}
          label={t("plan.parking", { n: index + 1, name: group.parking.name })}
          lat={group.parking.lat}
          lng={group.parking.lng}
        />
      ))}

      {stops.map((stop, index) => (
        <StopMarker
          key={stop.id}
          stop={stop}
          number={index + 1}
          colors={colors}
          label={t("planner.pinLabel", { n: index + 1, label: stop.label })}
          onMove={(lat, lng) => onStopMove(stop.id, lat, lng)}
        />
      ))}
    </Map>
  );
}
