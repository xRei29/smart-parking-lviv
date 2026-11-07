// Pure domain logic (tariffs, optimizer, shared types) lives here.
// This package must not depend on the database, React, or the network.

export const DOMAIN_PACKAGE = "@smart-parking/domain";

export * from "./parkingConfig.js";
export * from "./capacity.js";
export * from "./schedule.js";
export * from "./parkingTags.js";
export * from "./siteCapacity.js";
export * from "./occupancy.js";
export * from "./dayType.js";
export * from "./computeFee.js";
export * from "./distance.js";
export * from "./optimizer.js";
export * from "./planner.js";
export * from "./plate.js";
export * from "./fines.js";
