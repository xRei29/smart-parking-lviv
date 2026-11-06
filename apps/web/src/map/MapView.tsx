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
import { fetchSites, fetchZones, type SiteFeature, type SitesResponse } from "../api";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { requestBbox } from "./bbox";
import {
  averageOccupancyColor,
  CLUSTER_ZOOM,
  clusterProperties,
  dominantZoneColor,
  toPointCollection,
} from "./cluster";
import { destinationFromPoint, type Destination } from "./destination";
import {
  CLICKABLE_LAYERS,
  colorExpression,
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
  SELECTED_COLOR,
  type ColorMode,
} from "./layers";
import { loadMapStyle } from "./mapStyle";

/** Center of Lviv (Rynok square). */
const START_VIEW = { longitude: 24.0315, latitude: 49.8419, zoom: 13 };
const EMPTY: SitesResponse["features"] = [];
/** Created once: a new import() on every render would restart the map. */
const MAPLIBRE = import("maplibre-gl");
const DESTINATION_COLOR = "#dc2626";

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

interface Props {
  colorMode: ColorMode;
  selected: SiteFeature | null;
  onSelect: (site: SiteFeature | null) => void;
  onStatus: (status: MapStatus) => void;
  destination: Destination | null;
  /** True while the user is choosing the destination: a click on the map drops the pin. */
  picking: boolean;
  onDestination: (destination: Destination) => void;
  focus: FocusRequest | null;
}

/** The pin of the chosen destination (draggable). */
function DestinationMarker({
  destination,
  label,
  onMove,
}: {
  destination: Destination;
  label: string;
  onMove: (lat: number, lng: number) => void;
}) {
  return (
    <Marker
      longitude={destination.lng}
      latitude={destination.lat}
      anchor="bottom"
      draggable
      onDragEnd={(event) => onMove(event.lngLat.lat, event.lngLat.lng)}
    >
      <svg role="img" aria-label={label} width="34" height="44" viewBox="0 0 34 44">
        <path
          d="M17 1C8.7 1 2 7.5 2 15.6 2 26.5 17 43 17 43s15-16.5 15-27.4C32 7.5 25.3 1 17 1z"
          fill={DESTINATION_COLOR}
          stroke="#ffffff"
          strokeWidth="2.5"
        />
        <circle cx="17" cy="15.5" r="5.5" fill="#ffffff" />
      </svg>
    </Marker>
  );
}

export function MapView({
  colorMode,
  selected,
  onSelect,
  onStatus,
  destination,
  picking,
  onDestination,
  focus,
}: Props) {
  const { t } = useTranslation();
  const mapRef = useRef<MapRef>(null);
  const style = useQuery({ queryKey: ["map-style"], queryFn: loadMapStyle, staleTime: Infinity });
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
  const zoneList = useMemo(() => zones.data ?? [], [zones.data]);
  const counters = useMemo(() => clusterProperties(zoneList.map((z) => z.code)), [zoneList]);
  const ringColor = useMemo(
    () => (colorMode === "occupancy" ? averageOccupancyColor : dominantZoneColor(zoneList)),
    [colorMode, zoneList],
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
        onDestination(destinationFromPoint(event.lngLat.lat, event.lngLat.lng));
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
    [picking, features, onSelect, onDestination, zoomIntoCluster],
  );

  if (style.isError) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-6 text-center">
        {t("panel.styleError")}
      </div>
    );
  }
  if (!style.data) return <div className="h-full bg-surface-muted" aria-busy="true" />;

  const color = colorExpression(colorMode);
  const selectedFilter = isSelected(selected?.properties.id ?? null);

  return (
    <Map
      ref={mapRef}
      mapLib={MAPLIBRE}
      mapStyle={style.data}
      initialViewState={START_VIEW}
      minZoom={10}
      maxZoom={19}
      onLoad={updateBbox}
      onMoveEnd={updateBbox}
      interactiveLayerIds={CLICKABLE_LAYERS}
      onClick={handleClick}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      cursor={picking ? "crosshair" : hovering ? "pointer" : ""}
      attributionControl={false}
      style={{ width: "100%", height: "100%" }}
    >
      <NavigationControl position="top-right" showCompass={false} />
      <AttributionControl
        position={isDesktop ? "bottom-right" : "top-left"}
        compact
        customAttribution={[t("attribution.lots")]}
      />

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
            "circle-color": "#ffffff",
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
          paint={{ "text-color": "#111827" }}
        />
        <Layer
          id="cluster-single"
          type="circle"
          maxzoom={CLUSTER_ZOOM}
          filter={["!", ["has", "point_count"]]}
          paint={{
            "circle-color": color,
            "circle-radius": 7,
            "circle-stroke-color": "#ffffff",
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
          paint={{ "line-color": "#ffffff", "line-width": lineWidth(1.9) }}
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
            "circle-stroke-color": "#ffffff",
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
              "text-color": "#111827",
              "text-halo-color": "#ffffff",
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
          paint={{ "line-color": "#ffffff", "line-width": 14 }}
        />
        <Layer
          id="selected-line"
          type="line"
          filter={["all", isLineOrPolygon, selectedFilter]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": SELECTED_COLOR, "line-width": 9 }}
        />
        <Layer
          id="selected-point"
          type="circle"
          filter={["all", isPoint, selectedFilter]}
          paint={{
            "circle-color": SELECTED_COLOR,
            "circle-radius": 11,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 3,
          }}
        />
      </Source>

      {destination && (
        <DestinationMarker
          destination={destination}
          label={t("destination.pinLabel", { label: destination.label })}
          onMove={(lat, lng) => onDestination(destinationFromPoint(lat, lng))}
        />
      )}
    </Map>
  );
}
