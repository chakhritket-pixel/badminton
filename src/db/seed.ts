import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();
import bcrypt from "bcryptjs";
import { getPool } from "./index";

async function seed() {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const preview = process.env.COURTBOOK_PREVIEW === "1";
    if (preview) {
      await client.query("SELECT pg_advisory_xact_lock(821401)");
      const seeded = await client.query(
        "SELECT 1 FROM venues WHERE slug = $1",
        ["smash-arena-rama9"],
      );
      if (seeded.rowCount) {
        await client.query("COMMIT");
        return;
      }
    }

    const demoPasswordHash = await bcrypt.hash("Demo1234!", 10);

    // 1. Seed Users (Admin, Owner, Staff, 2 Players)
    const adminRes = await client.query<{ id: string }>(
      `INSERT INTO users (global_role, email, password_hash, display_name, pdpa_consented_at)
       VALUES ('ADMIN', 'admin@courtbook.th', $1, 'ผู้ดูแลระบบ (Admin)', NOW())
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [demoPasswordHash]
    );
    const adminId = adminRes.rows[0].id;

    const ownerRes = await client.query<{ id: string }>(
      `INSERT INTO users (global_role, email, phone, password_hash, display_name, pdpa_consented_at)
       VALUES ('PARTNER', 'owner@smasharena.th', '0811112222', $1, 'คุณสมชาย (เจ้าของสนาม)', NOW())
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [demoPasswordHash]
    );
    const ownerId = ownerRes.rows[0].id;

    const staffRes = await client.query<{ id: string }>(
      `INSERT INTO users (global_role, email, phone, password_hash, display_name, pdpa_consented_at)
       VALUES ('PARTNER', 'staff@smasharena.th', '0822223333', $1, 'น้องพลอย (พนักงานเคาน์เตอร์)', NOW())
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [demoPasswordHash]
    );
    const staffId = staffRes.rows[0].id;

    const playerRes = await client.query<{ id: string }>(
      `INSERT INTO users (global_role, email, phone, password_hash, display_name, line_user_id, pdpa_consented_at)
       VALUES ('PLAYER', 'player@badminton.th', '0899998888', $1, 'นัท (สายตบหน้าเน็ต)', 'U_LINE_DEMO_PLAYER_1', NOW())
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [demoPasswordHash]
    );
    const playerId = playerRes.rows[0].id;

    const joinerRes = await client.query<{ id: string }>(
      `INSERT INTO users (global_role, email, phone, password_hash, display_name, line_user_id, pdpa_consented_at)
       VALUES ('PLAYER', 'joiner@badminton.th', '0887776666', $1, 'เมย์ (มือ N/S)', 'U_LINE_DEMO_PLAYER_2', NOW())
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`,
      [demoPasswordHash]
    );
    const joinerId = joinerRes.rows[0].id;

    // 2. Seed Core Platform Ledger Accounts
    const platformAccounts = [
      ["PLATFORM_CLEARING", "ASSET"],
      ["PLATFORM_GP_REVENUE", "REVENUE"],
      ["PLATFORM_COUPON_EXPENSE", "EXPENSE"],
      ["PLATFORM_MATCH_POOL", "LIABILITY"],
      ["PLATFORM_PLAYER_CREDIT", "LIABILITY"],
    ] as const;

    for (const [code, type] of platformAccounts) {
      await client.query(
        `INSERT INTO ledger_accounts (account_code, account_type)
         VALUES ($1, $2) ON CONFLICT (account_code) DO NOTHING`,
        [code, type]
      );
    }

    // 3. Seed 3 Venues in Bangkok (3 distinct Unsplash badminton photos)
    const venuesData = [
      {
        slug: "smash-arena-rama9",
        name: "Smash Arena พระราม 9",
        description:
          "สนามแบดมินตันพื้นยางมาตรฐาน BWF แอร์เย็นฉ่ำ แสงไฟไม่แยงตา จอดรถฟรี 40 คัน พร้อมห้องอาบน้ำและร้านขึ้นเอ็น",
        address: "88 ถ.พระราม 9 แขวงห้วยขวาง เขตห้วยขวาง กรุงเทพฯ",
        province: "กรุงเทพมหานคร",
        district: "ห้วยขวาง",
        lat: 13.7563,
        lng: 100.5698,
        phone: "02-999-1111",
        step: 60,
        policy: "STANDARD_24H",
        gpBps: 1000,
        amenities: ["AIRCON", "PARKING", "SHOWER", "SHOP", "STRINGING", "WATER"],
        images: [
          {
            url: "https://images.unsplash.com/photo-1626224583764-f87db24ac4ea?auto=format&fit=crop&w=1200&q=80",
            is_cover: true,
          },
        ],
        courts: [
          { code: "C1", name: "คอร์ท 1 (BWF แอร์)", surface: "BWF_RUBBER", aircon: true, cat: "VIP_AIRCON" },
          { code: "C2", name: "คอร์ท 2 (BWF แอร์)", surface: "BWF_RUBBER", aircon: true, cat: "VIP_AIRCON" },
          { code: "C3", name: "คอร์ท 3 (พื้นยาง พัดลม)", surface: "STANDARD_RUBBER", aircon: false, cat: "STANDARD" },
          { code: "C4", name: "คอร์ท 4 (พื้นยาง พัดลม)", surface: "STANDARD_RUBBER", aircon: false, cat: "STANDARD" },
        ],
        seedReviews: [
          {
            bookingCode: "BD-SEED-R9-01",
            qrToken: "SEED-QR-R9-01",
            idempotencyKey: "seed-booking-r9-01",
            reviewerId: playerId,
            daysAgo: 12,
            durationHours: 2,
            subtotalSatang: 64000,
            overallRating: 5,
            courtQualityRating: 5,
            lightingRating: 5,
            cleanlinessRating: 5,
            serviceRating: 5,
            comment:
              "พื้นยาง BWF นุ่มไม่ลื่น แอร์เย็นทั่วคอร์ท แสงไฟไม่แยงตาเลยครับ จอดรถสะดวกและพนักงานเช็กอินไวมาก",
            ownerReply:
              "ขอบคุณคุณนัทมากครับ ยินดีต้อนรับกลับมาตีอีกครั้งทุกเมื่อครับ",
          },
          {
            bookingCode: "BD-SEED-R9-02",
            qrToken: "SEED-QR-R9-02",
            idempotencyKey: "seed-booking-r9-02",
            reviewerId: joinerId,
            daysAgo: 6,
            durationHours: 1,
            subtotalSatang: 22000,
            overallRating: 5,
            courtQualityRating: 5,
            lightingRating: 4,
            cleanlinessRating: 5,
            serviceRating: 5,
            comment:
              "ห้องอาบน้ำสะอาดมาก มีร้านขึ้นเอ็นและน้ำดื่มพร้อม คุ้มราคามากค่ะ",
            ownerReply: null,
          },
        ],
      },
      {
        slug: "shuttle-club-bangna",
        name: "Shuttle Club บางนา-ตราด",
        description:
          "สนามแบดหลังคาสูงโปร่ง 12 เมตร ระบายอากาศดีเยี่ยม รองรับการจองขั้นบันได 30 นาที มีก๊วนตีทุกวัน",
        address: "123 ถ.บางนา-ตราด กม.4 เขตบางนา กรุงเทพฯ",
        province: "กรุงเทพมหานคร",
        district: "บางนา",
        lat: 13.6682,
        lng: 100.6345,
        phone: "02-888-2222",
        step: 30,
        policy: "FLEXIBLE_6H",
        gpBps: 800,
        amenities: ["PARKING", "SHOWER", "SHOP", "CAFE"],
        images: [
          {
            url: "https://images.unsplash.com/photo-1521537634581-0dced2fee2ef?auto=format&fit=crop&w=1200&q=80",
            is_cover: true,
          },
        ],
        courts: [
          { code: "C1", name: "คอร์ท 1 (พื้นยาง)", surface: "STANDARD_RUBBER", aircon: false, cat: "STANDARD" },
          { code: "C2", name: "คอร์ท 2 (พื้นยาง)", surface: "STANDARD_RUBBER", aircon: false, cat: "STANDARD" },
          { code: "C3", name: "คอร์ท 3 (พื้นไม้ปาร์เกต์)", surface: "PARQUET_WOOD", aircon: false, cat: "STANDARD" },
        ],
        seedReviews: [
          {
            bookingCode: "BD-SEED-BN-01",
            qrToken: "SEED-QR-BN-01",
            idempotencyKey: "seed-booking-bn-01",
            reviewerId: playerId,
            daysAgo: 10,
            durationHours: 1.5,
            subtotalSatang: 33000,
            overallRating: 5,
            courtQualityRating: 4,
            lightingRating: 5,
            cleanlinessRating: 5,
            serviceRating: 5,
            comment:
              "หลังคาสูงโปร่งมาก ตีลูกโด่งสบายไม่ติดเพดาน จองแบบ 90 นาทีได้ยืดหยุ่นดี มีคาเฟ่นั่งพักด้วยครับ",
            ownerReply:
              "ขอบคุณสำหรับรีวิวครับ แวะมาจอยก๊วนที่บางนาได้ทุกวันนะครับ",
          },
          {
            bookingCode: "BD-SEED-BN-02",
            qrToken: "SEED-QR-BN-02",
            idempotencyKey: "seed-booking-bn-02",
            reviewerId: joinerId,
            daysAgo: 4,
            durationHours: 1,
            subtotalSatang: 22000,
            overallRating: 4,
            courtQualityRating: 4,
            lightingRating: 4,
            cleanlinessRating: 4,
            serviceRating: 5,
            comment:
              "สนามอากาศถ่ายเทดีแม้ไม่มีแอร์ ราคาเป็นมิตร ช่วงเย็นคนคึกคักแนะนำจองล่วงหน้าค่ะ",
            ownerReply: null,
          },
        ],
      },
      {
        slug: "bkk-racket-hub-ladprao",
        name: "BKK Racket Hub ลาดพร้าว 71",
        description:
          "สนามพรีเมียมติดแอร์ทุกคอร์ท ใกล้ทางด่วนเอกมัย-รามอินทรา ระบบไฟ LED ไร้เงา เหมาะทั้งซ้อมและจัดก๊วน",
        address: "55 ซ.นาคนิวาส ลาดพร้าว 71 เขตลาดพร้าว กรุงเทพฯ",
        province: "กรุงเทพมหานคร",
        district: "ลาดพร้าว",
        lat: 13.8058,
        lng: 100.6095,
        phone: "02-777-3333",
        step: 60,
        policy: "CREDIT_ONLY_12H",
        gpBps: 1000,
        amenities: ["AIRCON", "PARKING", "SHOWER", "LOCKER", "SHOP", "STRINGING"],
        images: [
          {
            url: "https://images.unsplash.com/photo-1599474924187-334a4ae5bd3c?auto=format&fit=crop&w=1200&q=80",
            is_cover: true,
          },
        ],
        courts: [
          { code: "C1", name: "คอร์ท 1 (VIP แอร์)", surface: "BWF_RUBBER", aircon: true, cat: "VIP_AIRCON" },
          { code: "C2", name: "คอร์ท 2 (VIP แอร์)", surface: "BWF_RUBBER", aircon: true, cat: "VIP_AIRCON" },
          { code: "C3", name: "คอร์ท 3 (VIP แอร์)", surface: "BWF_RUBBER", aircon: true, cat: "VIP_AIRCON" },
        ],
        seedReviews: [
          {
            bookingCode: "BD-SEED-LP-01",
            qrToken: "SEED-QR-LP-01",
            idempotencyKey: "seed-booking-lp-01",
            reviewerId: playerId,
            daysAgo: 8,
            durationHours: 2,
            subtotalSatang: 64000,
            overallRating: 5,
            courtQualityRating: 5,
            lightingRating: 5,
            cleanlinessRating: 5,
            serviceRating: 5,
            comment:
              "แอร์เย็นทุกคอร์ท ไฟ LED สว่างชัดไม่แสบตา พื้นคอร์ทใหม่มาก เหมาะกับตีจริงจังและจัดก๊วนครับ",
            ownerReply:
              "ขอบคุณมากครับ ยินดีที่ได้ดูแลทั้งคอร์ทและอุปกรณ์ให้พร้อมใช้งานเสมอครับ",
          },
          {
            bookingCode: "BD-SEED-LP-02",
            qrToken: "SEED-QR-LP-02",
            idempotencyKey: "seed-booking-lp-02",
            reviewerId: joinerId,
            daysAgo: 3,
            durationHours: 1,
            subtotalSatang: 32000,
            overallRating: 5,
            courtQualityRating: 5,
            lightingRating: 5,
            cleanlinessRating: 5,
            serviceRating: 4,
            comment:
              "มีล็อกเกอร์และห้องอาบน้ำสะอาดมาก ใกล้ทางด่วนเดินทางสะดวกสุดๆ ค่ะ",
            ownerReply: null,
          },
        ],
      },
    ];

    let firstVenueId = "";
    for (const v of venuesData) {
      const vRes = await client.query<{ id: string }>(
        `INSERT INTO venues (
           slug, name, description, address_text, province, district,
           latitude, longitude, phone, images_json, amenities_json,
           slot_step_minutes, cancellation_policy, gp_rate_bps,
           status, avg_rating, review_count
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,'ACTIVE',0.00,0)
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name,
               images_json = EXCLUDED.images_json
         RETURNING id`,
        [
          v.slug,
          v.name,
          v.description,
          v.address,
          v.province,
          v.district,
          v.lat,
          v.lng,
          v.phone,
          JSON.stringify(v.images),
          JSON.stringify(v.amenities),
          v.step,
          v.policy,
          v.gpBps,
        ]
      );
      const venueId = vRes.rows[0].id;
      if (!firstVenueId) firstVenueId = venueId;

      // Membership: Owner + Staff on first venue, Owner on all
      await client.query(
        `INSERT INTO venue_memberships (venue_id, user_id, role, invited_by)
         VALUES ($1, $2, 'OWNER', $3) ON CONFLICT (venue_id, user_id) DO NOTHING`,
        [venueId, ownerId, adminId]
      );
      if (venueId === firstVenueId) {
        await client.query(
          `INSERT INTO venue_memberships (venue_id, user_id, role, invited_by)
           VALUES ($1, $2, 'STAFF', $3) ON CONFLICT (venue_id, user_id) DO NOTHING`,
          [venueId, staffId, ownerId]
        );
      }

      // Approved KYC for demo venues
      await client.query(
        `INSERT INTO owner_kyc_submissions (
           venue_id, submitted_by, entity_type, legal_name,
           tax_or_id_number_enc, id_doc_storage_key,
           bank_code, bank_account_no_enc, bank_account_last4,
           bank_account_name, bank_book_storage_key, status, reviewed_by, reviewed_at
         )
         VALUES ($1,$2,'JURISTIC',$3,'enc:demo-tax-id','kyc/demo-id.pdf','KBANK','enc:demo-acct','4589',$3,'kyc/demo-bank.pdf','APPROVED',$4,NOW())
         ON CONFLICT (venue_id) DO NOTHING`,
        [venueId, ownerId, v.name, adminId]
      );

      // Ledger payable account for venue
      await client.query(
        `INSERT INTO ledger_accounts (account_code, account_type, owner_venue_id)
         VALUES ($1, 'LIABILITY', $2) ON CONFLICT (account_code) DO NOTHING`,
        [`VENUE_PAYABLE:${venueId}`, venueId]
      );

      // Operating hours (08:00 - 23:00 every day)
      for (let d = 0; d <= 6; d++) {
        await client.query(
          `INSERT INTO venue_operating_hours (venue_id, day_of_week, open_time, close_time, is_closed)
           VALUES ($1, $2, '08:00', '23:00', FALSE)
           ON CONFLICT (venue_id, day_of_week) DO NOTHING`,
          [venueId, d]
        );
      }

      // Courts
      let idx = 1;
      for (const c of v.courts) {
        await client.query(
          `INSERT INTO courts (venue_id, court_code, display_name, surface, has_aircon, court_category, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (venue_id, court_code) DO NOTHING`,
          [venueId, c.code, c.name, c.surface, c.aircon, c.cat, idx++]
        );
      }

      // Pricing Rules (insert once per venue)
      const existingRules = await client.query(
        "SELECT id FROM pricing_rules WHERE venue_id = $1 LIMIT 1",
        [venueId]
      );
      if (existingRules.rowCount === 0) {
        const rules = [
          ["STANDARD", "วันธรรมดา Off-Peak (08:00-17:00)", false, [1, 2, 3, 4, 5], "08:00", "17:00", 16000, 10],
          ["STANDARD", "วันธรรมดา Peak Hour (17:00-23:00)", false, [1, 2, 3, 4, 5], "17:00", "23:00", 22000, 20],
          ["STANDARD", "เสาร์-อาทิตย์ ทั้งวัน", false, [0, 6], "08:00", "23:00", 24000, 30],
          ["STANDARD", "วันหยุดนักขัตฤกษ์", true, [0, 1, 2, 3, 4, 5, 6], "08:00", "23:00", 25000, 100],
          ["VIP_AIRCON", "VIP แอร์ วันธรรมดา Off-Peak", false, [1, 2, 3, 4, 5], "08:00", "17:00", 24000, 10],
          ["VIP_AIRCON", "VIP แอร์ วันธรรมดา Peak Hour", false, [1, 2, 3, 4, 5], "17:00", "23:00", 32000, 20],
          ["VIP_AIRCON", "VIP แอร์ เสาร์-อาทิตย์", false, [0, 6], "08:00", "23:00", 34000, 30],
          ["VIP_AIRCON", "VIP แอร์ วันหยุดนักขัตฤกษ์", true, [0, 1, 2, 3, 4, 5, 6], "08:00", "23:00", 35000, 100],
        ] as const;

        for (const r of rules) {
          await client.query(
            `INSERT INTO pricing_rules (
               venue_id, court_category, rule_name, applies_to_holiday,
               days_of_week, start_time, end_time, price_per_hour_satang, priority
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [venueId, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]]
          );
        }
      }

      // Add-ons
      const existingAddons = await client.query(
        "SELECT id FROM venue_addons WHERE venue_id = $1 LIMIT 1",
        [venueId]
      );
      if (existingAddons.rowCount === 0) {
        const addons = [
          ["เช่าไม้แบดมินตัน Yonex", "ไม้", 6000],
          ["ลูกแบดมินตัน RSL Silver (1 หลอด)", "หลอด", 75000],
          ["เช่ารองเท้าแบดมินตัน", "คู่", 5000],
          ["น้ำดื่มเย็น (แพ็ก 6 ขวด)", "แพ็ก", 6000],
        ] as const;
        for (const a of addons) {
          await client.query(
            `INSERT INTO venue_addons (venue_id, name, unit_label, price_satang)
             VALUES ($1,$2,$3,$4)`,
            [venueId, a[0], a[1], a[2]]
          );
        }
      }

      // Historical COMPLETED Bookings & Verified Reviews (idempotent)
      for (const rev of v.seedReviews) {
        const gpFee = Math.round((rev.subtotalSatang * v.gpBps) / 10000);
        const ownerNet = rev.subtotalSatang - gpFee;
        const durationMinutes = Math.round(rev.durationHours * 60);

        await client.query(
          `INSERT INTO bookings (
             booking_code, venue_id, player_id, status,
             court_subtotal_satang, addon_subtotal_satang, discount_satang,
             total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
             cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
             booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
           )
           VALUES (
             $1, $2, $3, 'COMPLETED',
             $4, 0, 0,
             $4, $5, $6, $7,
             $8, $9, NOW() - ($10::int * INTERVAL '1 day'), $11,
             NOW() - ($10::int * INTERVAL '1 day'),
             NOW() - ($10::int * INTERVAL '1 day') + ($12::int * INTERVAL '1 minute'),
             $13,
             NOW() - ($10::int * INTERVAL '1 day') - INTERVAL '2 days',
             NOW() - ($10::int * INTERVAL '1 day')
           )
           ON CONFLICT (booking_code) DO NOTHING`,
          [
            rev.bookingCode,
            venueId,
            rev.reviewerId,
            rev.subtotalSatang,
            v.gpBps,
            gpFee,
            ownerNet,
            v.policy,
            rev.qrToken,
            rev.daysAgo,
            ownerId,
            durationMinutes,
            rev.idempotencyKey,
          ]
        );

        const bookingRow = await client.query<{ id: string }>(
          `SELECT id FROM bookings WHERE booking_code = $1`,
          [rev.bookingCode]
        );
        const bookingId = bookingRow.rows[0]?.id;

        if (bookingId) {
          await client.query(
            `INSERT INTO reviews (
               booking_id, venue_id, player_id,
               overall_rating, court_quality_rating, lighting_rating,
               cleanliness_rating, service_rating, comment,
               owner_reply, owner_replied_at, created_at
             )
             VALUES (
               $1, $2, $3,
               $4, $5, $6,
               $7, $8, $9,
               $10::text,
               CASE WHEN $10::text IS NOT NULL THEN NOW() - (($11::int - 1) * INTERVAL '1 day') ELSE NULL END,
               NOW() - ($11::int * INTERVAL '1 day') + INTERVAL '3 hours'
             )
             ON CONFLICT (booking_id) DO NOTHING`,
            [
              bookingId,
              venueId,
              rev.reviewerId,
              rev.overallRating,
              rev.courtQualityRating,
              rev.lightingRating,
              rev.cleanlinessRating,
              rev.serviceRating,
              rev.comment,
              rev.ownerReply,
              rev.daysAgo,
            ]
          );
        }
      }

      // Recompute venue rating & review count directly from actual reviews rows
      await client.query(
        `UPDATE venues v
         SET
           avg_rating = COALESCE(
             (SELECT ROUND(AVG(r.overall_rating)::numeric, 2) FROM reviews r WHERE r.venue_id = v.id),
             0.00
           ),
           review_count = (SELECT COUNT(*)::int FROM reviews r WHERE r.venue_id = v.id),
           updated_at = NOW()
         WHERE v.id = $1`,
        [venueId]
      );
    }

    // 4. Seed Coupons (Platform-funded & Owner-funded)
    await client.query(
      `INSERT INTO coupons (
         code, issuer_type, venue_id, discount_type, discount_value,
         max_discount_satang, min_spend_satang, total_usage_limit,
         per_user_limit, budget_cap_satang, valid_from, valid_until, created_by
       )
       VALUES
         ('SMASH50', 'PLATFORM', NULL, 'FIXED_AMOUNT', 5000, 5000, 15000, 500, 2, 5000000, NOW() - INTERVAL '1 day', NOW() + INTERVAL '90 days', $1),
         ('RAMA9OFF15', 'OWNER', $2, 'PERCENTAGE', 15, 10000, 20000, 200, 3, NULL, NOW() - INTERVAL '1 day', NOW() + INTERVAL '90 days', $3)
       ON CONFLICT (code) DO NOTHING`,
      [adminId, firstVenueId, ownerId]
    );

    // 5. Seed Public Holidays (Thailand)
    await client.query(
      `INSERT INTO public_holidays (holiday_date, name_th)
       VALUES
         ('2026-12-10', 'วันรัฐธรรมนูญ'),
         ('2026-12-31', 'วันสิ้นปี'),
         ('2027-01-01', 'วันขึ้นปีใหม่')
       ON CONFLICT (holiday_date) DO NOTHING`
    );

    if (preview) {
      await client.query(
        "UPDATE users SET is_active = FALSE WHERE id = ANY($1::uuid[])",
        [[adminId, ownerId, staffId]],
      );
    }

    await client.query("COMMIT");
    if (preview) {
      console.log("CourtBook preview data initialized.");
      return;
    }
    console.log("Seed completed successfully!");
    console.log("Demo accounts (Password: Demo1234!):");
    console.log("  Player: player@badminton.th");
    console.log("  Owner : owner@smasharena.th");
    console.log("  Staff : staff@smasharena.th");
    console.log("  Admin : admin@courtbook.th");
    console.log("Demo coupons: SMASH50 (Platform -50 THB), RAMA9OFF15 (Owner -15%)");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Seed failed:", err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
