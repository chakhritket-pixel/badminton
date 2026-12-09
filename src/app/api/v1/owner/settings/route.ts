import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, withTransaction } from "@/db";
import { requireVenueRole } from "@/modules/auth/rbac";
import { AppError, isPgUniqueViolation } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const settingsActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("TOGGLE_COURT"),
    venueId: z.string().uuid(),
    courtId: z.string().uuid(),
    isActive: z.boolean(),
  }),
  z.object({
    action: z.literal("ADD_COURT"),
    venueId: z.string().uuid(),
    courtCode: z
      .string()
      .trim()
      .min(1, "กรุณาระบุรหัสคอร์ท")
      .max(20, "รหัสคอร์ทยาวเกินไป"),
    displayName: z
      .string()
      .trim()
      .min(1, "กรุณาระบุชื่อคอร์ท")
      .max(100, "ชื่อคอร์ทยาวเกินไป"),
    surface: z.enum([
      "BWF_RUBBER",
      "STANDARD_RUBBER",
      "PARQUET_WOOD",
      "CONCRETE",
    ]),
    hasAircon: z.boolean(),
  }),
  z.object({
    action: z.literal("UPDATE_PRICING_RULE"),
    venueId: z.string().uuid(),
    ruleId: z.string().uuid(),
    pricePerHourSatang: z
      .number()
      .int("ราคาต้องเป็นจำนวนเต็ม")
      .min(0, "ราคาต้องไม่ติดลบ")
      .max(10_000_000, "ราคาสูงเกินกำหนด"),
  }),
  z.object({
    action: z.literal("ADD_ADDON"),
    venueId: z.string().uuid(),
    name: z
      .string()
      .trim()
      .min(1, "กรุณาระบุชื่อบริการเสริม")
      .max(100, "ชื่อบริการเสริมยาวเกินไป"),
    unitLabel: z
      .string()
      .trim()
      .min(1, "กรุณาระบุหน่วยนับ")
      .max(40, "หน่วยนับยาวเกินไป"),
    priceSatang: z
      .number()
      .int("ราคาต้องเป็นจำนวนเต็ม")
      .min(0, "ราคาต้องไม่ติดลบ")
      .max(10_000_000, "ราคาสูงเกินกำหนด"),
  }),
  z.object({
    action: z.literal("TOGGLE_ADDON"),
    venueId: z.string().uuid(),
    addonId: z.string().uuid(),
    isActive: z.boolean(),
  }),
  z.object({
    action: z.literal("DELETE_RECURRING_BLOCK"),
    venueId: z.string().uuid(),
    recurringBlockId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("INVITE_STAFF"),
    venueId: z.string().uuid(),
    email: z.string().trim().email("กรุณากรอกรูปแบบอีเมลให้ถูกต้อง"),
  }),
  z.object({
    action: z.literal("REMOVE_STAFF"),
    venueId: z.string().uuid(),
    userId: z.string().uuid(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = settingsActionSchema.parse(await req.json());

    // DELETE_RECURRING_BLOCK is allowed for both OWNER and STAFF; all other settings require OWNER
    const allowedRoles: ("OWNER" | "STAFF")[] =
      body.action === "DELETE_RECURRING_BLOCK"
        ? ["OWNER", "STAFF"]
        : ["OWNER"];

    const { user } = await requireVenueRole(body.venueId, allowedRoles);

    switch (body.action) {
      case "TOGGLE_COURT": {
        const res = await query<{
          id: string;
          display_name: string;
          is_active: boolean;
        }>(
          `UPDATE courts
           SET is_active = $1
           WHERE id = $2 AND venue_id = $3
           RETURNING id, display_name, is_active`,
          [body.isActive, body.courtId, body.venueId]
        );
        const court = res.rows[0];
        if (!court) {
          throw new AppError("COURT_NOT_FOUND", "ไม่พบคอร์ทที่ต้องการแก้ไข", 404);
        }
        return NextResponse.json({
          court: {
            id: court.id,
            displayName: court.display_name,
            isActive: court.is_active,
          },
        });
      }

      case "ADD_COURT": {
        const normalizedCode = body.courtCode.trim().toUpperCase();
        const courtCategory = body.hasAircon ? "VIP_AIRCON" : "STANDARD";

        const created = await withTransaction(async (client) => {
          const orderRes = await client.query<{ next_order: number }>(
            `SELECT COALESCE(MAX(sort_order), 0)::int + 1 AS next_order
             FROM courts WHERE venue_id = $1`,
            [body.venueId]
          );
          const sortOrder = orderRes.rows[0]?.next_order ?? 1;

          const insertRes = await client.query<{
            id: string;
            court_code: string;
            display_name: string;
            surface: string;
            has_aircon: boolean;
            court_category: string;
            sort_order: number;
            is_active: boolean;
          }>(
            `INSERT INTO courts (
               venue_id, court_code, display_name, surface,
               has_aircon, court_category, sort_order, is_active
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
             RETURNING id, court_code, display_name, surface::text,
                       has_aircon, court_category, sort_order, is_active`,
            [
              body.venueId,
              normalizedCode,
              body.displayName.trim(),
              body.surface,
              body.hasAircon,
              courtCategory,
              sortOrder,
            ]
          );

          // Ensure pricing rules exist for this court_category so newly added category prices cleanly
          const existingRuleRes = await client.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM pricing_rules
             WHERE venue_id = $1 AND court_category = $2`,
            [body.venueId, courtCategory]
          );

          if ((existingRuleRes.rows[0]?.cnt ?? 0) === 0) {
            const isVip = courtCategory === "VIP_AIRCON";
            const prefix = isVip ? "VIP แอร์" : "คอร์ทมาตรฐาน";
            const offPeak = isVip ? 24000 : 16000;
            const peak = isVip ? 32000 : 22000;
            const weekend = isVip ? 34000 : 24000;

            const defaultRules = [
              {
                name: `${prefix} วันธรรมดา Off-Peak (08:00-17:00)`,
                holiday: false,
                days: [1, 2, 3, 4, 5],
                start: "08:00",
                end: "17:00",
                price: offPeak,
                priority: 10,
              },
              {
                name: `${prefix} วันธรรมดา Peak Hour (17:00-23:00)`,
                holiday: false,
                days: [1, 2, 3, 4, 5],
                start: "17:00",
                end: "23:00",
                price: peak,
                priority: 20,
              },
              {
                name: `${prefix} เสาร์-อาทิตย์ (08:00-23:00)`,
                holiday: false,
                days: [0, 6],
                start: "08:00",
                end: "23:00",
                price: weekend,
                priority: 30,
              },
              {
                name: `${prefix} วันหยุดนักขัตฤกษ์`,
                holiday: true,
                days: [0, 1, 2, 3, 4, 5, 6],
                start: "08:00",
                end: "23:00",
                price: weekend,
                priority: 100,
              },
            ];

            for (const rule of defaultRules) {
              await client.query(
                `INSERT INTO pricing_rules (
                   venue_id, court_category, rule_name, applies_to_holiday,
                   days_of_week, start_time, end_time, price_per_hour_satang, priority
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [
                  body.venueId,
                  courtCategory,
                  rule.name,
                  rule.holiday,
                  rule.days,
                  rule.start,
                  rule.end,
                  rule.price,
                  rule.priority,
                ]
              );
            }
          }

          return insertRes.rows[0];
        });

        return NextResponse.json(
          {
            court: {
              id: created.id,
              courtCode: created.court_code,
              displayName: created.display_name,
              surface: created.surface,
              hasAircon: created.has_aircon,
              courtCategory: created.court_category,
              sortOrder: Number(created.sort_order),
              isActive: created.is_active,
            },
          },
          { status: 201 }
        );
      }

      case "UPDATE_PRICING_RULE": {
        const res = await query<{
          id: string;
          rule_name: string;
          price_per_hour_satang: string;
        }>(
          `UPDATE pricing_rules
           SET price_per_hour_satang = $1
           WHERE id = $2 AND venue_id = $3
           RETURNING id, rule_name, price_per_hour_satang::text`,
          [body.pricePerHourSatang, body.ruleId, body.venueId]
        );
        const rule = res.rows[0];
        if (!rule) {
          throw new AppError(
            "PRICING_RULE_NOT_FOUND",
            "ไม่พบกฎราคาที่ต้องการแก้ไข",
            404
          );
        }
        return NextResponse.json({
          pricingRule: {
            id: rule.id,
            ruleName: rule.rule_name,
            pricePerHourSatang: Number(rule.price_per_hour_satang),
          },
        });
      }

      case "ADD_ADDON": {
        const res = await query<{
          id: string;
          name: string;
          unit_label: string;
          price_satang: string;
          is_active: boolean;
        }>(
          `INSERT INTO venue_addons (venue_id, name, unit_label, price_satang, is_active)
           VALUES ($1, $2, $3, $4, TRUE)
           RETURNING id, name, unit_label, price_satang::text, is_active`,
          [
            body.venueId,
            body.name.trim(),
            body.unitLabel.trim(),
            body.priceSatang,
          ]
        );
        const addon = res.rows[0];
        return NextResponse.json(
          {
            addon: {
              id: addon.id,
              name: addon.name,
              unitLabel: addon.unit_label,
              priceSatang: Number(addon.price_satang),
              isActive: addon.is_active,
            },
          },
          { status: 201 }
        );
      }

      case "TOGGLE_ADDON": {
        const res = await query<{
          id: string;
          name: string;
          is_active: boolean;
        }>(
          `UPDATE venue_addons
           SET is_active = $1
           WHERE id = $2 AND venue_id = $3
           RETURNING id, name, is_active`,
          [body.isActive, body.addonId, body.venueId]
        );
        const addon = res.rows[0];
        if (!addon) {
          throw new AppError(
            "ADDON_NOT_FOUND",
            "ไม่พบบริการเสริมที่ต้องการแก้ไข",
            404
          );
        }
        return NextResponse.json({
          addon: {
            id: addon.id,
            name: addon.name,
            isActive: addon.is_active,
          },
        });
      }

      case "DELETE_RECURRING_BLOCK": {
        const result = await withTransaction(async (client) => {
          const rbRes = await client.query<{ id: string; title: string }>(
            `UPDATE recurring_blocks
             SET is_active = FALSE
             WHERE id = $1 AND venue_id = $2 AND is_active = TRUE
             RETURNING id, title`,
            [body.recurringBlockId, body.venueId]
          );
          const block = rbRes.rows[0];
          if (!block) {
            throw new AppError(
              "RECURRING_BLOCK_NOT_FOUND",
              "ไม่พบรายการก๊วนประจำที่ต้องการยกเลิก",
              404
            );
          }

          const relRes = await client.query<{ id: string }>(
            `UPDATE court_reservations
             SET status = 'RELEASED'
             WHERE recurring_block_id = $1
               AND venue_id = $2
               AND status = 'BLOCKED'
               AND lower(time_range) >= NOW()
             RETURNING id`,
            [body.recurringBlockId, body.venueId]
          );

          return {
            deleted: true,
            recurringBlockId: block.id,
            title: block.title,
            releasedCount: relRes.rows.length,
          };
        });

        return NextResponse.json(result);
      }

      case "INVITE_STAFF": {
        const targetRes = await query<{
          id: string;
          display_name: string;
          email: string | null;
        }>(
          `SELECT id, display_name, email
           FROM users
           WHERE LOWER(email) = LOWER($1) AND is_active = TRUE
           LIMIT 1`,
          [body.email.trim()]
        );
        const targetUser = targetRes.rows[0];
        if (!targetUser) {
          throw new AppError(
            "USER_NOT_FOUND",
            "ไม่พบบัญชีผู้ใช้ที่ลงทะเบียนด้วยอีเมลนี้ กรุณาให้พนักงานสมัครสมาชิกในระบบก่อน",
            404
          );
        }

        const existingRes = await query<{
          id: string;
          role: "OWNER" | "STAFF";
          is_active: boolean;
        }>(
          `SELECT id, role::text AS role, is_active
           FROM venue_memberships
           WHERE venue_id = $1 AND user_id = $2
           LIMIT 1`,
          [body.venueId, targetUser.id]
        );
        const existing = existingRes.rows[0];

        if (existing?.role === "OWNER" && existing.is_active) {
          throw new AppError(
            "ALREADY_OWNER",
            "ผู้ใช้นี้เป็นเจ้าของสนามนี้อยู่แล้ว",
            409
          );
        }
        if (existing?.role === "STAFF" && existing.is_active) {
          throw new AppError(
            "ALREADY_STAFF",
            "ผู้ใช้นี้เป็นพนักงานของสนามนี้อยู่แล้ว",
            409
          );
        }

        await query(
          `INSERT INTO venue_memberships (venue_id, user_id, role, is_active, invited_by)
           VALUES ($1, $2, 'STAFF', TRUE, $3)
           ON CONFLICT (venue_id, user_id)
           DO UPDATE SET role = 'STAFF', is_active = TRUE, invited_by = EXCLUDED.invited_by
           WHERE venue_memberships.role <> 'OWNER'`,
          [body.venueId, targetUser.id, user.userId]
        );

        return NextResponse.json(
          {
            staff: {
              userId: targetUser.id,
              displayName: targetUser.display_name,
              email: targetUser.email,
              role: "STAFF" as const,
            },
          },
          { status: 201 }
        );
      }

      case "REMOVE_STAFF": {
        const existingRes = await query<{
          id: string;
          role: "OWNER" | "STAFF";
          is_active: boolean;
        }>(
          `SELECT id, role::text AS role, is_active
           FROM venue_memberships
           WHERE venue_id = $1 AND user_id = $2 AND is_active = TRUE
           LIMIT 1`,
          [body.venueId, body.userId]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          throw new AppError(
            "STAFF_NOT_FOUND",
            "ไม่พบพนักงานที่ต้องการลบสิทธิ์ในสนามนี้",
            404
          );
        }
        if (existing.role === "OWNER") {
          throw new AppError(
            "CANNOT_REMOVE_OWNER",
            "ไม่สามารถลบสิทธิ์เจ้าของสนามได้",
            400
          );
        }

        await query(
          `UPDATE venue_memberships
           SET is_active = FALSE
           WHERE id = $1 AND role = 'STAFF'`,
          [existing.id]
        );

        return NextResponse.json({
          removed: true,
          userId: body.userId,
        });
      }
    }
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return handleApiError(
        new AppError(
          "DUPLICATE_VALUE",
          "รหัสคอร์ทหรือข้อมูลนี้มีอยู่ในสนามแล้ว กรุณาใช้ค่าอื่น",
          409
        )
      );
    }
    return handleApiError(err);
  }
}
