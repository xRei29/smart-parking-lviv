// CSV tables and SVG charts for the results (no dependencies: the files are plain text).

const escapeXml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function csvCell(value: string | number | boolean | null): string {
  if (value === null) return "";
  if (typeof value === "number")
    return Number.isFinite(value) ? String(Math.round(value * 1e6) / 1e6) : "";
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 style CSV. Numbers are rounded to 6 digits; NaN and Infinity become empty cells. */
export function toCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | boolean | null)[])[],
): string {
  return [headers.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\n") + "\n";
}

/** Distinct colors that stay apart in print; every chart also writes the numbers on the bars. */
export const PALETTE = ["#2563eb", "#d97706", "#059669", "#7c3aed", "#dc2626"];

const WIDTH = 720;
const HEIGHT = 420;
const MARGIN = { top: 56, right: 24, bottom: 64, left: 72 };

/** A "nice" upper bound for an axis: 1, 2, 2.5, 5 or 10 times a power of ten. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * power) return step * power;
  return 10 * power;
}

const fmt = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(Math.abs(n) < 10 ? 2 : 1);

function frame(title: string, description: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-labelledby="t d" font-family="system-ui, Segoe UI, sans-serif">
<title id="t">${escapeXml(title)}</title>
<desc id="d">${escapeXml(description)}</desc>
<rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>
<text x="${WIDTH / 2}" y="28" text-anchor="middle" font-size="17" font-weight="700" fill="#111827">${escapeXml(title)}</text>
${body}
</svg>
`;
}

function yAxis(max: number, yLabel: string): string {
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const lines: string[] = [];
  for (let i = 0; i <= 5; i++) {
    const value = (max * i) / 5;
    const y = HEIGHT - MARGIN.bottom - (plotHeight * i) / 5;
    lines.push(
      `<line x1="${MARGIN.left}" x2="${WIDTH - MARGIN.right}" y1="${y}" y2="${y}" stroke="#e5e7eb"/>`,
      `<text x="${MARGIN.left - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="#4b5563">${fmt(value)}</text>`,
    );
  }
  lines.push(
    `<text transform="rotate(-90 18 ${HEIGHT / 2})" x="18" y="${HEIGHT / 2}" text-anchor="middle" font-size="13" fill="#374151">${escapeXml(yLabel)}</text>`,
  );
  return lines.join("\n");
}

export interface BarChart {
  title: string;
  description: string;
  yLabel: string;
  labels: string[];
  values: number[];
  /** Half-width of the 95% confidence interval for each bar (optional). */
  errors?: number[];
}

/** A bar chart with the value written above every bar and optional error bars. */
export function barChartSvg(chart: BarChart): string {
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const tops = chart.values.map((v, i) => (Number.isFinite(v) ? v + (chart.errors?.[i] ?? 0) : 0));
  const max = niceMax(Math.max(...tops, 0));
  const slot = plotWidth / chart.values.length;
  const barWidth = Math.min(96, slot * 0.6);
  const yOf = (v: number) => HEIGHT - MARGIN.bottom - (plotHeight * v) / max;

  const bars = chart.values.map((value, i) => {
    const x = MARGIN.left + slot * i + (slot - barWidth) / 2;
    const cx = x + barWidth / 2;
    const color = PALETTE[i % PALETTE.length]!;
    if (!Number.isFinite(value)) {
      return `<text x="${cx}" y="${HEIGHT - MARGIN.bottom - 6}" text-anchor="middle" font-size="12" fill="#6b7280">немає даних</text>`;
    }
    const error = chart.errors?.[i] ?? 0;
    const parts = [
      `<rect x="${x}" y="${yOf(value)}" width="${barWidth}" height="${HEIGHT - MARGIN.bottom - yOf(value)}" fill="${color}"/>`,
    ];
    if (error > 0) {
      parts.push(
        `<line x1="${cx}" x2="${cx}" y1="${yOf(value + error)}" y2="${yOf(Math.max(0, value - error))}" stroke="#111827" stroke-width="2"/>`,
        `<line x1="${cx - 6}" x2="${cx + 6}" y1="${yOf(value + error)}" y2="${yOf(value + error)}" stroke="#111827" stroke-width="2"/>`,
        `<line x1="${cx - 6}" x2="${cx + 6}" y1="${yOf(Math.max(0, value - error))}" y2="${yOf(Math.max(0, value - error))}" stroke="#111827" stroke-width="2"/>`,
      );
    }
    parts.push(
      `<text x="${cx}" y="${yOf(value + error) - 6}" text-anchor="middle" font-size="13" font-weight="600" fill="#111827">${fmt(value)}</text>`,
    );
    return parts.join("\n");
  });

  const labels = chart.labels.map(
    (label, i) =>
      `<text x="${MARGIN.left + slot * i + slot / 2}" y="${HEIGHT - MARGIN.bottom + 22}" text-anchor="middle" font-size="13" fill="#111827">${escapeXml(label)}</text>`,
  );

  return frame(
    chart.title,
    chart.description,
    [
      yAxis(max, chart.yLabel),
      `<line x1="${MARGIN.left}" x2="${WIDTH - MARGIN.right}" y1="${HEIGHT - MARGIN.bottom}" y2="${HEIGHT - MARGIN.bottom}" stroke="#374151"/>`,
      ...bars,
      ...labels,
    ].join("\n"),
  );
}

export interface LineChart {
  title: string;
  description: string;
  xLabel: string;
  yLabel: string;
  series: { name: string; points: { x: number; y: number }[] }[];
}

/** Lines with markers and a legend; the x values are shown as tick labels. */
export function lineChartSvg(chart: LineChart): string {
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const xs = [...new Set(chart.series.flatMap((s) => s.points.map((p) => p.x)))].sort(
    (a, b) => a - b,
  );
  const max = niceMax(
    Math.max(...chart.series.flatMap((s) => s.points.map((p) => p.y)).filter(Number.isFinite), 0),
  );
  const xOf = (x: number) =>
    MARGIN.left + (xs.length === 1 ? plotWidth / 2 : (plotWidth * xs.indexOf(x)) / (xs.length - 1));
  const yOf = (y: number) => HEIGHT - MARGIN.bottom - (plotHeight * y) / max;

  const lines = chart.series.map((series, i) => {
    const color = PALETTE[i % PALETTE.length]!;
    const points = series.points.filter((p) => Number.isFinite(p.y));
    const path = points.map((p) => `${xOf(p.x)},${yOf(p.y)}`).join(" ");
    const dots = points.map(
      (p) => `<circle cx="${xOf(p.x)}" cy="${yOf(p.y)}" r="4" fill="${color}"/>`,
    );
    return `<polyline points="${path}" fill="none" stroke="${color}" stroke-width="2.5"/>\n${dots.join("\n")}`;
  });

  const ticks = xs.map(
    (x) =>
      `<text x="${xOf(x)}" y="${HEIGHT - MARGIN.bottom + 20}" text-anchor="middle" font-size="12" fill="#111827">${fmt(x)}</text>`,
  );

  const legend = chart.series.map((series, i) => {
    const y = MARGIN.top - 4 + i * 0; // legend sits in one row under the title
    const x = MARGIN.left + i * 170;
    const color = PALETTE[i % PALETTE.length]!;
    return `<rect x="${x}" y="${y - 20}" width="14" height="14" fill="${color}"/><text x="${x + 20}" y="${y - 8}" font-size="13" fill="#111827">${escapeXml(series.name)}</text>`;
  });

  return frame(
    chart.title,
    chart.description,
    [
      yAxis(max, chart.yLabel),
      `<line x1="${MARGIN.left}" x2="${WIDTH - MARGIN.right}" y1="${HEIGHT - MARGIN.bottom}" y2="${HEIGHT - MARGIN.bottom}" stroke="#374151"/>`,
      ...lines,
      ...ticks,
      `<text x="${MARGIN.left + plotWidth / 2}" y="${HEIGHT - 14}" text-anchor="middle" font-size="13" fill="#374151">${escapeXml(chart.xLabel)}</text>`,
      ...legend,
    ].join("\n"),
  );
}
