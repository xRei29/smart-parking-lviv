import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { representativePoint, type ParkingSession, type SiteFeature } from "@smart-parking/shared";
import { accountApi, publicApi } from "./api";
import { useMe } from "./auth";
import { leaveParking } from "./leave";

/** A clock that ticks every second; the countdown is local, so it works without internet. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The running sessions of a signed-in driver (the same query as the "Session" tab). */
export function useActiveSessions() {
  const me = useMe();
  return useQuery({
    queryKey: ["sessions", "active"],
    queryFn: accountApi.fetchActiveSessions,
    enabled: me.data?.role === "driver",
    refetchInterval: 30_000,
  });
}

/** The site of a session and the point where the car stands (its middle), for the map marker. */
export function useParkedSite(session: ParkingSession | null): {
  site: SiteFeature | null;
  point: [number, number] | null;
} {
  const site = useQuery({
    queryKey: ["site", session?.site.id],
    queryFn: () => publicApi.fetchSite(session!.site.id),
    enabled: session !== null,
    staleTime: 60_000,
  });
  if (!session || !site.data) return { site: null, point: null };
  const [lng, lat] = representativePoint(site.data.geometry);
  const point: [number, number] | null = lng === undefined || lat === undefined ? null : [lng, lat];
  return { site: site.data, point };
}

/**
 * "I have left" for one session. While paid time is still left it asks first (the money for it is
 * not returned); after the time is over one tap is enough.
 */
export function useLeave(session: ParkingSession, onLeft?: () => void) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const stop = useMutation({
    mutationFn: () => leaveParking(queryClient, session.id),
    onSuccess: onLeft,
  });
  const leave = () => {
    if (new Date(session.paidUntil).getTime() <= Date.now()) {
      stop.mutate();
      return;
    }
    Alert.alert(t("session.stop"), t("session.stopWarning"), [
      { text: t("pay.cancel"), style: "cancel" },
      { text: t("session.stopConfirm"), style: "destructive", onPress: () => stop.mutate() },
    ]);
  };
  return { leave, leaving: stop.isPending, failed: stop.isError };
}
