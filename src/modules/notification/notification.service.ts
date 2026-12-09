import { query } from "@/db";

export type NotificationTemplate =
  | "BOOKING_CONFIRMED"
  | "BOOKING_CANCELLED"
  | "BOOKING_REMINDER_1H"
  | "OWNER_NEW_BOOKING"
  | "MATCH_JOINED"
  | "REVIEW_REQUEST";

export async function sendNotification(params: {
  userId: string;
  channel: "LINE_OA" | "EMAIL";
  templateCode: NotificationTemplate;
  referenceId?: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const mode =
    process.env.COURTBOOK_PREVIEW === "1"
      ? "MOCK"
      : params.channel === "LINE_OA"
        ? process.env.LINE_MODE ?? "MOCK"
        : process.env.EMAIL_MODE ?? "MOCK";

  try {
    if (mode === "MOCK") {
      console.log(
        `[Notification:${params.channel}:MOCK] to=${params.userId} template=${params.templateCode}`,
        JSON.stringify(params.payload)
      );
    } else if (
      params.channel === "LINE_OA" &&
      process.env.LINE_MESSAGING_ACCESS_TOKEN
    ) {
      const userRes = await query<{ line_user_id: string | null }>(
        "SELECT line_user_id FROM users WHERE id = $1",
        [params.userId]
      );
      const lineUserId = userRes.rows[0]?.line_user_id;
      if (lineUserId) {
        await fetch("https://api.line.me/v2/bot/message/push", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.LINE_MESSAGING_ACCESS_TOKEN}`,
          },
          body: JSON.stringify({
            to: lineUserId,
            messages: [
              {
                type: "text",
                text: `[CourtBook] ${params.templateCode}: ${String(params.payload.summary ?? "")}`,
              },
            ],
          }),
        });
      }
    }

    await query(
      `INSERT INTO notification_logs (user_id, channel, template_code, reference_id, status, sent_at)
       VALUES ($1, $2, $3, $4, 'SENT', NOW())`,
      [params.userId, params.channel, params.templateCode, params.referenceId ?? null]
    );
  } catch (err) {
    await query(
      `INSERT INTO notification_logs (user_id, channel, template_code, reference_id, status, error_message)
       VALUES ($1, $2, $3, $4, 'FAILED', $5)`,
      [
        params.userId,
        params.channel,
        params.templateCode,
        params.referenceId ?? null,
        err instanceof Error ? err.message : "Unknown notification error",
      ]
    ).catch(() => {});
  }
}
