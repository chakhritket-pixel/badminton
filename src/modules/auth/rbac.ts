import { query } from "@/db";
import { AppError } from "@/shared/errors";
import { getSessionUser, type GlobalRole, type SessionUser } from "./session";

export type VenueMemberRole = "OWNER" | "STAFF";

export async function requireAuth(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new AppError("UNAUTHORIZED", "กรุณาเข้าสู่ระบบก่อนดำเนินการ", 401);
  }
  return user;
}

export async function requireGlobalRole(
  allowedRoles: GlobalRole[]
): Promise<SessionUser> {
  const user = await requireAuth();
  if (!allowedRoles.includes(user.globalRole)) {
    throw new AppError("FORBIDDEN", "คุณไม่มีสิทธิ์เข้าถึงส่วนนี้", 403);
  }
  return user;
}

export async function requireVenueRole(
  venueId: string,
  allowedRoles: VenueMemberRole[]
): Promise<{ user: SessionUser; venueRole: VenueMemberRole | "ADMIN" }> {
  const user = await requireAuth();
  if (user.globalRole === "ADMIN") {
    return { user, venueRole: "ADMIN" };
  }

  const res = await query<{ role: VenueMemberRole }>(
    `SELECT role FROM venue_memberships
     WHERE venue_id = $1 AND user_id = $2 AND is_active = TRUE
     LIMIT 1`,
    [venueId, user.userId]
  );

  const member = res.rows[0];
  if (!member || !allowedRoles.includes(member.role)) {
    throw new AppError(
      "FORBIDDEN_VENUE_ACCESS",
      "คุณไม่มีสิทธิ์จัดการข้อมูลส่วนนี้ของสนาม (ต้องใช้สิทธิ์ Owner)",
      403
    );
  }

  return { user, venueRole: member.role };
}
