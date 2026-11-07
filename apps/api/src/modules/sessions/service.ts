import { computeFee, type FeeResult } from "@smart-parking/domain";
import { ApiError, notFound } from "../../errors.js";
import type { DataProtector } from "../../security/crypto.js";
import type { SessionRow, SessionsRepo, SiteTariff, SiteWithTariff } from "./repo.js";

export const MAX_QUOTE_MIN = 24 * 60;
export const HISTORY_LIMIT = 20;

export interface Quote {
  rateUahPerHour: number;
  billingStepMin: number;
  maxStayMin: number | null;
  startedAt: string;
  endsAt: string;
  paidMinutes: number;
  billedMinutes: number;
  feeUah: number;
  /** The whole stay split into paid and free stretches (the free night shows up here). */
  intervals: { from: string; to: string; paid: boolean }[];
}

export interface SiteSummary {
  id: number;
  name: string;
  address: string | null;
  zone: string | null;
  zoneName: string | null;
  rateUahPerHour: number | null;
}

export interface SessionView {
  id: number;
  vehicleId: number;
  plate: string;
  site: SiteSummary;
  status: "ACTIVE" | "COMPLETED";
  startedAt: string;
  stoppedAt: string | null;
  /** Final fee for a completed session; the fee so far for an active one. */
  feeUah: number;
  /** True once the fee has been paid. */
  paid: boolean;
  /** Fee breakdown up to now (active) or up to the stop (completed). */
  quote: Quote;
}

export interface SessionsService {
  start(
    userId: number,
    input: { siteId: number; vehicleId?: number | undefined },
  ): Promise<SessionView>;
  stop(userId: number, sessionId: number): Promise<SessionView>;
  active(userId: number): Promise<SessionView[]>;
  /** The latest completed sessions (to pay for unpaid ones and to see the history). */
  history(userId: number): Promise<SessionView[]>;
  quote(input: { siteId: number; durationMin: number; startAt?: Date | undefined }): Promise<{
    site: SiteSummary;
    quote: Quote;
  }>;
}

export function createSessionsService(deps: {
  repo: SessionsRepo;
  protector: DataProtector;
  now?: () => Date;
}): SessionsService {
  const now = deps.now ?? (() => new Date());

  const siteSummary = (s: SiteWithTariff): SiteSummary => ({
    id: s.siteId,
    name: s.name,
    address: s.address,
    zone: s.zone,
    zoneName: s.zoneName,
    rateUahPerHour: s.tariff?.rateUahPerHour ?? null,
  });

  function toQuote(tariff: SiteTariff, from: Date, to: Date, fee: FeeResult): Quote {
    return {
      rateUahPerHour: tariff.rateUahPerHour,
      billingStepMin: tariff.billingStepMin,
      maxStayMin: tariff.maxStayMin,
      startedAt: from.toISOString(),
      endsAt: to.toISOString(),
      paidMinutes: fee.paidMinutes,
      billedMinutes: fee.billedMinutes,
      feeUah: fee.feeUah,
      intervals: fee.intervals.map((i) => ({
        from: i.from.toISOString(),
        to: i.to.toISOString(),
        paid: i.paid,
      })),
    };
  }

  async function calculate(tariff: SiteTariff, from: Date, to: Date): Promise<Quote> {
    const holidays = new Set(await deps.repo.holidays());
    return toQuote(tariff, from, to, computeFee(tariff, from, to, holidays));
  }

  /** Paid sites only: a free site has no tariff and needs no session. */
  async function paidSite(siteId: number): Promise<SiteWithTariff & { tariff: SiteTariff }> {
    const site = await deps.repo.findSite(siteId);
    if (!site) throw notFound("Майданчик");
    if (!site.tariff) {
      throw new ApiError(422, "site_is_free", "На цьому майданчику паркування безкоштовне");
    }
    return site as SiteWithTariff & { tariff: SiteTariff };
  }

  async function view(row: SessionRow): Promise<SessionView> {
    // A completed session keeps the fee fixed at the moment of stopping.
    const to = row.stoppedAt ?? now();
    const tariff = row.tariff;
    const quote = tariff ? await calculate(tariff, row.startedAt, to) : null;
    if (!quote) throw new Error(`Session ${row.id} has no tariff`);
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      plate: deps.protector.decrypt(row.plateEnc),
      site: siteSummary(row),
      status: row.status,
      startedAt: row.startedAt.toISOString(),
      stoppedAt: row.stoppedAt?.toISOString() ?? null,
      feeUah: row.feeUah ?? quote.feeUah,
      paid: row.paid,
      quote,
    };
  }

  return {
    async start(userId, { siteId, vehicleId }) {
      const site = await paidSite(siteId);
      const resolved = await deps.repo.resolveVehicle(userId, vehicleId);
      if (resolved === null) {
        if (vehicleId !== undefined) throw notFound("Авто");
        throw new ApiError(409, "no_vehicle", "Спершу додайте авто в гараж і виберіть активне");
      }
      const created = await deps.repo.create({
        userId,
        vehicleId: resolved,
        siteId: site.siteId,
        startedAt: now(),
      });
      if (created.status === "busy") {
        throw new ApiError(409, "session_active", "Для цього авто вже є активна паркувальна сесія");
      }
      return view(created.session);
    },

    async stop(userId, sessionId) {
      const session = await deps.repo.get(sessionId);
      // Someone else's session looks like a missing one.
      if (!session || session.userId !== userId) throw notFound("Сесію");
      if (session.status === "COMPLETED") return view(session); // a repeated stop changes nothing

      const stoppedAt = now();
      const tariff = session.tariff;
      if (!tariff) throw new Error(`Session ${session.id} has no tariff`);
      const quote = await calculate(tariff, session.startedAt, stoppedAt);
      const done = await deps.repo.complete(session.id, stoppedAt, quote.feeUah);
      // Two stops at once: the loser reads the session the winner completed.
      return view(done ?? (await deps.repo.get(session.id))!);
    },

    async active(userId) {
      return Promise.all((await deps.repo.listActive(userId)).map(view));
    },

    async history(userId) {
      return Promise.all((await deps.repo.listCompleted(userId, HISTORY_LIMIT)).map(view));
    },

    async quote({ siteId, durationMin, startAt }) {
      const site = await paidSite(siteId);
      const from = startAt ?? now();
      const to = new Date(from.getTime() + durationMin * 60_000);
      return { site: siteSummary(site), quote: await calculate(site.tariff, from, to) };
    },
  };
}
