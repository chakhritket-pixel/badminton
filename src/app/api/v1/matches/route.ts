import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/modules/auth/rbac";
import { getSessionUser } from "@/modules/auth/session";
import {
  createOpenMatch,
  listPublicOpenMatches,
} from "@/modules/open-match/match.service";
import { handleApiError } from "@/shared/http";

const createMatchSchema = z.object({
  bookingId: z.string().uuid(),
  title: z.string().min(3).max(120),
  visibility: z.enum(["PUBLIC", "LINK_ONLY"]).default("PUBLIC"),
  skillLevelMin: z.string().max(20).optional(),
  skillLevelMax: z.string().max(20).optional(),
  maxJoiners: z.number().int().min(1).max(20),
  pricePerPersonSatang: z.number().int().min(100),
  notes: z.string().max(400).optional(),
});

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    const matches = await listPublicOpenMatches(sessionUser?.userId);
    return NextResponse.json({ matches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth();
    const body = createMatchSchema.parse(await req.json());
    const result = await createOpenMatch({
      ...body,
      hostUserId: user.userId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
