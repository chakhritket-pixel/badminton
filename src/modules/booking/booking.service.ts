import crypto from "node:crypto";
import { query, withTransaction } from "@/db";
import { AppError, isPgExclusionViolation } from "@/shared/errors";
import { withShortLock } from "@/shared/lock";
import {
  calculateBookingPricing,
  type PricingRuleInput,
} from "@/modules/pricing/pricing.engine";
import {
  evaluateCouponAndSettlement,
  type CouponSpec,
} from "@/modules/coupon/coupon.calculator";
import {
  evaluateCancellation,
  type CancellationPolicyCode,
} from "./cancellation.policy";
import { getPaymentGateway } from "@/modules/finance/gateway.adapter";
import {
  buildBookingPaymentJournalLines,
  postBalancedJournalEntry,
} from "@/modules/finance/ledger.service";
import { sendNotification } from "@/modules/notification/notification.service";

export interface CreateHoldBookingInput {
  playerId: string;
  venueId: string;
  dateStr: string; // YYYY-MM-DD
  slots: { courtId: string; startTime: string; endTime: string }[];
  addons: { addonId: string; quantity: number }[];
  couponCode?: string;
  paymentMethod: "PROMPTPAY" | "CREDIT_CARD";
  idempotencyKey?: string;
}

function generateBookingCode(): string {
  const now = new Date();
  const ymd = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `BD-${ymd}-${suffix}`;
}

export async function createHoldBooking(input: CreateHoldBookingInput) {
  const lockKey = `lock:venue:${input.venueId}:${input.dateStr}`;

  return withShortLock(lockKey, 5000, async () => {
    const gateway = getPaymentGateway();

    const txResult = await withTransaction(async (client) => {
      // Idempotency check
      if (input.idempotencyKey) {
        const existing = await client.query<{ id: string; booking_code: string }>(
          "SELECT id, booking_code FROM bookings WHERE idempotency_key = $1",
          [input.idempotencyKey]
        );
        if (existing.rows[0]) {
          throw new AppError("DUPLICATE_REQUEST", "คำขอจองนี้ถูกสร้างไปแล้ว", 409, existing.rows[0]);
        }
      }

      // 1. Load venue & verify ACTIVE
      const venueRes = await client.query<{
        id: string;
        name: string;
        slot_step_minutes: number;
        min_booking_minutes: number;
        cancellation_policy: CancellationPolicyCode;
        gp_rate_bps: number;
        status: string;
      }>(
        `SELECT id, name, slot_step_minutes, min_booking_minutes, cancellation_policy, gp_rate_bps, status
         FROM venues WHERE id = $1`,
        [input.venueId]
      );
      const venue = venueRes.rows[0];
      if (!venue || venue.status !== "ACTIVE") {
        throw new AppError("VENUE_NOT_AVAILABLE", "สนามไม่พร้อมให้บริการจองออนไลน์ในขณะนี้", 404);
      }

      // 2. Load requested courts
      const courtIds = [...new Set(input.slots.map((s) => s.courtId))];
      const courtsRes = await client.query<{ id: string; court_category: string }>(
        `SELECT id, court_category FROM courts
         WHERE venue_id = $1 AND id = ANY($2::uuid[]) AND is_active = TRUE`,
        [input.venueId, courtIds]
      );
      const courtMap = new Map(courtsRes.rows.map((c) => [c.id, c.court_category]));
      if (courtMap.size !== courtIds.length) {
        throw new AppError("INVALID_COURT", "พบคอร์ทที่ไม่ถูกต้องหรือถูกปิดใช้งาน", 400);
      }

      // 3. Load pricing rules & holidays
      const rulesRes = await client.query<{
        id: string;
        court_category: string;
        rule_name: string;
        applies_to_holiday: boolean;
        days_of_week: number[];
        start_time: string;
        end_time: string;
        price_per_hour_satang: string;
        priority: number;
      }>(
        `SELECT id, court_category, rule_name, applies_to_holiday, days_of_week,
                start_time::text, end_time::text, price_per_hour_satang::text, priority
         FROM pricing_rules WHERE venue_id = $1 AND is_active = TRUE`,
        [input.venueId]
      );
      const rules: PricingRuleInput[] = rulesRes.rows.map((r) => ({
        id: r.id,
        courtCategory: r.court_category,
        ruleName: r.rule_name,
        appliesToHoliday: r.applies_to_holiday,
        daysOfWeek: r.days_of_week,
        startTime: r.start_time.slice(0, 5),
        endTime: r.end_time.slice(0, 5),
        pricePerHourSatang: Number(r.price_per_hour_satang),
        priority: r.priority,
      }));

      const holidayRes = await client.query<{ holiday_date: string }>(
        "SELECT holiday_date::text FROM public_holidays WHERE holiday_date = $1::date",
        [input.dateStr]
      );
      const holidayDates = new Set(holidayRes.rows.map((h) => h.holiday_date));

      // 4. Load requested addons
      const addonSelections: { addonId: string; name: string; unitPriceSatang: number; quantity: number }[] = [];
      if (input.addons.length > 0) {
        const addonIds = input.addons.map((a) => a.addonId);
        const addonsRes = await client.query<{ id: string; name: string; price_satang: string }>(
          `SELECT id, name, price_satang::text FROM venue_addons
           WHERE venue_id = $1 AND id = ANY($2::uuid[]) AND is_active = TRUE`,
          [input.venueId, addonIds]
        );
        const addonMap = new Map(addonsRes.rows.map((a) => [a.id, a]));
        for (const reqAddon of input.addons) {
          if (reqAddon.quantity <= 0) continue;
          const found = addonMap.get(reqAddon.addonId);
          if (!found) throw new AppError("INVALID_ADDON", "ไม่พบบริการเสริมที่เลือก", 400);
          addonSelections.push({
            addonId: found.id,
            name: found.name,
            unitPriceSatang: Number(found.price_satang),
            quantity: reqAddon.quantity,
          });
        }
      }

      // 5. Calculate pricing
      const pricing = calculateBookingPricing({
        selections: input.slots.map((s) => ({
          courtId: s.courtId,
          courtCategory: courtMap.get(s.courtId)!,
          dateStr: input.dateStr,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
        addons: addonSelections,
        rules,
        holidayDates,
        slotStepMinutes: venue.slot_step_minutes === 30 ? 30 : 60,
        minBookingMinutes: venue.min_booking_minutes,
      });

      // 6. Optional Coupon evaluation
      let couponId: string | null = null;
      let couponSpec: CouponSpec | null = null;
      if (input.couponCode && input.couponCode.trim()) {
        const cRes = await client.query<{
          id: string;
          code: string;
          issuer_type: "PLATFORM" | "OWNER";
          venue_id: string | null;
          discount_type: "PERCENTAGE" | "FIXED_AMOUNT";
          discount_value: number;
          max_discount_satang: string | null;
          min_spend_satang: string;
          total_usage_limit: number | null;
          per_user_limit: number;
          budget_cap_satang: string | null;
          budget_used_satang: string;
          valid_from: Date;
          valid_until: Date;
          is_active: boolean;
        }>("SELECT * FROM coupons WHERE UPPER(code) = UPPER($1) FOR UPDATE", [
          input.couponCode.trim(),
        ]);
        const c = cRes.rows[0];
        if (!c) {
          throw new AppError("COUPON_NOT_FOUND", "ไม่พบโค้ดคูปองนี้ในระบบ", 400);
        }
        const usageRes = await client.query<{ total_used: string; user_used: string }>(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'APPLIED')::text AS total_used,
             COUNT(*) FILTER (WHERE status = 'APPLIED' AND user_id = $2)::text AS user_used
           FROM coupon_redemptions WHERE coupon_id = $1`,
          [c.id, input.playerId]
        );
        couponId = c.id;
        couponSpec = {
          code: c.code,
          issuerType: c.issuer_type,
          venueId: c.venue_id,
          discountType: c.discount_type,
          discountValue: c.discount_value,
          maxDiscountSatang: c.max_discount_satang ? Number(c.max_discount_satang) : null,
          minSpendSatang: Number(c.min_spend_satang),
          totalUsageLimit: c.total_usage_limit,
          totalUsedCount: Number(usageRes.rows[0].total_used),
          perUserLimit: c.per_user_limit,
          userUsedCount: Number(usageRes.rows[0].user_used),
          budgetCapSatang: c.budget_cap_satang ? Number(c.budget_cap_satang) : null,
          budgetUsedSatang: Number(c.budget_used_satang),
          validFrom: new Date(c.valid_from),
          validUntil: new Date(c.valid_until),
          isActive: c.is_active,
        };
      }

      const settlement = evaluateCouponAndSettlement({
        grossTotalSatang: pricing.grossTotalSatang,
        venueId: venue.id,
        gpRateBps: venue.gp_rate_bps,
        coupon: couponSpec,
      });

      // Compute overall start & end timestamps (+07:00)
      const startDates = input.slots.map((s) => new Date(`${input.dateStr}T${s.startTime}:00+07:00`));
      const endDates = input.slots.map((s) => new Date(`${input.dateStr}T${s.endTime}:00+07:00`));
      const bookingStartAt = new Date(Math.min(...startDates.map((d) => d.getTime())));
      const bookingEndAt = new Date(Math.max(...endDates.map((d) => d.getTime())));
      if (bookingStartAt.getTime() <= Date.now()) {
        throw new AppError(
          "PAST_SLOT_NOT_ALLOWED",
          "ไม่สามารถจองช่วงเวลาที่ผ่านไปแล้วได้ กรุณาเลือกเวลาถัดไป",
          400
        );
      }
      const holdExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const bookingCode = generateBookingCode();

      // 7. Insert Booking in HOLD state
      const bookingRes = await client.query<{ id: string }>(
        `INSERT INTO bookings (
           booking_code, venue_id, player_id, status,
           court_subtotal_satang, addon_subtotal_satang, discount_satang, discount_bearer,
           total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
           cancellation_policy_snapshot, hold_expires_at, booking_start_at, booking_end_at,
           idempotency_key
         ) VALUES ($1,$2,$3,'HOLD',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         RETURNING id`,
        [
          bookingCode,
          venue.id,
          input.playerId,
          pricing.courtSubtotalSatang,
          pricing.addonSubtotalSatang,
          settlement.discountSatang,
          settlement.discountBearer,
          settlement.playerTotalPaidSatang,
          venue.gp_rate_bps,
          settlement.gpFeeSatang,
          settlement.ownerNetSatang,
          venue.cancellation_policy,
          holdExpiresAt,
          bookingStartAt,
          bookingEndAt,
          input.idempotencyKey ?? null,
        ]
      );
      const bookingId = bookingRes.rows[0].id;

      // 8. Insert court_reservations — PostgreSQL EXCLUDE USING gist enforces ZERO double booking!
      try {
        for (const s of input.slots) {
          const slotStartIso = `${input.dateStr}T${s.startTime}:00+07:00`;
          const slotEndIso = `${input.dateStr}T${s.endTime}:00+07:00`;
          const slotPrice = pricing.segments
            .filter(
              (seg) =>
                seg.courtId === s.courtId &&
                seg.startTime >= s.startTime &&
                seg.endTime <= s.endTime
            )
            .reduce((sum, seg) => sum + seg.priceSatang, 0);

          await client.query(
            `INSERT INTO court_reservations (
               venue_id, court_id, booking_id, reservation_type, status,
               time_range, price_satang, created_by
             ) VALUES (
               $1, $2, $3, 'ONLINE_BOOKING', 'HOLD',
               tstzrange($4::timestamptz, $5::timestamptz, '[)'), $6, $7
             )`,
            [venue.id, s.courtId, bookingId, slotStartIso, slotEndIso, slotPrice, input.playerId]
          );
        }
      } catch (err) {
        if (isPgExclusionViolation(err)) {
          throw new AppError(
            "SLOT_CONFLICT",
            "คอร์ทและช่วงเวลาที่เลือกเพิ่งถูกผู้อื่นจองหรือล็อกไว้แล้ว กรุณาเลือกช่วงเวลาใหม่",
            409
          );
        }
        throw err;
      }

      // 9. Insert booking_addons & coupon redemption
      for (const addon of addonSelections) {
        await client.query(
          `INSERT INTO booking_addons (booking_id, addon_id, addon_name_snapshot, unit_price_satang, quantity, subtotal_satang)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            bookingId,
            addon.addonId,
            addon.name,
            addon.unitPriceSatang,
            addon.quantity,
            addon.unitPriceSatang * addon.quantity,
          ]
        );
      }

      if (couponId && settlement.discountSatang > 0) {
        await client.query(
          `INSERT INTO coupon_redemptions (coupon_id, booking_id, user_id, discount_applied_satang, status)
           VALUES ($1,$2,$3,$4,'APPLIED')`,
          [couponId, bookingId, input.playerId, settlement.discountSatang]
        );
        await client.query(
          `UPDATE coupons SET budget_used_satang = budget_used_satang + $1 WHERE id = $2`,
          [settlement.discountSatang, couponId]
        );
      }

      return {
        bookingId,
        bookingCode,
        venueName: venue.name,
        holdExpiresAt,
        pricing,
        settlement,
      };
    });

    // 10. Create Payment Intent (outside DB transaction to avoid holding locks during HTTP)
    const intent = await gateway.createCharge({
      amountSatang: Math.max(txResult.settlement.playerTotalPaidSatang, 100),
      method: input.paymentMethod,
      referenceCode: txResult.bookingCode,
      description: `จองคอร์ท ${txResult.venueName} (${txResult.bookingCode})`,
    });

    await query(
      `INSERT INTO payments (
         purpose, booking_id, payer_user_id, gateway_name, gateway_charge_id,
         payment_method, amount_satang, status
       ) VALUES ('BOOKING_PAYMENT', $1, $2, $3, $4, $5, $6, 'PENDING')`,
      [
        txResult.bookingId,
        input.playerId,
        intent.gatewayName,
        intent.gatewayChargeId,
        intent.paymentMethod,
        txResult.settlement.playerTotalPaidSatang,
      ]
    );

    return {
      ...txResult,
      payment: intent,
    };
  });
}

/**
 * Idempotent payment confirmation called by Payment Gateway Webhook (or Mock Confirm endpoint).
 */
export async function confirmBookingFromPayment(gatewayChargeId: string) {
  const result = await withTransaction(async (client) => {
    const payRes = await client.query<{
      id: string;
      booking_id: string | null;
      status: string;
      amount_satang: string;
    }>(
      `SELECT id, booking_id, status, amount_satang::text
       FROM payments WHERE gateway_charge_id = $1 FOR UPDATE`,
      [gatewayChargeId]
    );
    const payment = payRes.rows[0];
    if (!payment || !payment.booking_id) {
      throw new AppError("PAYMENT_NOT_FOUND", "ไม่พบรายการชำระเงินนี้", 404);
    }

    if (payment.status === "SUCCEEDED") {
      return { alreadyConfirmed: true, bookingId: payment.booking_id };
    }

    const bookingRes = await client.query<{
      id: string;
      booking_code: string;
      venue_id: string;
      player_id: string;
      status: string;
      total_paid_satang: string;
      gp_fee_satang: string;
      owner_net_satang: string;
      discount_satang: string;
      discount_bearer: string | null;
    }>("SELECT * FROM bookings WHERE id = $1 FOR UPDATE", [payment.booking_id]);
    const booking = bookingRes.rows[0];

    if (!booking) throw new AppError("BOOKING_NOT_FOUND", "ไม่พบใบจอง", 404);

    // Handle edge case where hold expired right before webhook arrived
    if (booking.status === "EXPIRED") {
      try {
        await client.query(
          `UPDATE court_reservations SET status = 'CONFIRMED' WHERE booking_id = $1`,
          [booking.id]
        );
      } catch (err) {
        if (isPgExclusionViolation(err)) {
          await client.query(
            `UPDATE payments SET status = 'REFUNDED', paid_at = NOW() WHERE id = $1`,
            [payment.id]
          );
          throw new AppError(
            "LATE_PAYMENT_AUTO_REFUNDED",
            "คอร์ทหมดเวลาล็อกและมีผู้จองตัดหน้าแล้ว ระบบคืนเงินอัตโนมัติ 100%",
            409
          );
        }
        throw err;
      }
    } else {
      await client.query(
        `UPDATE court_reservations SET status = 'CONFIRMED' WHERE booking_id = $1`,
        [booking.id]
      );
    }

    const qrToken = `QR-${booking.booking_code}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    await client.query(
      `UPDATE bookings
       SET status = 'CONFIRMED', checkin_qr_token = $1, updated_at = NOW()
       WHERE id = $2`,
      [qrToken, booking.id]
    );

    await client.query(
      `UPDATE payments SET status = 'SUCCEEDED', paid_at = NOW() WHERE id = $1`,
      [payment.id]
    );

    const lines = buildBookingPaymentJournalLines({
      venueId: booking.venue_id,
      playerTotalPaidSatang: Number(booking.total_paid_satang),
      gpFeeSatang: Number(booking.gp_fee_satang),
      ownerNetSatang: Number(booking.owner_net_satang),
      platformMarketingExpenseSatang:
        booking.discount_bearer === "PLATFORM" ? Number(booking.discount_satang) : 0,
      bookingCode: booking.booking_code,
    });

    await postBalancedJournalEntry(client, {
      referenceType: "BOOKING",
      referenceId: booking.id,
      lines,
    });

    return {
      alreadyConfirmed: false,
      bookingId: booking.id,
      bookingCode: booking.booking_code,
      playerId: booking.player_id,
      venueId: booking.venue_id,
      qrToken,
    };
  });

  if (!result.alreadyConfirmed && result.playerId) {
    await sendNotification({
      userId: result.playerId,
      channel: "LINE_OA",
      templateCode: "BOOKING_CONFIRMED",
      referenceId: result.bookingId,
      payload: {
        summary: `ยืนยันการจอง ${result.bookingCode} สำเร็จแล้ว! แสดง QR Code หน้าสนามเพื่อเช็กอิน`,
        qrToken: result.qrToken,
      },
    });
  }

  return result;
}

export async function expireStaleHolds(): Promise<number> {
  return withTransaction(async (client) => {
    const expiredRes = await client.query<{ id: string }>(
      `UPDATE bookings
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'HOLD' AND hold_expires_at <= NOW()
       RETURNING id`
    );
    const ids = expiredRes.rows.map((r) => r.id);
    if (ids.length === 0) return 0;

    await client.query(
      `UPDATE court_reservations SET status = 'RELEASED' WHERE booking_id = ANY($1::uuid[])`,
      [ids]
    );

    // Release coupons & restore budget
    const redemptions = await client.query<{ coupon_id: string; discount_applied_satang: string }>(
      `UPDATE coupon_redemptions
       SET status = 'RELEASED'
       WHERE booking_id = ANY($1::uuid[]) AND status = 'APPLIED'
       RETURNING coupon_id, discount_applied_satang::text`,
      [ids]
    );
    for (const r of redemptions.rows) {
      await client.query(
        `UPDATE coupons SET budget_used_satang = GREATEST(0, budget_used_satang - $1) WHERE id = $2`,
        [Number(r.discount_applied_satang), r.coupon_id]
      );
    }

    return ids.length;
  });
}

export async function cancelBooking(params: {
  bookingId: string;
  actorUserId: string;
  initiatedBy: "PLAYER" | "VENUE" | "ADMIN";
  reason?: string;
}) {
  return withTransaction(async (client) => {
    const bRes = await client.query<{
      id: string;
      booking_code: string;
      venue_id: string;
      player_id: string;
      status: string;
      total_paid_satang: string;
      owner_net_satang: string;
      gp_fee_satang: string;
      discount_satang: string;
      discount_bearer: string | null;
      cancellation_policy_snapshot: CancellationPolicyCode;
      booking_start_at: Date;
      reschedule_count: number;
    }>("SELECT * FROM bookings WHERE id = $1 FOR UPDATE", [params.bookingId]);

    const booking = bRes.rows[0];
    if (!booking) throw new AppError("BOOKING_NOT_FOUND", "ไม่พบใบจอง", 404);
    if (params.initiatedBy === "PLAYER" && booking.player_id !== params.actorUserId) {
      throw new AppError("FORBIDDEN", "คุณไม่มีสิทธิ์ยกเลิกใบจองนี้", 403);
    }
    if (!["HOLD", "CONFIRMED"].includes(booking.status)) {
      throw new AppError("CANNOT_CANCEL", `ไม่สามารถยกเลิกใบจองสถานะ ${booking.status} ได้`, 400);
    }

    const evaluation = evaluateCancellation({
      policy: booking.cancellation_policy_snapshot,
      initiatedBy: params.initiatedBy,
      totalPaidSatang: Number(booking.total_paid_satang),
      bookingStartAt: new Date(booking.booking_start_at),
      rescheduleCount: booking.reschedule_count,
    });

    if (!evaluation.allowed) {
      throw new AppError("CANCEL_NOT_ALLOWED", evaluation.reasonTh, 400);
    }

    const nextStatus =
      params.initiatedBy === "PLAYER" ? "CANCELLED_BY_PLAYER" : "CANCELLED_BY_VENUE";

    await client.query(
      `UPDATE bookings
       SET status = $1, cancelled_at = NOW(), cancel_reason = $2, updated_at = NOW()
       WHERE id = $3`,
      [nextStatus, params.reason ?? evaluation.reasonTh, booking.id]
    );

    await client.query(
      `UPDATE court_reservations SET status = 'RELEASED' WHERE booking_id = $1`,
      [booking.id]
    );

    // If Host cancels booking, auto-cancel Open Match and refund all confirmed joiners 100%
    const matchRes = await client.query<{ id: string }>(
      `UPDATE open_matches SET status = 'CANCELLED', updated_at = NOW()
       WHERE booking_id = $1 AND status IN ('OPEN', 'FULL')
       RETURNING id`,
      [booking.id]
    );
    if (matchRes.rows[0]) {
      const refundedJoiners = await client.query<{ id: string; user_id: string; amount_paid_satang: string }>(
        `UPDATE open_match_participants
         SET status = 'CANCELLED_REFUNDED', withdrawn_at = NOW()
         WHERE match_id = $1 AND status = 'CONFIRMED'
         RETURNING id, user_id, amount_paid_satang::text`,
        [matchRes.rows[0].id]
      );
      const totalJoinerRefund = refundedJoiners.rows.reduce(
        (sum, r) => sum + Number(r.amount_paid_satang),
        0
      );
      if (totalJoinerRefund > 0) {
        await postBalancedJournalEntry(client, {
          referenceType: "REFUND",
          referenceId: matchRes.rows[0].id,
          lines: [
            {
              accountCode: "PLATFORM_MATCH_POOL",
              accountType: "LIABILITY",
              direction: "DEBIT",
              amountSatang: totalJoinerRefund,
              description: `คืนเงินผู้เข้าร่วมก๊วน 100% เนื่องจาก Host ยกเลิก ${booking.booking_code}`,
            },
            {
              accountCode: "PLATFORM_CLEARING",
              accountType: "ASSET",
              direction: "CREDIT",
              amountSatang: totalJoinerRefund,
              description: `โอนคืนผู้เข้าร่วมก๊วน ${booking.booking_code}`,
            },
          ],
        });
      }
    }

    // Apply refund / platform credit if booking was paid
    if (booking.status === "CONFIRMED" && evaluation.refundSatang > 0) {
      if (evaluation.refundMethod === "PLATFORM_CREDIT") {
        await client.query(
          `UPDATE users SET credit_balance_satang = credit_balance_satang + $1 WHERE id = $2`,
          [evaluation.refundSatang, booking.player_id]
        );
      }

      const ownerReversal = Number(booking.owner_net_satang);
      const gpReversal = Number(booking.gp_fee_satang);
      const couponReversal =
        booking.discount_bearer === "PLATFORM" ? Number(booking.discount_satang) : 0;

      const refundAccountCode =
        evaluation.refundMethod === "PLATFORM_CREDIT"
          ? "PLATFORM_PLAYER_CREDIT"
          : "PLATFORM_CLEARING";
      const refundAccountType: "LIABILITY" | "ASSET" =
        evaluation.refundMethod === "PLATFORM_CREDIT" ? "LIABILITY" : "ASSET";

      const lines = [
        ...(ownerReversal > 0
          ? [
              {
                accountCode: `VENUE_PAYABLE:${booking.venue_id}`,
                accountType: "LIABILITY" as const,
                ownerVenueId: booking.venue_id,
                direction: "DEBIT" as const,
                amountSatang: ownerReversal,
                description: `กลับรายการยอดสนาม ${booking.booking_code}`,
              },
            ]
          : []),
        ...(gpReversal > 0
          ? [
              {
                accountCode: "PLATFORM_GP_REVENUE",
                accountType: "REVENUE" as const,
                direction: "DEBIT" as const,
                amountSatang: gpReversal,
                description: `กลับรายการ GP ${booking.booking_code}`,
              },
            ]
          : []),
        ...(couponReversal > 0
          ? [
              {
                accountCode: "PLATFORM_COUPON_EXPENSE",
                accountType: "EXPENSE" as const,
                direction: "CREDIT" as const,
                amountSatang: couponReversal,
                description: `กลับรายการคูปอง ${booking.booking_code}`,
              },
            ]
          : []),
        {
          accountCode: refundAccountCode,
          accountType: refundAccountType,
          direction: "CREDIT" as const,
          amountSatang: evaluation.refundSatang,
          description: `คืนเงิน/เครดิตผู้เล่น ${booking.booking_code}`,
        },
      ];

      await postBalancedJournalEntry(client, {
        referenceType: "REFUND",
        referenceId: booking.id,
        lines,
      });
    }

    return {
      bookingId: booking.id,
      status: nextStatus,
      evaluation,
    };
  });
}
