import { describe, expect, it } from "vitest";
import { loadReport, summarizeRun } from "./load.js";

const run = {
  requests: { total: 600, average: 20 },
  latency: { mean: 800, p50: 700, p90: 1200, p97_5: 1500, p99: 1900, max: 2300 },
  duration: 30,
  connections: 20,
  errors: 0,
  timeouts: 0,
  non2xx: 3,
  "2xx": 597,
};

describe("load test report", () => {
  it("keeps the numbers of the run", () => {
    expect(summarizeRun(run)).toMatchObject({
      connections: 20,
      requests: 600,
      requestsPerSec: 20,
      ok2xx: 597,
      non2xx: 3,
      latencyMs: { p50: 700, p97_5: 1500 },
    });
  });

  it("writes the table, checks the 2-second goal and warns about non-2xx answers", () => {
    const text = loadReport(summarizeRun(run), "http://localhost:3000", "2026-11-08");
    expect(text).toContain("20 паралельних користувачів");
    expect(text).toContain("| Запитів за секунду | 20.0 |");
    expect(text).toContain("p97,5 вкладається в 2 с");
    expect(text).toContain("429");
    const slow = loadReport(
      summarizeRun({ ...run, latency: { ...run.latency, p97_5: 2600 } }),
      "u",
      "d",
    );
    expect(slow).toContain("перевищує 2 с");
  });

  it("no warning when everything is 2xx", () => {
    const text = loadReport(summarizeRun({ ...run, non2xx: 0, "2xx": 600 }), "u", "d");
    expect(text).not.toContain("Увага");
  });
});
