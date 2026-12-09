import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/db";
import { getSessionUser } from "@/modules/auth/session";
import {
  evaluateCouponAndSettlement,
  type CouponSpec,
} from "@/modules/coupon/coupon.calculator";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const previewCouponSchema = z.object({
  venueId: z.string().uuid(),
  grossTotalSatang: z.number().int().min(0),
  couponCode: z.string().trim().min(1, "กรุณากรอกโค้ดคูปอง").max(40),
});

export async function POST(req: NextRequest) {
  try {
    const body = previewCouponSchema.parse(await req.json());
    const sessionUser = await getSessionUser();

    const venueRes = await query<{
      id: string;
      gp_rate_bps: number;
      status: string;
    }>(
      `SELECT id, gp_rate_bps, status FROM venues WHERE id = $1`,
      [body.venueId]
    );
    const venue = venueRes.rows[0];
    if (!venue || venue.status !== "ACTIVE") {
      throw new AppError(
        "VENUE_NOT_AVAILABLE",
        "สนามไม่พร้อมให้บริการจองออนไลน์ในขณะนี้",
        404
      );
    }

    const couponRes = await query<{
      id: string;
      code: string;
      issuer_type: "PLATFORM" | "OWNER";
      venue_id: string | null;
      discount_type: "PERCENTAGE" | "FIXED_AMOUNT";
      discount_value: number;
      max_discount_satang: string | null;
      min_spend_satang: string;
      total_usage_limit: number | null;
      per_user_limit: number;
      budget_cap_satang: string | null;
      budget_used_satang: string;
      valid_from: Date;
      valid_until: Date;
      is_active: boolean;
    }>("SELECT * FROM coupons WHERE UPPER(code) = UPPER($1)", [
      body.couponCode,
    ]);
    const c = couponRes.rows[0];
    if (!c) {
      throw new AppError("COUPON_NOT_FOUND", "ไม่พบโค้ดคูปองนี้ในระบบ", 400);
    }

    const usageRes = sessionUser
      ? await query<{ total_used: string; user_used: string }>(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'APPLIED')::text AS total_used,
             COUNT(*) FILTER (WHERE status = 'APPLIED' AND user_id = $2)::text AS user_used
           FROM coupon_redemptions WHERE coupon_id = $1`,
          [c.id, sessionUser.userId]
        )
      : await query<{ total_used: string; user_used: string }>(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'APPLIED')::text AS total_used,
             '0'::text AS user_used
           FROM coupon_redemptions WHERE coupon_id = $1`,
          [c.id]
        );

    const couponSpec: CouponSpec = {
      code: c.code,
      issuerType: c.issuer_type,
      venueId: c.venue_id,
      discountType: c.discount_type,
      discountValue: c.discount_value,
      maxDiscountSatang: c.max_discount_satang
        ? Number(c.max_discount_satang)
        : null,
      minSpendSatang: Number(c.min_spend_satang),
      totalUsageLimit: c.total_usage_limit,
      totalUsedCount: Number(usageRes.rows[0]?.total_used ?? 0),
      perUserLimit: c.per_user_limit,
      userUsedCount: Number(usageRes.rows[0]?.user_used ?? 0),
      budgetCapSatang: c.budget_cap_satang ? Number(c.budget_cap_satang) : null,
      budgetUsedSatang: Number(c.budget_used_satang),
      validFrom: new Date(c.valid_from),
      validUntil: new Date(c.valid_until),
      isActive: c.is_active,
    };

    const settlement = evaluateCouponAndSettlement({
      grossTotalSatang: body.grossTotalSatang,
      venueId: venue.id,
      gpRateBps: venue.gp_rate_bps,
      coupon: couponSpec,
    });

    return NextResponse.json({
      valid: true,
      code: c.code,
      issuerType: c.issuer_type,
      discountSatang: settlement.discountSatang,
      playerTotalPaidSatang: settlement.playerTotalPaidSatang,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
