import { withTransaction } from "@/db";
import { AppError, isPgExclusionViolation } from "@/shared/errors";
import { getDayOfWeekFromDateStr } from "@/modules/pricing/pricing.engine";

export async function createWalkinBlock(params: {
  venueId: string;
  courtId: string;
  dateStr: string;
  startTime: string;
  endTime: string;
  note: string;
  actorUserId: string;
}) {
  const startIso = `${params.dateStr}T${params.startTime}:00+07:00`;
  const endIso = `${params.dateStr}T${params.endTime}:00+07:00`;

  return withTransaction(async (client) => {
    try {
      const res = await client.query<{ id: string }>(
        `INSERT INTO court_reservations (
           venue_id, court_id, reservation_type, status,
           time_range, walkin_note, created_by
         ) VALUES (
           $1, $2, 'WALK_IN', 'BLOCKED',
           tstzrange($3::timestamptz, $4::timestamptz, '[)'), $5, $6
         ) RETURNING id`,
        [params.venueId, params.courtId, startIso, endIso, params.note, params.actorUserId]
      );
      return { reservationId: res.rows[0].id };
    } catch (err) {
      if (isPgExclusionViolation(err)) {
        throw new AppError(
          "SLOT_CONFLICT",
          "ช่วงเวลานี้มีการจองออนไลน์หรือบล็อกคอร์ทไว้อยู่แล้ว",
          409
        );
      }
      throw err;
    }
  });
}

export async function releaseManualBlock(params: {
  venueId: string;
  reservationId: string;
}) {
  return withTransaction(async (client) => {
    const res = await client.query<{ id: string }>(
      `UPDATE court_reservations
       SET status = 'RELEASED'
       WHERE id = $1 AND venue_id = $2
         AND reservation_type IN ('WALK_IN', 'RECURRING_BLOCK', 'MAINTENANCE')
         AND status = 'BLOCKED'
       RETURNING id`,
      [params.reservationId, params.venueId]
    );
    if (!res.rows[0]) {
      throw new AppError("BLOCK_NOT_FOUND", "ไม่พบรายการบล็อกคอร์ทที่ต้องการปลดล็อก", 404);
    }
    return { released: true };
  });
}

/**
 * Create a recurring weekly/monthly block rule (ก๊วนประจำ) and materialize slots.
 * Atomically fails with conflict dates if any slot overlaps an existing online booking!
 */
export async function createRecurringBlock(params: {
  venueId: string;
  courtId: string;
  title: string;
  contactPhone?: string;
  daysOfWeek: number[]; // 0=Sun..6=Sat
  startTime: string;
  endTime: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveUntil: string; // YYYY-MM-DD
  actorUserId: string;
}) {
  return withTransaction(async (client) => {
    const ruleRes = await client.query<{ id: string }>(
      `INSERT INTO recurring_blocks (
         venue_id, court_id, title, contact_phone, days_of_week,
         start_time, end_time, effective_from, effective_until, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10)
       RETURNING id`,
      [
        params.venueId,
        params.courtId,
        params.title,
        params.contactPhone ?? null,
        params.daysOfWeek,
        params.startTime,
        params.endTime,
        params.effectiveFrom,
        params.effectiveUntil,
        params.actorUserId,
      ]
    );
    const recurringBlockId = ruleRes.rows[0].id;

    // Iterate dates from effectiveFrom to effectiveUntil (capped at 90 days per batch)
    const [sy, sm, sd] = params.effectiveFrom.split("-").map(Number);
    const [ey, em, ed] = params.effectiveUntil.split("-").map(Number);
    const startUtc = Date.UTC(sy, sm - 1, sd);
    const endUtc = Date.UTC(ey, em - 1, ed);
    const maxDays = 92;

    let createdCount = 0;
    const conflictDates: string[] = [];

    for (let ts = startUtc, i = 0; ts <= endUtc && i < maxDays; ts += 86_400_000, i++) {
      const d = new Date(ts);
      const dateStr = d.toISOString().slice(0, 10);
      const dow = getDayOfWeekFromDateStr(dateStr);
      if (!params.daysOfWeek.includes(dow)) continue;

      const startIso = `${dateStr}T${params.startTime}:00+07:00`;
      const endIso = `${dateStr}T${params.endTime}:00+07:00`;

      try {
        await client.query("SAVEPOINT sp_recur");
        await client.query(
          `INSERT INTO court_reservations (
             venue_id, court_id, recurring_block_id, reservation_type, status,
             time_range, walkin_note, created_by
           ) VALUES (
             $1, $2, $3, 'RECURRING_BLOCK', 'BLOCKED',
             tstzrange($4::timestamptz, $5::timestamptz, '[)'), $6, $7
           )`,
          [
            params.venueId,
            params.courtId,
            recurringBlockId,
            startIso,
            endIso,
            `ก๊วนประจำ: ${params.title}`,
            params.actorUserId,
          ]
        );
        await client.query("RELEASE SAVEPOINT sp_recur");
        createdCount++;
      } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT sp_recur");
        if (isPgExclusionViolation(err)) {
          conflictDates.push(dateStr);
        } else {
          throw err;
        }
      }
    }

    if (conflictDates.length > 0) {
      throw new AppError(
        "RECURRING_CONFLICT",
        `พบช่วงเวลาชนกับการจองที่มีอยู่แล้วในวันที่: ${conflictDates.join(", ")}`,
        409,
        { conflictDates }
      );
    }

    return { recurringBlockId, slotsBlocked: createdCount };
  });
}

export async function checkInBookingByQr(params: {
  venueId: string;
  qrTokenOrBookingCode: string;
  actorUserId: string;
}) {
  return withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      booking_code: string;
      status: string;
      venue_id: string;
    }>(
      `SELECT id, booking_code, status, venue_id
       FROM bookings
       WHERE venue_id = $1
         AND (checkin_qr_token = $2 OR UPPER(booking_code) = UPPER($2))
       FOR UPDATE`,
      [params.venueId, params.qrTokenOrBookingCode.trim()]
    );
    const booking = res.rows[0];
    if (!booking) {
      throw new AppError("BOOKING_NOT_FOUND", "ไม่พบใบจองนี้ในสนามของคุณ", 404);
    }
    if (booking.status === "CHECKED_IN") {
      return { alreadyCheckedIn: true, bookingCode: booking.booking_code };
    }
    if (booking.status !== "CONFIRMED") {
      throw new AppError(
        "INVALID_BOOKING_STATUS",
        `ไม่สามารถเช็กอินได้ สถานะปัจจุบันคือ ${booking.status}`,
        400
      );
    }

    await client.query(
      `UPDATE bookings
       SET status = 'CHECKED_IN', checked_in_at = NOW(), checked_in_by = $1, updated_at = NOW()
       WHERE id = $2`,
      [params.actorUserId, booking.id]
    );

    return { alreadyCheckedIn: false, bookingCode: booking.booking_code };
  });
}
