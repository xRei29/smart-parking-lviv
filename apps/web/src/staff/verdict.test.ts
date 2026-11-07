import { describe, expect, it } from "vitest";
import "../i18n";
import { t } from "../i18n";
import { verdictView } from "./verdict";

describe("verdictView", () => {
  it("gives every verdict its own icon, word and color", () => {
    const views = (["PAID", "NOT_PAID", "NOT_REQUIRED"] as const).map(verdictView);
    expect(new Set(views.map((v) => v.icon)).size).toBe(3);
    expect(new Set(views.map((v) => v.textKey)).size).toBe(3);
    expect(new Set(views.map((v) => v.tone)).size).toBe(3);
  });

  it("every verdict has a Ukrainian word", () => {
    for (const verdict of ["PAID", "NOT_PAID", "NOT_REQUIRED"] as const) {
      const { textKey } = verdictView(verdict);
      expect(t(textKey), textKey).not.toBe(textKey);
    }
  });
});
