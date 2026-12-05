import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import type { LoginResponse } from "@smart-parking/shared";
import { accountApi } from "./api";

/** The signed-in user: `undefined` while loading, `null` for a guest. */
export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: accountApi.fetchMe });
}

/** After a sign-in without a second step the screens ask the server for their data again. */
function useAfterSignIn() {
  const queryClient = useQueryClient();
  return (result: LoginResponse) => (result.requires2fa ? undefined : queryClient.resetQueries());
}

export function useSignIn() {
  const afterSignIn = useAfterSignIn();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      accountApi.loginWithPassword(input.email, input.password),
    onSuccess: afterSignIn,
  });
}

/** The inspector's demo account: a password, then the code of the authenticator app if it is on. */
export function useStaffSignIn() {
  const afterSignIn = useAfterSignIn();
  return useMutation({
    mutationFn: (password: string) => accountApi.login("inspector", password),
    onSuccess: afterSignIn,
  });
}

/** The second step of a staff sign-in. */
export function useVerifyTwoFactor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { challengeToken: string; code: string }) =>
      accountApi.verifyTwoFactor(input.challengeToken, input.code),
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
