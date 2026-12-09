import { NextRequest, NextResponse } from "next/server";
import { query } from "@/db";
import { requireVenueRole } from "@/modules/auth/rbac";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

export async function GET(req: NextRequest) {
  try {
    const venueId = req.nextUrl.searchParams.get("venueId");
    if (!venueId) {
      throw new AppError("MISSING_VENUE_ID", "กรุณาระบุ venueId", 400);
    }

    // STRICT RBAC: Only OWNER (or ADMIN) can view venue financials — STAFF gets 403!
    await requireVenueRole(venueId, ["OWNER"]);

    const summaryRes = await query<{
      gross_satang: string;
      gp_satang: string;
      net_satang: string;
      confirmed_count: string;
    }>(
      `SELECT
         COALESCE(SUM(court_subtotal_satang + addon_subtotal_satang), 0)::text AS gross_satang,
         COALESCE(SUM(gp_fee_satang), 0)::text AS gp_satang,
         COALESCE(SUM(owner_net_satang), 0)::text AS net_satang,
         COUNT(*)::text AS confirmed_count
       FROM bookings
       WHERE venue_id = $1 AND status IN ('CONFIRMED', 'CHECKED_IN', 'COMPLETED')`,
      [venueId]
    );

    const payoutsRes = await query<{
      id: string;
      batch_date: string;
      total_amount_satang: string;
      status: string;
      gateway_transfer_id: string | null;
      paid_at: Date | null;
    }>(
      `SELECT id, batch_date::text, total_amount_satang::text, status, gateway_transfer_id, paid_at
       FROM payout_batches
       WHERE venue_id = $1 AND recipient_type = 'VENUE_OWNER'
       ORDER BY created_at DESC
       LIMIT 20`,
      [venueId]
    );

    const s = summaryRes.rows[0];
    return NextResponse.json({
      summary: {
        grossSatang: Number(s.gross_satang),
        gpSatang: Number(s.gp_satang),
        netSatang: Number(s.net_satang),
        confirmedCount: Number(s.confirmed_count),
      },
      payouts: payoutsRes.rows.map((p) => ({
        ...p,
        total_amount_satang: Number(p.total_amount_satang),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
