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
  /** The sum of everything paid for this session. */
  feeUah: number;
  /** The paid time ends at this moment. */
  paidUntil: string;
  /** The paid time has run out, but the session was not stopped yet. */
  expired: boolean;
  /** What was bought: the paid and free stretches between the start and `paidUntil`. */
  quote: Quote;
}

export interface SessionsService {
  /** Ends the session now. The money for the unused time is not returned. */
  stop(userId: number, sessionId: number): Promise<SessionView>;
  active(userId: number): Promise<SessionView[]>;
  /** The latest completed sessions (to pay for unpaid ones and to see the history). */
  history(userId: number): Promise<SessionView[]>;
  quote(input: { siteId: number; durationMin: number; startAt?: Date | undefined }): Promise<{
    site: SiteSummary;
    quote: Quote;
  }>;
}

/** A session whose paid time ended this long ago is considered over (the car has left). */
export const EXPIRED_CLOSE_AFTER_MS = 30 * 60_000;

export function createSessionsService(deps: {
  repo: SessionsRepo;
  protector: DataProtector;
  /** Runs before the sessions are listed: adds paid time that was not added yet. */
  beforeList?: (userId: number) => Promise<void>;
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
    const tariff = row.tariff;
    if (!tariff || !row.paidUntil) throw new Error(`Session ${row.id} has no tariff or paid time`);
    const quote = await calculate(tariff, row.startedAt, row.paidUntil);
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      plate: deps.protector.decrypt(row.plateEnc),
      site: siteSummary(row),
      status: row.status,
      startedAt: row.startedAt.toISOString(),
      stoppedAt: row.stoppedAt?.toISOString() ?? null,
      feeUah: row.feeUah ?? 0,
      paidUntil: row.paidUntil.toISOString(),
      expired: row.status === "ACTIVE" && row.paidUntil.getTime() < now().getTime(),
      quote,
    };
  }

  return {
    async stop(userId, sessionId) {
      const session = await deps.repo.get(sessionId);
      // Someone else's session looks like a missing one.
      if (!session || session.userId !== userId) throw notFound("Сесію");
      if (session.status === "COMPLETED") return view(session); // a repeated stop changes nothing
      const done = await deps.repo.complete(session.id, now());
      // Two stops at once: the loser reads the session the winner completed.
      return view(done ?? (await deps.repo.get(session.id))!);
    },

    async active(userId) {
      await deps.beforeList?.(userId);
      await deps.repo.closeExpired(userId, new Date(now().getTime() - EXPIRED_CLOSE_AFTER_MS));
      return Promise.all((await deps.repo.listActive(userId)).map(view));
    },

    async history(userId) {
      await deps.beforeList?.(userId);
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
