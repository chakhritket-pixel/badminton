import { withTransaction } from "@/db";
import { AppError } from "@/shared/errors";

export async function createVerifiedReview(params: {
  bookingId: string;
  playerId: string;
  overallRating: number;
  courtQualityRating?: number;
  lightingRating?: number;
  cleanlinessRating?: number;
  serviceRating?: number;
  comment?: string;
}) {
  return withTransaction(async (client) => {
    const bRes = await client.query<{
      id: string;
      venue_id: string;
      player_id: string;
      status: string;
      booking_end_at: Date;
    }>("SELECT id, venue_id, player_id, status, booking_end_at FROM bookings WHERE id = $1 FOR UPDATE", [
      params.bookingId,
    ]);
    const booking = bRes.rows[0];
    if (!booking) throw new AppError("BOOKING_NOT_FOUND", "ไม่พบใบจอง", 404);
    if (booking.player_id !== params.playerId) {
      throw new AppError("FORBIDDEN", "คุณไม่สามารถรีวิวใบจองของผู้อื่นได้", 403);
    }
    if (booking.status !== "COMPLETED") {
      throw new AppError(
        "BOOKING_NOT_COMPLETED",
        "สามารถรีวิวได้เฉพาะการจองที่ใช้งานเสร็จสิ้นแล้ว (Verified Review) เท่านั้น",
        400
      );
    }

    const daysSinceEnd = (Date.now() - new Date(booking.booking_end_at).getTime()) / 86_400_000;
    if (daysSinceEnd > 14) {
      throw new AppError("REVIEW_WINDOW_CLOSED", "เกินระยะเวลารีวิว 14 วันหลังใช้งานแล้ว", 400);
    }

    const revRes = await client.query<{ id: string }>(
      `INSERT INTO reviews (
         booking_id, venue_id, player_id, overall_rating,
         court_quality_rating, lighting_rating, cleanliness_rating, service_rating, comment
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        booking.id,
        booking.venue_id,
        params.playerId,
        params.overallRating,
        params.courtQualityRating ?? null,
        params.lightingRating ?? null,
        params.cleanlinessRating ?? null,
        params.serviceRating ?? null,
        params.comment ?? null,
      ]
    );

    await client.query(
      `UPDATE venues
       SET avg_rating = COALESCE((SELECT ROUND(AVG(overall_rating)::numeric, 2) FROM reviews WHERE venue_id = $1), 0),
           review_count = (SELECT COUNT(*)::int FROM reviews WHERE venue_id = $1),
           updated_at = NOW()
       WHERE id = $1`,
      [booking.venue_id]
    );

    return { reviewId: revRes.rows[0].id };
  });
}

export async function replyToReview(params: {
  reviewId: string;
  venueId: string;
  replyText: string;
}) {
  return withTransaction(async (client) => {
    const res = await client.query<{ id: string }>(
      `UPDATE reviews
       SET owner_reply = $1, owner_replied_at = NOW()
       WHERE id = $2 AND venue_id = $3 AND owner_reply IS NULL
       RETURNING id`,
      [params.replyText.trim(), params.reviewId, params.venueId]
    );
    if (!res.rows[0]) {
      throw new AppError("REPLY_FAILED", "ไม่พบรีวิวหรือสนามตอบกลับไปแล้ว", 400);
    }
    return { replied: true };
  });
}
