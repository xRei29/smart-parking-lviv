import { scheduleText, zoneLabel } from "@smart-parking/shared";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ParkingOrder } from "../account/ParkingOrder";
import type { SiteFeature } from "../api";
import { capacityNote, formatPercent, occupancyLevel, paidNowText, siteTitle } from "./siteInfo";

interface Props {
  site: SiteFeature;
  onClose: () => void;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular leading-tight">{children}</dd>
    </div>
  );
}

/** The card of the selected site: price first, then how busy it is, then the facts. */
export function SiteDetails({ site, onClose }: Props) {
  const { t } = useTranslation();
  const p = site.properties;
  const { title, subtitle } = siteTitle(p);
  const percent = formatPercent(p.occupancy);
  const level = occupancyLevel(p.occupancy);
  const paidNow = paidNowText(p);
  const paid = p.zone !== null;

  return (
    <section aria-labelledby="site-title" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2">
            {paid ? (
              <>
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: p.color ?? undefined }}
                />
                {zoneLabel(p.zone, p.zoneName, t)}
              </>
            ) : (
              t("site.free")
            )}
          </p>
          <h2 id="site-title" className="mt-0.5 text-lg font-bold leading-snug">
            {title}
          </h2>
          {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("site.close")}
          className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted"
        >
          <X aria-hidden="true" size={20} />
        </button>
      </div>

      <div className="flex items-baseline justify-between gap-3 border-y border-line py-2">
        <p className="font-display text-2xl font-extrabold tabular">
          {p.rateUahPerHour === null
            ? t("site.free")
            : t("legend.perHour", { rate: p.rateUahPerHour })}
        </p>
        {paidNow && <p className="text-sm text-ink-muted">{paidNow}</p>}
      </div>

      {percent && (
        <div>
          <p className="flex items-baseline justify-between gap-2 text-xs">
            <span className="eyebrow">{t("site.occupancy")}</span>
            <span className="font-semibold tabular">
              {percent}
              {level && <span className="ml-1.5 font-normal text-ink-muted">{level}</span>}
            </span>
          </p>
          <div
            role="img"
            aria-label={percent}
            className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-line"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: percent }}
            />
          </div>
          {p.liveSessions > 0 && (
            <p className="mt-1 text-xs text-ink-muted">
              {t("site.liveSessions", { n: p.liveSessions })}
            </p>
          )}
        </div>
      )}

      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
        <Fact label={t("site.capacity")}>{p.capacity}</Fact>
        <Fact label={t("site.disabled")}>{p.capacityDisabled}</Fact>
        {p.evPlaces > 0 && <Fact label={t("site.ev")}>{p.evPlaces}</Fact>}
      </dl>
      <div className="-mt-1 space-y-0.5 text-xs text-ink-muted">
        <p>
          {t("site.capacity")}: {capacityNote(p.quality)}
        </p>
        {p.scheduleText && (
          <p>
            {t("site.schedule")}: {scheduleText(p.scheduleText, t)} · {t("site.scheduleFree")}
          </p>
        )}
      </div>

      {/* A parking session makes sense only where there is a tariff. */}
      {paid && (
        <div className="border-t border-line pt-3">
          <ParkingOrder siteId={p.id} />
        </div>
      )}
    </section>
  );
}
