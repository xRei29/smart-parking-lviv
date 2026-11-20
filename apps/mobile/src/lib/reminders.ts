/** Minutes before the end of the paid time when the first reminder comes. */
export const REMIND_BEFORE_MIN = 10;

export interface Reminder {
  /** Stable id: the same session and kind always give the same id. */
  id: string;
  kind: "expiring" | "expired";
  sessionId: number;
  /** When the phone shows it. */
  at: Date;
}

/**
 * The local reminders of one session: 10 minutes before the paid time ends and at the end.
 * Moments already in the past are left out (a reminder for "now" would only be noise).
 */
export function remindersFor(session: { id: number; paidUntil: string }, now: Date): Reminder[] {
  const end = new Date(session.paidUntil).getTime();
  const all: Reminder[] = [
    {
      id: `session-${session.id}-expiring`,
      kind: "expiring",
      sessionId: session.id,
      at: new Date(end - REMIND_BEFORE_MIN * 60_000),
    },
    {
      id: `session-${session.id}-expired`,
      kind: "expired",
      sessionId: session.id,
      at: new Date(end),
    },
  ];
  return all.filter((r) => r.at.getTime() > now.getTime());
}
