import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchMe, loginAsDriver, logout } from "./accountApi";

/** The signed-in user (null = nobody; undefined while loading). */
export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 60_000 });
}

/** Demo sign-in as the driver. Everything cached for the previous user is dropped. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: loginAsDriver,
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
