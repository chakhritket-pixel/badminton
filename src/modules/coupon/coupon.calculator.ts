import { AppError } from "@/shared/errors";
import { calculateGpSatang } from "@/shared/money";

export type CouponIssuer = "PLATFORM" | "OWNER";
export type DiscountType = "PERCENTAGE" | "FIXED_AMOUNT";

export interface CouponSpec {
  code: string;
  issuerType: CouponIssuer;
  venueId: string | null;
  discountType: DiscountType;
  discountValue: number; // % (1-100) or satang
  maxDiscountSatang: number | null;
  minSpendSatang: number;
  totalUsageLimit: number | null;
  totalUsedCount: number;
  perUserLimit: number;
  userUsedCount: number;
  budgetCapSatang: number | null;
  budgetUsedSatang: number;
  validFrom: Date;
  validUntil: Date;
  isActive: boolean;
}

export interface SettlementMathResult {
  grossTotalSatang: number;
  discountSatang: number;
  discountBearer: CouponIssuer | null;
  playerTotalPaidSatang: number;
  gpBaseSatang: number;
  gpFeeSatang: number;
  ownerNetSatang: number;
  platformMarketingExpenseSatang: number;
}

export function evaluateCouponAndSettlement(params: {
  grossTotalSatang: number;
  venueId: string;
  gpRateBps: number;
  coupon: CouponSpec | null;
  now?: Date;
}): SettlementMathResult {
  const { grossTotalSatang, venueId, gpRateBps, coupon } = params;
  const now = params.now ?? new Date();

  let discountSatang = 0;
  let discountBearer: CouponIssuer | null = null;

  if (coupon) {
    if (!coupon.isActive) {
      throw new AppError("COUPON_INACTIVE", "คูปองนี้ถูกปิดใช้งานแล้ว", 400);
    }
    if (now < coupon.validFrom || now > coupon.validUntil) {
      throw new AppError("COUPON_EXPIRED", "คูปองหมดอายุหรือยังไม่ถึงเวลาใช้งาน", 400);
    }
    if (coupon.venueId && coupon.venueId !== venueId) {
      throw new AppError("COUPON_WRONG_VENUE", "คูปองนี้ไม่สามารถใช้กับสนามนี้ได้", 400);
    }
    if (grossTotalSatang < coupon.minSpendSatang) {
      throw new AppError("COUPON_MIN_SPEND", "ยอดจองยังไม่ถึงขั้นต่ำสำหรับใช้คูปองนี้", 400);
    }
    if (coupon.totalUsageLimit !== null && coupon.totalUsedCount >= coupon.totalUsageLimit) {
      throw new AppError("COUPON_LIMIT_REACHED", "สิทธิ์การใช้คูปองเต็มแล้ว", 400);
    }
    if (coupon.userUsedCount >= coupon.perUserLimit) {
      throw new AppError("COUPON_USER_LIMIT", "คุณใช้สิทธิ์คูปองนี้ครบจำนวนแล้ว", 400);
    }

    if (coupon.discountType === "PERCENTAGE") {
      discountSatang = Math.round((grossTotalSatang * coupon.discountValue) / 100);
    } else {
      discountSatang = coupon.discountValue;
    }

    if (coupon.maxDiscountSatang !== null) {
      discountSatang = Math.min(discountSatang, coupon.maxDiscountSatang);
    }
    discountSatang = Math.min(discountSatang, grossTotalSatang);

    if (
      coupon.budgetCapSatang !== null &&
      coupon.budgetUsedSatang + discountSatang > coupon.budgetCapSatang
    ) {
      throw new AppError("COUPON_BUDGET_EXCEEDED", "งบประมาณแคมเปญคูปองนี้หมดแล้ว", 400);
    }

    discountBearer = coupon.issuerType;
  }

  const playerTotalPaidSatang = grossTotalSatang - discountSatang;

  // Platform-funded coupon: Owner gets full gross minus GP on gross; Platform bears marketing cost
  // Owner-funded coupon: Discount deducted from venue revenue BEFORE calculating GP
  const gpBaseSatang =
    discountBearer === "OWNER" ? grossTotalSatang - discountSatang : grossTotalSatang;

  const gpFeeSatang = calculateGpSatang(gpBaseSatang, gpRateBps);
  const ownerNetSatang = gpBaseSatang - gpFeeSatang;
  const platformMarketingExpenseSatang =
    discountBearer === "PLATFORM" ? discountSatang : 0;

  return {
    grossTotalSatang,
    discountSatang,
    discountBearer,
    playerTotalPaidSatang,
    gpBaseSatang,
    gpFeeSatang,
    ownerNetSatang,
    platformMarketingExpenseSatang,
  };
}
