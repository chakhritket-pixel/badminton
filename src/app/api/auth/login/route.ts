import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { query } from "@/db";
import { getSessionUser, setSessionCookie, type GlobalRole } from "@/modules/auth/session";
import { verifyTotpCode } from "@/modules/auth/totp";
import { decryptSensitive } from "@/modules/auth/crypto";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  totpCode: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    if (process.env.COURTBOOK_PREVIEW === "1" && !await getSessionUser()) {
      throw new AppError("PREVIEW_SESSION_REQUIRED", "เริ่มโหมดทดลองก่อนใช้ฟีเจอร์นี้", 401);
    }
    const body = loginSchema.parse(await req.json());
    const res = await query<{
      id: string;
      global_role: GlobalRole;
      email: string;
      password_hash: string | null;
      display_name: string;
      line_user_id: string | null;
      is_2fa_enabled: boolean;
      totp_secret_enc: string | null;
      is_active: boolean;
    }>(
      `SELECT id, global_role, email, password_hash, display_name,
              line_user_id, is_2fa_enabled, totp_secret_enc, is_active
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [body.email]
    );

    const user = res.rows[0];
    if (!user || !user.password_hash || !user.is_active) {
      throw new AppError("INVALID_CREDENTIALS", "อีเมลหรือรหัสผ่านไม่ถูกต้อง", 401);
    }

    const ok = await bcrypt.compare(body.password, user.password_hash);
    if (!ok) {
      throw new AppError("INVALID_CREDENTIALS", "อีเมลหรือรหัสผ่านไม่ถูกต้อง", 401);
    }

    if (user.is_2fa_enabled && user.totp_secret_enc) {
      if (!body.totpCode) {
        throw new AppError("TOTP_REQUIRED", "กรุณากรอกรหัส 2FA 6 หลัก", 401);
      }
      const secret = decryptSensitive(user.totp_secret_enc);
      if (!verifyTotpCode(secret, body.totpCode)) {
        throw new AppError("INVALID_TOTP", "รหัส 2FA ไม่ถูกต้อง", 401);
      }
    }

    const sessionUser = {
      userId: user.id,
      globalRole: user.global_role,
      displayName: user.display_name,
      email: user.email,
      lineUserId: user.line_user_id,
    };
    await setSessionCookie(sessionUser);

    return NextResponse.json({ user: sessionUser });
  } catch (err) {
    return handleApiError(err);
  }
}
