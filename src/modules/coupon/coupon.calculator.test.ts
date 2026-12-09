import { describe, expect, it } from "vitest";
import {
  evaluateCouponAndSettlement,
  type CouponSpec,
} from "./coupon.calculator";

const now = new Date("2026-12-08T10:00:00Z");

function makeCoupon(overrides: Partial<CouponSpec>): CouponSpec {
  return {
    code: "TEST",
    issuerType: "PLATFORM",
    venueId: null,
    discountType: "FIXED_AMOUNT",
    discountValue: 3000,
    maxDiscountSatang: null,
    minSpendSatang: 10000,
    totalUsageLimit: 100,
    totalUsedCount: 0,
    perUserLimit: 1,
    userUsedCount: 0,
    budgetCapSatang: 100000,
    budgetUsedSatang: 0,
    validFrom: new Date("2026-12-01T00:00:00Z"),
    validUntil: new Date("2026-12-31T23:59:59Z"),
    isActive: true,
    ...overrides,
  };
}

describe("Coupon & GP Settlement Math", () => {
  it("Platform-funded coupon: Owner receives full gross minus GP; Platform absorbs discount", () => {
    const res = evaluateCouponAndSettlement({
      grossTotalSatang: 20000, // 200 THB
      venueId: "v1",
      gpRateBps: 1000, // 10%
      coupon: makeCoupon({ issuerType: "PLATFORM", discountValue: 3000 }),
      now,
    });

    expect(res.playerTotalPaidSatang).toBe(17000); // 170 THB
    expect(res.gpBaseSatang).toBe(20000);
    expect(res.gpFeeSatang).toBe(2000); // 20 THB
    expect(res.ownerNetSatang).toBe(18000); // 180 THB
    expect(res.platformMarketingExpenseSatang).toBe(3000); // 30 THB
  });

  it("Owner-funded coupon: Discount deducted BEFORE calculating GP", () => {
    const res = evaluateCouponAndSettlement({
      grossTotalSatang: 20000, // 200 THB
      venueId: "v1",
      gpRateBps: 1000, // 10%
      coupon: makeCoupon({
        issuerType: "OWNER",
        venueId: "v1",
        discountType: "FIXED_AMOUNT",
        discountValue: 3000,
      }),
      now,
    });

    expect(res.playerTotalPaidSatang).toBe(17000); // 170 THB
    expect(res.gpBaseSatang).toBe(17000);
    expect(res.gpFeeSatang).toBe(1700); // 17 THB
    expect(res.ownerNetSatang).toBe(15300); // 153 THB
    expect(res.platformMarketingExpenseSatang).toBe(0);
  });

  it("rejects coupon when budget cap would be exceeded", () => {
    expect(() =>
      evaluateCouponAndSettlement({
        grossTotalSatang: 20000,
        venueId: "v1",
        gpRateBps: 1000,
        coupon: makeCoupon({
          discountValue: 5000,
          budgetCapSatang: 10000,
          budgetUsedSatang: 8000,
        }),
        now,
      })
    ).toThrow(/งบประมาณ/);
  });

  it("rejects owner coupon used on a different venue", () => {
    expect(() =>
      evaluateCouponAndSettlement({
        grossTotalSatang: 20000,
        venueId: "v2",
        gpRateBps: 1000,
        coupon: makeCoupon({ issuerType: "OWNER", venueId: "v1" }),
        now,
      })
    ).toThrow(/สนามนี้/);
  });
});
