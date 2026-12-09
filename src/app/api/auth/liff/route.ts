import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/db";
import { getSessionUser, setSessionCookie, type GlobalRole } from "@/modules/auth/session";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const liffSchema = z.object({
  idToken: z.string().min(1),
  mockDisplayName: z.string().optional(),
});

/**
 * Exchanges a LINE LIFF ID Token for an HttpOnly session cookie.
 * Supports LINE_MODE=MOCK for seamless local testing without LINE Channel keys.
 */
export async function POST(req: NextRequest) {
  try {
    if (process.env.COURTBOOK_PREVIEW === "1" && !await getSessionUser()) {
      throw new AppError("PREVIEW_SESSION_REQUIRED", "เริ่มโหมดทดลองก่อนใช้ฟีเจอร์นี้", 401);
    }
    const body = liffSchema.parse(await req.json());
    const mode = process.env.LINE_MODE ?? "MOCK";

    let lineUserId: string;
    let displayName: string;

    if (mode === "MOCK") {
      lineUserId = body.idToken.startsWith("U_") ? body.idToken : `U_LINE_DEMO_PLAYER_1`;
      displayName = body.mockDisplayName ?? "ผู้เล่น LINE LIFF (Demo)";
    } else {
      const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          id_token: body.idToken,
          client_id: process.env.LINE_CHANNEL_ID ?? "",
        }),
      });
      if (!verifyRes.ok) {
        throw new AppError("INVALID_LINE_TOKEN", "LINE ID Token ไม่ถูกต้องหรือหมดอายุ", 401);
      }
      const lineProfile = (await verifyRes.json()) as { sub: string; name?: string };
      lineUserId = lineProfile.sub;
      displayName = lineProfile.name ?? "LINE Player";
    }

    const userRes = await query<{
      id: string;
      global_role: GlobalRole;
      display_name: string;
      email: string | null;
      line_user_id: string;
    }>(
      `INSERT INTO users (global_role, display_name, line_user_id, pdpa_consented_at)
       VALUES ('PLAYER', $1, $2, NOW())
       ON CONFLICT (line_user_id) DO UPDATE SET updated_at = NOW()
       RETURNING id, global_role, display_name, email, line_user_id`,
      [displayName, lineUserId]
    );

    const user = userRes.rows[0];
    const sessionUser = {
      userId: user.id,
      globalRole: user.global_role,
      displayName: user.display_name,
      email: user.email,
      lineUserId: user.line_user_id,
    };
    await setSessionCookie(sessionUser);

    return NextResponse.json({ user: sessionUser, mode });
  } catch (err) {
    return handleApiError(err);
  }
}
