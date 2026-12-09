import { withTransaction } from "@/db";
import { getPaymentGateway } from "./gateway.adapter";
import { postBalancedJournalEntry } from "./ledger.service";

export interface SettlementRunSummary {
  venueBatchesCreated: number;
  hostBatchesCreated: number;
  totalSettledSatang: number;
}

/**
 * T+1 / T+2 Automated Settlement Worker:
 * 1. Auto-completes past CONFIRMED/CHECKED_IN bookings whose end_time has passed.
 * 2. Finds COMPLETED bookings past the 12-hour dispute window with APPROVED KYC and payout_hold = FALSE.
 * 3. Groups by venue, creates idempotent payout_batches + payout_items (UNIQUE booking_id prevents double pay).
 * 4. Settles Open Match collected pools back to Host after match completion + 12h dispute window.
 */
export async function runDailySettlement(): Promise<SettlementRunSummary> {
  const gateway = getPaymentGateway();
  let venueBatchesCreated = 0;
  let hostBatchesCreated = 0;
  let totalSettledSatang = 0;

  await withTransaction(async (client) => {
    // Step 1: Auto-complete past bookings
    await client.query(
      `UPDATE bookings
       SET status = 'COMPLETED', updated_at = NOW()
       WHERE status IN ('CONFIRMED', 'CHECKED_IN')
         AND booking_end_at <= NOW()`
    );

    // Auto-complete finished open matches
    await client.query(
      `UPDATE open_matches om
       SET status = 'COMPLETED', updated_at = NOW()
       FROM bookings b
       WHERE om.booking_id = b.id
         AND om.status IN ('OPEN', 'FULL')
         AND b.status = 'COMPLETED'`
    );

    // Step 2: Find eligible venue bookings (completed >= 12h ago, KYC approved, not held, not yet paid out)
    const eligibleVenueBookings = await client.query<{
      booking_id: string;
      venue_id: string;
      owner_net_satang: string;
      gateway_recipient_id: string | null;
    }>(
      `SELECT
         b.id AS booking_id,
         b.venue_id,
         b.owner_net_satang::text,
         k.gateway_recipient_id
       FROM bookings b
       JOIN venues v ON v.id = b.venue_id
       JOIN owner_kyc_submissions k ON k.venue_id = v.id
       LEFT JOIN payout_items pi ON pi.booking_id = b.id
       WHERE b.status = 'COMPLETED'
         AND b.booking_end_at <= NOW() - INTERVAL '12 hours'
         AND k.status = 'APPROVED'
         AND v.payout_hold = FALSE
         AND b.owner_net_satang > 0
         AND pi.id IS NULL
       FOR UPDATE OF b SKIP LOCKED`
    );

    // Group by venue_id
    const byVenue = new Map<
      string,
      { recipientId: string; items: { bookingId: string; amount: number }[] }
    >();
    for (const row of eligibleVenueBookings.rows) {
      const amt = Number(row.owner_net_satang);
      const bucket = byVenue.get(row.venue_id) ?? {
        recipientId: row.gateway_recipient_id ?? `venue_${row.venue_id}`,
        items: [],
      };
      bucket.items.push({ bookingId: row.booking_id, amount: amt });
      byVenue.set(row.venue_id, bucket);
    }

    for (const [venueId, group] of byVenue.entries()) {
      const batchTotal = group.items.reduce((sum, i) => sum + i.amount, 0);
      if (batchTotal <= 0) continue;

      const batchRes = await client.query<{ id: string }>(
        `INSERT INTO payout_batches (
           batch_date, recipient_type, venue_id, total_amount_satang,
           status, scheduled_at
         ) VALUES (CURRENT_DATE, 'VENUE_OWNER', $1, $2, 'PROCESSING', NOW())
         RETURNING id`,
        [venueId, batchTotal]
      );
      const batchId = batchRes.rows[0].id;

      for (const item of group.items) {
        await client.query(
          `INSERT INTO payout_items (payout_batch_id, booking_id, net_amount_satang)
           VALUES ($1, $2, $3)`,
          [batchId, item.bookingId, item.amount]
        );
      }

      const transfer = await gateway.createPayoutTransfer({
        recipientId: group.recipientId,
        amountSatang: batchTotal,
        referenceId: batchId,
      });

      await client.query(
        `UPDATE payout_batches
         SET status = $1::payout_status, gateway_transfer_id = $2,
             paid_at = CASE WHEN $1::payout_status = 'PAID' THEN NOW() ELSE NULL END
         WHERE id = $3`,
        [transfer.status, transfer.gatewayTransferId, batchId]
      );

      await postBalancedJournalEntry(client, {
        referenceType: "PAYOUT",
        referenceId: batchId,
        lines: [
          {
            accountCode: `VENUE_PAYABLE:${venueId}`,
            accountType: "LIABILITY",
            ownerVenueId: venueId,
            direction: "DEBIT",
            amountSatang: batchTotal,
            description: `โอนเงิน T+1/T+2 รอบ ${batchId}`,
          },
          {
            accountCode: "PLATFORM_CLEARING",
            accountType: "ASSET",
            direction: "CREDIT",
            amountSatang: batchTotal,
            description: `ตัดเงินโอนออกให้สนาม ${transfer.gatewayTransferId}`,
          },
        ],
      });

      venueBatchesCreated++;
      totalSettledSatang += batchTotal;
    }

    // Step 3: Settle completed Open Match pools back to Host
    const eligibleMatches = await client.query<{
      match_id: string;
      host_user_id: string;
      pool_total_satang: string;
    }>(
      `SELECT
         om.id AS match_id,
         om.host_user_id,
         COALESCE(SUM(p.amount_paid_satang), 0)::text AS pool_total_satang
       FROM open_matches om
       JOIN bookings b ON b.id = om.booking_id
       JOIN open_match_participants p ON p.match_id = om.id AND p.status = 'CONFIRMED'
       LEFT JOIN payout_items pi ON pi.open_match_id = om.id
       WHERE om.status = 'COMPLETED'
         AND b.booking_end_at <= NOW() - INTERVAL '12 hours'
         AND pi.id IS NULL
       GROUP BY om.id, om.host_user_id`
    );

    for (const row of eligibleMatches.rows) {
      const poolTotal = Number(row.pool_total_satang);
      if (poolTotal <= 0) continue;

      const batchRes = await client.query<{ id: string }>(
        `INSERT INTO payout_batches (
           batch_date, recipient_type, host_user_id, total_amount_satang,
           status, scheduled_at
         ) VALUES (CURRENT_DATE, 'MATCH_HOST', $1, $2, 'PROCESSING', NOW())
         RETURNING id`,
        [row.host_user_id, poolTotal]
      );
      const batchId = batchRes.rows[0].id;

      await client.query(
        `INSERT INTO payout_items (payout_batch_id, open_match_id, net_amount_satang)
         VALUES ($1, $2, $3)`,
        [batchId, row.match_id, poolTotal]
      );

      const transfer = await gateway.createPayoutTransfer({
        recipientId: `host_${row.host_user_id}`,
        amountSatang: poolTotal,
        referenceId: batchId,
      });

      await client.query(
        `UPDATE payout_batches
         SET status = $1, gateway_transfer_id = $2, paid_at = NOW()
         WHERE id = $3`,
        [transfer.status, transfer.gatewayTransferId, batchId]
      );

      await postBalancedJournalEntry(client, {
        referenceType: "PAYOUT",
        referenceId: batchId,
        lines: [
          {
            accountCode: "PLATFORM_MATCH_POOL",
            accountType: "LIABILITY",
            direction: "DEBIT",
            amountSatang: poolTotal,
            description: `คืนเงินหารค่าคอร์ทก๊วนให้ Host (${row.match_id})`,
          },
          {
            accountCode: "PLATFORM_CLEARING",
            accountType: "ASSET",
            direction: "CREDIT",
            amountSatang: poolTotal,
            description: `โอนเงินก๊วนคืน Host ${transfer.gatewayTransferId}`,
          },
        ],
      });

      hostBatchesCreated++;
      totalSettledSatang += poolTotal;
    }
  });

  return { venueBatchesCreated, hostBatchesCreated, totalSettledSatang };
}
