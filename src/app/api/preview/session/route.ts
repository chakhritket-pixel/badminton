import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, setSessionCookie } from "@/modules/auth/session";
import { getPreviewActor } from "@/modules/preview/preview.service";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const input = z.object({ role: z.enum(["player", "joiner", "owner", "staff", "admin"]) });

export async function POST(request: NextRequest) {
  if (process.env.COURTBOOK_PREVIEW !== "1") return new NextResponse(null, { status: 404 });

  try {
    if (request.headers.get("sec-fetch-site") === "cross-site") {
      throw new AppError("CROSS_SITE_PREVIEW", "เปิดโหมดทดลองจากหน้า CourtBook", 403);
    }
    const body = input.parse(await request.json());
    const actor = await getPreviewActor(body.role, await getSessionUser());
    await setSessionCookie(actor);
    return NextResponse.json({ role: body.role });
  } catch (error) {
    return handleApiError(error);
  }
}
