import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireVenueRole } from "@/modules/auth/rbac";
import {
  checkInBookingByQr,
  createRecurringBlock,
  createWalkinBlock,
  releaseManualBlock,
} from "@/modules/operations/operations.service";
import { handleApiError } from "@/shared/http";

const opsSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("WALK_IN"),
    venueId: z.string().uuid(),
    courtId: z.string().uuid(),
    dateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
    note: z.string().min(1).max(120),
  }),
  z.object({
    action: z.literal("RECURRING_BLOCK"),
    venueId: z.string().uuid(),
    courtId: z.string().uuid(),
    title: z.string().min(1).max(120),
    contactPhone: z.string().max(30).optional(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal("RELEASE_BLOCK"),
    venueId: z.string().uuid(),
    reservationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("CHECK_IN"),
    venueId: z.string().uuid(),
    qrTokenOrBookingCode: z.string().min(3),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = opsSchema.parse(await req.json());
    // Both OWNER and STAFF are allowed to perform front-desk operations
    const { user } = await requireVenueRole(body.venueId, ["OWNER", "STAFF"]);

    if (body.action === "WALK_IN") {
      const res = await createWalkinBlock({ ...body, actorUserId: user.userId });
      return NextResponse.json(res, { status: 201 });
    }
    if (body.action === "RECURRING_BLOCK") {
      const res = await createRecurringBlock({ ...body, actorUserId: user.userId });
      return NextResponse.json(res, { status: 201 });
    }
    if (body.action === "RELEASE_BLOCK") {
      const res = await releaseManualBlock({
        venueId: body.venueId,
        reservationId: body.reservationId,
      });
      return NextResponse.json(res);
    }
    const res = await checkInBookingByQr({
      venueId: body.venueId,
      qrTokenOrBookingCode: body.qrTokenOrBookingCode,
      actorUserId: user.userId,
    });
    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
