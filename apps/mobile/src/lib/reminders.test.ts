import { describe, expect, it } from "vitest";
import { remindersFor } from "./reminders";

const now = new Date("2026-11-20T12:00:00Z");

describe("remindersFor", () => {
  it("plans one reminder 10 minutes before the end and one at the end", () => {
    const list = remindersFor({ id: 7, paidUntil: "2026-11-20T14:00:00Z" }, now);
    expect(list.map((r) => [r.kind, r.at.toISOString()])).toEqual([
      ["expiring", "2026-11-20T13:50:00.000Z"],
      ["expired", "2026-11-20T14:00:00.000Z"],
    ]);
    expect(list[0]!.id).toBe("session-7-expiring");
  });
  it("skips the first reminder when less than 10 minutes are left", () => {
    const list = remindersFor({ id: 7, paidUntil: "2026-11-20T12:05:00Z" }, now);
    expect(list.map((r) => r.kind)).toEqual(["expired"]);
  });
  it("plans nothing for a session that has already run out", () => {
    expect(remindersFor({ id: 7, paidUntil: "2026-11-20T11:00:00Z" }, now)).toEqual([]);
  });
});
