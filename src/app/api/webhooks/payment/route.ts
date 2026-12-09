import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/db";
import { confirmBookingFromPayment } from "@/modules/booking/booking.service";
import { confirmOpenMatchJoinPayment } from "@/modules/open-match/match.service";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const webhookSchema = z.object({
  gatewayChargeId: z.string().min(1),
  event: z.enum(["payment.succeeded"]).default("payment.succeeded"),
});

export async function POST(req: NextRequest) {
  try {
    const body = webhookSchema.parse(await req.json());
    const pRes = await query<{ purpose: "BOOKING_PAYMENT" | "OPEN_MATCH_JOIN" }>(
      "SELECT purpose FROM payments WHERE gateway_charge_id = $1 LIMIT 1",
      [body.gatewayChargeId]
    );
    const payment = pRes.rows[0];
    if (!payment) {
      throw new AppError("PAYMENT_NOT_FOUND", "ไม่พบรายการชำระเงิน", 404);
    }

    if (payment.purpose === "BOOKING_PAYMENT") {
      const result = await confirmBookingFromPayment(body.gatewayChargeId);
      return NextResponse.json({ ok: true, purpose: payment.purpose, result });
    } else {
      const result = await confirmOpenMatchJoinPayment(body.gatewayChargeId);
      return NextResponse.json({ ok: true, purpose: payment.purpose, result });
    }
  } catch (err) {
    return handleApiError(err);
  }
}
