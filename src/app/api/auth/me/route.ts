import { NextResponse } from "next/server";
import { getSessionUser } from "@/modules/auth/session";
import { query, isDatabaseConfigured } from "@/db";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ user: null, venueMemberships: [] });

  let venueMemberships: { venue_id: string; venue_name: string; role: string }[] = [];
  if (isDatabaseConfigured()) {
    const res = await query<{ venue_id: string; venue_name: string; role: string }>(
      `SELECT vm.venue_id, v.name AS venue_name, vm.role
       FROM venue_memberships vm
       JOIN venues v ON v.id = vm.venue_id
       WHERE vm.user_id = $1 AND vm.is_active = TRUE`,
      [user.userId]
    ).catch(() => ({ rows: [] }));
    venueMemberships = res.rows;
  }

  return NextResponse.json({ user, venueMemberships });
}
