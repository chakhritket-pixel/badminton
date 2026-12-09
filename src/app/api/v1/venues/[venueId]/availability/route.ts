import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/modules/auth/session";
import { query } from "@/db";
import { expireStaleHolds } from "@/modules/booking/booking.service";
import { getVenueAvailabilityMatrix } from "@/modules/venue/venue.service";
import { handleApiError } from "@/shared/http";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ venueId: string }> }
) {
  try {
    const { venueId } = await context.params;
    const todayBkk = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const dateStr = req.nextUrl.searchParams.get("date") ?? todayBkk;

    if (process.env.COURTBOOK_PREVIEW === "1" && await getSessionUser()) await expireStaleHolds();
    const matrix = await getVenueAvailabilityMatrix(venueId, dateStr);
    if (!matrix) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "ไม่พบสนามนี้" } },
        { status: 404 }
      );
    }

    const addonsRes = await query<{
      id: string;
      name: string;
      unit_label: string;
      price_satang: string;
    }>(
      `SELECT id, name, unit_label, price_satang::text
       FROM venue_addons WHERE venue_id = $1 AND is_active = TRUE`,
      [venueId]
    );

    return NextResponse.json({
      ...matrix,
      addons: addonsRes.rows.map((a) => ({
        id: a.id,
        name: a.name,
        unitLabel: a.unit_label,
        priceSatang: Number(a.price_satang),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
