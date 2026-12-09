import { NextResponse } from "next/server";
import { requireAuth } from "@/modules/auth/rbac";
import { withdrawFromOpenMatch } from "@/modules/open-match/match.service";
import { handleApiError } from "@/shared/http";

export async function POST(
  _req: Request,
  context: { params: Promise<{ matchId: string }> }
) {
  try {
    const user = await requireAuth();
    const { matchId } = await context.params;
    const result = await withdrawFromOpenMatch({
      matchId,
      userId: user.userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
