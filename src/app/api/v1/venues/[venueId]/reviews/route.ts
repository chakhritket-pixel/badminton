import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/db";
import { handleApiError } from "@/shared/http";

const venueIdSchema = z.string().uuid();

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ venueId: string }> }
) {
  try {
    const { venueId: rawVenueId } = await context.params;
    const venueId = venueIdSchema.parse(rawVenueId);

    const venueRes = await query<{
      id: string;
      avg_rating: number;
      review_count: number;
    }>(
      `SELECT id, avg_rating::double precision AS avg_rating, review_count
       FROM venues
       WHERE id = $1`,
      [venueId]
    );

    const venue = venueRes.rows[0];
    if (!venue) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "ไม่พบสนามนี้" } },
        { status: 404 }
      );
    }

    const reviewsRes = await query<{
      id: string;
      booking_id: string;
      venue_id: string;
      player_id: string;
      display_name: string;
      overall_rating: number;
      court_quality_rating: number | null;
      lighting_rating: number | null;
      cleanliness_rating: number | null;
      service_rating: number | null;
      comment: string | null;
      owner_reply: string | null;
      owner_replied_at: Date | null;
      created_at: Date;
    }>(
      `SELECT
         r.id,
         r.booking_id,
         r.venue_id,
         r.player_id,
         u.display_name,
         r.overall_rating,
         r.court_quality_rating,
         r.lighting_rating,
         r.cleanliness_rating,
         r.service_rating,
         r.comment,
         r.owner_reply,
         r.owner_replied_at,
         r.created_at
       FROM reviews r
       JOIN users u ON u.id = r.player_id
       WHERE r.venue_id = $1
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [venueId]
    );

    return NextResponse.json({
      summary: {
        avgRating: Number(venue.avg_rating),
        reviewCount: venue.review_count,
      },
      reviews: reviewsRes.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
