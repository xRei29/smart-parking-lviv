export type Role = "driver" | "inspector" | "admin";

/** Where a signed-in user starts: each role has its own part of the app. */
export function homeFor(role: Role): "/(tabs)" | "/(inspector)" | "/staff-site" {
  switch (role) {
    case "driver":
      return "/(tabs)";
    case "inspector":
      return "/(inspector)";
    default:
      // the administrator works on the website
      return "/staff-site";
  }
}
