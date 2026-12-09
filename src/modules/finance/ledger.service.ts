import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { AppError } from "@/shared/errors";

export interface JournalLineInput {
  accountCode: string;
  accountType: "ASSET" | "LIABILITY" | "REVENUE" | "EXPENSE";
  ownerVenueId?: string | null;
  ownerUserId?: string | null;
  direction: "DEBIT" | "CREDIT";
  amountSatang: number;
  description?: string;
}

export function assertBalancedJournal(lines: JournalLineInput[]): void {
  if (lines.length < 2) {
    throw new AppError("LEDGER_INVALID", "รายการบัญชีต้องมีอย่างน้อย 2 บรรทัด", 500);
  }
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    if (!Number.isInteger(line.amountSatang) || line.amountSatang <= 0) {
      throw new AppError("LEDGER_INVALID_AMOUNT", "ยอดเงินใน Ledger ต้องเป็นจำนวนเต็มบวก", 500);
    }
    if (line.direction === "DEBIT") debit += line.amountSatang;
    else credit += line.amountSatang;
  }
  if (debit !== credit) {
    throw new AppError(
      "LEDGER_UNBALANCED",
      `Double-entry ledger unbalanced: DEBIT=${debit} != CREDIT=${credit}`,
      500
    );
  }
}

export async function postBalancedJournalEntry(
  client: PoolClient,
  params: {
    referenceType: "BOOKING" | "REFUND" | "OPEN_MATCH" | "PAYOUT" | "COUPON";
    referenceId: string;
    lines: JournalLineInput[];
  }
): Promise<string> {
  assertBalancedJournal(params.lines);
  const txGroupId = crypto.randomUUID();

  for (const line of params.lines) {
    const acctRes = await client.query<{ id: string }>(
      `INSERT INTO ledger_accounts (account_code, account_type, owner_venue_id, owner_user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (account_code) DO UPDATE SET account_code = EXCLUDED.account_code
       RETURNING id`,
      [
        line.accountCode,
        line.accountType,
        line.ownerVenueId ?? null,
        line.ownerUserId ?? null,
      ]
    );
    const accountId = acctRes.rows[0].id;

    await client.query(
      `INSERT INTO ledger_entries (
         transaction_group_id, account_id, direction, amount_satang,
         reference_type, reference_id, description
       ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        txGroupId,
        accountId,
        line.direction,
        line.amountSatang,
        params.referenceType,
        params.referenceId,
        line.description ?? null,
      ]
    );
  }

  return txGroupId;
}

/**
 * Build journal lines for a confirmed booking payment (handles Platform & Owner coupons + GP).
 */
export function buildBookingPaymentJournalLines(params: {
  venueId: string;
  playerTotalPaidSatang: number;
  gpFeeSatang: number;
  ownerNetSatang: number;
  platformMarketingExpenseSatang: number;
  bookingCode: string;
}): JournalLineInput[] {
  const lines: JournalLineInput[] = [];

  if (params.playerTotalPaidSatang > 0) {
    lines.push({
      accountCode: "PLATFORM_CLEARING",
      accountType: "ASSET",
      direction: "DEBIT",
      amountSatang: params.playerTotalPaidSatang,
      description: `รับชำระค่าจอง ${params.bookingCode}`,
    });
  }

  if (params.platformMarketingExpenseSatang > 0) {
    lines.push({
      accountCode: "PLATFORM_COUPON_EXPENSE",
      accountType: "EXPENSE",
      direction: "DEBIT",
      amountSatang: params.platformMarketingExpenseSatang,
      description: `ส่วนลดคูปองแพลตฟอร์ม ${params.bookingCode}`,
    });
  }

  if (params.gpFeeSatang > 0) {
    lines.push({
      accountCode: "PLATFORM_GP_REVENUE",
      accountType: "REVENUE",
      direction: "CREDIT",
      amountSatang: params.gpFeeSatang,
      description: `รายได้ค่า GP ${params.bookingCode}`,
    });
  }

  if (params.ownerNetSatang > 0) {
    lines.push({
      accountCode: `VENUE_PAYABLE:${params.venueId}`,
      accountType: "LIABILITY",
      ownerVenueId: params.venueId,
      direction: "CREDIT",
      amountSatang: params.ownerNetSatang,
      description: `ยอดค้างจ่ายเจ้าของสนาม ${params.bookingCode}`,
    });
  }

  assertBalancedJournal(lines);
  return lines;
}
