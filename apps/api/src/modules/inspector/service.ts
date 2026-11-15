import {
  escalationWindowStart,
  fineBaseAmount,
  fineDueAt,
  isPaidAt,
  isValidPlate,
  kyivTime,
  normalizePlate,
} from "@smart-parking/domain";
import { ApiError, notFound } from "../../errors.js";
import type { DataProtector } from "../../security/crypto.js";
import type { SiteWithTariff } from "../sessions/repo.js";
import type { InspectorRepo } from "./repo.js";

/** PAID: a session covers the car. NOT_PAID: it should be paid and is not. NOT_REQUIRED: free now. */
export type Verdict = "PAID" | "NOT_PAID" | "NOT_REQUIRED";

export interface CheckResult {
  plate: string;
  verdict: Verdict;
  /** False when nobody has registered this plate in the app. */
  vehicleRegistered: boolean;
  /** The site the check was made for, if the inspector chose one. */
  site: { id: number; name: string } | null;
  /** `paidUntil` is when the paid time ends; `expired` means it has already run out. */
  activeSessions: {
    siteId: number;
    siteName: string;
    startedAt: string;
    paidUntil: string;
    expired: boolean;
  }[];
  unpaidFines: number;
  /** Fines of this car in the last 12 months, and what a new fine would cost (grows with it). */
  priorFines: number;
  nextFineUah: number;
  checkedAt: string;
}

export interface IssuedFine {
  id: number;
  plate: string;
  site: { id: number; name: string };
  issuedAt: string;
  dueAt: string;
  amountUah: number;
  status: "ISSUED" | "PAID";
  note: string | null;
}

/** A car with an open session whose paid time has run out (what the inspector may fine). */
export interface ExpiredCar {
  sessionId: number;
  plate: string;
  startedAt: string;
  paidUntil: string;
  /** How many minutes ago the paid time ended. */
  overdueMin: number;
  /** A fine was already written for this car here after the paid time ended. */
  fined: boolean;
}

export interface InspectorService {
  /** Cars at a site that are past their paid time (only sessions the service knows about). */
  expired(siteId: number): Promise<{ site: { id: number; name: string }; cars: ExpiredCar[] }>;
  check(input: { plate: string; siteId?: number | undefined }): Promise<CheckResult>;
  issueFine(
    inspectorId: number,
    input: { plate: string; siteId: number; note?: string | undefined },
  ): Promise<IssuedFine>;
}

/** At most this many overdue cars are listed for a site. */
const EXPIRED_LIMIT = 50;

/** The same vehicle is not fined again for the same site within this time. */
const REPEAT_FINE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function createInspectorService(deps: {
  repo: InspectorRepo;
  protector: DataProtector;
  findSite: (siteId: number) => Promise<SiteWithTariff | null>;
  holidays: () => Promise<string[]>;
  now?: () => Date;
}): InspectorService {
  const now = deps.now ?? (() => new Date());

  function validPlate(plate: string): string {
    if (!isValidPlate(plate)) throw new ApiError(400, "invalid_plate", "Некоректний номерний знак");
    return normalizePlate(plate);
  }

  async function check(input: {
    plate: string;
    siteId?: number | undefined;
  }): Promise<CheckResult> {
    const plate = validPlate(input.plate);
    const at = now();
    const vehicleId = await deps.repo.findVehicle(deps.protector.plateHash(plate));
    const sessions = vehicleId === null ? [] : await deps.repo.activeSessions(vehicleId);
    const unpaidFines = vehicleId === null ? 0 : await deps.repo.unpaidFineCount(vehicleId);
    const priorFines =
      vehicleId === null
        ? 0
        : await deps.repo.countFinesSince(vehicleId, escalationWindowStart(at));

    let site: SiteWithTariff | null = null;
    if (input.siteId !== undefined) {
      site = await deps.findSite(input.siteId);
      if (!site) throw notFound("Майданчик");
    }

    let verdict: Verdict;
    if (site) {
      const holidays = new Set(await deps.holidays());
      const payable =
        site.tariff !== null && isPaidAt(site.tariff.paidWindows, kyivTime(at), holidays);
      if (!payable) verdict = "NOT_REQUIRED";
      else {
        // only paid time counts: a session whose time has run out does not cover the car
        const covered = sessions.some(
          (s) => s.siteId === site!.siteId && s.paidUntil.getTime() > at.getTime(),
        );
        verdict = covered ? "PAID" : "NOT_PAID";
      }
    } else {
      // Without a site the question is only "does this car have a running session".
      verdict = sessions.some((s) => s.paidUntil.getTime() > at.getTime()) ? "PAID" : "NOT_PAID";
    }

    return {
      plate,
      verdict,
      vehicleRegistered: vehicleId !== null,
      site: site ? { id: site.siteId, name: site.name } : null,
      activeSessions: sessions.map((s) => ({
        siteId: s.siteId,
        siteName: s.siteName,
        startedAt: s.startedAt.toISOString(),
        paidUntil: s.paidUntil.toISOString(),
        expired: s.paidUntil.getTime() <= at.getTime(),
      })),
      unpaidFines,
      priorFines,
      nextFineUah: fineBaseAmount(priorFines),
      checkedAt: at.toISOString(),
    };
  }

  return {
    check,

    async expired(siteId) {
      const site = await deps.findSite(siteId);
      if (!site) throw notFound("Майданчик");
      const at = now();
      // free parking has nothing to pay, so nothing can be overdue
      const rows = site.tariff ? await deps.repo.expiredAtSite(siteId, at, EXPIRED_LIMIT) : [];
      return {
        site: { id: site.siteId, name: site.name },
        cars: rows.map((row) => ({
          sessionId: row.sessionId,
          plate: deps.protector.decrypt(row.plateEnc),
          startedAt: row.startedAt.toISOString(),
          paidUntil: row.paidUntil.toISOString(),
          overdueMin: Math.max(0, Math.floor((at.getTime() - row.paidUntil.getTime()) / 60_000)),
          fined: row.fined,
        })),
      };
    },

    async issueFine(inspectorId, { plate, siteId, note }) {
      // The server checks again: a fine needs a real violation at that moment.
      const result = await check({ plate, siteId });
      if (result.verdict !== "NOT_PAID") {
        throw new ApiError(
          409,
          "no_violation",
          result.verdict === "PAID"
            ? "Авто оплачено, постанову виписати не можна"
            : "У цей час на цьому майданчику паркування безкоштовне",
        );
      }

      const issuedAt = now();
      const vehicleId = await deps.repo.ensureVehicle(
        deps.protector.plateHash(result.plate),
        deps.protector.encrypt(result.plate),
      );
      // The amount grows with the fines the car already has in the last 12 months.
      const priorFines = await deps.repo.countFinesSince(
        vehicleId,
        escalationWindowStart(issuedAt),
      );
      const fine = await deps.repo.createFine({
        vehicleId,
        inspectorId,
        siteId,
        issuedAt,
        dueAt: fineDueAt(issuedAt),
        amountUah: fineBaseAmount(priorFines),
        note: note?.trim() || null,
        since: new Date(issuedAt.getTime() - REPEAT_FINE_WINDOW_MS),
      });
      if (!fine) {
        throw new ApiError(
          409,
          "fine_exists",
          "Для цього авто на цьому майданчику вже є постанова",
        );
      }
      return {
        id: fine.id,
        plate: result.plate,
        site: { id: fine.siteId, name: fine.siteName },
        issuedAt: fine.issuedAt.toISOString(),
        dueAt: fine.dueAt.toISOString(),
        amountUah: fine.amountUah,
        status: fine.status,
        note: fine.note,
      };
    },
  };
}
