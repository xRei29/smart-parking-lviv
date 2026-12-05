import * as Location from "expo-location";
import { useState } from "react";

/** How long to wait for a fresh fix before taking the last known position. */
const FIX_TIMEOUT_MS = 10_000;

export type LocationStatus = "idle" | "locating" | "denied" | "error";

/**
 * "Where am I": asks for the permission only when the driver taps the button (never at start), then
 * reads the position once. The position stays on the phone; it is not sent to the server, except as
 * a stop of a route the driver adds.
 */
export function useMyLocation() {
  const [point, setPoint] = useState<[number, number] | null>(null);
  const [status, setStatus] = useState<LocationStatus>("idle");

  /** The position as [lng, lat], or null (no permission, location off, no fix in time). */
  const locate = async (): Promise<[number, number] | null> => {
    setStatus("locating");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setStatus("denied");
        return null;
      }
      // a fresh fix first (a remembered one may be from another place); the last known position
      // only when no fix comes in time (indoors, weak signal)
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), FIX_TIMEOUT_MS)),
      ]);
      const position = fresh ?? (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }));
      if (!position) {
        setStatus("error");
        return null;
      }
      const found: [number, number] = [position.coords.longitude, position.coords.latitude];
      setPoint(found);
      setStatus("idle");
      return found;
    } catch {
      setStatus("error");
      return null;
    }
  };

  return { point, status, locate, dismiss: () => setStatus("idle") };
}

export type MyLocation = ReturnType<typeof useMyLocation>;
