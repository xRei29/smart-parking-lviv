import { createAccountApi, createApiClient, createPublicApi } from "@smart-parking/shared";
import { apiBaseUrl } from "./config";
import { tokenStore } from "./tokenStore";

export const apiClient = createApiClient({ baseUrl: apiBaseUrl(), tokens: tokenStore });
export const accountApi = createAccountApi(apiClient);
export const publicApi = createPublicApi(apiClient);
