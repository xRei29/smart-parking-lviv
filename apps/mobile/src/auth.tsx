import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { accountApi } from "./api";

/** The signed-in user: `undefined` while loading, `null` for a guest. */
export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: accountApi.fetchMe });
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      accountApi.loginWithPassword(input.email, input.password),
    onSuccess: () => queryClient.resetQueries(),
  });
}

export function useDemoSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => accountApi.login("driver"),
    onSuccess: () => queryClient.resetQueries(),
  });
}

export function useSignUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: accountApi.register,
    onSuccess: () => queryClient.resetQueries(),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: accountApi.logout,
    onSettled: async () => {
      await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
      queryClient.clear();
      await queryClient.resetQueries();
    },
  });
}
