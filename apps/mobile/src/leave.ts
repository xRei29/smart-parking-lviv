import type { QueryClient } from "@tanstack/react-query";
import { accountApi } from "./api";

/**
 * "I have left": ends the session so the place is free for others. The session lists and the map
 * (the number of cars and the occupancy of the site) are read again afterwards.
 */
export async function leaveParking(queryClient: QueryClient, sessionId: number): Promise<void> {
  await accountApi.stopSession(sessionId);
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["sessions"] }),
    queryClient.invalidateQueries({ queryKey: ["sites"] }),
    queryClient.invalidateQueries({ queryKey: ["site"] }),
  ]);
}
