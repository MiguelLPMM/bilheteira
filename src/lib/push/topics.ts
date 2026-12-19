/** Notification topics a person can turn off (profiles.push_muted). */
export const PUSH_TOPICS = ["seats", "listed", "new_session", "swaps", "group_invite", "reminder"] as const;
export type PushTopic = (typeof PUSH_TOPICS)[number];

/** The topic of a notification kind (null: always sent, e.g. a test). */
export function topicOf(kind: string): PushTopic | null {
  if (kind.startsWith("seat_")) return "seats";
  if (kind.startsWith("swap_")) return "swaps";
  return (PUSH_TOPICS as readonly string[]).includes(kind) ? (kind as PushTopic) : null;
}
