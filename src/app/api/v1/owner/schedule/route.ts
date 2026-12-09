import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/db";
import { requireVenueRole } from "@/modules/auth/rbac";
import { getVenueAvailabilityMatrix } from "@/modules/venue/venue.service";
import { AppError } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const querySchema = z.object({
  venueId: z.string().uuid("รหัสสนามไม่ถูกต้อง"),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)")
    .optional(),
});

function getBangkokTodayStr(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function formatBangkokTime(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  const bkk = new Date(d.getTime() + 7 * 3600 * 1000);
  return bkk.toISOString().slice(11, 16);
}

export interface CellBookingInfo {
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  playerName: string;
  playerPhone: string | null;
  totalPaidSatang: number;
  checkedInAt: string | null;
  addons: { name: string; quantity: number }[];
}

export async function GET(req: NextRequest) {
  try {
    const parsed = querySchema.parse({
      venueId: req.nextUrl.searchParams.get("venueId") ?? "",
      date: req.nextUrl.searchParams.get("date") ?? undefined,
    });

    const todayBkk = getBangkokTodayStr();
    const dateStr = parsed.date ?? todayBkk;
    const { venueId } = parsed;

    const { venueRole } = await requireVenueRole(venueId, ["OWNER", "STAFF"]);

    const matrix = await getVenueAvailabilityMatrix(venueId, dateStr);
    if (!matrix) {
      throw new AppError("VENUE_NOT_FOUND", "ไม่พบสนามนี้", 404);
    }

    const venueStatusRes = await query<{ status: string }>(
      `SELECT status::text AS status FROM venues WHERE id = $1`,
      [venueId]
    );
    const venueStatus = venueStatusRes.rows[0]?.status ?? "ACTIVE";

    // Collect reservation IDs for BOOKED/HOLD cells so we can enrich with player & addon details
    const reservationIds = new Set<string>();
    for (const court of matrix.courts) {
      for (const cell of court.cells) {
        if (
          (cell.status === "BOOKED" || cell.status === "HOLD") &&
          cell.reservationId
        ) {
          reservationIds.add(cell.reservationId);
        }
      }
    }

    const bookingByReservationId = new Map<string, CellBookingInfo>();

    if (reservationIds.size > 0) {
      const resRows = await query<{
        reservation_id: string;
        booking_id: string;
        booking_code: string;
        booking_status: string;
        player_name: string;
        player_phone: string | null;
        total_paid_satang: string;
        checked_in_at: Date | null;
      }>(
        `SELECT
           cr.id AS reservation_id,
           b.id AS booking_id,
           b.booking_code,
           b.status::text AS booking_status,
           u.display_name AS player_name,
           u.phone AS player_phone,
           b.total_paid_satang::text,
           b.checked_in_at
         FROM court_reservations cr
         JOIN bookings b ON b.id = cr.booking_id
         JOIN users u ON u.id = b.player_id
         WHERE cr.venue_id = $1
           AND cr.id = ANY($2::uuid[])`,
        [venueId, Array.from(reservationIds)]
      );

      const bookingIds = Array.from(
        new Set(resRows.rows.map((r) => r.booking_id))
      );

      const addonsByBookingId = new Map<
        string,
        { name: string; quantity: number }[]
      >();

      if (bookingIds.length > 0) {
        const addonRows = await query<{
          booking_id: string;
          addon_name_snapshot: string;
          quantity: number;
        }>(
          `SELECT booking_id, addon_name_snapshot, quantity
           FROM booking_addons
           WHERE booking_id = ANY($1::uuid[])
           ORDER BY id ASC`,
          [bookingIds]
        );

        for (const a of addonRows.rows) {
          const list = addonsByBookingId.get(a.booking_id) ?? [];
          list.push({ name: a.addon_name_snapshot, quantity: Number(a.quantity) });
          addonsByBookingId.set(a.booking_id, list);
        }
      }

      for (const r of resRows.rows) {
        bookingByReservationId.set(r.reservation_id, {
          bookingId: r.booking_id,
          bookingCode: r.booking_code,
          bookingStatus: r.booking_status,
          playerName: r.player_name,
          playerPhone: r.player_phone,
          totalPaidSatang: Number(r.total_paid_satang),
          checkedInAt: r.checked_in_at ? r.checked_in_at.toISOString() : null,
          addons: addonsByBookingId.get(r.booking_id) ?? [],
        });
      }
    }

    const enrichedCourts = matrix.courts.map((court) => ({
      ...court,
      cells: court.cells.map((cell) => {
        if (
          (cell.status === "BOOKED" || cell.status === "HOLD") &&
          cell.reservationId
        ) {
          const bookingInfo = bookingByReservationId.get(cell.reservationId);
          return bookingInfo ? { ...cell, bookingInfo } : cell;
        }
        return cell;
      }),
    }));

    // Today's CONFIRMED / CHECKED_IN online bookings for 1-click check-in list
    const todayStartIso = `${todayBkk}T00:00:00+07:00`;
    const todayEndIso = `${todayBkk}T23:59:59.999+07:00`;

    const upcomingRes = await query<{
      booking_id: string;
      booking_code: string;
      booking_status: string;
      player_name: string;
      player_phone: string | null;
      booking_start_at: Date;
      booking_end_at: Date;
      total_paid_satang: string;
      checked_in_at: Date | null;
      court_names: string[] | null;
    }>(
      `SELECT
         b.id AS booking_id,
         b.booking_code,
         b.status::text AS booking_status,
         u.display_name AS player_name,
         u.phone AS player_phone,
         b.booking_start_at,
         b.booking_end_at,
         b.total_paid_satang::text,
         b.checked_in_at,
         ARRAY_REMOVE(ARRAY_AGG(DISTINCT c.display_name), NULL) AS court_names
       FROM bookings b
       JOIN users u ON u.id = b.player_id
       LEFT JOIN court_reservations cr
         ON cr.booking_id = b.id AND cr.status IN ('CONFIRMED', 'HOLD')
       LEFT JOIN courts c ON c.id = cr.court_id
       WHERE b.venue_id = $1
         AND b.status IN ('CONFIRMED', 'CHECKED_IN')
         AND b.booking_start_at >= $2::timestamptz
         AND b.booking_start_at <= $3::timestamptz
       GROUP BY b.id, u.display_name, u.phone
       ORDER BY
         CASE WHEN b.status = 'CONFIRMED' THEN 0 ELSE 1 END,
         b.booking_start_at ASC`,
      [venueId, todayStartIso, todayEndIso]
    );

    const upcomingBookingIds = upcomingRes.rows.map((r) => r.booking_id);
    const upcomingAddonsMap = new Map<
      string,
      { name: string; quantity: number }[]
    >();

    if (upcomingBookingIds.length > 0) {
      const upAddonRows = await query<{
        booking_id: string;
        addon_name_snapshot: string;
        quantity: number;
      }>(
        `SELECT booking_id, addon_name_snapshot, quantity
         FROM booking_addons
         WHERE booking_id = ANY($1::uuid[])
         ORDER BY id ASC`,
        [upcomingBookingIds]
      );

      for (const a of upAddonRows.rows) {
        const list = upcomingAddonsMap.get(a.booking_id) ?? [];
        list.push({ name: a.addon_name_snapshot, quantity: Number(a.quantity) });
        upcomingAddonsMap.set(a.booking_id, list);
      }
    }

    const upcomingOnlineBookings = upcomingRes.rows.map((r) => ({
      bookingId: r.booking_id,
      bookingCode: r.booking_code,
      bookingStatus: r.booking_status,
      playerName: r.player_name,
      playerPhone: r.player_phone,
      startTime: formatBangkokTime(r.booking_start_at),
      endTime: formatBangkokTime(r.booking_end_at),
      courtNames: r.court_names ?? [],
      totalPaidSatang: Number(r.total_paid_satang),
      checkedInAt: r.checked_in_at ? r.checked_in_at.toISOString() : null,
      addons: upcomingAddonsMap.get(r.booking_id) ?? [],
    }));

    // Active recurring blocks
    const recurringRes = await query<{
      id: string;
      court_id: string;
      court_code: string;
      court_display_name: string;
      title: string;
      contact_phone: string | null;
      days_of_week: number[];
      start_time: string;
      end_time: string;
      effective_from: string;
      effective_until: string;
    }>(
      `SELECT
         rb.id,
         rb.court_id,
         c.court_code,
         c.display_name AS court_display_name,
         rb.title,
         rb.contact_phone,
         rb.days_of_week,
         rb.start_time::text,
         rb.end_time::text,
         rb.effective_from::text,
         rb.effective_until::text
       FROM recurring_blocks rb
       JOIN courts c ON c.id = rb.court_id
       WHERE rb.venue_id = $1 AND rb.is_active = TRUE
       ORDER BY rb.created_at DESC`,
      [venueId]
    );

    const recurringBlocks = recurringRes.rows.map((r) => ({
      id: r.id,
      courtId: r.court_id,
      courtCode: r.court_code,
      courtDisplayName: r.court_display_name,
      title: r.title,
      contactPhone: r.contact_phone,
      daysOfWeek: r.days_of_week.map(Number),
      startTime: r.start_time.slice(0, 5),
      endTime: r.end_time.slice(0, 5),
      effectiveFrom: r.effective_from.slice(0, 10),
      effectiveUntil: r.effective_until.slice(0, 10),
    }));

    // Owner/Admin settings payload
    let settings:
      | {
          courts: {
            id: string;
            courtCode: string;
            displayName: string;
            surface: string;
            hasAircon: boolean;
            courtCategory: string;
            sortOrder: number;
            isActive: boolean;
          }[];
          pricingRules: {
            id: string;
            courtCategory: string;
            ruleName: string;
            appliesToHoliday: boolean;
            daysOfWeek: number[];
            startTime: string;
            endTime: string;
            pricePerHourSatang: number;
            priority: number;
            isActive: boolean;
          }[];
          addons: {
            id: string;
            name: string;
            unitLabel: string;
            priceSatang: number;
            isActive: boolean;
          }[];
          staffMembers: {
            membershipId: string;
            userId: string;
            role: "OWNER" | "STAFF";
            displayName: string;
            email: string | null;
            phone: string | null;
            createdAt: string;
          }[];
        }
      | undefined;

    if (venueRole === "OWNER" || venueRole === "ADMIN") {
      const [allCourtsRes, pricingRes, addonsRes, staffRes] = await Promise.all([
        query<{
          id: string;
          court_code: string;
          display_name: string;
          surface: string;
          has_aircon: boolean;
          court_category: string;
          sort_order: number;
          is_active: boolean;
        }>(
          `SELECT id, court_code, display_name, surface::text, has_aircon,
                  court_category, sort_order, is_active
           FROM courts
           WHERE venue_id = $1
           ORDER BY sort_order ASC, court_code ASC`,
          [venueId]
        ),
        query<{
          id: string;
          court_category: string;
          rule_name: string;
          applies_to_holiday: boolean;
          days_of_week: number[];
          start_time: string;
          end_time: string;
          price_per_hour_satang: string;
          priority: number;
          is_active: boolean;
        }>(
          `SELECT id, court_category, rule_name, applies_to_holiday, days_of_week,
                  start_time::text, end_time::text, price_per_hour_satang::text,
                  priority, is_active
           FROM pricing_rules
           WHERE venue_id = $1
           ORDER BY court_category ASC, priority ASC, start_time ASC`,
          [venueId]
        ),
        query<{
          id: string;
          name: string;
          unit_label: string;
          price_satang: string;
          is_active: boolean;
        }>(
          `SELECT id, name, unit_label, price_satang::text, is_active
           FROM venue_addons
           WHERE venue_id = $1
           ORDER BY created_at ASC`,
          [venueId]
        ),
        query<{
          membership_id: string;
          user_id: string;
          role: "OWNER" | "STAFF";
          display_name: string;
          email: string | null;
          phone: string | null;
          created_at: Date;
        }>(
          `SELECT
             vm.id AS membership_id,
             vm.user_id,
             vm.role::text AS role,
             u.display_name,
             u.email,
             u.phone,
             vm.created_at
           FROM venue_memberships vm
           JOIN users u ON u.id = vm.user_id
           WHERE vm.venue_id = $1 AND vm.is_active = TRUE
           ORDER BY CASE WHEN vm.role = 'OWNER' THEN 0 ELSE 1 END, vm.created_at ASC`,
          [venueId]
        ),
      ]);

      settings = {
        courts: allCourtsRes.rows.map((c) => ({
          id: c.id,
          courtCode: c.court_code,
          displayName: c.display_name,
          surface: c.surface,
          hasAircon: c.has_aircon,
          courtCategory: c.court_category,
          sortOrder: Number(c.sort_order),
          isActive: c.is_active,
        })),
        pricingRules: pricingRes.rows.map((r) => ({
          id: r.id,
          courtCategory: r.court_category,
          ruleName: r.rule_name,
          appliesToHoliday: r.applies_to_holiday,
          daysOfWeek: r.days_of_week.map(Number),
          startTime: r.start_time.slice(0, 5),
          endTime: r.end_time.slice(0, 5),
          pricePerHourSatang: Number(r.price_per_hour_satang),
          priority: Number(r.priority),
          isActive: r.is_active,
        })),
        addons: addonsRes.rows.map((a) => ({
          id: a.id,
          name: a.name,
          unitLabel: a.unit_label,
          priceSatang: Number(a.price_satang),
          isActive: a.is_active,
        })),
        staffMembers: staffRes.rows.map((s) => ({
          membershipId: s.membership_id,
          userId: s.user_id,
          role: s.role,
          displayName: s.display_name,
          email: s.email,
          phone: s.phone,
          createdAt: s.created_at.toISOString(),
        })),
      };
    }

    return NextResponse.json({
      ...matrix,
      courts: enrichedCourts,
      venueStatus,
      venueRole,
      upcomingOnlineBookings,
      recurringBlocks,
      ...(settings ? { settings } : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
