import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, withTransaction } from "@/db";
import { encryptSensitive } from "@/modules/auth/crypto";
import { requireAuth } from "@/modules/auth/rbac";
import { setSessionCookie } from "@/modules/auth/session";
import { AppError, isPgUniqueViolation } from "@/shared/errors";
import { handleApiError } from "@/shared/http";

const courtInputSchema = z.object({
  courtCode: z
    .string()
    .trim()
    .min(1, "กรุณาระบุรหัสคอร์ท")
    .max(20)
    .optional(),
  displayName: z.string().trim().min(1, "กรุณาระบุชื่อคอร์ท").max(100),
  surface: z
    .enum(["BWF_RUBBER", "STANDARD_RUBBER", "PARQUET_WOOD", "CONCRETE"])
    .default("STANDARD_RUBBER"),
  hasAircon: z.boolean().default(false),
  courtCategory: z.string().trim().min(1).max(40).optional(),
});

const pricingRuleInputSchema = z.object({
  courtCategory: z.string().trim().min(1).max(40),
  ruleName: z.string().trim().min(1).max(120),
  appliesToHoliday: z.boolean().default(false),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "รูปแบบเวลาไม่ถูกต้อง (HH:MM)"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "รูปแบบเวลาไม่ถูกต้อง (HH:MM)"),
  pricePerHourSatang: z.number().int().min(0),
  priority: z.number().int().min(1).max(1000).default(10),
});

const defaultPricingSchema = z.object({
  standardOffPeakBaht: z.number().min(0).max(10000).default(160),
  standardPeakBaht: z.number().min(0).max(10000).default(220),
  standardWeekendBaht: z.number().min(0).max(10000).default(240),
  vipOffPeakBaht: z.number().min(0).max(10000).default(240),
  vipPeakBaht: z.number().min(0).max(10000).default(320),
  vipWeekendBaht: z.number().min(0).max(10000).default(340),
});

const createVenueSchema = z.object({
  name: z.string().trim().min(2, "กรุณากรอกชื่อสนามอย่างน้อย 2 ตัวอักษร").max(150),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  address: z.string().trim().min(5, "กรุณากรอกที่อยู่สนาม").max(500),
  district: z.string().trim().min(1, "กรุณาระบุเขต/อำเภอ").max(100),
  province: z.string().trim().min(1, "กรุณาระบุจังหวัด").max(100),
  phone: z.string().trim().min(8, "กรุณากรอกเบอร์โทรศัพท์ติดต่อสนาม").max(30),
  lineOaId: z.string().trim().max(100).optional().or(z.literal("")),
  latitude: z.number().min(-90).max(90).default(13.7563),
  longitude: z.number().min(-180).max(180).default(100.5018),
  slotStepMinutes: z.union([z.literal(30), z.literal(60)]).default(60),
  minBookingMinutes: z.union([z.literal(60), z.literal(90), z.literal(120)]).default(60),
  cancellationPolicy: z
    .enum(["FLEXIBLE_6H", "STANDARD_24H", "STRICT_48H", "CREDIT_ONLY_12H"])
    .default("STANDARD_24H"),
  amenities: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  coverImageUrl: z.string().trim().url().optional().or(z.literal("")),
  courts: z
    .array(courtInputSchema)
    .min(1, "กรุณาเพิ่มอย่างน้อย 1 คอร์ท")
    .max(30, "รองรับสูงสุด 30 คอร์ทต่อสนามในการลงทะเบียนเริ่มต้น"),
  defaultPricing: defaultPricingSchema.optional(),
  pricingRules: z.array(pricingRuleInputSchema).max(50).optional(),
  kyc: z.object({
    entityType: z.enum(["INDIVIDUAL", "JURISTIC"]).default("INDIVIDUAL"),
    legalName: z
      .string()
      .trim()
      .min(2, "กรุณากรอกชื่อ-นามสกุล หรือชื่อนิติบุคคลสำหรับ KYC")
      .max(200),
    taxOrIdNumber: z.string().trim().max(30).optional().or(z.literal("")),
    bankCode: z.string().trim().min(2, "กรุณาเลือกธนาคาร").max(20),
    bankAccountNo: z
      .string()
      .trim()
      .refine(
        (val) => val.replace(/[\s-]/g, "").length >= 6 && /^[0-9\s-]+$/.test(val),
        "กรุณากรอกเลขที่บัญชีธนาคารให้ถูกต้อง (อย่างน้อย 6 หลัก)"
      ),
    bankAccountName: z.string().trim().max(200).optional().or(z.literal("")),
    idDocStorageKey: z.string().trim().max(255).optional().or(z.literal("")),
    bankBookStorageKey: z.string().trim().max(255).optional().or(z.literal("")),
  }),
});

function buildVenueSlug(name: string): string {
  const asciiBase = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const suffix = crypto.randomBytes(3).toString("hex");
  return asciiBase ? `${asciiBase}-${suffix}` : `venue-${suffix}`;
}

export async function GET() {
  try {
    const user = await requireAuth();
    const res = await query<{
      venue_id: string;
      slug: string;
      name: string;
      district: string;
      province: string;
      venue_status: string;
      kyc_status: string | null;
      rejection_reason: string | null;
      bank_code: string | null;
      bank_account_last4: string | null;
      court_count: number;
      created_at: Date;
    }>(
      `SELECT
         v.id AS venue_id,
         v.slug,
         v.name,
         v.district,
         v.province,
         v.status::text AS venue_status,
         k.status::text AS kyc_status,
         k.rejection_reason,
         k.bank_code,
         k.bank_account_last4,
         (SELECT COUNT(*)::int FROM courts c WHERE c.venue_id = v.id AND c.is_active = TRUE) AS court_count,
         v.created_at
       FROM venue_memberships vm
       JOIN venues v ON v.id = vm.venue_id
       LEFT JOIN owner_kyc_submissions k ON k.venue_id = v.id
       WHERE vm.user_id = $1 AND vm.role = 'OWNER' AND vm.is_active = TRUE
       ORDER BY v.created_at DESC`,
      [user.userId]
    );

    return NextResponse.json({ venues: res.rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth();
    const body = createVenueSchema.parse(await req.json());

    const cleanAccountNo = body.kyc.bankAccountNo.replace(/[\s-]/g, "");
    const bankAccountLast4 = cleanAccountNo.slice(-4);
    const bankAccountNoEnc = encryptSensitive(cleanAccountNo);
    const taxOrIdPlain =
      body.kyc.taxOrIdNumber && body.kyc.taxOrIdNumber.trim().length > 0
        ? body.kyc.taxOrIdNumber.replace(/[\s-]/g, "")
        : "PENDING_DOCUMENT_VERIFY";
    const taxOrIdNumberEnc = encryptSensitive(taxOrIdPlain);
    const bankAccountName =
      body.kyc.bankAccountName && body.kyc.bankAccountName.trim().length > 0
        ? body.kyc.bankAccountName.trim()
        : body.kyc.legalName;

    const normalizedCourts = body.courts.map((c, idx) => {
      const courtCode = (c.courtCode || `C${idx + 1}`).toUpperCase();
      const courtCategory = c.courtCategory || (c.hasAircon ? "VIP_AIRCON" : "STANDARD");
      return {
        courtCode,
        displayName: c.displayName,
        surface: c.surface,
        hasAircon: c.hasAircon,
        courtCategory,
        sortOrder: idx + 1,
      };
    });

    const courtCodes = new Set<string>();
    for (const c of normalizedCourts) {
      if (courtCodes.has(c.courtCode)) {
        throw new AppError(
          "DUPLICATE_COURT_CODE",
          `รหัสคอร์ท ${c.courtCode} ซ้ำกัน กรุณาตั้งรหัสคอร์ทไม่ให้ซ้ำ`,
          400
        );
      }
      courtCodes.add(c.courtCode);
    }

    const amenitiesSet = new Set(body.amenities);
    if (normalizedCourts.some((c) => c.hasAircon)) {
      amenitiesSet.add("AIRCON");
    }
    const amenitiesJson = Array.from(amenitiesSet);
    const imagesJson = body.coverImageUrl
      ? [{ url: body.coverImageUrl, is_cover: true }]
      : [];

    const pricingCfg = body.defaultPricing ?? {
      standardOffPeakBaht: 160,
      standardPeakBaht: 220,
      standardWeekendBaht: 240,
      vipOffPeakBaht: 240,
      vipPeakBaht: 320,
      vipWeekendBaht: 340,
    };

    const categoriesUsed = new Set(normalizedCourts.map((c) => c.courtCategory));
    const rulesToInsert: z.infer<typeof pricingRuleInputSchema>[] =
      body.pricingRules && body.pricingRules.length > 0
        ? body.pricingRules
        : [];

    if (rulesToInsert.length === 0) {
      for (const cat of categoriesUsed) {
        const isVip = cat === "VIP_AIRCON";
        const offPeakSatang = Math.round(
          (isVip ? pricingCfg.vipOffPeakBaht : pricingCfg.standardOffPeakBaht) * 100
        );
        const peakSatang = Math.round(
          (isVip ? pricingCfg.vipPeakBaht : pricingCfg.standardPeakBaht) * 100
        );
        const weekendSatang = Math.round(
          (isVip ? pricingCfg.vipWeekendBaht : pricingCfg.standardWeekendBaht) * 100
        );
        const prefix = isVip ? "VIP แอร์" : "คอร์ทมาตรฐาน";

        rulesToInsert.push(
          {
            courtCategory: cat,
            ruleName: `${prefix} วันธรรมดา Off-Peak (08:00-17:00)`,
            appliesToHoliday: false,
            daysOfWeek: [1, 2, 3, 4, 5],
            startTime: "08:00",
            endTime: "17:00",
            pricePerHourSatang: offPeakSatang,
            priority: 10,
          },
          {
            courtCategory: cat,
            ruleName: `${prefix} วันธรรมดา Peak Hour (17:00-23:00)`,
            appliesToHoliday: false,
            daysOfWeek: [1, 2, 3, 4, 5],
            startTime: "17:00",
            endTime: "23:00",
            pricePerHourSatang: peakSatang,
            priority: 20,
          },
          {
            courtCategory: cat,
            ruleName: `${prefix} เสาร์-อาทิตย์ (08:00-23:00)`,
            appliesToHoliday: false,
            daysOfWeek: [0, 6],
            startTime: "08:00",
            endTime: "23:00",
            pricePerHourSatang: weekendSatang,
            priority: 30,
          },
          {
            courtCategory: cat,
            ruleName: `${prefix} วันหยุดนักขัตฤกษ์`,
            appliesToHoliday: true,
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            startTime: "08:00",
            endTime: "23:00",
            pricePerHourSatang: weekendSatang,
            priority: 100,
          }
        );
      }
    }

    const slug = buildVenueSlug(body.name);

    const created = await withTransaction(async (client) => {
      // 1. Create venue with status='PENDING_REVIEW'
      const venueRes = await client.query<{
        id: string;
        slug: string;
        name: string;
        status: string;
      }>(
        `INSERT INTO venues (
           slug, name, description, address_text, province, district,
           latitude, longitude, phone, line_oa_id, images_json, amenities_json,
           slot_step_minutes, min_booking_minutes, cancellation_policy, status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15,'PENDING_REVIEW')
         RETURNING id, slug, name, status::text`,
        [
          slug,
          body.name,
          body.description || null,
          body.address,
          body.province,
          body.district,
          body.latitude,
          body.longitude,
          body.phone,
          body.lineOaId || null,
          JSON.stringify(imagesJson),
          JSON.stringify(amenitiesJson),
          body.slotStepMinutes,
          body.minBookingMinutes,
          body.cancellationPolicy,
        ]
      );
      const venue = venueRes.rows[0];

      // 2. Promote PLAYER to PARTNER if needed (never downgrade ADMIN)
      if (user.globalRole === "PLAYER") {
        await client.query(
          `UPDATE users SET global_role = 'PARTNER', updated_at = NOW()
           WHERE id = $1 AND global_role = 'PLAYER'`,
          [user.userId]
        );
      }

      // 3. Add caller to venue_memberships as OWNER
      await client.query(
        `INSERT INTO venue_memberships (venue_id, user_id, role, is_active)
         VALUES ($1, $2, 'OWNER', TRUE)`,
        [venue.id, user.userId]
      );

      // 4. Create owner_kyc_submissions with status='PENDING'
      const kycRes = await client.query<{ id: string; status: string }>(
        `INSERT INTO owner_kyc_submissions (
           venue_id, submitted_by, entity_type, legal_name,
           tax_or_id_number_enc, id_doc_storage_key,
           bank_code, bank_account_no_enc, bank_account_last4,
           bank_account_name, bank_book_storage_key, status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDING')
         RETURNING id, status::text`,
        [
          venue.id,
          user.userId,
          body.kyc.entityType,
          body.kyc.legalName,
          taxOrIdNumberEnc,
          body.kyc.idDocStorageKey || `kyc/${venue.id}/id-document.pending`,
          body.kyc.bankCode.toUpperCase(),
          bankAccountNoEnc,
          bankAccountLast4,
          bankAccountName,
          body.kyc.bankBookStorageKey || `kyc/${venue.id}/bank-book.pending`,
        ]
      );

      // 5. Create ledger account VENUE_PAYABLE:{venueId}
      await client.query(
        `INSERT INTO ledger_accounts (account_code, account_type, owner_venue_id)
         VALUES ($1, 'LIABILITY', $2)
         ON CONFLICT (account_code) DO NOTHING`,
        [`VENUE_PAYABLE:${venue.id}`, venue.id]
      );

      // 6. Set default operating hours 08:00-23:00 for all 7 days (0=Sun..6=Sat)
      for (let day = 0; day <= 6; day++) {
        await client.query(
          `INSERT INTO venue_operating_hours (venue_id, day_of_week, open_time, close_time, is_closed)
           VALUES ($1, $2, '08:00', '23:00', FALSE)`,
          [venue.id, day]
        );
      }

      // 7. Create initial courts
      const createdCourts: {
        id: string;
        courtCode: string;
        displayName: string;
        surface: string;
        hasAircon: boolean;
        courtCategory: string;
      }[] = [];

      for (const c of normalizedCourts) {
        const courtRes = await client.query<{ id: string }>(
          `INSERT INTO courts (
             venue_id, court_code, display_name, surface, has_aircon, court_category, sort_order
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           RETURNING id`,
          [
            venue.id,
            c.courtCode,
            c.displayName,
            c.surface,
            c.hasAircon,
            c.courtCategory,
            c.sortOrder,
          ]
        );
        createdCourts.push({
          id: courtRes.rows[0].id,
          courtCode: c.courtCode,
          displayName: c.displayName,
          surface: c.surface,
          hasAircon: c.hasAircon,
          courtCategory: c.courtCategory,
        });
      }

      // 8. Create default pricing rules
      for (const r of rulesToInsert) {
        await client.query(
          `INSERT INTO pricing_rules (
             venue_id, court_category, rule_name, applies_to_holiday,
             days_of_week, start_time, end_time, price_per_hour_satang, priority
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            venue.id,
            r.courtCategory,
            r.ruleName,
            r.appliesToHoliday,
            r.daysOfWeek,
            r.startTime,
            r.endTime,
            r.pricePerHourSatang,
            r.priority,
          ]
        );
      }

      // 9. Write audit log
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, metadata_json)
         VALUES ($1, $2, 'VENUE_REGISTERED', 'VENUE', $3, $4::jsonb)`,
        [
          user.userId,
          user.globalRole === "PLAYER" ? "PARTNER" : user.globalRole,
          venue.id,
          JSON.stringify({
            kycId: kycRes.rows[0].id,
            courtCount: createdCourts.length,
            bankCode: body.kyc.bankCode.toUpperCase(),
            bankAccountLast4,
          }),
        ]
      );

      return {
        venue,
        kyc: {
          id: kycRes.rows[0].id,
          status: kycRes.rows[0].status,
          bankCode: body.kyc.bankCode.toUpperCase(),
          bankAccountLast4,
        },
        courts: createdCourts,
        pricingRuleCount: rulesToInsert.length,
      };
    });

    // Update session cookie if caller was promoted from PLAYER -> PARTNER
    if (user.globalRole === "PLAYER") {
      await setSessionCookie({
        ...user,
        globalRole: "PARTNER",
      });
    }

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return handleApiError(
        new AppError("CONFLICT", "พบข้อมูลซ้ำซ้อน กรุณาลองใหม่อีกครั้ง", 409)
      );
    }
    return handleApiError(err);
  }
}
