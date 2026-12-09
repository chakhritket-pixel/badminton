import { describe, expect, it } from "vitest";
import {
  calculateBookingPricing,
  type PricingRuleInput,
} from "./pricing.engine";

const SAMPLE_RULES: PricingRuleInput[] = [
  {
    id: "r1",
    courtCategory: "STANDARD",
    ruleName: "Weekday Off-Peak",
    appliesToHoliday: false,
    daysOfWeek: [1, 2, 3, 4, 5],
    startTime: "08:00",
    endTime: "17:00",
    pricePerHourSatang: 16000,
    priority: 10,
  },
  {
    id: "r2",
    courtCategory: "STANDARD",
    ruleName: "Weekday Peak",
    appliesToHoliday: false,
    daysOfWeek: [1, 2, 3, 4, 5],
    startTime: "17:00",
    endTime: "23:00",
    pricePerHourSatang: 22000,
    priority: 20,
  },
  {
    id: "r3",
    courtCategory: "STANDARD",
    ruleName: "Public Holiday",
    appliesToHoliday: true,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    startTime: "08:00",
    endTime: "23:00",
    pricePerHourSatang: 25000,
    priority: 100,
  },
];

describe("Pricing Engine", () => {
  it("accurately splits pricing across Off-Peak -> Peak boundary (16:00-18:00)", () => {
    const res = calculateBookingPricing({
      selections: [
        {
          courtId: "c1",
          courtCategory: "STANDARD",
          dateStr: "2026-12-08", // Tuesday
          startTime: "16:00",
          endTime: "18:00",
        },
      ],
      addons: [{ addonId: "a1", name: "เช่าไม้", unitPriceSatang: 6000, quantity: 2 }],
      rules: SAMPLE_RULES,
      holidayDates: new Set(),
      slotStepMinutes: 60,
      minBookingMinutes: 60,
    });

    expect(res.segments).toHaveLength(2);
    expect(res.segments[0].priceSatang).toBe(16000);
    expect(res.segments[1].priceSatang).toBe(22000);
    expect(res.courtSubtotalSatang).toBe(38000);
    expect(res.addonSubtotalSatang).toBe(12000);
    expect(res.grossTotalSatang).toBe(50000);
  });

  it("overrides weekday rate with Public Holiday rate when date is a holiday", () => {
    const res = calculateBookingPricing({
      selections: [
        {
          courtId: "c1",
          courtCategory: "STANDARD",
          dateStr: "2026-12-10", // Constitution Day (Thursday)
          startTime: "10:00",
          endTime: "12:00",
        },
      ],
      addons: [],
      rules: SAMPLE_RULES,
      holidayDates: new Set(["2026-12-10"]),
      slotStepMinutes: 60,
      minBookingMinutes: 60,
    });

    expect(res.courtSubtotalSatang).toBe(50000); // 2 hrs * 250 THB
    expect(res.segments[0].ruleName).toBe("Public Holiday");
  });

  it("supports 30-minute slot granularity when enabled on venue", () => {
    const res = calculateBookingPricing({
      selections: [
        {
          courtId: "c1",
          courtCategory: "STANDARD",
          dateStr: "2026-12-08",
          startTime: "16:30",
          endTime: "18:00", // 30m off-peak (80 THB) + 60m peak (220 THB)
        },
      ],
      addons: [],
      rules: SAMPLE_RULES,
      holidayDates: new Set(),
      slotStepMinutes: 30,
      minBookingMinutes: 60,
    });

    expect(res.segments).toHaveLength(3);
    expect(res.courtSubtotalSatang).toBe(8000 + 11000 + 11000);
  });

  it("rejects 90-minute selection when venue step is 60 minutes", () => {
    expect(() =>
      calculateBookingPricing({
        selections: [
          {
            courtId: "c1",
            courtCategory: "STANDARD",
            dateStr: "2026-12-08",
            startTime: "16:00",
            endTime: "17:30",
          },
        ],
        addons: [],
        rules: SAMPLE_RULES,
        holidayDates: new Set(),
        slotStepMinutes: 60,
        minBookingMinutes: 60,
      })
    ).toThrow(/60 นาที/);
  });
});
