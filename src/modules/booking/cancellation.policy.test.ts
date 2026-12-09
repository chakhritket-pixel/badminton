import { describe, expect, it } from "vitest";
import { evaluateCancellation } from "./cancellation.policy";

describe("Cancellation Policy Templates", () => {
  const start = new Date("2026-12-10T18:00:00+07:00");

  it("STANDARD_24H: >= 24h returns 100% CASH; 6-24h returns 100% PLATFORM_CREDIT; < 6h returns NONE", () => {
    const r30h = evaluateCancellation({
      policy: "STANDARD_24H",
      initiatedBy: "PLAYER",
      totalPaidSatang: 40000,
      bookingStartAt: start,
      rescheduleCount: 0,
      now: new Date(start.getTime() - 30 * 3600 * 1000),
    });
    expect(r30h.refundMethod).toBe("CASH");
    expect(r30h.refundSatang).toBe(40000);

    const r12h = evaluateCancellation({
      policy: "STANDARD_24H",
      initiatedBy: "PLAYER",
      totalPaidSatang: 40000,
      bookingStartAt: start,
      rescheduleCount: 0,
      now: new Date(start.getTime() - 12 * 3600 * 1000),
    });
    expect(r12h.refundMethod).toBe("PLATFORM_CREDIT");
    expect(r12h.refundSatang).toBe(40000);

    const r2h = evaluateCancellation({
      policy: "STANDARD_24H",
      initiatedBy: "PLAYER",
      totalPaidSatang: 40000,
      bookingStartAt: start,
      rescheduleCount: 0,
      now: new Date(start.getTime() - 2 * 3600 * 1000),
    });
    expect(r2h.refundMethod).toBe("NONE");
    expect(r2h.refundSatang).toBe(0);
  });

  it("STRICT_48H: allows 1x reschedule between 12h-48h with no cash refund", () => {
    const res = evaluateCancellation({
      policy: "STRICT_48H",
      initiatedBy: "PLAYER",
      totalPaidSatang: 40000,
      bookingStartAt: start,
      rescheduleCount: 0,
      now: new Date(start.getTime() - 20 * 3600 * 1000),
    });
    expect(res.refundMethod).toBe("NONE");
    expect(res.canRescheduleInstead).toBe(true);
  });

  it("Venue-initiated cancellation ALWAYS refunds 100% cash even 1 hour before start", () => {
    const res = evaluateCancellation({
      policy: "STRICT_48H",
      initiatedBy: "VENUE",
      totalPaidSatang: 40000,
      bookingStartAt: start,
      rescheduleCount: 1,
      now: new Date(start.getTime() - 1 * 3600 * 1000),
    });
    expect(res.refundMethod).toBe("CASH");
    expect(res.refundSatang).toBe(40000);
  });
});
