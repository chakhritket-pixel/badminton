import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/modules/auth/rbac";
import { cancelBooking } from "@/modules/booking/booking.service";
import { handleApiError } from "@/shared/http";

const cancelSchema = z.object({
  reason: z.string().max(300).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    const user = await requireAuth();
    const { bookingId } = await context.params;
    const body = cancelSchema.parse(await req.json().catch(() => ({})));

    const result = await cancelBooking({
      bookingId,
      actorUserId: user.userId,
      initiatedBy: user.globalRole === "ADMIN" ? "ADMIN" : "PLAYER",
      reason: body.reason,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
