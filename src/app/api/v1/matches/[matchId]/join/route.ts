import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/modules/auth/rbac";
import { joinOpenMatch } from "@/modules/open-match/match.service";
import { handleApiError } from "@/shared/http";

const joinSchema = z.object({
  paymentMethod: z.enum(["PROMPTPAY", "CREDIT_CARD"]).default("PROMPTPAY"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ matchId: string }> }
) {
  try {
    const user = await requireAuth();
    const { matchId } = await context.params;
    const body = joinSchema.parse(await req.json().catch(() => ({})));

    const result = await joinOpenMatch({
      matchId,
      userId: user.userId,
      paymentMethod: body.paymentMethod,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
