import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchMe, login, logout, type AuthUser } from "./accountApi";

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
    onSuccess: () => queryClient.resetQueries(),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => queryClient.resetQueries(),
  });
}
