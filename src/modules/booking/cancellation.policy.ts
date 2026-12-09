export type CancellationPolicyCode =
  | "FLEXIBLE_6H"
  | "STANDARD_24H"
  | "STRICT_48H"
  | "CREDIT_ONLY_12H";

export interface CancellationEvaluation {
  allowed: boolean;
  refundMethod: "CASH" | "PLATFORM_CREDIT" | "NONE";
  refundPercent: number;
  refundSatang: number;
  canRescheduleInstead: boolean;
  reasonTh: string;
}

export function evaluateCancellation(params: {
  policy: CancellationPolicyCode;
  initiatedBy: "PLAYER" | "VENUE" | "ADMIN";
  totalPaidSatang: number;
  bookingStartAt: Date;
  rescheduleCount: number;
  now?: Date;
}): CancellationEvaluation {
  const { policy, initiatedBy, totalPaidSatang, bookingStartAt, rescheduleCount } = params;
  const now = params.now ?? new Date();

  // Venue or Admin force-cancel always refunds 100% cash
  if (initiatedBy === "VENUE" || initiatedBy === "ADMIN") {
    return {
      allowed: true,
      refundMethod: "CASH",
      refundPercent: 100,
      refundSatang: totalPaidSatang,
      canRescheduleInstead: false,
      reasonTh: "ยกเลิกโดยสนาม/ผู้ดูแลระบบ คืนเงินเต็มจำนวน 100%",
    };
  }

  const hoursBeforeStart =
    (bookingStartAt.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (hoursBeforeStart <= 0) {
    return {
      allowed: false,
      refundMethod: "NONE",
      refundPercent: 0,
      refundSatang: 0,
      canRescheduleInstead: false,
      reasonTh: "เลยเวลาเริ่มจองแล้ว ไม่สามารถยกเลิกได้",
    };
  }

  switch (policy) {
    case "FLEXIBLE_6H":
      if (hoursBeforeStart >= 6) {
        return {
          allowed: true,
          refundMethod: "CASH",
          refundPercent: 100,
          refundSatang: totalPaidSatang,
          canRescheduleInstead: true,
          reasonTh: "ยกเลิกก่อนเวลาตี ≥ 6 ชม. (Flexible) คืนเงินสด 100%",
        };
      }
      return {
        allowed: true,
        refundMethod: "NONE",
        refundPercent: 0,
        refundSatang: 0,
        canRescheduleInstead: false,
        reasonTh: "ยกเลิกน้อยกว่า 6 ชม. ก่อนเวลาตี ไม่คืนเงิน",
      };

    case "STANDARD_24H":
      if (hoursBeforeStart >= 24) {
        return {
          allowed: true,
          refundMethod: "CASH",
          refundPercent: 100,
          refundSatang: totalPaidSatang,
          canRescheduleInstead: true,
          reasonTh: "ยกเลิกก่อนเวลาตี ≥ 24 ชม. (Standard) คืนเงินสด 100%",
        };
      }
      if (hoursBeforeStart >= 6) {
        return {
          allowed: true,
          refundMethod: "PLATFORM_CREDIT",
          refundPercent: 100,
          refundSatang: totalPaidSatang,
          canRescheduleInstead: true,
          reasonTh: "ยกเลิกช่วง 6–24 ชม. ก่อนเวลาตี คืนเป็นเครดิตในระบบ 100%",
        };
      }
      return {
        allowed: true,
        refundMethod: "NONE",
        refundPercent: 0,
        refundSatang: 0,
        canRescheduleInstead: false,
        reasonTh: "ยกเลิกน้อยกว่า 6 ชม. ก่อนเวลาตี ไม่คืนเงิน",
      };

    case "STRICT_48H":
      if (hoursBeforeStart >= 48) {
        return {
          allowed: true,
          refundMethod: "CASH",
          refundPercent: 100,
          refundSatang: totalPaidSatang,
          canRescheduleInstead: true,
          reasonTh: "ยกเลิกก่อนเวลาตี ≥ 48 ชม. (Strict) คืนเงินสด 100%",
        };
      }
      return {
        allowed: true,
        refundMethod: "NONE",
        refundPercent: 0,
        refundSatang: 0,
        canRescheduleInstead: hoursBeforeStart >= 12 && rescheduleCount < 1,
        reasonTh:
          hoursBeforeStart >= 12 && rescheduleCount < 1
            ? "ต่ำกว่า 48 ชม. ไม่คืนเงินสด แต่สามารถเลื่อนวัน/เวลาได้ 1 ครั้ง"
            : "ต่ำกว่าเงื่อนไข Strict Policy ไม่สามารถคืนเงินหรือเลื่อนเวลาได้",
      };

    case "CREDIT_ONLY_12H":
      if (hoursBeforeStart >= 12) {
        return {
          allowed: true,
          refundMethod: "PLATFORM_CREDIT",
          refundPercent: 100,
          refundSatang: totalPaidSatang,
          canRescheduleInstead: true,
          reasonTh: "ยกเลิกก่อนเวลาตี ≥ 12 ชม. คืนเป็น Platform Credit 100%",
        };
      }
      return {
        allowed: true,
        refundMethod: "NONE",
        refundPercent: 0,
        refundSatang: 0,
        canRescheduleInstead: false,
        reasonTh: "ยกเลิกน้อยกว่า 12 ชม. ก่อนเวลาตี ไม่คืนเครดิต",
      };
  }
}
