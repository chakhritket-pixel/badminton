import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/modules/auth/rbac";
import { createVerifiedReview } from "@/modules/review/review.service";
import { handleApiError } from "@/shared/http";

const reviewSchema = z.object({
  bookingId: z.string().uuid(),
  overallRating: z.number().int().min(1).max(5),
  courtQualityRating: z.number().int().min(1).max(5).optional(),
  lightingRating: z.number().int().min(1).max(5).optional(),
  cleanlinessRating: z.number().int().min(1).max(5).optional(),
  serviceRating: z.number().int().min(1).max(5).optional(),
  comment: z.string().max(1000).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth();
    const body = reviewSchema.parse(await req.json());
    const result = await createVerifiedReview({
      ...body,
      playerId: user.userId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
