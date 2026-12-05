import {
  createAccountApi,
  createApiClient,
  createInspectorApi,
  createPublicApi,
} from "@smart-parking/shared";
import { getServerUrl } from "./serverUrl";
import { tokenStore } from "./tokenStore";

export const apiClient = createApiClient({ baseUrl: getServerUrl, tokens: tokenStore });
export const accountApi = createAccountApi(apiClient);
export const publicApi = createPublicApi(apiClient);
export const inspectorApi = createInspectorApi(apiClient);
