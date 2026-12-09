import { NextRequest, NextResponse } from "next/server";
import { expireStaleHolds } from "@/modules/booking/booking.service";
import { runDailySettlement } from "@/modules/finance/settlement.service";
import { handleApiError } from "@/shared/http";
import { requireGlobalRole } from "@/modules/auth/rbac";
import { AppError } from "@/shared/errors";

export const dynamic = "force-dynamic";

async function handleSettlementCron(req: NextRequest) {
  try {
    if (process.env.COURTBOOK_PREVIEW === "1") {
      if (req.method !== "POST") return new NextResponse(null, { status: 405 });
      await requireGlobalRole(["ADMIN"]);
    } else {
      const expected = process.env.CRON_SECRET;
      if (expected && req.headers.get("authorization") !== `Bearer ${expected}`) {
        throw new AppError("UNAUTHORIZED_CRON", "Invalid CRON_SECRET", 401);
      }
    }

    const expiredHolds = await expireStaleHolds();
    const settlement = await runDailySettlement();

    return NextResponse.json({
      ok: true,
      expiredHolds,
      settlement,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(req: NextRequest) {
  return handleSettlementCron(req);
}

export async function POST(req: NextRequest) {
  return handleSettlementCron(req);
}
