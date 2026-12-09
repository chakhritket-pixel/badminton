import { query, withTransaction } from "@/db";
import { AppError } from "@/shared/errors";

export async function listKycQueue() {
  const res = await query<{
    kyc_id: string;
    venue_id: string;
    venue_name: string;
    venue_status: string;
    address_text: string;
    province: string;
    district: string;
    phone: string;
    gp_rate_bps: number;
    payout_hold: boolean;
    entity_type: string;
    legal_name: string;
    bank_code: string;
    bank_account_last4: string;
    bank_account_name: string;
    status: string;
    rejection_reason: string | null;
    court_count: number;
    created_at: Date;
  }>(
    `SELECT
       k.id AS kyc_id, v.id AS venue_id, v.name AS venue_name, v.status AS venue_status,
       v.address_text, v.province, v.district, v.phone,
       v.gp_rate_bps, v.payout_hold, k.entity_type, k.legal_name,
       k.bank_code, k.bank_account_last4, k.bank_account_name, k.status,
       k.rejection_reason,
       (SELECT COUNT(*)::int FROM courts c WHERE c.venue_id = v.id AND c.is_active = TRUE) AS court_count,
       k.created_at
     FROM owner_kyc_submissions k
     JOIN venues v ON v.id = k.venue_id
     ORDER BY CASE k.status WHEN 'PENDING' THEN 0 ELSE 1 END, k.created_at DESC`
  );
  return res.rows;
}

export async function reviewVenueKyc(params: {
  kycId: string;
  adminUserId: string;
  decision: "APPROVED" | "REJECTED";
  rejectionReason?: string;
  gpRateBps?: number;
}) {
  return withTransaction(async (client) => {
    const kRes = await client.query<{ id: string; venue_id: string }>(
      "SELECT id, venue_id FROM owner_kyc_submissions WHERE id = $1 FOR UPDATE",
      [params.kycId]
    );
    const kyc = kRes.rows[0];
    if (!kyc) throw new AppError("KYC_NOT_FOUND", "ไม่พบคำขอ KYC", 404);

    await client.query(
      `UPDATE owner_kyc_submissions
       SET status = $1, reviewed_by = $2, reviewed_at = NOW(), rejection_reason = $3
       WHERE id = $4`,
      [params.decision, params.adminUserId, params.rejectionReason ?? null, kyc.id]
    );

    if (params.decision === "APPROVED") {
      await client.query(
        `UPDATE venues
         SET status = 'ACTIVE', gp_rate_bps = COALESCE($1, gp_rate_bps), updated_at = NOW()
         WHERE id = $2`,
        [params.gpRateBps ?? null, kyc.venue_id]
      );
    } else if (params.decision === "REJECTED") {
      await client.query(
        `UPDATE venues
         SET status = 'DRAFT', updated_at = NOW()
         WHERE id = $1`,
        [kyc.venue_id]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, metadata_json)
       VALUES ($1, 'ADMIN', $2, 'VENUE_KYC', $3, $4::jsonb)`,
      [
        params.adminUserId,
        params.decision === "APPROVED" ? "KYC_APPROVED" : "KYC_REJECTED",
        kyc.venue_id,
        JSON.stringify({ kycId: kyc.id, gpRateBps: params.gpRateBps, reason: params.rejectionReason }),
      ]
    );

    return { venueId: kyc.venue_id, status: params.decision };
  });
}

export async function updateVenueAdminControls(params: {
  venueId: string;
  adminUserId: string;
  gpRateBps?: number;
  payoutHold?: boolean;
}) {
  return withTransaction(async (client) => {
    await client.query(
      `UPDATE venues
       SET gp_rate_bps = COALESCE($1, gp_rate_bps),
           payout_hold = COALESCE($2, payout_hold),
           updated_at = NOW()
       WHERE id = $3`,
      [params.gpRateBps ?? null, params.payoutHold ?? null, params.venueId]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, metadata_json)
       VALUES ($1, 'ADMIN', 'VENUE_CONTROLS_UPDATED', 'VENUE', $2, $3::jsonb)`,
      [
        params.adminUserId,
        params.venueId,
        JSON.stringify({ gpRateBps: params.gpRateBps, payoutHold: params.payoutHold }),
      ]
    );
  });
}
