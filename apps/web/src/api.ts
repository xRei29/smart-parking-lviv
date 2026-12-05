// The types of the API and the calls without sign-in. The code lives in the shared package (the
// Android app uses it too); here it is tied to the site: paths start with "/api", sessions use cookies.
import { createPublicApi } from "@smart-parking/shared";
import { apiClient } from "./account/apiClient";

export * from "@smart-parking/shared";

const publicApi = createPublicApi(apiClient);
export const { fetchHealth, fetchSites, fetchSite, fetchZones, fetchGeocode, postPlan } = publicApi;
