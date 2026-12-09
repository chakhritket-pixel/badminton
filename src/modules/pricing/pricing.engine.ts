import { AppError } from "@/shared/errors";

export interface PricingRuleInput {
  id: string;
  courtCategory: string;
  ruleName: string;
  appliesToHoliday: boolean;
  daysOfWeek: number[]; // 0=Sun ... 6=Sat
  startTime: string; // "HH:MM" or "HH:MM:SS"
  endTime: string; // "HH:MM" or "HH:MM:SS"
  pricePerHourSatang: number;
  priority: number;
}

export interface SlotSelectionInput {
  courtId: string;
  courtCategory: string;
  dateStr: string; // "YYYY-MM-DD" (Bangkok local date)
  startTime: string; // "HH:MM"
  endTime: string; // "HH:MM"
}

export interface AddonSelectionInput {
  addonId: string;
  name: string;
  unitPriceSatang: number;
  quantity: number;
}

export interface PricedSlotSegment {
  courtId: string;
  startTime: string;
  endTime: string;
  minutes: number;
  ruleName: string;
  priceSatang: number;
}

export interface PricingCalculationResult {
  segments: PricedSlotSegment[];
  courtSubtotalSatang: number;
  addonSubtotalSatang: number;
  grossTotalSatang: number;
}

export function timeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 24 || m < 0 || m >= 60) {
    throw new AppError("INVALID_TIME", `รูปแบบเวลาไม่ถูกต้อง: ${hhmm}`, 400);
  }
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function getDayOfWeekFromDateStr(dateStr: string): number {
  // Parse YYYY-MM-DD in UTC so local machine timezone never shifts the day
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function calculateBookingPricing(params: {
  selections: SlotSelectionInput[];
  addons: AddonSelectionInput[];
  rules: PricingRuleInput[];
  holidayDates: Set<string>;
  slotStepMinutes: 30 | 60;
  minBookingMinutes: number;
}): PricingCalculationResult {
  const { selections, addons, rules, holidayDates, slotStepMinutes, minBookingMinutes } = params;

  if (selections.length === 0) {
    throw new AppError("NO_SLOTS_SELECTED", "กรุณาเลือกอย่างน้อย 1 ช่วงเวลา", 400);
  }

  const segments: PricedSlotSegment[] = [];
  let courtSubtotalSatang = 0;

  for (const sel of selections) {
    const startMin = timeToMinutes(sel.startTime);
    const endMin = timeToMinutes(sel.endTime);
    const duration = endMin - startMin;

    if (duration <= 0) {
      throw new AppError("INVALID_DURATION", "เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น", 400);
    }
    if (duration < minBookingMinutes) {
      throw new AppError(
        "BELOW_MIN_DURATION",
        `ต้องจองขั้นต่ำ ${minBookingMinutes} นาทีต่อคอร์ท`,
        400
      );
    }
    if (duration % slotStepMinutes !== 0) {
      throw new AppError(
        "INVALID_SLOT_STEP",
        `สนามนี้รองรับช่วงเวลาทีละ ${slotStepMinutes} นาทีเท่านั้น`,
        400
      );
    }

    const isHoliday = holidayDates.has(sel.dateStr);
    const dayOfWeek = getDayOfWeekFromDateStr(sel.dateStr);

    // Split into tick segments (30 or 60 mins) so crossing Off-Peak -> Peak prices accurately
    for (let cursor = startMin; cursor < endMin; cursor += slotStepMinutes) {
      const segEnd = cursor + slotStepMinutes;

      const matchingRules = rules
        .filter((r) => {
          if (r.courtCategory !== sel.courtCategory) return false;
          if (r.appliesToHoliday) {
            if (!isHoliday) return false;
          } else {
            if (!r.daysOfWeek.includes(dayOfWeek)) return false;
          }
          const ruleStart = timeToMinutes(r.startTime);
          const ruleEnd = timeToMinutes(r.endTime);
          return cursor >= ruleStart && segEnd <= ruleEnd;
        })
        .sort((a, b) => b.priority - a.priority);

      const bestRule = matchingRules[0];
      if (!bestRule) {
        throw new AppError(
          "NO_PRICING_RULE",
          `ไม่พบอัตราค่าบริการสำหรับ ${sel.courtCategory} ช่วง ${minutesToTime(cursor)}-${minutesToTime(segEnd)}`,
          400
        );
      }

      const segmentPrice = Math.round(
        (bestRule.pricePerHourSatang * slotStepMinutes) / 60
      );

      segments.push({
        courtId: sel.courtId,
        startTime: minutesToTime(cursor),
        endTime: minutesToTime(segEnd),
        minutes: slotStepMinutes,
        ruleName: bestRule.ruleName,
        priceSatang: segmentPrice,
      });
      courtSubtotalSatang += segmentPrice;
    }
  }

  let addonSubtotalSatang = 0;
  for (const addon of addons) {
    if (addon.quantity <= 0) continue;
    addonSubtotalSatang += addon.unitPriceSatang * addon.quantity;
  }

  return {
    segments,
    courtSubtotalSatang,
    addonSubtotalSatang,
    grossTotalSatang: courtSubtotalSatang + addonSubtotalSatang,
  };
}
