import type { SiteFeature } from "../api";
import { useTranslation } from "react-i18next";
import { QuotePreview } from "../account/QuotePreview";
import { StartSessionButton } from "../account/StartSessionButton";
import {
  capacityNote,
  disabledSourceNote,
  formatPercent,
  occupancyLevel,
  paidNowText,
  priceText,
  siteTitle,
} from "./siteInfo";

interface Props {
  site: SiteFeature;
  onClose: () => void;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1.5 text-sm last:border-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

/** Details of the selected site: name, zone and tariff, places, simulated occupancy. */
export function SiteDetails({ site, onClose }: Props) {
  const { t } = useTranslation();
  const p = site.properties;
  const { title, subtitle } = siteTitle(p);
  const percent = formatPercent(p.occupancy);
  const level = occupancyLevel(p.occupancy);
  const paidNow = paidNowText(p);

  return (
    <section
      aria-labelledby="site-title"
      className="mb-4 rounded-card border-2 border-accent bg-surface-muted p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="site-title" className="text-base font-bold leading-snug">
            {title}
          </h2>
          {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
          <p className="mt-0.5 text-xs text-ink-muted">
            {p.source === "real" ? t("site.sourceOfficial") : t("site.sourceOsm")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("site.close")}
          className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-card text-xl"
        >
          ×
        </button>
      </div>

      <dl className="mt-2">
        <Row label={t("site.zone")}>
          {p.zone === null ? (
            t("site.free")
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 rounded-full"
                style={{ background: p.color ?? undefined }}
              />
              {p.zoneName}
            </span>
          )}
        </Row>
        <Row label={t("site.tariff")}>
          {priceText(p.rateUahPerHour)}
          {paidNow && <div className="text-xs font-normal text-ink-muted">{paidNow}</div>}
        </Row>
        {p.scheduleText && <Row label={t("site.schedule")}>{p.scheduleText}</Row>}
        <Row label={t("site.capacity")}>
          {p.capacity}
          <div className="text-xs font-normal text-ink-muted">{capacityNote(p.quality)}</div>
        </Row>
        <Row label={t("site.disabled")}>
          {p.capacityDisabled}
          <div className="text-xs font-normal text-ink-muted">
            {disabledSourceNote(p.sourceDisabled)}
          </div>
        </Row>
        {p.evPlaces > 0 && <Row label={t("site.ev")}>{p.evPlaces}</Row>}
        <Row label={t("site.occupancy")}>
          {percent ?? t("site.noOccupancy")}
          {level && <div className="text-xs font-normal">{level}</div>}
          {percent && (
            <div
              role="img"
              aria-label={`${percent}`}
              className="mt-1 h-2 w-28 overflow-hidden rounded-full bg-line"
            >
              <div className="h-full bg-accent" style={{ width: percent }} />
            </div>
          )}
          <div className="text-xs font-normal text-ink-muted">{t("site.occupancyDemo")}</div>
        </Row>
      </dl>
      {/* A parking session makes sense only where there is a tariff. */}
      {p.zone !== null && (
        <>
          <QuotePreview siteId={p.id} />
          <StartSessionButton siteId={p.id} />
        </>
      )}
    </section>
  );
}
