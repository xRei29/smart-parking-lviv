import { t } from "../i18n";

/** The place the driver wants to go to. Chosen by the user: by search or by a pin on the map. */
export interface Destination {
  lat: number;
  lng: number;
  label: string;
}

/** Destination for a click on the map: there is no address, so the label shows coordinates. */
export function destinationFromPoint(lat: number, lng: number): Destination {
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    label: t("destination.mapPoint", { lat: lat.toFixed(5), lng: lng.toFixed(5) }),
  };
}

export function destinationFromPlace(place: {
  lat: number;
  lng: number;
  label: string;
}): Destination {
  return { lat: place.lat, lng: place.lng, label: place.label };
}
