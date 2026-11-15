import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  fetchMe,
  login,
  loginWithPassword,
  logout,
  register,
  verifyTwoFactor,
  type AuthUser,
} from "./accountApi";

/** Public data (the map, sites, zones, addresses) does not depend on who is signed in. */
const PUBLIC_QUERIES = new Set(["map-style", "sites", "zones", "geocode"]);

/**
 * After signing in or out, everything that belongs to a user is dropped and loaded again.
 * The map data stays: resetting it would blank the map for a moment.
 */
export function resetUserQueries(queryClient: QueryClient): Promise<void> {
  return queryClient.resetQueries({
    predicate: (query) => !PUBLIC_QUERIES.has(String(query.queryKey[0])),
  });
}

/** The signed-in user (null = nobody; undefined while loading). */
export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 60_000 });
}

/** Demo sign-in. Everything cached for the previous user is dropped. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (credentials: { role: AuthUser["role"]; password?: string }) =>
      login(credentials.role, credentials.password),
    // With two-factor sign-in the password alone does not sign anyone in yet.
    onSuccess: (result) => (result.requires2fa ? undefined : resetUserQueries(queryClient)),
  });
}

/** The second step of the staff sign-in. */
export function useVerifyTwoFactor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { challengeToken: string; code: string }) =>
      verifyTwoFactor(input.challengeToken, input.code),
    onSuccess: () => resetUserQueries(queryClient),
  });
}

/** Sign-in with e-mail and password. */
export function useEmailLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (credentials: { email: string; password: string }) =>
      loginWithPassword(credentials.email, credentials.password),
    onSuccess: () => resetUserQueries(queryClient),
  });
}

/** Creates a driver account and signs it in. */
export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: register,
    onSuccess: () => resetUserQueries(queryClient),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => resetUserQueries(queryClient),
  });
}
