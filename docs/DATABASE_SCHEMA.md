# Database Schema Design (PostgreSQL 16 + PostGIS)
## แพลตฟอร์มจองสนามแบดมินตันออนไลน์

**เป้าหมายการออกแบบ:**
1. รับประกัน **Zero Double Booking** ด้วย PostgreSQL `EXCLUDE USING gist` บน `tstzrange`
2. รองรับ **RBAC** แยกสิทธิ์ `OWNER` กับ `STAFF` และ `ADMIN`
3. รองรับ **Double-Entry Financial Ledger** สำหรับยอดจอง, GP %, คูปอง 2 ฝั่ง, เงินก๊วน (Open Match) และรอบโอนเร็ว T+1/T+2
4. ใช้หน่วยเงินเป็น **สตางค์ (`BIGINT` — minor unit, เช่น 200.00 บาท = `20000`)** เพื่อป้องกันปัญหาทศนิยม Floating-point คลาดเคลื่อน

---

## 1. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ USER_IDENTITIES : "has"
    USERS ||--o{ VENUE_MEMBERSHIPS : "belongs to"
    VENUES ||--o{ VENUE_MEMBERSHIPS : "managed by"
    VENUES ||--o| OWNER_KYC_SUBMISSIONS : "verified by"
    VENUES ||--o{ COURTS : "contains"
    VENUES ||--o{ PRICING_RULES : "defines"
    VENUES ||--o{ VENUE_ADDONS : "offers"
    VENUES ||--o{ COUPONS : "creates (optional)"
    VENUES ||--o{ RECURRING_BLOCKS : "schedules"

    USERS ||--o{ BOOKINGS : "places"
    VENUES ||--o{ BOOKINGS : "receives"
    BOOKINGS ||--|{ COURT_RESERVATIONS : "reserves slots"
    COURTS ||--o{ COURT_RESERVATIONS : "occupied by"
    RECURRING_BLOCKS ||--o{ COURT_RESERVATIONS : "generates"
    BOOKINGS ||--o{ BOOKING_ADDONS : "includes"
    VENUE_ADDONS ||--o{ BOOKING_ADDONS : "referenced by"
    BOOKINGS ||--o| COUPON_REDEMPTIONS : "applies"
    COUPONS ||--o{ COUPON_REDEMPTIONS : "used in"

    BOOKINGS ||--o| OPEN_MATCHES : "hosts"
    OPEN_MATCHES ||--o{ OPEN_MATCH_PARTICIPANTS : "has joiners"
    USERS ||--o{ OPEN_MATCH_PARTICIPANTS : "joins"

    BOOKINGS ||--o| REVIEWS : "rated by"
    BOOKINGS ||--o{ PAYMENTS : "paid via"
    OPEN_MATCH_PARTICIPANTS ||--o{ PAYMENTS : "paid via"
    PAYOUT_BATCHES ||--|{ PAYOUT_ITEMS : "contains"
    LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : "records"
```

---

## 2. PostgreSQL Extensions ที่จำเป็น

```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";    -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "btree_gist";  -- ใช้สร้าง EXCLUDE constraint รวม UUID + tstzrange
CREATE EXTENSION IF NOT EXISTS "postgis";     -- ค้นหาสนามใกล้ฉัน (Geography / Radius)
```

---

## 3. รายละเอียดตารางและ SQL DDL

### 3.1 ผู้ใช้งาน, การยืนยันตัวตน และสิทธิ์ (Users, Auth & RBAC)

```sql
CREATE TYPE global_role AS ENUM ('PLAYER', 'PARTNER', 'ADMIN');
CREATE TYPE venue_member_role AS ENUM ('OWNER', 'STAFF');
CREATE TYPE kyc_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    global_role         global_role NOT NULL DEFAULT 'PLAYER',
    email               TEXT UNIQUE,
    phone               TEXT UNIQUE,
    password_hash       TEXT,                        -- Argon2id (สำหรับ Owner/Staff/Admin)
    display_name        TEXT NOT NULL,
    avatar_url          TEXT,
    line_user_id        TEXT UNIQUE,                 -- สำหรับ LINE LIFF & LINE OA Push
    totp_secret_enc     TEXT,                        -- เข้ารหัส AES-256-GCM (บังคับสำหรับ Owner/Admin)
    is_2fa_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    credit_balance_satang BIGINT NOT NULL DEFAULT 0 CHECK (credit_balance_satang >= 0),
    pdpa_consented_at   TIMESTAMPTZ,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_identities (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider            TEXT NOT NULL,               -- 'LINE', 'GOOGLE', 'PHONE_OTP'
    provider_user_id    TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, provider_user_id)
);

-- เก็บข้อมูลบัญชีรับเงินของ Host (สำหรับโอนเงิน Open Match คืน Host) หรือผู้เล่น
CREATE TABLE user_payout_accounts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_type        TEXT NOT NULL,               -- 'PROMPTPAY', 'BANK_ACCOUNT'
    bank_code           TEXT,
    account_number_enc  TEXT NOT NULL,               -- Encrypted
    account_last4       TEXT NOT NULL,               -- สำหรับแสดงผล UI
    account_name        TEXT NOT NULL,
    is_verified         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### 3.2 สนาม, คอร์ท, KYC, ราคา และบริการเสริม (Venue, Courts, Pricing & Add-ons)

```sql
CREATE TYPE venue_status AS ENUM ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'SUSPENDED');
CREATE TYPE cancellation_policy_code AS ENUM ('FLEXIBLE_6H', 'STANDARD_24H', 'STRICT_48H', 'CREDIT_ONLY_12H');
CREATE TYPE surface_type AS ENUM ('BWF_RUBBER', 'STANDARD_RUBBER', 'PARQUET_WOOD', 'CONCRETE');

CREATE TABLE venues (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                    TEXT NOT NULL UNIQUE,
    name                    TEXT NOT NULL,
    description             TEXT,
    address_text            TEXT NOT NULL,
    province                TEXT NOT NULL,
    district                TEXT NOT NULL,
    location                GEOGRAPHY(POINT, 4326) NOT NULL, -- PostGIS พิกัดสนาม
    phone                   TEXT NOT NULL,
    line_oa_id              TEXT,
    images_json             JSONB NOT NULL DEFAULT '[]',     -- [{url, sort_order, is_cover}]
    amenities_json          JSONB NOT NULL DEFAULT '[]',     -- ['PARKING','SHOWER','AIRCON','SHOP','STRINGING']
    slot_step_minutes       SMALLINT NOT NULL DEFAULT 60 CHECK (slot_step_minutes IN (30, 60)),
    min_booking_minutes     SMALLINT NOT NULL DEFAULT 60 CHECK (min_booking_minutes IN (60, 90, 120)),
    cancellation_policy     cancellation_policy_code NOT NULL DEFAULT 'STANDARD_24H',
    gp_rate_bps             INTEGER NOT NULL DEFAULT 1000 CHECK (gp_rate_bps BETWEEN 0 AND 5000), -- 1000 bps = 10.00%
    payout_hold             BOOLEAN NOT NULL DEFAULT FALSE,  -- Admin ระงับการโอนชั่วคราวได้
    status                  venue_status NOT NULL DEFAULT 'DRAFT',
    avg_rating              NUMERIC(3,2) NOT NULL DEFAULT 0.00,
    review_count            INTEGER NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_venues_location ON venues USING GIST (location);
CREATE INDEX idx_venues_status_province ON venues (status, province);

-- RBAC ระดับสนาม: แยกสิทธิ์ OWNER (จัดการทั้งหมด + การเงิน) กับ STAFF (หน้าเคาน์เตอร์เท่านั้น)
CREATE TABLE venue_memberships (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role                venue_member_role NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    invited_by          UUID REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (venue_id, user_id)
);

-- ข้อมูลยืนยันตัวตนและบัญชีรับเงินของสนาม (KYC)
CREATE TABLE owner_kyc_submissions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id                UUID NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
    submitted_by            UUID NOT NULL REFERENCES users(id),
    entity_type             TEXT NOT NULL,               -- 'INDIVIDUAL', 'JURISTIC'
    legal_name              TEXT NOT NULL,
    tax_or_id_number_enc    TEXT NOT NULL,               -- Encrypted AES-256-GCM
    id_doc_storage_key      TEXT NOT NULL,               -- Private R2/S3 Object Key
    bank_code               TEXT NOT NULL,
    bank_account_no_enc     TEXT NOT NULL,               -- Encrypted AES-256-GCM
    bank_account_last4      TEXT NOT NULL,
    bank_account_name       TEXT NOT NULL,
    bank_book_storage_key   TEXT NOT NULL,               -- Private R2/S3 Object Key
    gateway_recipient_id    TEXT,                        -- Recipient ID จาก Opn/Stripe สำหรับ Payout
    status                  kyc_status NOT NULL DEFAULT 'PENDING',
    reviewed_by             UUID REFERENCES users(id),
    reviewed_at             TIMESTAMPTZ,
    rejection_reason        TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- คอร์ทแต่ละหมายเลขภายในสนาม
CREATE TABLE courts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    court_code          TEXT NOT NULL,                   -- เช่น 'C1', 'C2' หรือ 'คอร์ท 1'
    display_name        TEXT NOT NULL,
    surface             surface_type NOT NULL DEFAULT 'STANDARD_RUBBER',
    has_aircon          BOOLEAN NOT NULL DEFAULT FALSE,
    court_category      TEXT NOT NULL DEFAULT 'STANDARD', -- ใช้จับคู่กับ pricing_rules เช่น 'STANDARD', 'VIP_AIRCON'
    sort_order          SMALLINT NOT NULL DEFAULT 1,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (venue_id, court_code)
);

-- เวลาเปิด-ปิดประจำวันของสนาม (0 = อาทิตย์ ... 6 = เสาร์)
CREATE TABLE venue_operating_hours (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    day_of_week         SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    open_time           TIME NOT NULL,                   -- เช่น 08:00
    close_time          TIME NOT NULL,                   -- เช่น 23:00 (รองรับ 24:00 ด้วย Logic วันถัดไป)
    is_closed           BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (venue_id, day_of_week)
);

-- กฎตั้งราคาแบบ Peak/Off-peak + วันธรรมดา/วันหยุด + ประเภทคอร์ท
CREATE TABLE pricing_rules (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    court_category      TEXT NOT NULL DEFAULT 'STANDARD',
    rule_name           TEXT NOT NULL,                   -- เช่น 'Weekday Peak', 'Weekend All Day'
    applies_to_holiday  BOOLEAN NOT NULL DEFAULT FALSE,
    days_of_week        SMALLINT[] NOT NULL,             -- เช่น '{1,2,3,4,5}' หรือ '{0,6}'
    start_time          TIME NOT NULL,                   -- เช่น 17:00
    end_time            TIME NOT NULL,                   -- เช่น 23:00
    price_per_hour_satang BIGINT NOT NULL CHECK (price_per_hour_satang >= 0),
    priority            SMALLINT NOT NULL DEFAULT 10,    -- เลขสูงกว่าชนะ (เช่น วันหยุด priority 100)
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public_holidays (
    holiday_date        DATE PRIMARY KEY,
    name_th             TEXT NOT NULL
);

-- บริการเสริมตอนจอง (เช่าไม้แบด, ขายลูกแบด)
CREATE TABLE venue_addons (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,                   -- เช่น 'เช่าไม้แบดมินตัน', 'ลูกแบด RSL Silver (1 หลอด)'
    unit_label          TEXT NOT NULL,                   -- เช่น 'ไม้', 'หลอด'
    price_satang        BIGINT NOT NULL CHECK (price_satang >= 0),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### 3.3 การจอง, ล็อกสล็อตกันจองซ้อน และก๊วนประจำ (Bookings, Reservations & Recurring Blocks)

```sql
CREATE TYPE booking_status AS ENUM (
    'HOLD',              -- ล็อกชั่วคราว 10 นาทีรอจ่ายเงิน
    'EXPIRED',           -- หมดเวลาจ่ายเงิน ปล่อยสล็อตแล้ว
    'CONFIRMED',         -- จ่ายเงินแล้ว ยืนยันคอร์ท
    'CHECKED_IN',        -- สแกน QR หน้าสนามแล้ว
    'COMPLETED',         -- จบเวลาตีเรียบร้อย
    'CANCELLED_BY_PLAYER',
    'CANCELLED_BY_VENUE',
    'DISPUTED'
);

CREATE TYPE reservation_type AS ENUM ('ONLINE_BOOKING', 'WALK_IN', 'RECURRING_BLOCK', 'MAINTENANCE');
CREATE TYPE reservation_status AS ENUM ('HOLD', 'CONFIRMED', 'BLOCKED', 'RELEASED');

CREATE TABLE bookings (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_code            TEXT NOT NULL UNIQUE,        -- เช่น 'BD-261208-A9F2'
    venue_id                UUID NOT NULL REFERENCES venues(id),
    player_id               UUID NOT NULL REFERENCES users(id),
    status                  booking_status NOT NULL DEFAULT 'HOLD',
    -- Price Snapshots (เก็บเป็นสตางค์ ณ เวลาจอง)
    court_subtotal_satang   BIGINT NOT NULL,
    addon_subtotal_satang   BIGINT NOT NULL DEFAULT 0,
    discount_satang         BIGINT NOT NULL DEFAULT 0,
    discount_bearer         TEXT,                        -- 'PLATFORM', 'OWNER', NULL
    total_paid_satang       BIGINT NOT NULL,
    gp_rate_bps_snapshot    INTEGER NOT NULL,
    gp_fee_satang           BIGINT NOT NULL,
    owner_net_satang        BIGINT NOT NULL,             -- ยอดสุทธิที่จะโอนให้เจ้าของสนาม
    cancellation_policy_snapshot cancellation_policy_code NOT NULL,
    checkin_qr_token        TEXT UNIQUE,                 -- Signed/Random token สำหรับสแกนหน้าสนาม
    checked_in_at           TIMESTAMPTZ,
    checked_in_by           UUID REFERENCES users(id),
    hold_expires_at         TIMESTAMPTZ,
    booking_start_at        TIMESTAMPTZ NOT NULL,        -- เวลาเริ่มคอร์ทที่เร็วที่สุดในออเดอร์
    booking_end_at          TIMESTAMPTZ NOT NULL,        -- เวลาจบคอร์ทที่ช้าที่สุดในออเดอร์
    reschedule_count        SMALLINT NOT NULL DEFAULT 0,
    cancelled_at            TIMESTAMPTZ,
    cancel_reason           TEXT,
    idempotency_key         TEXT UNIQUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ตารางกฎการบล็อกก๊วนประจำรายสัปดาห์/รายเดือน (ฝั่ง Owner & Staff)
CREATE TABLE recurring_blocks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    court_id            UUID NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
    title               TEXT NOT NULL,                   -- เช่น 'ก๊วนพี่เอก (จ่ายรายเดือน)'
    contact_phone       TEXT,
    days_of_week        SMALLINT[] NOT NULL,             -- เช่น '{2,4}' (อังคาร, พฤหัส)
    start_time          TIME NOT NULL,
    end_time            TIME NOT NULL,
    effective_from      DATE NOT NULL,
    effective_until     DATE NOT NULL,
    created_by          UUID NOT NULL REFERENCES users(id),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- *** หัวใจหลักกัน Double Booking ***
-- รวมทุกการจอง/บล็อกคอร์ทไว้ในตารางเดียวเพื่อบังคับ EXCLUDE constraint
CREATE TABLE court_reservations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id),
    court_id            UUID NOT NULL REFERENCES courts(id),
    booking_id          UUID REFERENCES bookings(id) ON DELETE CASCADE,
    recurring_block_id  UUID REFERENCES recurring_blocks(id) ON DELETE CASCADE,
    reservation_type    reservation_type NOT NULL,
    status              reservation_status NOT NULL,
    time_range          TSTZRANGE NOT NULL,              -- [start_at, end_at) half-open range
    price_satang        BIGINT NOT NULL DEFAULT 0,
    walkin_note         TEXT,                            -- ชื่อ/เบอร์ลูกค้า Walk-in
    created_by          UUID REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- ป้องกันเวลาซ้อนทับบนคอร์ทเดียวกันเด็ดขาดระดับ DB Engine
    CONSTRAINT no_overlapping_active_court_reservations
        EXCLUDE USING gist (
            court_id WITH =,
            time_range WITH &&
        )
        WHERE (status IN ('HOLD', 'CONFIRMED', 'BLOCKED'))
);

CREATE INDEX idx_court_res_venue_range ON court_reservations USING GIST (venue_id, time_range);
CREATE INDEX idx_court_res_booking ON court_reservations (booking_id) WHERE booking_id IS NOT NULL;

CREATE TABLE booking_addons (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id          UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    addon_id            UUID NOT NULL REFERENCES venue_addons(id),
    addon_name_snapshot TEXT NOT NULL,
    unit_price_satang   BIGINT NOT NULL,
    quantity            SMALLINT NOT NULL CHECK (quantity > 0),
    subtotal_satang     BIGINT NOT NULL
);
```

---

### 3.4 ระบบตั้งก๊วนและหารค่าคอร์ท (Open Match & Split Payment — Host-backed)

```sql
CREATE TYPE match_visibility AS ENUM ('PUBLIC', 'LINK_ONLY');
CREATE TYPE match_status AS ENUM ('OPEN', 'FULL', 'COMPLETED', 'CANCELLED');
CREATE TYPE participant_status AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'WITHDRAWN_REFUNDED', 'CANCELLED_REFUNDED');

CREATE TABLE open_matches (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id              UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
    host_user_id            UUID NOT NULL REFERENCES users(id),
    title                   TEXT NOT NULL,
    visibility              match_visibility NOT NULL DEFAULT 'PUBLIC',
    invite_code             TEXT NOT NULL UNIQUE,
    skill_level_min         TEXT,                        -- 'BEGINNER', 'BG', 'N', 'S', 'P'
    skill_level_max         TEXT,
    max_joiners             SMALLINT NOT NULL CHECK (max_joiners BETWEEN 1 AND 30),
    current_joiners         SMALLINT NOT NULL DEFAULT 0,
    price_per_person_satang BIGINT NOT NULL CHECK (price_per_person_satang > 0),
    withdraw_deadline_at    TIMESTAMPTZ NOT NULL,        -- กำหนดเวลาสุดท้ายที่ Joiner ถอนตัวรับเงินคืนได้
    notes                   TEXT,
    status                  match_status NOT NULL DEFAULT 'OPEN',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE open_match_participants (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id                UUID NOT NULL REFERENCES open_matches(id) ON DELETE CASCADE,
    user_id                 UUID NOT NULL REFERENCES users(id),
    status                  participant_status NOT NULL DEFAULT 'PENDING_PAYMENT',
    amount_paid_satang      BIGINT NOT NULL,
    hold_expires_at         TIMESTAMPTZ,
    joined_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    withdrawn_at            TIMESTAMPTZ,
    UNIQUE (match_id, user_id)
);
```

---

### 3.5 คูปองส่วนลดและรีวิว (Coupons & Verified Reviews)

```sql
CREATE TYPE coupon_issuer AS ENUM ('PLATFORM', 'OWNER');
CREATE TYPE discount_type AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

CREATE TABLE coupons (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                    TEXT NOT NULL UNIQUE,
    issuer_type             coupon_issuer NOT NULL,
    venue_id                UUID REFERENCES venues(id),  -- NULL = ใช้ได้ทุกสนาม (Platform Coupon)
    discount_type           discount_type NOT NULL,
    discount_value          INTEGER NOT NULL,            -- เช่น 15 (%) หรือ 5000 (50.00 บาท)
    max_discount_satang     BIGINT,
    min_spend_satang        BIGINT NOT NULL DEFAULT 0,
    total_usage_limit       INTEGER,
    per_user_limit          SMALLINT NOT NULL DEFAULT 1,
    budget_cap_satang       BIGINT,                      -- เพดานงบประมาณรวมของแคมเปญ
    budget_used_satang      BIGINT NOT NULL DEFAULT 0,
    valid_from              TIMESTAMPTZ NOT NULL,
    valid_until             TIMESTAMPTZ NOT NULL,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_by              UUID NOT NULL REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE coupon_redemptions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    coupon_id               UUID NOT NULL REFERENCES coupons(id),
    booking_id              UUID NOT NULL UNIQUE REFERENCES bookings(id),
    user_id                 UUID NOT NULL REFERENCES users(id),
    discount_applied_satang BIGINT NOT NULL,
    status                  TEXT NOT NULL DEFAULT 'APPLIED', -- 'APPLIED', 'RELEASED' (คืนสิทธิ์เมื่อ EXPIRED)
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reviews (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id              UUID NOT NULL UNIQUE REFERENCES bookings(id), -- 1 Booking = 1 Verified Review
    venue_id                UUID NOT NULL REFERENCES venues(id),
    player_id               UUID NOT NULL REFERENCES users(id),
    overall_rating          SMALLINT NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
    court_quality_rating    SMALLINT CHECK (court_quality_rating BETWEEN 1 AND 5),
    lighting_rating         SMALLINT CHECK (lighting_rating BETWEEN 1 AND 5),
    cleanliness_rating      SMALLINT CHECK (cleanliness_rating BETWEEN 1 AND 5),
    service_rating          SMALLINT CHECK (service_rating BETWEEN 1 AND 5),
    comment                 TEXT,
    images_json             JSONB NOT NULL DEFAULT '[]',
    owner_reply             TEXT,
    owner_replied_at        TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reviews_venue_created ON reviews (venue_id, created_at DESC);
```

---

### 3.6 ระบบชำระเงิน, บัญชีแยกประเภท (Double-Entry Ledger) และรอบโอน T+1/T+2

```sql
CREATE TYPE payment_purpose AS ENUM ('BOOKING_PAYMENT', 'OPEN_MATCH_JOIN');
CREATE TYPE payment_status AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED');
CREATE TYPE payout_recipient_type AS ENUM ('VENUE_OWNER', 'MATCH_HOST');
CREATE TYPE payout_status AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'ON_HOLD');

CREATE TABLE payments (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purpose                 payment_purpose NOT NULL,
    booking_id              UUID REFERENCES bookings(id),
    match_participant_id    UUID REFERENCES open_match_participants(id),
    payer_user_id           UUID NOT NULL REFERENCES users(id),
    gateway_name            TEXT NOT NULL,               -- 'OPN', 'STRIPE'
    gateway_charge_id       TEXT UNIQUE,
    payment_method          TEXT NOT NULL,               -- 'PROMPTPAY', 'CREDIT_CARD'
    amount_satang           BIGINT NOT NULL CHECK (amount_satang > 0),
    gateway_fee_satang      BIGINT NOT NULL DEFAULT 0,
    status                  payment_status NOT NULL DEFAULT 'PENDING',
    paid_at                 TIMESTAMPTZ,
    raw_webhook_json        JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- บัญชีแยกประเภท (Immutable Double-Entry Ledger)
CREATE TABLE ledger_accounts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_code            TEXT NOT NULL UNIQUE,        -- เช่น 'PLATFORM_CLEARING', 'PLATFORM_GP_REVENUE', 'VENUE_PAYABLE:{venueId}', 'HOST_PAYABLE:{userId}'
    account_type            TEXT NOT NULL,               -- 'ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE'
    owner_venue_id          UUID REFERENCES venues(id),
    owner_user_id           UUID REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ห้าม UPDATE/DELETE แถวในตารางนี้ (Append-only)
CREATE TABLE ledger_entries (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_group_id    UUID NOT NULL,               -- จัดกลุ่ม Debit และ Credit ที่ต้องสมดุลกัน (= 0)
    account_id              UUID NOT NULL REFERENCES ledger_accounts(id),
    direction               TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
    amount_satang           BIGINT NOT NULL CHECK (amount_satang > 0),
    reference_type          TEXT NOT NULL,               -- 'BOOKING', 'REFUND', 'OPEN_MATCH', 'PAYOUT', 'COUPON'
    reference_id            UUID NOT NULL,
    description             TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ledger_account_created ON ledger_entries (account_id, created_at DESC);
CREATE INDEX idx_ledger_ref ON ledger_entries (reference_type, reference_id);

-- รอบการโอนเงิน T+1 / T+2 (รองรับทั้งโอนให้เจ้าของสนาม และโอนเงินก๊วนคืน Host)
CREATE TABLE payout_batches (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_date              DATE NOT NULL,
    recipient_type          payout_recipient_type NOT NULL,
    venue_id                UUID REFERENCES venues(id),
    host_user_id            UUID REFERENCES users(id),
    total_amount_satang     BIGINT NOT NULL CHECK (total_amount_satang > 0),
    status                  payout_status NOT NULL DEFAULT 'PENDING',
    gateway_transfer_id     TEXT UNIQUE,
    scheduled_at            TIMESTAMPTZ NOT NULL,
    paid_at                 TIMESTAMPTZ,
    failure_reason          TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payout_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payout_batch_id         UUID NOT NULL REFERENCES payout_batches(id) ON DELETE CASCADE,
    booking_id              UUID REFERENCES bookings(id),
    open_match_id           UUID REFERENCES open_matches(id),
    net_amount_satang       BIGINT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (booking_id),                                 -- ป้องกันจ่ายซ้ำสำหรับ Booking เดียวกัน
    UNIQUE (open_match_id)                               -- ป้องกันจ่ายซ้ำสำหรับ Open Match เดียวกัน
);
```

---

### 3.7 Audit Logs และประวัติการแจ้งเตือน (Observability & Compliance)

```sql
CREATE TABLE audit_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id       UUID REFERENCES users(id),
    actor_role          TEXT NOT NULL,
    action              TEXT NOT NULL,                   -- เช่น 'KYC_VIEWED', 'KYC_APPROVED', 'GP_UPDATED', 'PAYOUT_HELD', 'REFUND_ISSUED'
    target_type         TEXT NOT NULL,
    target_id           UUID NOT NULL,
    metadata_json       JSONB NOT NULL DEFAULT '{}',
    ip_address          INET,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notification_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id),
    channel             TEXT NOT NULL,                   -- 'LINE_OA', 'EMAIL'
    template_code       TEXT NOT NULL,                   -- เช่น 'BOOKING_CONFIRMED', 'REMINDER_1H', 'MATCH_JOINED'
    reference_id        UUID,
    status              TEXT NOT NULL DEFAULT 'QUEUED',  -- 'QUEUED', 'SENT', 'FAILED'
    error_message       TEXT,
    sent_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 4. ตัวอย่าง Query สำคัญที่ต้องรองรับได้เร็ว

### 4.1 ค้นหาสนามที่ Active ใกล้ตำแหน่งผู้เล่นภายในรัศมี 10 กม.
```sql
SELECT
    v.id, v.name, v.avg_rating, v.review_count,
    ROUND(ST_Distance(v.location, ST_MakePoint($lng, $lat)::geography)) AS distance_meters
FROM venues v
WHERE v.status = 'ACTIVE'
  AND ST_DWithin(v.location, ST_MakePoint($lng, $lat)::geography, 10000)
ORDER BY distance_meters ASC
LIMIT 20;
```

### 4.2 ดึงรายการจองที่เข้าเกณฑ์โอนเงิน T+1/T+2 (Settlement Worker Query)
```sql
SELECT b.id, b.venue_id, b.owner_net_satang
FROM bookings b
JOIN venues v ON v.id = b.venue_id
JOIN owner_kyc_submissions k ON k.venue_id = v.id
LEFT JOIN payout_items pi ON pi.booking_id = b.id
WHERE b.status = 'COMPLETED'
  AND b.booking_end_at <= NOW() - INTERVAL '12 hours'   -- ผ่าน Dispute Window 12 ชม. แล้ว
  AND k.status = 'APPROVED'
  AND v.payout_hold = FALSE
  AND pi.id IS NULL;                                     -- ยังไม่เคยถูกสร้าง Payout Item
```
