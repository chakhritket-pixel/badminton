import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireGlobalRole } from "@/modules/auth/rbac";
import {
  listKycQueue,
  reviewVenueKyc,
  updateVenueAdminControls,
} from "@/modules/admin/admin.service";
import { handleApiError } from "@/shared/http";

const reviewSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REVIEW_KYC"),
    kycId: z.string().uuid(),
    decision: z.enum(["APPROVED", "REJECTED"]),
    rejectionReason: z.string().max(400).optional(),
    gpRateBps: z.number().int().min(0).max(5000).optional(),
  }),
  z.object({
    action: z.literal("UPDATE_CONTROLS"),
    venueId: z.string().uuid(),
    gpRateBps: z.number().int().min(0).max(5000).optional(),
    payoutHold: z.boolean().optional(),
  }),
]);

export async function GET() {
  try {
    await requireGlobalRole(["ADMIN"]);
    const queue = await listKycQueue();
    return NextResponse.json({ queue });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireGlobalRole(["ADMIN"]);
    const body = reviewSchema.parse(await req.json());

    if (body.action === "REVIEW_KYC") {
      const res = await reviewVenueKyc({
        kycId: body.kycId,
        adminUserId: admin.userId,
        decision: body.decision,
        rejectionReason: body.rejectionReason,
        gpRateBps: body.gpRateBps,
      });
      return NextResponse.json(res);
    }

    await updateVenueAdminControls({
      venueId: body.venueId,
      adminUserId: admin.userId,
      gpRateBps: body.gpRateBps,
      payoutHold: body.payoutHold,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
