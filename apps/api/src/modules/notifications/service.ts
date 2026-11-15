import type { NotificationKind, NotificationsRepo } from "./repo.js";

export interface NotificationView {
  id: number;
  kind: NotificationKind;
  data: Record<string, unknown>;
  createdAt: string;
  read: boolean;
}

export interface NotificationsOverview {
  notifications: NotificationView[];
  unread: number;
}

/** A reminder comes this many minutes before the paid time ends. */
export const WARN_BEFORE_END_MIN = 10;
const LIST_LIMIT = 20;

export interface NotificationsService {
  /** Creates the reminders that are due now, then returns the list. */
  overview(userId: number): Promise<NotificationsOverview>;
  markAllRead(userId: number): Promise<void>;
  /** For other modules: an event that must be shown in the bell (for example autopay). */
  notify(
    userId: number,
    notification: { kind: NotificationKind; sessionId: number | null; data: object },
  ): Promise<void>;
}

export function createNotificationsService(deps: {
  repo: NotificationsRepo;
  now?: () => Date;
}): NotificationsService {
  const now = deps.now ?? (() => new Date());
  return {
    async overview(userId) {
      await deps.repo.createDue(userId, now(), { warnMin: WARN_BEFORE_END_MIN });
      const rows = await deps.repo.list(userId, LIST_LIMIT);
      return {
        notifications: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          data: row.data,
          createdAt: row.createdAt.toISOString(),
          read: row.readAt !== null,
        })),
        unread: rows.filter((row) => row.readAt === null).length,
      };
    },

    markAllRead: (userId) => deps.repo.markAllRead(userId, now()),

    notify: (userId, notification) => deps.repo.add(userId, notification),
  };
}
