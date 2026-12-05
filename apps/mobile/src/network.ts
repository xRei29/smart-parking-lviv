import NetInfo from "@react-native-community/netinfo";
import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { serverAlive } from "./lib/serverAlive";
import { getServerUrl } from "./serverUrl";

let unsubscribe: (() => void) | null = null;

/**
 * "Online" must mean "our server answers", not "the internet works": the server runs on a computer
 * in the same Wi-Fi, and that network may have no way out to the internet at all (a hotspot, a
 * router without a provider). So NetInfo checks `GET /health` of the server instead of the
 * address of Google. Called at the start and every time the server address changes.
 *
 * `NetInfo.configure` stops every listener added before it, so the listener of react-query is
 * added here again, after each configuration.
 */
export function configureReachability(): void {
  NetInfo.configure({
    reachabilityUrl: `${getServerUrl()}/health`,
    reachabilityMethod: "GET",
    reachabilityTest: async (response) => serverAlive(response.status),
    reachabilityShortTimeout: 5_000,
    reachabilityLongTimeout: 15_000,
    reachabilityRequestTimeout: 8_000,
    reachabilityShouldRun: () => true,
    useNativeReachability: false,
  });
  unsubscribe?.();
  unsubscribe = NetInfo.addEventListener((state) => {
    onlineManager.setOnline(state.isConnected !== false && state.isInternetReachable !== false);
  });
  void NetInfo.refresh();
}

/** True while the server can be reached (as react-query sees it). */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
  );
}
