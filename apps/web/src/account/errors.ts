// Maps API errors to the texts shown to the driver. Unknown errors get a generic text.
import { ApiRequestError } from "../api";

const BY_CODE: Record<string, string> = {
  no_vehicle: "errors.noVehicle",
  session_active: "errors.sessionActive",
  site_is_free: "errors.siteIsFree",
  vehicle_exists: "errors.vehicleExists",
  vehicle_taken: "errors.vehicleTaken",
  vehicle_limit: "errors.vehicleLimit",
  invalid_plate: "errors.invalidPlate",
  already_paid: "errors.alreadyPaid",
  payment_in_progress: "errors.paymentInProgress",
  nothing_to_pay: "errors.nothingToPay",
  unauthorized: "errors.unauthorized",
  not_found: "errors.notFound",
  invalid_credentials: "errors.invalidCredentials",
  forbidden: "errors.forbidden",
  no_violation: "errors.noViolation",
  fine_exists: "errors.fineExists",
  overlapping_windows: "errors.overlappingWindows",
  invalid_request: "errors.invalidRequest",
};

/** i18n key of the message for an error. */
export function errorKey(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 0) return "errors.network";
    if (error.status === 429) return "errors.rateLimit";
    return BY_CODE[error.code] ?? "errors.generic";
  }
  return "errors.generic";
}
