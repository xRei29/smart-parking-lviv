// The calls of a signed-in driver. The code lives in the shared package; here it gets the client
// of the site (cookies).
import { createAccountApi } from "@smart-parking/shared";
import { apiClient } from "./apiClient";

export * from "@smart-parking/shared";

const accountApi = createAccountApi(apiClient);
export const {
  fetchMe,
  logout,
  fetchVehicles,
  addVehicle,
  activateVehicle,
  fetchActiveSessions,
  fetchSessionHistory,
  createOrder,
  extendSession,
  stopSession,
  fetchQuote,
  fetchPayments,
  payTarget,
  fetchMyFines,
  login,
  verifyTwoFactor,
  fetchTwoFactor,
  startTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  loginWithPassword,
  register,
  fetchCards,
  saveCard,
  deleteCard,
  makeCardDefault,
  fetchNotifications,
  markNotificationsRead,
} = accountApi;
