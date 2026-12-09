import crypto from "node:crypto";
import { query, withTransaction } from "@/db";
import { AppError } from "@/shared/errors";
import { getPaymentGateway } from "@/modules/finance/gateway.adapter";
import { postBalancedJournalEntry } from "@/modules/finance/ledger.service";
import { sendNotification } from "@/modules/notification/notification.service";

export async function createOpenMatch(params: {
  bookingId: string;
  hostUserId: string;
  title: string;
  visibility: "PUBLIC" | "LINK_ONLY";
  skillLevelMin?: string;
  skillLevelMax?: string;
  maxJoiners: number;
  pricePerPersonSatang: number;
  notes?: string;
}) {
  return withTransaction(async (client) => {
    const bRes = await client.query<{
      id: string;
      player_id: string;
      status: string;
      booking_start_at: Date;
    }>("SELECT id, player_id, status, booking_start_at FROM bookings WHERE id = $1 FOR UPDATE", [
      params.bookingId,
    ]);
    const booking = bRes.rows[0];
    if (!booking) throw new AppError("BOOKING_NOT_FOUND", "ไม่พบใบจอง", 404);
    if (booking.player_id !== params.hostUserId) {
      throw new AppError("FORBIDDEN", "เฉพาะเจ้าของใบจอง (Host) เท่านั้นที่เปิดก๊วนได้", 403);
    }
    if (booking.status !== "CONFIRMED") {
      throw new AppError(
        "BOOKING_NOT_CONFIRMED",
        "ต้องชำระค่าคอร์ทและยืนยันการจองให้สำเร็จก่อนจึงจะเปิดก๊วนได้",
        400
      );
    }

    const inviteCode = `M-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    // Default withdraw deadline = 12 hours before game start (or now if game is sooner)
    const withdrawDeadline = new Date(
      Math.max(Date.now(), new Date(booking.booking_start_at).getTime() - 12 * 3600 * 1000)
    );

    const res = await client.query<{ id: string; invite_code: string }>(
      `INSERT INTO open_matches (
         booking_id, host_user_id, title, visibility, invite_code,
         skill_level_min, skill_level_max, max_joiners,
         price_per_person_satang, withdraw_deadline_at, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id, invite_code`,
      [
        params.bookingId,
        params.hostUserId,
        params.title,
        params.visibility,
        inviteCode,
        params.skillLevelMin ?? null,
        params.skillLevelMax ?? null,
        params.maxJoiners,
        params.pricePerPersonSatang,
        withdrawDeadline,
        params.notes ?? null,
      ]
    );

    return { matchId: res.rows[0].id, inviteCode: res.rows[0].invite_code };
  });
}

export async function listPublicOpenMatches(viewerUserId?: string | null) {
  const params: unknown[] = [viewerUserId ?? null];

  const res = await query<{
    id: string;
    booking_id: string;
    host_user_id: string;
    title: string;
    visibility: string;
    invite_code: string;
    skill_level_min: string | null;
    skill_level_max: string | null;
    max_joiners: number;
    current_joiners: number;
    price_per_person_satang: string;
    withdraw_deadline_at: Date;
    notes: string | null;
    status: string;
    booking_start_at: Date;
    booking_end_at: Date;
    venue_id: string;
    venue_name: string;
    venue_district: string;
    host_name: string;
    court_names: string[] | null;
    participant_names: string[] | null;
    my_participant_status: string | null;
    my_pending_charge_id: string | null;
  }>(
    `SELECT
       om.id, om.booking_id, om.host_user_id, om.title, om.visibility, om.invite_code,
       om.skill_level_min, om.skill_level_max, om.max_joiners, om.current_joiners,
       om.price_per_person_satang::text, om.withdraw_deadline_at, om.notes, om.status,
       b.booking_start_at, b.booking_end_at,
       v.id AS venue_id, v.name AS venue_name, v.district AS venue_district,
       u.display_name AS host_name,
       ARRAY(
         SELECT DISTINCT c.display_name
         FROM court_reservations cr
         JOIN courts c ON c.id = cr.court_id
         WHERE cr.booking_id = b.id AND cr.status IN ('CONFIRMED', 'HOLD')
         ORDER BY c.display_name
       ) AS court_names,
       ARRAY(
         SELECT pu.display_name
         FROM open_match_participants mp
         JOIN users pu ON pu.id = mp.user_id
         WHERE mp.match_id = om.id AND mp.status = 'CONFIRMED'
         ORDER BY mp.joined_at ASC
       ) AS participant_names,
       (
         SELECT mp.status::text
         FROM open_match_participants mp
         WHERE mp.match_id = om.id AND mp.user_id = $1::uuid
         LIMIT 1
       ) AS my_participant_status,
       (
         SELECT pay.gateway_charge_id
         FROM open_match_participants mp
         JOIN payments pay ON pay.match_participant_id = mp.id AND pay.status = 'PENDING'
         WHERE mp.match_id = om.id AND mp.user_id = $1::uuid AND mp.status = 'PENDING_PAYMENT'
         ORDER BY pay.created_at DESC
         LIMIT 1
       ) AS my_pending_charge_id
     FROM open_matches om
     JOIN bookings b ON b.id = om.booking_id
     JOIN venues v ON v.id = b.venue_id
     JOIN users u ON u.id = om.host_user_id
     WHERE om.status IN ('OPEN', 'FULL')
       AND b.booking_end_at > NOW()
       AND (
         om.visibility = 'PUBLIC'
         OR ($1::uuid IS NOT NULL AND om.host_user_id = $1::uuid)
         OR ($1::uuid IS NOT NULL AND EXISTS (
           SELECT 1 FROM open_match_participants mp2
           WHERE mp2.match_id = om.id
             AND mp2.user_id = $1::uuid
             AND mp2.status IN ('CONFIRMED', 'PENDING_PAYMENT')
         ))
       )
     ORDER BY b.booking_start_at ASC
     LIMIT 50`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    bookingId: r.booking_id,
    hostUserId: r.host_user_id,
    isHost: Boolean(viewerUserId && r.host_user_id === viewerUserId),
    title: r.title,
    visibility: r.visibility,
    inviteCode: r.invite_code,
    skillLevelMin: r.skill_level_min,
    skillLevelMax: r.skill_level_max,
    maxJoiners: r.max_joiners,
    currentJoiners: r.current_joiners,
    pricePerPersonSatang: Number(r.price_per_person_satang),
    withdrawDeadlineAt: r.withdraw_deadline_at,
    notes: r.notes,
    status: r.status,
    bookingStartAt: r.booking_start_at,
    bookingEndAt: r.booking_end_at,
    venueId: r.venue_id,
    venueName: r.venue_name,
    venueDistrict: r.venue_district,
    hostName: r.host_name,
    courtNames: r.court_names ?? [],
    participants: (r.participant_names ?? []).map((name) => ({ displayName: name })),
    myParticipantStatus: r.my_participant_status,
    myPendingChargeId: r.my_pending_charge_id,
  }));
}

export async function joinOpenMatch(params: {
  matchId: string;
  userId: string;
  paymentMethod: "PROMPTPAY" | "CREDIT_CARD";
}) {
  const gateway = getPaymentGateway();

  const participantData = await withTransaction(async (client) => {
    const mRes = await client.query<{
      id: string;
      title: string;
      host_user_id: string;
      max_joiners: number;
      current_joiners: number;
      price_per_person_satang: string;
      status: string;
    }>("SELECT * FROM open_matches WHERE id = $1 FOR UPDATE", [params.matchId]);

    const match = mRes.rows[0];
    if (!match) throw new AppError("MATCH_NOT_FOUND", "ไม่พบก๊วนนี้", 404);
    if (match.host_user_id === params.userId) {
      throw new AppError("HOST_CANNOT_JOIN", "คุณเป็นเจ้าของก๊วน (Host) อยู่แล้ว", 400);
    }
    if (match.status !== "OPEN" || match.current_joiners >= match.max_joiners) {
      throw new AppError("MATCH_FULL", "ก๊วนนี้เต็มแล้วหรือปิดรับสมัครแล้ว", 409);
    }

    const amountSatang = Number(match.price_per_person_satang);
    const holdExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const pRes = await client.query<{ id: string }>(
      `INSERT INTO open_match_participants (match_id, user_id, status, amount_paid_satang, hold_expires_at)
       VALUES ($1, $2, 'PENDING_PAYMENT', $3, $4)
       ON CONFLICT (match_id, user_id) DO UPDATE
         SET status = 'PENDING_PAYMENT', amount_paid_satang = EXCLUDED.amount_paid_satang, hold_expires_at = EXCLUDED.hold_expires_at
         WHERE open_match_participants.status IN ('WITHDRAWN_REFUNDED', 'PENDING_PAYMENT')
       RETURNING id`,
      [match.id, params.userId, amountSatang, holdExpiresAt]
    );
    if (!pRes.rows[0]) {
      throw new AppError("ALREADY_JOINED", "คุณเข้าร่วมก๊วนนี้ไปแล้ว", 409);
    }

    return {
      participantId: pRes.rows[0].id,
      matchTitle: match.title,
      amountSatang,
    };
  });

  const intent = await gateway.createCharge({
    amountSatang: participantData.amountSatang,
    method: params.paymentMethod,
    referenceCode: `MATCH-${participantData.participantId.slice(0, 8)}`,
    description: `เข้าร่วมก๊วน: ${participantData.matchTitle}`,
  });

  await query(
    `INSERT INTO payments (
       purpose, match_participant_id, payer_user_id, gateway_name,
       gateway_charge_id, payment_method, amount_satang, status
     ) VALUES ('OPEN_MATCH_JOIN', $1, $2, $3, $4, $5, $6, 'PENDING')`,
    [
      participantData.participantId,
      params.userId,
      intent.gatewayName,
      intent.gatewayChargeId,
      intent.paymentMethod,
      participantData.amountSatang,
    ]
  );

  return {
    participantId: participantData.participantId,
    payment: intent,
  };
}

export async function confirmOpenMatchJoinPayment(gatewayChargeId: string) {
  const result = await withTransaction(async (client) => {
    const payRes = await client.query<{
      id: string;
      match_participant_id: string | null;
      status: string;
      amount_satang: string;
    }>(
      `SELECT id, match_participant_id, status, amount_satang::text
       FROM payments WHERE gateway_charge_id = $1 FOR UPDATE`,
      [gatewayChargeId]
    );
    const payment = payRes.rows[0];
    if (!payment || !payment.match_participant_id) {
      throw new AppError("PAYMENT_NOT_FOUND", "ไม่พบรายการชำระเงินเข้าก๊วน", 404);
    }
    if (payment.status === "SUCCEEDED") {
      return { alreadyConfirmed: true, participantId: payment.match_participant_id };
    }

    const pRes = await client.query<{ id: string; match_id: string; user_id: string }>(
      "SELECT id, match_id, user_id FROM open_match_participants WHERE id = $1 FOR UPDATE",
      [payment.match_participant_id]
    );
    const participant = pRes.rows[0];

    const mRes = await client.query<{
      id: string;
      title: string;
      host_user_id: string;
      max_joiners: number;
      current_joiners: number;
      status: string;
    }>("SELECT * FROM open_matches WHERE id = $1 FOR UPDATE", [participant.match_id]);
    const match = mRes.rows[0];

    if (match.current_joiners >= match.max_joiners || match.status !== "OPEN") {
      await client.query("UPDATE payments SET status = 'REFUNDED' WHERE id = $1", [payment.id]);
      throw new AppError("MATCH_FULL_AUTO_REFUNDED", "ก๊วนเต็มก่อนชำระสำเร็จ ระบบคืนเงินอัตโนมัติ", 409);
    }

    const nextCount = match.current_joiners + 1;
    const nextMatchStatus = nextCount >= match.max_joiners ? "FULL" : "OPEN";

    await client.query(
      "UPDATE open_match_participants SET status = 'CONFIRMED' WHERE id = $1",
      [participant.id]
    );
    await client.query(
      "UPDATE open_matches SET current_joiners = $1, status = $2, updated_at = NOW() WHERE id = $3",
      [nextCount, nextMatchStatus, match.id]
    );
    await client.query("UPDATE payments SET status = 'SUCCEEDED', paid_at = NOW() WHERE id = $1", [
      payment.id,
    ]);

    const amountSatang = Number(payment.amount_satang);
    await postBalancedJournalEntry(client, {
      referenceType: "OPEN_MATCH",
      referenceId: match.id,
      lines: [
        {
          accountCode: "PLATFORM_CLEARING",
          accountType: "ASSET",
          direction: "DEBIT",
          amountSatang,
          description: `รับเงินเข้าร่วมก๊วน ${match.title}`,
        },
        {
          accountCode: "PLATFORM_MATCH_POOL",
          accountType: "LIABILITY",
          direction: "CREDIT",
          amountSatang,
          description: `พักเงินก๊วนรอโอนคืน Host (${match.id})`,
        },
      ],
    });

    return {
      alreadyConfirmed: false,
      participantId: participant.id,
      matchId: match.id,
      matchTitle: match.title,
      hostUserId: match.host_user_id,
    };
  });

  if (!result.alreadyConfirmed && result.hostUserId) {
    await sendNotification({
      userId: result.hostUserId,
      channel: "LINE_OA",
      templateCode: "MATCH_JOINED",
      referenceId: result.matchId,
      payload: { summary: `มีผู้เล่นใหม่จ่ายเงินเข้าร่วมก๊วน "${result.matchTitle}" แล้ว!` },
    });
  }

  return result;
}

export async function withdrawFromOpenMatch(params: {
  matchId: string;
  userId: string;
}) {
  return withTransaction(async (client) => {
    const mRes = await client.query<{
      id: string;
      title: string;
      current_joiners: number;
      status: string;
      withdraw_deadline_at: Date;
    }>("SELECT id, title, current_joiners, status, withdraw_deadline_at FROM open_matches WHERE id = $1 FOR UPDATE", [
      params.matchId,
    ]);
    const match = mRes.rows[0];
    if (!match) throw new AppError("MATCH_NOT_FOUND", "ไม่พบก๊วนนี้", 404);

    const pRes = await client.query<{
      id: string;
      status: string;
      amount_paid_satang: string;
    }>(
      `SELECT id, status, amount_paid_satang::text
       FROM open_match_participants
       WHERE match_id = $1 AND user_id = $2 FOR UPDATE`,
      [params.matchId, params.userId]
    );
    const participant = pRes.rows[0];
    if (!participant || participant.status !== "CONFIRMED") {
      throw new AppError("NOT_A_PARTICIPANT", "คุณไม่ได้อยู่ในรายชื่อผู้เข้าร่วมที่ยืนยันแล้วของก๊วนนี้", 400);
    }

    if (Date.now() > new Date(match.withdraw_deadline_at).getTime()) {
      throw new AppError(
        "WITHDRAW_DEADLINE_PASSED",
        "เลยกำหนดเวลาถอนตัวรับเงินคืนแล้ว (ต้องถอนตัวก่อนเวลาปิดรับตามที่กำหนด)",
        400
      );
    }

    const refundSatang = Number(participant.amount_paid_satang);

    await client.query(
      `UPDATE open_match_participants
       SET status = 'WITHDRAWN_REFUNDED', withdrawn_at = NOW()
       WHERE id = $1`,
      [participant.id]
    );

    const nextCount = Math.max(0, match.current_joiners - 1);
    const nextStatus = match.status === "FULL" ? "OPEN" : match.status;
    await client.query(
      `UPDATE open_matches
       SET current_joiners = $1, status = $2, updated_at = NOW()
       WHERE id = $3`,
      [nextCount, nextStatus, match.id]
    );

    await client.query(
      `UPDATE payments
       SET status = 'REFUNDED'
       WHERE match_participant_id = $1 AND status = 'SUCCEEDED'`,
      [participant.id]
    );

    if (refundSatang > 0) {
      await postBalancedJournalEntry(client, {
        referenceType: "REFUND",
        referenceId: match.id,
        lines: [
          {
            accountCode: "PLATFORM_MATCH_POOL",
            accountType: "LIABILITY",
            direction: "DEBIT",
            amountSatang: refundSatang,
            description: `คืนเงินผู้เล่นถอนตัวจากก๊วน ${match.title}`,
          },
          {
            accountCode: "PLATFORM_CLEARING",
            accountType: "ASSET",
            direction: "CREDIT",
            amountSatang: refundSatang,
            description: `โอนเงินคืนผู้ถอนตัวจากก๊วน ${match.title}`,
          },
        ],
      });
    }

    return {
      matchId: match.id,
      refundSatang,
    };
  });
}
