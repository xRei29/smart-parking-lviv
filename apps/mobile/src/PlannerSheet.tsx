import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import {
  MAX_STOPS,
  MAX_VALUE_PER_MIN,
  MAX_WALK_LIMIT_MIN,
  MIN_VALUE_PER_MIN,
  MIN_WALK_LIMIT_MIN,
  VALUE_PER_MIN_PRESETS,
  averageOccupancyPercent,
  clampWalkLimit,
  formatDateTime,
  groupColor,
  mapColors,
  planErrorKey,
  reasonText,
  roundUpToStep,
  walkLimitMeters,
  zoneLabel,
  type Plan,
  type ReasonFormat,
} from "@smart-parking/shared";
import { formatDuration, formatUah } from "./format";
import { OrderPanel } from "./OrderPanel";
import { useColors } from "./theme";
import { Button, ErrorText } from "./ui";
import type { Planner } from "./usePlanner";

const STEP_MS = 15 * 60_000;
/** Quick arrival times: in 30 minutes, in an hour, in two hours. */
const LATER_MIN = [30, 60, 120];

const FORMAT: ReasonFormat = {
  min: (minutes) => formatDuration(minutes),
  duration: formatDuration,
  uah: formatUah,
};

/**
 * The route planner, as on the site: the stops in the order of visiting with the time at each,
 * the arrival time, "my minute", how far to walk, and the result cards. The app has no slider and
 * no date picker built in, so the values change with buttons.
 */
export function PlannerSheet({
  planner,
  onResults,
  onAddMyLocation,
  locating = false,
}: {
  planner: Planner;
  /** Adds the place where the phone is as a stop. */
  onAddMyLocation?: () => void;
  locating?: boolean;
  /** The answer has come (or a card opened): where the results start, to scroll there. */
  onResults?: (y: number) => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const { stops, settings, changeSettings } = planner;

  const now = () => roundUpToStep(new Date(), 5);
  const setArrival = (time: Date) => changeSettings({ arrival: time < now() ? now() : time });
  const setValue = (value: number) =>
    changeSettings({
      valuePerMin: Math.min(MAX_VALUE_PER_MIN, Math.max(MIN_VALUE_PER_MIN, value)),
    });

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: c.text, fontWeight: "700" }}>{t("planner.stopsTitle")}</Text>
      {stops.length === 0 ? (
        <Text style={{ color: c.textMuted }}>{t("planner.none")}</Text>
      ) : (
        stops.map((stop, index) => (
          <View
            key={stop.id}
            style={{ borderColor: c.border, borderWidth: 1, borderRadius: 14, padding: 10, gap: 6 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: c.accent,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: c.accentInk, fontWeight: "800" }}>{index + 1}</Text>
              </View>
              <Text style={{ color: c.text, flex: 1, fontWeight: "600" }}>{stop.label}</Text>
              <IconButton
                label={t("planner.up", { label: stop.label })}
                disabled={index === 0}
                onPress={() => planner.move(stop.id, -1)}
              >
                ↑
              </IconButton>
              <IconButton
                label={t("planner.down", { label: stop.label })}
                disabled={index === stops.length - 1}
                onPress={() => planner.move(stop.id, 1)}
              >
                ↓
              </IconButton>
              <IconButton
                label={t("planner.remove", { label: stop.label })}
                onPress={() => planner.remove(stop.id)}
              >
                ✕
              </IconButton>
            </View>
            <Stepper
              title={t("planner.dwell")}
              value={formatDuration(stop.dwellMin)}
              lessLabel={t("planner.dwellLess", { label: stop.label })}
              moreLabel={t("planner.dwellMore", { label: stop.label })}
              onLess={() => planner.dwell(stop.id, -1)}
              onMore={() => planner.dwell(stop.id, 1)}
            />
          </View>
        ))
      )}

      {stops.length >= MAX_STOPS ? (
        <Text style={{ color: c.textMuted }}>{t("planner.limit")}</Text>
      ) : (
        <View style={{ gap: 6 }}>
          {stops.length > 0 && (
            <Text style={{ color: c.textMuted, fontSize: 13 }}>{t("planner.searchHint")}</Text>
          )}
          <Button
            title={t("planner.pick")}
            icon="map-outline"
            variant="ghost"
            onPress={planner.togglePicking}
          />
          {onAddMyLocation && (
            <Button
              title={t("planner.addMyLocation")}
              icon="locate"
              variant="ghost"
              loading={locating}
              onPress={onAddMyLocation}
            />
          )}
        </View>
      )}

      <Section title={t("planner.arrival")}>
        <Stepper
          value={formatDateTime(settings.arrival.toISOString())}
          lessLabel={t("planner.earlier")}
          moreLabel={t("planner.later")}
          onLess={() => setArrival(new Date(settings.arrival.getTime() - STEP_MS))}
          onMore={() => setArrival(new Date(settings.arrival.getTime() + STEP_MS))}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Chip title={t("planner.now")} onPress={() => setArrival(now())} />
          {LATER_MIN.map((minutes) => (
            <Chip
              key={minutes}
              title={t("planner.plus", { time: formatDuration(minutes) })}
              onPress={() => setArrival(new Date(now().getTime() + minutes * 60_000))}
            />
          ))}
        </View>
      </Section>

      <Section title={t("planner.value", { n: String(settings.valuePerMin).replace(".", ",") })}>
        <Stepper
          value={formatUah(settings.valuePerMin)}
          lessLabel={t("planner.valueLess")}
          moreLabel={t("planner.valueMore")}
          onLess={() => setValue(settings.valuePerMin - 0.5)}
          onMore={() => setValue(settings.valuePerMin + 0.5)}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {VALUE_PER_MIN_PRESETS.map((preset) => (
            <Chip
              key={preset.value}
              title={t(`planner.${preset.key}`)}
              on={settings.valuePerMin === preset.value}
              onPress={() => setValue(preset.value)}
            />
          ))}
        </View>
        <Text style={{ color: c.textMuted, fontSize: 12 }}>{t("planner.valueHint")}</Text>
      </Section>

      <Section title={t("planner.walkLimit", { n: settings.walkLimit })}>
        <Stepper
          value={formatDuration(settings.walkLimit)}
          lessLabel={t("planner.walkLess")}
          moreLabel={t("planner.walkMore")}
          lessDisabled={settings.walkLimit <= MIN_WALK_LIMIT_MIN}
          moreDisabled={settings.walkLimit >= MAX_WALK_LIMIT_MIN}
          onLess={() => changeSettings({ walkLimit: clampWalkLimit(settings.walkLimit - 1) })}
          onMore={() => changeSettings({ walkLimit: clampWalkLimit(settings.walkLimit + 1) })}
        />
        <Text style={{ color: c.textMuted, fontSize: 12 }}>
          {t("planner.walkLimitHint", { meters: walkLimitMeters(settings.walkLimit) })}
        </Text>
      </Section>

      <Button
        title={planner.finding ? t("planner.finding") : t("planner.find")}
        loading={planner.finding}
        disabled={stops.length === 0}
        onPress={planner.find}
      />

      {planner.error !== null && (
        <View style={{ gap: 8 }}>
          <ErrorText>{t(planErrorKey(planner.error))}</ErrorText>
          <Button title={t("plan.retry")} variant="ghost" onPress={planner.find} />
        </View>
      )}

      {planner.result && (
        <View onLayout={(event) => onResults?.(event.nativeEvent.layout.y)}>
          <PlanCards planner={planner} />
        </View>
      )}
    </View>
  );
}

/** Up to three cards (cheapest / balanced / closest). The chosen card is shown on the map. */
function PlanCards({ planner }: { planner: Planner }) {
  const { t } = useTranslation();
  const c = useColors();
  const result = planner.result!;

  if (result.plans.length === 0) {
    const reason = result.meta.reason ?? "no_feasible_parking";
    return <ErrorText>{t(`plan.empty.${reason}`)}</ErrorText>;
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: c.text, fontWeight: "700", fontSize: 16 }}>{t("plan.title")}</Text>
      {result.meta.degraded && <ErrorText>{t("plan.degraded")}</ErrorText>}
      {result.plans.map((plan) => (
        <PlanCard
          key={plan.label}
          plan={plan}
          selected={plan.label === planner.selectedLabel}
          onSelect={() => planner.selectLabel(plan.label)}
        />
      ))}
      <Text style={{ color: c.textMuted, fontSize: 12 }}>
        {t("plan.map")} · {t("plan.walkLimitUsed", { n: result.meta.walkLimitMin })}
      </Text>
    </View>
  );
}

function PlanCard({
  plan,
  selected,
  onSelect,
}: {
  plan: Plan;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const theme = c.dark ? "dark" : "light";
  return (
    <View
      style={{
        borderColor: selected ? c.accent : c.border,
        borderWidth: selected ? 2 : 1,
        borderRadius: 16,
        padding: 12,
        gap: 10,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={onSelect}
        style={{ gap: 2 }}
      >
        <Text style={{ color: c.text, fontWeight: "800", fontSize: 16 }}>
          {t(`plan.label.${plan.label}`)}
        </Text>
        <Text style={{ color: c.text }}>
          {t("plan.summary", {
            walk: formatDuration(plan.walkMinTotal),
            fee: formatUah(plan.feeUah),
            occupancy: averageOccupancyPercent(plan),
          })}
        </Text>
        <Text style={{ color: c.textMuted, fontSize: 12 }}>
          {t("plan.parkings", { n: plan.groups.length })} ·{" "}
          {t("plan.total", { cost: formatUah(plan.totalCostUah) })}
        </Text>
        {!selected && (
          <Text style={{ color: c.accent, fontWeight: "700", marginTop: 4 }}>
            {t("plan.select")}
          </Text>
        )}
      </Pressable>

      {selected &&
        plan.groups.map((group, index) => (
          <View
            key={`${group.parking.siteId}:${index}`}
            style={{ borderTopColor: c.border, borderTopWidth: 1, paddingTop: 10, gap: 4 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 5,
                  backgroundColor: groupColor(index, theme),
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: mapColors(theme).parkingMarkerText, fontWeight: "800" }}>
                  P
                </Text>
              </View>
              <Text style={{ color: c.text, fontWeight: "700", flex: 1 }}>
                {t("plan.parking", { n: index + 1, name: group.parking.name })}
              </Text>
            </View>
            <Text style={{ color: c.textMuted, fontSize: 13 }}>
              {group.parking.zoneName && group.parking.rateUahPerHour !== null
                ? t("plan.zone", {
                    zone: zoneLabel(group.parking.zone, group.parking.zoneName, t),
                    rate: formatUah(group.parking.rateUahPerHour),
                  })
                : t("plan.freeZone")}
              {" · "}
              {formatDuration(group.stayMin)}
            </Text>
            {group.why.map((reason, i) => (
              <Text key={`${reason.code}:${i}`} style={{ color: c.text, fontSize: 14 }}>
                • {reasonText(reason, (key, options) => t(key, options), FORMAT)}
              </Text>
            ))}
            {group.parking.zone !== null && (
              <View style={{ borderTopColor: c.border, borderTopWidth: 1, paddingTop: 10 }}>
                <OrderPanel siteId={group.parking.siteId} />
              </View>
            )}
          </View>
        ))}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: c.text, fontWeight: "700" }}>{title}</Text>
      {children}
    </View>
  );
}

/** "−  value  +" in one row, with an optional title on the left. */
function Stepper(props: {
  title?: string;
  value: string;
  lessLabel: string;
  moreLabel: string;
  lessDisabled?: boolean;
  moreDisabled?: boolean;
  onLess: () => void;
  onMore: () => void;
}) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {props.title !== undefined && (
        <Text style={{ color: c.textMuted, flex: 1 }}>{props.title}</Text>
      )}
      <IconButton label={props.lessLabel} disabled={props.lessDisabled} onPress={props.onLess}>
        −
      </IconButton>
      <Text
        accessibilityLiveRegion="polite"
        style={{
          color: c.text,
          fontWeight: "700",
          textAlign: "center",
          minWidth: 90,
          flex: props.title === undefined ? 1 : undefined,
        }}
      >
        {props.value}
      </Text>
      <IconButton label={props.moreLabel} disabled={props.moreDisabled} onPress={props.onMore}>
        +
      </IconButton>
    </View>
  );
}

function IconButton(props: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: string;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      style={{
        width: 40,
        height: 40,
        borderRadius: 12,
        borderColor: c.border,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
        opacity: props.disabled ? 0.3 : 1,
      }}
    >
      <Text style={{ color: c.text, fontSize: 18, fontWeight: "700" }}>{props.children}</Text>
    </Pressable>
  );
}

function Chip({ title, on, onPress }: { title: string; on?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on ?? false }}
      onPress={onPress}
      style={{
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: on ? c.accent : c.border,
        backgroundColor: on ? c.accent : "transparent",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: on ? c.accentInk : c.text, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}
