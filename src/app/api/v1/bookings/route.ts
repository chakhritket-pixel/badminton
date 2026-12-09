import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { query } from "@/db";
import { requireAuth } from "@/modules/auth/rbac";
import { createHoldBooking, expireStaleHolds } from "@/modules/booking/booking.service";
import { handleApiError } from "@/shared/http";

const createBookingSchema = z.object({
  venueId: z.string().uuid(),
  dateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slots: z
    .array(
      z.object({
        courtId: z.string().uuid(),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
      })
    )
    .min(1),
  addons: z
    .array(
      z.object({
        addonId: z.string().uuid(),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .default([]),
  couponCode: z.string().max(40).optional(),
  paymentMethod: z.enum(["PROMPTPAY", "CREDIT_CARD"]).default("PROMPTPAY"),
  idempotencyKey: z.string().max(120).optional(),
});

export async function GET() {
  try {
    const user = await requireAuth();

    const [userRes, res, joinedRes] = await Promise.all([
      query<{ credit_balance_satang: string }>(
        `SELECT credit_balance_satang::text FROM users WHERE id = $1`,
        [user.userId]
      ),
      query<{
        id: string;
        booking_code: string;
        status: string;
        venue_id: string;
        venue_name: string;
        total_paid_satang: string;
        discount_satang: string;
        cancellation_policy_snapshot: string;
        reschedule_count: number;
        checkin_qr_token: string | null;
        booking_start_at: Date;
        booking_end_at: Date;
        hold_expires_at: Date | null;
        gateway_charge_id: string | null;
        open_match_id: string | null;
        open_match_invite_code: string | null;
        review_id: string | null;
      }>(
        `SELECT
           b.id, b.booking_code, b.status, b.venue_id, v.name AS venue_name,
           b.total_paid_satang::text, b.discount_satang::text,
           b.cancellation_policy_snapshot, b.reschedule_count, b.checkin_qr_token,
           b.booking_start_at, b.booking_end_at, b.hold_expires_at,
           (SELECT p.gateway_charge_id FROM payments p WHERE p.booking_id = b.id ORDER BY p.created_at DESC LIMIT 1) AS gateway_charge_id,
           om.id AS open_match_id,
           om.invite_code AS open_match_invite_code,
           (SELECT r.id FROM reviews r WHERE r.booking_id = b.id LIMIT 1) AS review_id
         FROM bookings b
         JOIN venues v ON v.id = b.venue_id
         LEFT JOIN open_matches om ON om.booking_id = b.id
         WHERE b.player_id = $1
         ORDER BY b.created_at DESC
         LIMIT 30`,
        [user.userId]
      ),
      query<{
        match_id: string;
        title: string;
        invite_code: string;
        match_status: string;
        participant_status: string;
        amount_paid_satang: string;
        withdraw_deadline_at: Date;
        booking_start_at: Date;
        booking_end_at: Date;
        venue_name: string;
        venue_district: string;
        host_name: string;
        court_names: string[] | null;
      }>(
        `SELECT
           om.id AS match_id, om.title, om.invite_code, om.status::text AS match_status,
           mp.status::text AS participant_status, mp.amount_paid_satang::text,
           om.withdraw_deadline_at, b.booking_start_at, b.booking_end_at,
           v.name AS venue_name, v.district AS venue_district,
           u.display_name AS host_name,
           ARRAY(
             SELECT DISTINCT c.display_name
             FROM court_reservations cr
             JOIN courts c ON c.id = cr.court_id
             WHERE cr.booking_id = b.id AND cr.status IN ('CONFIRMED', 'HOLD')
             ORDER BY c.display_name
           ) AS court_names
         FROM open_match_participants mp
         JOIN open_matches om ON om.id = mp.match_id
         JOIN bookings b ON b.id = om.booking_id
         JOIN venues v ON v.id = b.venue_id
         JOIN users u ON u.id = om.host_user_id
         WHERE mp.user_id = $1
           AND mp.status IN ('CONFIRMED', 'PENDING_PAYMENT')
         ORDER BY b.booking_start_at DESC
         LIMIT 30`,
        [user.userId]
      ),
    ]);

    const creditBalanceSatang = Number(
      userRes.rows[0]?.credit_balance_satang ?? 0
    );

    const bookingIds = res.rows.map((r) => r.id);
    const slotsByBooking = new Map<
      string,
      Array<{ courtName: string; startAt: string; endAt: string }>
    >();
    const addonsByBooking = new Map<
      string,
      Array<{ name: string; quantity: number; subtotalSatang: number }>
    >();

    if (bookingIds.length > 0) {
      const [slotsRes, addonsRes] = await Promise.all([
        query<{
          booking_id: string;
          court_name: string;
          start_at: Date;
          end_at: Date;
        }>(
          `SELECT
             cr.booking_id,
             c.display_name AS court_name,
             lower(cr.time_range) AS start_at,
             upper(cr.time_range) AS end_at
           FROM court_reservations cr
           JOIN courts c ON c.id = cr.court_id
           WHERE cr.booking_id = ANY($1::uuid[])
           ORDER BY lower(cr.time_range) ASC, c.sort_order ASC, c.display_name ASC`,
          [bookingIds]
        ),
        query<{
          booking_id: string;
          addon_name_snapshot: string;
          quantity: number;
          subtotal_satang: string;
        }>(
          `SELECT
             ba.booking_id,
             ba.addon_name_snapshot,
             ba.quantity,
             ba.subtotal_satang::text
           FROM booking_addons ba
           WHERE ba.booking_id = ANY($1::uuid[])
           ORDER BY ba.id ASC`,
          [bookingIds]
        ),
      ]);

      for (const s of slotsRes.rows) {
        const list = slotsByBooking.get(s.booking_id) ?? [];
        list.push({
          courtName: s.court_name,
          startAt: new Date(s.start_at).toISOString(),
          endAt: new Date(s.end_at).toISOString(),
        });
        slotsByBooking.set(s.booking_id, list);
      }

      for (const a of addonsRes.rows) {
        const list = addonsByBooking.get(a.booking_id) ?? [];
        list.push({
          name: a.addon_name_snapshot,
          quantity: Number(a.quantity),
          subtotalSatang: Number(a.subtotal_satang),
        });
        addonsByBooking.set(a.booking_id, list);
      }
    }

    const bookings = await Promise.all(
      res.rows.map(async (r) => {
        const totalPaidSatang = Number(r.total_paid_satang);
        const discountSatang = Number(r.discount_satang);

        const qrDataUrl = r.checkin_qr_token
          ? await QRCode.toDataURL(r.checkin_qr_token, {
              width: 180,
              margin: 1,
            })
          : null;

        let paymentQrDataUrl: string | null = null;
        if (r.status === "HOLD" && r.gateway_charge_id) {
          const qrPayload = `PROMPTPAY|REF=${r.booking_code}|AMT=${(
            Math.max(totalPaidSatang, 100) / 100
          ).toFixed(2)}|CHRG=${r.gateway_charge_id}`;
          paymentQrDataUrl = await QRCode.toDataURL(qrPayload, {
            width: 240,
            margin: 1,
          });
        }

        return {
          ...r,
          total_paid_satang: totalPaidSatang,
          discount_satang: discountSatang,
          slots: slotsByBooking.get(r.id) ?? [],
          addons: addonsByBooking.get(r.id) ?? [],
          qr_data_url: qrDataUrl,
          payment_qr_data_url: paymentQrDataUrl,
        };
      })
    );

    const joinedMatches = joinedRes.rows.map((m) => ({
      matchId: m.match_id,
      title: m.title,
      inviteCode: m.invite_code,
      matchStatus: m.match_status,
      participantStatus: m.participant_status,
      amountPaidSatang: Number(m.amount_paid_satang),
      withdrawDeadlineAt: m.withdraw_deadline_at,
      bookingStartAt: m.booking_start_at,
      bookingEndAt: m.booking_end_at,
      venueName: m.venue_name,
      venueDistrict: m.venue_district,
      hostName: m.host_name,
      courtNames: m.court_names ?? [],
    }));

    return NextResponse.json({
      creditBalanceSatang,
      bookings,
      joinedMatches,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth();
    const body = createBookingSchema.parse(await req.json());

    if (process.env.COURTBOOK_PREVIEW === "1") await expireStaleHolds();
    const result = await createHoldBooking({
      playerId: user.userId,
      venueId: body.venueId,
      dateStr: body.dateStr,
      slots: body.slots,
      addons: body.addons,
      couponCode: body.couponCode,
      paymentMethod: body.paymentMethod,
      idempotencyKey: body.idempotencyKey,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
