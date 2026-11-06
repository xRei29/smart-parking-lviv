import { keepPreviousData, useQuery } from "@tanstack/react-query";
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
import { fetchSites, type SitesResponse } from "../api";
import { uk } from "../i18n/uk";
import { requestBbox } from "./bbox";
import { isLine, isOfficial, isOsm, isPoint, isPolygon, lineWidth, siteColor } from "./layers";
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
  onStatus: (status: MapStatus) => void;
}

export function MapView({ onStatus }: Props) {
  const style = useQuery({ queryKey: ["map-style"], queryFn: loadMapStyle, staleTime: Infinity });
  const [bbox, setBbox] = useState<string | null>(null);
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

  if (style.isError) {
    return (
      <div role="alert" className="flex h-full items-center justify-center p-6 text-center">
        {uk.panel.styleError}
      </div>
    );
  }
  if (!style.data) return <div className="h-full bg-surface-muted" aria-busy="true" />;

  return (
    <Map
      mapLib={MAPLIBRE}
      mapStyle={style.data}
      initialViewState={START_VIEW}
      minZoom={10}
      maxZoom={19}
      onLoad={updateBbox}
      onMoveEnd={updateBbox}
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
        {/* Polygons: a light fill plus an outline in the zone color. */}
        <Layer
          id="sites-fill"
          type="fill"
          filter={isPolygon}
          paint={{ "fill-color": siteColor, "fill-opacity": 0.25 }}
        />
        <Layer
          id="sites-polygon-outline"
          type="line"
          filter={isPolygon}
          paint={{ "line-color": siteColor, "line-width": 1.5 }}
        />
        {/* Free parking (OpenStreetMap): thin dashed lines. */}
        <Layer
          id="sites-lines-osm"
          type="line"
          filter={["all", isLine, isOsm]}
          layout={{ "line-cap": "butt" }}
          paint={{
            "line-color": siteColor,
            "line-width": lineWidth(0.7),
            "line-dasharray": [2, 1.5],
            "line-opacity": 0.85,
          }}
        />
        {/* Official lots: solid, wide lines in the zone color with a white casing. */}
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
          paint={{ "line-color": siteColor, "line-width": lineWidth(1.4) }}
        />
        <Layer
          id="sites-points"
          type="circle"
          filter={isPoint}
          paint={{
            "circle-color": siteColor,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 16, 7],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 1.5,
          }}
        />
      </Source>
    </Map>
  );
}
