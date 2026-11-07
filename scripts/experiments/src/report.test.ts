import { describe, expect, it } from "vitest";
import { barChartSvg, lineChartSvg, niceMax, toCsv } from "./report.js";

describe("toCsv", () => {
  it("writes a header and rows, quoting text with commas and quotes", () => {
    const csv = toCsv(
      ["a", "b"],
      [
        [1, "x,y"],
        [2.5, 'say "hi"'],
      ],
    );
    expect(csv).toBe('a,b\n1,"x,y"\n2.5,"say ""hi"""\n');
  });

  it("rounds numbers and leaves NaN, Infinity and null empty", () => {
    expect(toCsv(["n"], [[1 / 3], [NaN], [Infinity], [null], [true]])).toBe(
      "n\n0.333333\n\n\n\ntrue\n",
    );
  });
});

describe("niceMax", () => {
  it("rounds up to a round number", () => {
    expect(niceMax(0.3)).toBe(0.5);
    expect(niceMax(7.4)).toBe(10);
    expect(niceMax(23)).toBe(25);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0)).toBe(1);
  });
});

describe("charts", () => {
  it("a bar chart has a title, a description, every label and every value", () => {
    const svg = barChartSvg({
      title: "Середня вартість",
      description: "Порівняння алгоритмів",
      yLabel: "грн",
      labels: ["B1", "B2 & <ін>", "B3"],
      values: [120, 95.5, NaN],
      errors: [5, 4, 0],
    });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<title");
    expect(svg).toContain("Середня вартість");
    expect(svg).toContain("Порівняння алгоритмів");
    expect(svg).toContain("B2 &amp; &lt;ін&gt;"); // text is escaped
    expect(svg).toContain(">120<");
    expect(svg).toContain(">95.5<");
    expect(svg).toContain("немає даних"); // a missing value is said in words
    expect(svg.match(/<rect/g)!.length).toBe(1 + 2); // background + two bars
  });

  it("a line chart draws every series and tick", () => {
    const svg = lineChartSvg({
      title: "Чутливість",
      description: "d",
      xLabel: "v",
      yLabel: "грн",
      series: [
        {
          name: "B3",
          points: [
            { x: 0.5, y: 10 },
            { x: 1.5, y: 20 },
            { x: 4, y: 40 },
          ],
        },
        {
          name: "B4",
          points: [
            { x: 0.5, y: 9 },
            { x: 1.5, y: 18 },
            { x: 4, y: 30 },
          ],
        },
      ],
    });
    expect(svg.match(/<polyline/g)!.length).toBe(2);
    expect(svg).toContain(">0.50<");
    expect(svg).toContain(">4<");
    expect(svg).toContain(">B3<");
  });
});
