import { describe, expect, it } from "vitest";
import {
  assertBalancedJournal,
  buildBookingPaymentJournalLines,
} from "./ledger.service";

describe("Double-Entry Financial Ledger", () => {
  it("produces balanced journal entries for Platform-funded coupon booking", () => {
    const lines = buildBookingPaymentJournalLines({
      venueId: "v1",
      playerTotalPaidSatang: 17000,
      platformMarketingExpenseSatang: 3000,
      gpFeeSatang: 2000,
      ownerNetSatang: 18000,
      bookingCode: "BD-261208-ABCD",
    });

    const debit = lines
      .filter((l) => l.direction === "DEBIT")
      .reduce((s, l) => s + l.amountSatang, 0);
    const credit = lines
      .filter((l) => l.direction === "CREDIT")
      .reduce((s, l) => s + l.amountSatang, 0);

    expect(debit).toBe(20000);
    expect(credit).toBe(20000);
    expect(() => assertBalancedJournal(lines)).not.toThrow();
  });

  it("throws LEDGER_UNBALANCED if debit != credit", () => {
    expect(() =>
      assertBalancedJournal([
        {
          accountCode: "PLATFORM_CLEARING",
          accountType: "ASSET",
          direction: "DEBIT",
          amountSatang: 10000,
        },
        {
          accountCode: "VENUE_PAYABLE:v1",
          accountType: "LIABILITY",
          direction: "CREDIT",
          amountSatang: 9000,
        },
      ])
    ).toThrow(/unbalanced/);
  });
});
