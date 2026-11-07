import { isValidPlate, normalizePlate } from "@smart-parking/domain";
import { ApiError, notFound } from "../../errors.js";
import type { DataProtector } from "../../security/crypto.js";
import type { VehicleRow, VehiclesRepo } from "./repo.js";

export const MAX_VEHICLES_PER_USER = 5;

export interface Vehicle {
  id: number;
  /** Normalized plate, Latin letters ("KA1234BM"). */
  plate: string;
  role: "OWNER" | "SHARED_DRIVER";
  active: boolean;
}

export interface VehiclesService {
  list(userId: number): Promise<Vehicle[]>;
  add(userId: number, plate: string): Promise<Vehicle>;
  activate(userId: number, vehicleId: number): Promise<Vehicle[]>;
}

export function createVehiclesService(deps: {
  repo: VehiclesRepo;
  protector: DataProtector;
}): VehiclesService {
  const present = (row: VehicleRow): Vehicle => ({
    id: row.id,
    plate: deps.protector.decrypt(row.plateEnc),
    role: row.role,
    active: row.active,
  });

  return {
    async list(userId) {
      return (await deps.repo.list(userId)).map(present);
    },

    async add(userId, plate) {
      if (!isValidPlate(plate)) {
        throw new ApiError(400, "invalid_plate", "Некоректний номерний знак");
      }
      if ((await deps.repo.list(userId)).length >= MAX_VEHICLES_PER_USER) {
        throw new ApiError(
          409,
          "vehicle_limit",
          `У гаражі може бути до ${MAX_VEHICLES_PER_USER} авто`,
        );
      }
      const normalized = normalizePlate(plate);
      const result = await deps.repo.add(
        userId,
        deps.protector.plateHash(normalized),
        deps.protector.encrypt(normalized),
      );
      // The message does not say whose car it is: that would leak who owns which plate.
      if (result.status === "duplicate") {
        throw new ApiError(409, "vehicle_exists", "Це авто вже є у вашому гаражі");
      }
      if (result.status === "taken") {
        throw new ApiError(409, "vehicle_taken", "Це авто вже зареєстроване іншим користувачем");
      }
      return present(result.vehicle);
    },

    async activate(userId, vehicleId) {
      if (!(await deps.repo.setActive(userId, vehicleId))) throw notFound("Авто");
      return (await deps.repo.list(userId)).map(present);
    },
  };
}
