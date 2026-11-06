import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useState } from "react";
import {
  AttributionControl,
  Layer,
  Map,
  NavigationControl,
  Source,
  type MapEvent,
} from "react-map-gl/maplibre";
import { fetchSites, type SiteFeature, type SitesResponse } from "../api";
import { uk } from "../i18n/uk";
import { requestBbox } from "./bbox";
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
const CUSTOM_ATTRIBUTION = [uk.attribution.lots];

/** On phones the bottom sheet covers the bottom of the map, so attribution moves to the top. */
function useIsDesktop(): boolean {
  const query = "(min-width: 768px)";
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return matches;
}

export interface MapStatus {
  loading: boolean;
  error: boolean;
  count: number;
  truncated: boolean;
  retry: () => void;
}

interface Props {
  colorMode: ColorMode;
  selected: SiteFeature | null;
  onSelect: (site: SiteFeature | null) => void;
  onStatus: (status: MapStatus) => void;
}

export function MapView({ colorMode, selected, onSelect, onStatus }: Props) {
  const style = useQuery({ queryKey: ["map-style"], queryFn: loadMapStyle, staleTime: Infinity });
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

  const handleClick = useCallback(
    (event: MapLayerMouseEvent) => {
      const hit = event.features?.[0];
      const id = hit ? Number(hit.properties?.["id"]) : null;
      // Use our typed copy of the feature (map features have flattened properties).
      onSelect(id === null ? null : (features.find((f) => f.properties.id === id) ?? null));
    },
    [features, onSelect],
  );

  if (style.isError) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-6 text-center">
        {uk.panel.styleError}
      </div>
    );
  }
  if (!style.data) return <div className="h-full bg-surface-muted" aria-busy="true" />;

  const color = colorExpression(colorMode);
  const selectedFilter = isSelected(selected?.properties.id ?? null);

  return (
    <Map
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
      cursor={hovering ? "pointer" : ""}
      attributionControl={false}
      style={{ width: "100%", height: "100%" }}
    >
      <NavigationControl position="top-right" showCompass={false} />
      <AttributionControl
        position={isDesktop ? "bottom-right" : "top-left"}
        compact
        customAttribution={CUSTOM_ATTRIBUTION}
      />
      <Source id="sites" type="geojson" data={{ type: "FeatureCollection", features }}>
        {/* Polygons: a light fill plus an outline. */}
        <Layer
          id="sites-fill"
          type="fill"
          filter={isPolygon}
          paint={{ "fill-color": color, "fill-opacity": 0.3 }}
        />
        <Layer
          id="sites-polygon-outline"
          type="line"
          filter={isPolygon}
          paint={{ "line-color": color, "line-width": 1.5 }}
        />
        {/* Free parking (OpenStreetMap): thin dashed lines. */}
        <Layer
          id="sites-lines-osm"
          type="line"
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
          filter={["all", isLine, isOfficial]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": "#ffffff", "line-width": lineWidth(1.9) }}
        />
        <Layer
          id="sites-lines"
          type="line"
          filter={["all", isLine, isOfficial]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": color, "line-width": lineWidth(1.4) }}
        />
        <Layer
          id="sites-points"
          type="circle"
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
    </Map>
  );
}
