import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { query } from "@/db";
import { getSessionUser, setSessionCookie, type GlobalRole } from "@/modules/auth/session";
import { AppError, isPgUniqueViolation } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const registerSchema = z.object({
  email: z.string().trim().email("รูปแบบอีเมลไม่ถูกต้อง").max(255),
  password: z
    .string()
    .min(6, "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร")
    .max(128, "รหัสผ่านยาวเกินไป"),
  displayName: z
    .string()
    .trim()
    .min(2, "กรุณากรอกชื่อที่แสดงอย่างน้อย 2 ตัวอักษร")
    .max(100, "ชื่อที่แสดงยาวเกินไป"),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{8,20}$/, "รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง")
    .optional()
    .or(z.literal("")),
  role: z.enum(["PLAYER", "PARTNER"]).default("PLAYER"),
});

export async function POST(req: NextRequest) {
  try {
    if (process.env.COURTBOOK_PREVIEW === "1" && !await getSessionUser()) {
      throw new AppError("PREVIEW_SESSION_REQUIRED", "เริ่มโหมดทดลองก่อนใช้ฟีเจอร์นี้", 401);
    }
    const body = registerSchema.parse(await req.json());
    const normalizedEmail = body.email.toLowerCase();
    const normalizedPhone = body.phone ? body.phone.replace(/[\s-]/g, "") : null;

    // Check case-insensitive email uniqueness before inserting
    const existingEmail = await query<{ id: string }>(
      "SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
      [normalizedEmail]
    );
    if (existingEmail.rows.length > 0) {
      throw new AppError("EMAIL_ALREADY_EXISTS", "อีเมลนี้ถูกใช้งานแล้ว", 409);
    }

    if (normalizedPhone) {
      const existingPhone = await query<{ id: string }>(
        "SELECT id FROM users WHERE phone = $1 LIMIT 1",
        [normalizedPhone]
      );
      if (existingPhone.rows.length > 0) {
        throw new AppError("PHONE_ALREADY_EXISTS", "เบอร์โทรศัพท์นี้ถูกใช้งานแล้ว", 409);
      }
    }

    const passwordHash = await bcrypt.hash(body.password, 10);

    let createdUser: {
      id: string;
      global_role: GlobalRole;
      email: string;
      display_name: string;
      line_user_id: string | null;
    };

    try {
      const res = await query<{
        id: string;
        global_role: GlobalRole;
        email: string;
        display_name: string;
        line_user_id: string | null;
      }>(
        `INSERT INTO users (
           global_role, email, phone, password_hash, display_name, pdpa_consented_at, is_active
         )
         VALUES ($1, $2, $3, $4, $5, NOW(), TRUE)
         RETURNING id, global_role, email, display_name, line_user_id`,
        [body.role, normalizedEmail, normalizedPhone, passwordHash, body.displayName]
      );
      createdUser = res.rows[0];
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AppError(
          "ACCOUNT_ALREADY_EXISTS",
          "อีเมลหรือเบอร์โทรศัพท์นี้ถูกใช้งานในระบบแล้ว",
          409
        );
      }
      throw err;
    }

    const sessionUser = {
      userId: createdUser.id,
      globalRole: createdUser.global_role,
      displayName: createdUser.display_name,
      email: createdUser.email,
      lineUserId: createdUser.line_user_id,
    };

    await setSessionCookie(sessionUser);

    return NextResponse.json({ user: sessionUser }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
