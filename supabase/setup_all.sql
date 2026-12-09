-- =============================================================================
-- supabase/setup_all.sql
-- CourtBook Badminton Court Booking Marketplace
-- Single Idempotent Setup Script for Supabase SQL Editor
--
-- Includes:
--   1) Full PostgreSQL schema from src/db/migrations/0001_init.sql
--      (pgcrypto, btree_gist, EXCLUDE double-booking lock, double-entry ledger)
--   2) _schema_migrations tracking table
--   3) Idempotent Demo Seed Data (bcrypt hash for "Demo1234!"):
--      - 4 core demo accounts (+ 1 open-match joiner account)
--      - 3 active Bangkok venues, 10 courts, operating hours, pricing rules, add-ons
--      - Approved KYC records & ledger payable accounts
--      - Coupons: SMASH50 (Platform -50 THB), RAMA9OFF15 (Owner -15%)
--      - Thailand public holidays
--
-- Safe to run multiple times in Supabase SQL Editor.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- =========================
-- Enums
-- =========================
DO $$ BEGIN
  CREATE TYPE global_role AS ENUM ('PLAYER', 'PARTNER', 'ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE venue_member_role AS ENUM ('OWNER', 'STAFF');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE kyc_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE venue_status AS ENUM ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'SUSPENDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE cancellation_policy_code AS ENUM ('FLEXIBLE_6H', 'STANDARD_24H', 'STRICT_48H', 'CREDIT_ONLY_12H');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE surface_type AS ENUM ('BWF_RUBBER', 'STANDARD_RUBBER', 'PARQUET_WOOD', 'CONCRETE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE booking_status AS ENUM (
    'HOLD',
    'EXPIRED',
    'CONFIRMED',
    'CHECKED_IN',
    'COMPLETED',
    'CANCELLED_BY_PLAYER',
    'CANCELLED_BY_VENUE',
    'DISPUTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE reservation_type AS ENUM ('ONLINE_BOOKING', 'WALK_IN', 'RECURRING_BLOCK', 'MAINTENANCE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE reservation_status AS ENUM ('HOLD', 'CONFIRMED', 'BLOCKED', 'RELEASED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE match_visibility AS ENUM ('PUBLIC', 'LINK_ONLY');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE match_status AS ENUM ('OPEN', 'FULL', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE participant_status AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'WITHDRAWN_REFUNDED', 'CANCELLED_REFUNDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE coupon_issuer AS ENUM ('PLATFORM', 'OWNER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE discount_type AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_purpose AS ENUM ('BOOKING_PAYMENT', 'OPEN_MATCH_JOIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payout_recipient_type AS ENUM ('VENUE_OWNER', 'MATCH_HOST');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payout_status AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'ON_HOLD');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- =========================
-- Migration Tracking Table
-- =========================
CREATE TABLE IF NOT EXISTS _schema_migrations (
    filename    TEXT PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================
-- Users, Auth & RBAC
-- =========================
CREATE TABLE IF NOT EXISTS users (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    global_role             global_role NOT NULL DEFAULT 'PLAYER',
    email                   TEXT UNIQUE,
    phone                   TEXT UNIQUE,
    password_hash           TEXT,
    display_name            TEXT NOT NULL,
    avatar_url              TEXT,
    line_user_id            TEXT UNIQUE,
    totp_secret_enc         TEXT,
    is_2fa_enabled          BOOLEAN NOT NULL DEFAULT FALSE,
    credit_balance_satang   BIGINT NOT NULL DEFAULT 0 CHECK (credit_balance_satang >= 0),
    pdpa_consented_at       TIMESTAMPTZ,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_identities (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider            TEXT NOT NULL,
    provider_user_id    TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, provider_user_id)
);

CREATE TABLE IF NOT EXISTS user_payout_accounts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_type        TEXT NOT NULL,
    bank_code           TEXT,
    account_number_enc  TEXT NOT NULL,
    account_last4       TEXT NOT NULL,
    account_name        TEXT NOT NULL,
    is_verified         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================
-- Venues, Courts, Pricing & Add-ons
-- =========================
CREATE TABLE IF NOT EXISTS venues (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                    TEXT NOT NULL UNIQUE,
    name                    TEXT NOT NULL,
    description             TEXT,
    address_text            TEXT NOT NULL,
    province                TEXT NOT NULL,
    district                TEXT NOT NULL,
    latitude                DOUBLE PRECISION NOT NULL,
    longitude               DOUBLE PRECISION NOT NULL,
    phone                   TEXT NOT NULL,
    line_oa_id              TEXT,
    images_json             JSONB NOT NULL DEFAULT '[]'::jsonb,
    amenities_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
    slot_step_minutes       SMALLINT NOT NULL DEFAULT 60 CHECK (slot_step_minutes IN (30, 60)),
    min_booking_minutes     SMALLINT NOT NULL DEFAULT 60 CHECK (min_booking_minutes IN (60, 90, 120)),
    cancellation_policy     cancellation_policy_code NOT NULL DEFAULT 'STANDARD_24H',
    gp_rate_bps             INTEGER NOT NULL DEFAULT 1000 CHECK (gp_rate_bps BETWEEN 0 AND 5000),
    payout_hold             BOOLEAN NOT NULL DEFAULT FALSE,
    status                  venue_status NOT NULL DEFAULT 'DRAFT',
    avg_rating              NUMERIC(3,2) NOT NULL DEFAULT 0.00,
    review_count            INTEGER NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_venues_status_province ON venues (status, province);
CREATE INDEX IF NOT EXISTS idx_venues_lat_lng ON venues (latitude, longitude);

CREATE TABLE IF NOT EXISTS venue_memberships (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role                venue_member_role NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    invited_by          UUID REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (venue_id, user_id)
);

CREATE TABLE IF NOT EXISTS owner_kyc_submissions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id                UUID NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
    submitted_by            UUID NOT NULL REFERENCES users(id),
    entity_type             TEXT NOT NULL,
    legal_name              TEXT NOT NULL,
    tax_or_id_number_enc    TEXT NOT NULL,
    id_doc_storage_key      TEXT NOT NULL,
    bank_code               TEXT NOT NULL,
    bank_account_no_enc     TEXT NOT NULL,
    bank_account_last4      TEXT NOT NULL,
    bank_account_name       TEXT NOT NULL,
    bank_book_storage_key   TEXT NOT NULL,
    gateway_recipient_id    TEXT,
    status                  kyc_status NOT NULL DEFAULT 'PENDING',
    reviewed_by             UUID REFERENCES users(id),
    reviewed_at             TIMESTAMPTZ,
    rejection_reason        TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS courts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    court_code          TEXT NOT NULL,
    display_name        TEXT NOT NULL,
    surface             surface_type NOT NULL DEFAULT 'STANDARD_RUBBER',
    has_aircon          BOOLEAN NOT NULL DEFAULT FALSE,
    court_category      TEXT NOT NULL DEFAULT 'STANDARD',
    sort_order          SMALLINT NOT NULL DEFAULT 1,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (venue_id, court_code)
);

CREATE TABLE IF NOT EXISTS venue_operating_hours (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    day_of_week         SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    open_time           TIME NOT NULL,
    close_time          TIME NOT NULL,
    is_closed           BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (venue_id, day_of_week)
);

CREATE TABLE IF NOT EXISTS pricing_rules (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id                UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    court_category          TEXT NOT NULL DEFAULT 'STANDARD',
    rule_name               TEXT NOT NULL,
    applies_to_holiday      BOOLEAN NOT NULL DEFAULT FALSE,
    days_of_week            SMALLINT[] NOT NULL,
    start_time              TIME NOT NULL,
    end_time                TIME NOT NULL,
    price_per_hour_satang   BIGINT NOT NULL CHECK (price_per_hour_satang >= 0),
    priority                SMALLINT NOT NULL DEFAULT 10,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public_holidays (
    holiday_date        DATE PRIMARY KEY,
    name_th             TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS venue_addons (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    unit_label          TEXT NOT NULL,
    price_satang        BIGINT NOT NULL CHECK (price_satang >= 0),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================
-- Bookings, Reservations & Recurring Blocks
-- =========================
CREATE TABLE IF NOT EXISTS bookings (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_code                    TEXT NOT NULL UNIQUE,
    venue_id                        UUID NOT NULL REFERENCES venues(id),
    player_id                       UUID NOT NULL REFERENCES users(id),
    status                          booking_status NOT NULL DEFAULT 'HOLD',
    court_subtotal_satang           BIGINT NOT NULL,
    addon_subtotal_satang           BIGINT NOT NULL DEFAULT 0,
    discount_satang                 BIGINT NOT NULL DEFAULT 0,
    discount_bearer                 TEXT,
    total_paid_satang               BIGINT NOT NULL,
    gp_rate_bps_snapshot            INTEGER NOT NULL,
    gp_fee_satang                   BIGINT NOT NULL,
    owner_net_satang                BIGINT NOT NULL,
    cancellation_policy_snapshot    cancellation_policy_code NOT NULL,
    checkin_qr_token                TEXT UNIQUE,
    checked_in_at                   TIMESTAMPTZ,
    checked_in_by                   UUID REFERENCES users(id),
    hold_expires_at                 TIMESTAMPTZ,
    booking_start_at                TIMESTAMPTZ NOT NULL,
    booking_end_at                  TIMESTAMPTZ NOT NULL,
    reschedule_count                SMALLINT NOT NULL DEFAULT 0,
    cancelled_at                    TIMESTAMPTZ,
    cancel_reason                   TEXT,
    idempotency_key                 TEXT UNIQUE,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recurring_blocks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    court_id            UUID NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
    title               TEXT NOT NULL,
    contact_phone       TEXT,
    days_of_week        SMALLINT[] NOT NULL,
    start_time          TIME NOT NULL,
    end_time            TIME NOT NULL,
    effective_from      DATE NOT NULL,
    effective_until     DATE NOT NULL,
    created_by          UUID NOT NULL REFERENCES users(id),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS court_reservations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id            UUID NOT NULL REFERENCES venues(id),
    court_id            UUID NOT NULL REFERENCES courts(id),
    booking_id          UUID REFERENCES bookings(id) ON DELETE CASCADE,
    recurring_block_id  UUID REFERENCES recurring_blocks(id) ON DELETE CASCADE,
    reservation_type    reservation_type NOT NULL,
    status              reservation_status NOT NULL,
    time_range          TSTZRANGE NOT NULL,
    price_satang        BIGINT NOT NULL DEFAULT 0,
    walkin_note         TEXT,
    created_by          UUID REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT no_overlapping_active_court_reservations
        EXCLUDE USING gist (
            court_id WITH =,
            time_range WITH &&
        )
        WHERE (status IN ('HOLD', 'CONFIRMED', 'BLOCKED'))
);

CREATE INDEX IF NOT EXISTS idx_court_res_venue_range ON court_reservations USING GIST (venue_id, time_range);
CREATE INDEX IF NOT EXISTS idx_court_res_booking ON court_reservations (booking_id) WHERE booking_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking_addons (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id          UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    addon_id            UUID NOT NULL REFERENCES venue_addons(id),
    addon_name_snapshot TEXT NOT NULL,
    unit_price_satang   BIGINT NOT NULL,
    quantity            SMALLINT NOT NULL CHECK (quantity > 0),
    subtotal_satang     BIGINT NOT NULL
);

-- =========================
-- Open Match & Split Payment (Host-backed)
-- =========================
CREATE TABLE IF NOT EXISTS open_matches (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id              UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
    host_user_id            UUID NOT NULL REFERENCES users(id),
    title                   TEXT NOT NULL,
    visibility              match_visibility NOT NULL DEFAULT 'PUBLIC',
    invite_code             TEXT NOT NULL UNIQUE,
    skill_level_min         TEXT,
    skill_level_max         TEXT,
    max_joiners             SMALLINT NOT NULL CHECK (max_joiners BETWEEN 1 AND 30),
    current_joiners         SMALLINT NOT NULL DEFAULT 0,
    price_per_person_satang BIGINT NOT NULL CHECK (price_per_person_satang > 0),
    withdraw_deadline_at    TIMESTAMPTZ NOT NULL,
    notes                   TEXT,
    status                  match_status NOT NULL DEFAULT 'OPEN',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS open_match_participants (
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

-- =========================
-- Coupons & Verified Reviews
-- =========================
CREATE TABLE IF NOT EXISTS coupons (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                    TEXT NOT NULL UNIQUE,
    issuer_type             coupon_issuer NOT NULL,
    venue_id                UUID REFERENCES venues(id),
    discount_type           discount_type NOT NULL,
    discount_value          INTEGER NOT NULL,
    max_discount_satang     BIGINT,
    min_spend_satang        BIGINT NOT NULL DEFAULT 0,
    total_usage_limit       INTEGER,
    per_user_limit          SMALLINT NOT NULL DEFAULT 1,
    budget_cap_satang       BIGINT,
    budget_used_satang      BIGINT NOT NULL DEFAULT 0,
    valid_from              TIMESTAMPTZ NOT NULL,
    valid_until             TIMESTAMPTZ NOT NULL,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_by              UUID NOT NULL REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    coupon_id               UUID NOT NULL REFERENCES coupons(id),
    booking_id              UUID NOT NULL UNIQUE REFERENCES bookings(id),
    user_id                 UUID NOT NULL REFERENCES users(id),
    discount_applied_satang BIGINT NOT NULL,
    status                  TEXT NOT NULL DEFAULT 'APPLIED',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reviews (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id              UUID NOT NULL UNIQUE REFERENCES bookings(id),
    venue_id                UUID NOT NULL REFERENCES venues(id),
    player_id               UUID NOT NULL REFERENCES users(id),
    overall_rating          SMALLINT NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
    court_quality_rating    SMALLINT CHECK (court_quality_rating BETWEEN 1 AND 5),
    lighting_rating         SMALLINT CHECK (lighting_rating BETWEEN 1 AND 5),
    cleanliness_rating      SMALLINT CHECK (cleanliness_rating BETWEEN 1 AND 5),
    service_rating          SMALLINT CHECK (service_rating BETWEEN 1 AND 5),
    comment                 TEXT,
    images_json             JSONB NOT NULL DEFAULT '[]'::jsonb,
    owner_reply             TEXT,
    owner_replied_at        TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reviews_venue_created ON reviews (venue_id, created_at DESC);

-- =========================
-- Payments, Double-Entry Ledger & T+1/T+2 Payouts
-- =========================
CREATE TABLE IF NOT EXISTS payments (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purpose                 payment_purpose NOT NULL,
    booking_id              UUID REFERENCES bookings(id),
    match_participant_id    UUID REFERENCES open_match_participants(id),
    payer_user_id           UUID NOT NULL REFERENCES users(id),
    gateway_name            TEXT NOT NULL,
    gateway_charge_id       TEXT UNIQUE,
    payment_method          TEXT NOT NULL,
    amount_satang           BIGINT NOT NULL CHECK (amount_satang > 0),
    gateway_fee_satang      BIGINT NOT NULL DEFAULT 0,
    status                  payment_status NOT NULL DEFAULT 'PENDING',
    paid_at                 TIMESTAMPTZ,
    raw_webhook_json        JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_accounts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_code            TEXT NOT NULL UNIQUE,
    account_type            TEXT NOT NULL,
    owner_venue_id          UUID REFERENCES venues(id),
    owner_user_id           UUID REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_group_id    UUID NOT NULL,
    account_id              UUID NOT NULL REFERENCES ledger_accounts(id),
    direction               TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
    amount_satang           BIGINT NOT NULL CHECK (amount_satang > 0),
    reference_type          TEXT NOT NULL,
    reference_id            UUID NOT NULL,
    description             TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_account_created ON ledger_entries (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_ref ON ledger_entries (reference_type, reference_id);

CREATE TABLE IF NOT EXISTS payout_batches (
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

CREATE TABLE IF NOT EXISTS payout_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payout_batch_id         UUID NOT NULL REFERENCES payout_batches(id) ON DELETE CASCADE,
    booking_id              UUID REFERENCES bookings(id),
    open_match_id           UUID REFERENCES open_matches(id),
    net_amount_satang       BIGINT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (booking_id),
    UNIQUE (open_match_id)
);

-- =========================
-- Audit & Notification Logs
-- =========================
CREATE TABLE IF NOT EXISTS audit_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id       UUID REFERENCES users(id),
    actor_role          TEXT NOT NULL,
    action              TEXT NOT NULL,
    target_type         TEXT NOT NULL,
    target_id           UUID NOT NULL,
    metadata_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address          INET,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id),
    channel             TEXT NOT NULL,
    template_code       TEXT NOT NULL,
    reference_id        UUID,
    status              TEXT NOT NULL DEFAULT 'QUEUED',
    error_message       TEXT,
    sent_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Record 0001_init.sql as applied so CLI migrate & /api/health stay in sync
INSERT INTO _schema_migrations (filename)
VALUES ('0001_init.sql')
ON CONFLICT (filename) DO NOTHING;

-- =============================================================================
-- Demo Seed Data (Idempotent)
-- Demo password for all accounts: Demo1234!
-- =============================================================================
DO $$
DECLARE
    v_demo_hash CONSTANT TEXT := '$2a$10$MnXNlF0Fr0lsmy2Gkd5hWeQmL21T.mFhtsmaVbnUemCCRoNHZBXdm';
    v_admin_id   UUID;
    v_owner_id   UUID;
    v_staff_id   UUID;
    v_player_id  UUID;
    v_joiner_id  UUID;
    v_venue1_id  UUID;
    v_venue2_id  UUID;
    v_venue3_id  UUID;
    v_vid        UUID;
    v_booking_id UUID;
    v_day        SMALLINT;
BEGIN
    -- 1. Seed Demo Users (Password: Demo1234!)
    INSERT INTO users (global_role, email, password_hash, display_name, pdpa_consented_at)
    VALUES ('ADMIN', 'admin@courtbook.th', v_demo_hash, 'ผู้ดูแลระบบ (Admin)', NOW())
    ON CONFLICT (email) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          password_hash = EXCLUDED.password_hash
    RETURNING id INTO v_admin_id;

    INSERT INTO users (global_role, email, phone, password_hash, display_name, pdpa_consented_at)
    VALUES ('PARTNER', 'owner@smasharena.th', '0811112222', v_demo_hash, 'คุณสมชาย (เจ้าของสนาม)', NOW())
    ON CONFLICT (email) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          password_hash = EXCLUDED.password_hash
    RETURNING id INTO v_owner_id;

    INSERT INTO users (global_role, email, phone, password_hash, display_name, pdpa_consented_at)
    VALUES ('PARTNER', 'staff@smasharena.th', '0822223333', v_demo_hash, 'น้องพลอย (พนักงานเคาน์เตอร์)', NOW())
    ON CONFLICT (email) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          password_hash = EXCLUDED.password_hash
    RETURNING id INTO v_staff_id;

    INSERT INTO users (global_role, email, phone, password_hash, display_name, line_user_id, pdpa_consented_at)
    VALUES ('PLAYER', 'player@badminton.th', '0899998888', v_demo_hash, 'นัท (สายตบหน้าเน็ต)', 'U_LINE_DEMO_PLAYER_1', NOW())
    ON CONFLICT (email) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          password_hash = EXCLUDED.password_hash
    RETURNING id INTO v_player_id;

    INSERT INTO users (global_role, email, phone, password_hash, display_name, line_user_id, pdpa_consented_at)
    VALUES ('PLAYER', 'joiner@badminton.th', '0887776666', v_demo_hash, 'เมย์ (มือ N/S)', 'U_LINE_DEMO_PLAYER_2', NOW())
    ON CONFLICT (email) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          password_hash = EXCLUDED.password_hash
    RETURNING id INTO v_joiner_id;

    -- 2. Seed Core Platform Ledger Accounts
    INSERT INTO ledger_accounts (account_code, account_type)
    VALUES
      ('PLATFORM_CLEARING', 'ASSET'),
      ('PLATFORM_GP_REVENUE', 'REVENUE'),
      ('PLATFORM_COUPON_EXPENSE', 'EXPENSE'),
      ('PLATFORM_MATCH_POOL', 'LIABILITY'),
      ('PLATFORM_PLAYER_CREDIT', 'LIABILITY')
    ON CONFLICT (account_code) DO NOTHING;

    -- 3. Seed 3 Active Venues in Bangkok
    INSERT INTO venues (
      slug, name, description, address_text, province, district,
      latitude, longitude, phone, images_json, amenities_json,
      slot_step_minutes, cancellation_policy, gp_rate_bps,
      status, avg_rating, review_count
    )
    VALUES (
      'smash-arena-rama9',
      'Smash Arena พระราม 9',
      'สนามแบดมินตันพื้นยางมาตรฐาน BWF แอร์เย็นฉ่ำ แสงไฟไม่แยงตา จอดรถฟรี 40 คัน พร้อมห้องอาบน้ำและร้านขึ้นเอ็น',
      '88 ถ.พระราม 9 แขวงห้วยขวาง เขตห้วยขวาง กรุงเทพฯ',
      'กรุงเทพมหานคร',
      'ห้วยขวาง',
      13.7563,
      100.5698,
      '02-999-1111',
      '[{"url":"https://images.unsplash.com/photo-1626224583764-f87db24ac4ea?auto=format&fit=crop&w=1200&q=80","is_cover":true}]'::jsonb,
      '["AIRCON","PARKING","SHOWER","SHOP","STRINGING","WATER"]'::jsonb,
      60,
      'STANDARD_24H',
      1000,
      'ACTIVE',
      0.00,
      0
    )
    ON CONFLICT (slug) DO UPDATE
      SET name = EXCLUDED.name,
          images_json = EXCLUDED.images_json
    RETURNING id INTO v_venue1_id;

    INSERT INTO venues (
      slug, name, description, address_text, province, district,
      latitude, longitude, phone, images_json, amenities_json,
      slot_step_minutes, cancellation_policy, gp_rate_bps,
      status, avg_rating, review_count
    )
    VALUES (
      'shuttle-club-bangna',
      'Shuttle Club บางนา-ตราด',
      'สนามแบดหลังคาสูงโปร่ง 12 เมตร ระบายอากาศดีเยี่ยม รองรับการจองขั้นบันได 30 นาที มีก๊วนตีทุกวัน',
      '123 ถ.บางนา-ตราด กม.4 เขตบางนา กรุงเทพฯ',
      'กรุงเทพมหานคร',
      'บางนา',
      13.6682,
      100.6345,
      '02-888-2222',
      '[{"url":"https://images.unsplash.com/photo-1521537634581-0dced2fee2ef?auto=format&fit=crop&w=1200&q=80","is_cover":true}]'::jsonb,
      '["PARKING","SHOWER","SHOP","CAFE"]'::jsonb,
      30,
      'FLEXIBLE_6H',
      800,
      'ACTIVE',
      0.00,
      0
    )
    ON CONFLICT (slug) DO UPDATE
      SET name = EXCLUDED.name,
          images_json = EXCLUDED.images_json
    RETURNING id INTO v_venue2_id;

    INSERT INTO venues (
      slug, name, description, address_text, province, district,
      latitude, longitude, phone, images_json, amenities_json,
      slot_step_minutes, cancellation_policy, gp_rate_bps,
      status, avg_rating, review_count
    )
    VALUES (
      'bkk-racket-hub-ladprao',
      'BKK Racket Hub ลาดพร้าว 71',
      'สนามพรีเมียมติดแอร์ทุกคอร์ท ใกล้ทางด่วนเอกมัย-รามอินทรา ระบบไฟ LED ไร้เงา เหมาะทั้งซ้อมและจัดก๊วน',
      '55 ซ.นาคนิวาส ลาดพร้าว 71 เขตลาดพร้าว กรุงเทพฯ',
      'กรุงเทพมหานคร',
      'ลาดพร้าว',
      13.8058,
      100.6095,
      '02-777-3333',
      '[{"url":"https://images.unsplash.com/photo-1599474924187-334a4ae5bd3c?auto=format&fit=crop&w=1200&q=80","is_cover":true}]'::jsonb,
      '["AIRCON","PARKING","SHOWER","LOCKER","SHOP","STRINGING"]'::jsonb,
      60,
      'CREDIT_ONLY_12H',
      1000,
      'ACTIVE',
      0.00,
      0
    )
    ON CONFLICT (slug) DO UPDATE
      SET name = EXCLUDED.name,
          images_json = EXCLUDED.images_json
    RETURNING id INTO v_venue3_id;

    -- 4. Courts per Venue
    INSERT INTO courts (venue_id, court_code, display_name, surface, has_aircon, court_category, sort_order)
    VALUES
      (v_venue1_id, 'C1', 'คอร์ท 1 (BWF แอร์)', 'BWF_RUBBER', TRUE, 'VIP_AIRCON', 1),
      (v_venue1_id, 'C2', 'คอร์ท 2 (BWF แอร์)', 'BWF_RUBBER', TRUE, 'VIP_AIRCON', 2),
      (v_venue1_id, 'C3', 'คอร์ท 3 (พื้นยาง พัดลม)', 'STANDARD_RUBBER', FALSE, 'STANDARD', 3),
      (v_venue1_id, 'C4', 'คอร์ท 4 (พื้นยาง พัดลม)', 'STANDARD_RUBBER', FALSE, 'STANDARD', 4),
      (v_venue2_id, 'C1', 'คอร์ท 1 (พื้นยาง)', 'STANDARD_RUBBER', FALSE, 'STANDARD', 1),
      (v_venue2_id, 'C2', 'คอร์ท 2 (พื้นยาง)', 'STANDARD_RUBBER', FALSE, 'STANDARD', 2),
      (v_venue2_id, 'C3', 'คอร์ท 3 (พื้นไม้ปาร์เกต์)', 'PARQUET_WOOD', FALSE, 'STANDARD', 3),
      (v_venue3_id, 'C1', 'คอร์ท 1 (VIP แอร์)', 'BWF_RUBBER', TRUE, 'VIP_AIRCON', 1),
      (v_venue3_id, 'C2', 'คอร์ท 2 (VIP แอร์)', 'BWF_RUBBER', TRUE, 'VIP_AIRCON', 2),
      (v_venue3_id, 'C3', 'คอร์ท 3 (VIP แอร์)', 'BWF_RUBBER', TRUE, 'VIP_AIRCON', 3)
    ON CONFLICT (venue_id, court_code) DO NOTHING;

    -- 5. Memberships, KYC, Ledger Payables, Operating Hours, Pricing Rules & Add-ons
    INSERT INTO venue_memberships (venue_id, user_id, role, invited_by)
    VALUES (v_venue1_id, v_staff_id, 'STAFF', v_owner_id)
    ON CONFLICT (venue_id, user_id) DO NOTHING;

    FOREACH v_vid IN ARRAY ARRAY[v_venue1_id, v_venue2_id, v_venue3_id]
    LOOP
      -- Owner membership
      INSERT INTO venue_memberships (venue_id, user_id, role, invited_by)
      VALUES (v_vid, v_owner_id, 'OWNER', v_admin_id)
      ON CONFLICT (venue_id, user_id) DO NOTHING;

      -- Approved KYC submission
      INSERT INTO owner_kyc_submissions (
        venue_id, submitted_by, entity_type, legal_name,
        tax_or_id_number_enc, id_doc_storage_key,
        bank_code, bank_account_no_enc, bank_account_last4,
        bank_account_name, bank_book_storage_key, status, reviewed_by, reviewed_at
      )
      SELECT
        v.id, v_owner_id, 'JURISTIC', v.name,
        'enc:demo-tax-id', 'kyc/demo-id.pdf',
        'KBANK', 'enc:demo-acct', '4589',
        v.name, 'kyc/demo-bank.pdf', 'APPROVED', v_admin_id, NOW()
      FROM venues v
      WHERE v.id = v_vid
      ON CONFLICT (venue_id) DO NOTHING;

      -- Venue ledger payable account
      INSERT INTO ledger_accounts (account_code, account_type, owner_venue_id)
      VALUES ('VENUE_PAYABLE:' || v_vid::text, 'LIABILITY', v_vid)
      ON CONFLICT (account_code) DO NOTHING;

      -- Operating hours (08:00 - 23:00 every day)
      FOR v_day IN 0..6 LOOP
        INSERT INTO venue_operating_hours (venue_id, day_of_week, open_time, close_time, is_closed)
        VALUES (v_vid, v_day, '08:00', '23:00', FALSE)
        ON CONFLICT (venue_id, day_of_week) DO NOTHING;
      END LOOP;

      -- Pricing rules (insert once per venue)
      IF NOT EXISTS (SELECT 1 FROM pricing_rules WHERE venue_id = v_vid) THEN
        INSERT INTO pricing_rules (
          venue_id, court_category, rule_name, applies_to_holiday,
          days_of_week, start_time, end_time, price_per_hour_satang, priority
        )
        VALUES
          (v_vid, 'STANDARD', 'วันธรรมดา Off-Peak (08:00-17:00)', FALSE, ARRAY[1,2,3,4,5]::smallint[], '08:00', '17:00', 16000, 10),
          (v_vid, 'STANDARD', 'วันธรรมดา Peak Hour (17:00-23:00)', FALSE, ARRAY[1,2,3,4,5]::smallint[], '17:00', '23:00', 22000, 20),
          (v_vid, 'STANDARD', 'เสาร์-อาทิตย์ ทั้งวัน', FALSE, ARRAY[0,6]::smallint[], '08:00', '23:00', 24000, 30),
          (v_vid, 'STANDARD', 'วันหยุดนักขัตฤกษ์', TRUE, ARRAY[0,1,2,3,4,5,6]::smallint[], '08:00', '23:00', 25000, 100),
          (v_vid, 'VIP_AIRCON', 'VIP แอร์ วันธรรมดา Off-Peak', FALSE, ARRAY[1,2,3,4,5]::smallint[], '08:00', '17:00', 24000, 10),
          (v_vid, 'VIP_AIRCON', 'VIP แอร์ วันธรรมดา Peak Hour', FALSE, ARRAY[1,2,3,4,5]::smallint[], '17:00', '23:00', 32000, 20),
          (v_vid, 'VIP_AIRCON', 'VIP แอร์ เสาร์-อาทิตย์', FALSE, ARRAY[0,6]::smallint[], '08:00', '23:00', 34000, 30),
          (v_vid, 'VIP_AIRCON', 'VIP แอร์ วันหยุดนักขัตฤกษ์', TRUE, ARRAY[0,1,2,3,4,5,6]::smallint[], '08:00', '23:00', 35000, 100);
      END IF;

      -- Venue add-ons (insert once per venue)
      IF NOT EXISTS (SELECT 1 FROM venue_addons WHERE venue_id = v_vid) THEN
        INSERT INTO venue_addons (venue_id, name, unit_label, price_satang)
        VALUES
          (v_vid, 'เช่าไม้แบดมินตัน Yonex', 'ไม้', 6000),
          (v_vid, 'ลูกแบดมินตัน RSL Silver (1 หลอด)', 'หลอด', 75000),
          (v_vid, 'เช่ารองเท้าแบดมินตัน', 'คู่', 5000),
          (v_vid, 'น้ำดื่มเย็น (แพ็ก 6 ขวด)', 'แพ็ก', 6000);
      END IF;
    END LOOP;

    -- 6. Seed Demo Coupons (Platform-funded & Owner-funded)
    INSERT INTO coupons (
      code, issuer_type, venue_id, discount_type, discount_value,
      max_discount_satang, min_spend_satang, total_usage_limit,
      per_user_limit, budget_cap_satang, valid_from, valid_until, created_by
    )
    VALUES
      ('SMASH50', 'PLATFORM', NULL, 'FIXED_AMOUNT', 5000, 5000, 15000, 500, 2, 5000000, NOW() - INTERVAL '1 day', NOW() + INTERVAL '90 days', v_admin_id),
      ('RAMA9OFF15', 'OWNER', v_venue1_id, 'PERCENTAGE', 15, 10000, 20000, 200, 3, NULL, NOW() - INTERVAL '1 day', NOW() + INTERVAL '90 days', v_owner_id)
    ON CONFLICT (code) DO NOTHING;

    -- 7. Seed Public Holidays (Thailand)
    INSERT INTO public_holidays (holiday_date, name_th)
    VALUES
      ('2026-12-10', 'วันรัฐธรรมนูญ'),
      ('2026-12-31', 'วันสิ้นปี'),
      ('2027-01-01', 'วันขึ้นปีใหม่')
    ON CONFLICT (holiday_date) DO NOTHING;

    -- 8. Seed Historical COMPLETED Bookings & Verified Reviews (Idempotent)
    -- Venue 1: Smash Arena พระราม 9
    INSERT INTO bookings (
      booking_code, venue_id, player_id, status,
      court_subtotal_satang, addon_subtotal_satang, discount_satang,
      total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
      cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
      booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
    )
    VALUES (
      'BD-SEED-R9-01', v_venue1_id, v_player_id, 'COMPLETED',
      64000, 0, 0, 64000, 1000, 6400, 57600,
      'STANDARD_24H', 'SEED-QR-R9-01', NOW() - INTERVAL '12 days', v_owner_id,
      NOW() - INTERVAL '12 days', NOW() - INTERVAL '12 days' + INTERVAL '120 minutes',
      'seed-booking-r9-01', NOW() - INTERVAL '14 days', NOW() - INTERVAL '12 days'
    )
    ON CONFLICT (booking_code) DO NOTHING;

    SELECT id INTO v_booking_id FROM bookings WHERE booking_code = 'BD-SEED-R9-01';
    INSERT INTO reviews (
      booking_id, venue_id, player_id,
      overall_rating, court_quality_rating, lighting_rating,
      cleanliness_rating, service_rating, comment,
      owner_reply, owner_replied_at, created_at
    )
    VALUES (
      v_booking_id, v_venue1_id, v_player_id,
      5, 5, 5, 5, 5,
      'พื้นยาง BWF นุ่มไม่ลื่น แอร์เย็นทั่วคอร์ท แสงไฟไม่แยงตาเลยครับ จอดรถสะดวกและพนักงานเช็กอินไวมาก',
      'ขอบคุณคุณนัทมากครับ ยินดีต้อนรับกลับมาตีอีกครั้งทุกเมื่อครับ',
      NOW() - INTERVAL '11 days',
      NOW() - INTERVAL '12 days' + INTERVAL '3 hours'
    )
    ON CONFLICT (booking_id) DO NOTHING;

    INSERT INTO bookings (
      booking_code, venue_id, player_id, status,
      court_subtotal_satang, addon_subtotal_satang, discount_satang,
      total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
      cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
      booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
    )
    VALUES (
      'BD-SEED-R9-02', v_venue1_id, v_joiner_id, 'COMPLETED',
      22000, 0, 0, 22000, 1000, 2200, 19800,
      'STANDARD_24H', 'SEED-QR-R9-02', NOW() - INTERVAL '6 days', v_owner_id,
      NOW() - INTERVAL '6 days', NOW() - INTERVAL '6 days' + INTERVAL '60 minutes',
      'seed-booking-r9-02', NOW() - INTERVAL '8 days', NOW() - INTERVAL '6 days'
    )
    ON CONFLICT (booking_code) DO NOTHING;

    SELECT id INTO v_booking_id FROM bookings WHERE booking_code = 'BD-SEED-R9-02';
    INSERT INTO reviews (
      booking_id, venue_id, player_id,
      overall_rating, court_quality_rating, lighting_rating,
      cleanliness_rating, service_rating, comment,
      owner_reply, owner_replied_at, created_at
    )
    VALUES (
      v_booking_id, v_venue1_id, v_joiner_id,
      5, 5, 4, 5, 5,
      'ห้องอาบน้ำสะอาดมาก มีร้านขึ้นเอ็นและน้ำดื่มพร้อม คุ้มราคามากค่ะ',
      NULL, NULL,
      NOW() - INTERVAL '6 days' + INTERVAL '3 hours'
    )
    ON CONFLICT (booking_id) DO NOTHING;

    -- Venue 2: Shuttle Club บางนา-ตราด
    INSERT INTO bookings (
      booking_code, venue_id, player_id, status,
      court_subtotal_satang, addon_subtotal_satang, discount_satang,
      total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
      cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
      booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
    )
    VALUES (
      'BD-SEED-BN-01', v_venue2_id, v_player_id, 'COMPLETED',
      33000, 0, 0, 33000, 800, 2640, 30360,
      'FLEXIBLE_6H', 'SEED-QR-BN-01', NOW() - INTERVAL '10 days', v_owner_id,
      NOW() - INTERVAL '10 days', NOW() - INTERVAL '10 days' + INTERVAL '90 minutes',
      'seed-booking-bn-01', NOW() - INTERVAL '12 days', NOW() - INTERVAL '10 days'
    )
    ON CONFLICT (booking_code) DO NOTHING;

    SELECT id INTO v_booking_id FROM bookings WHERE booking_code = 'BD-SEED-BN-01';
    INSERT INTO reviews (
      booking_id, venue_id, player_id,
      overall_rating, court_quality_rating, lighting_rating,
      cleanliness_rating, service_rating, comment,
      owner_reply, owner_replied_at, created_at
    )
    VALUES (
      v_booking_id, v_venue2_id, v_player_id,
      5, 4, 5, 5, 5,
      'หลังคาสูงโปร่งมาก ตีลูกโด่งสบายไม่ติดเพดาน จองแบบ 90 นาทีได้ยืดหยุ่นดี มีคาเฟ่นั่งพักด้วยครับ',
      'ขอบคุณสำหรับรีวิวครับ แวะมาจอยก๊วนที่บางนาได้ทุกวันนะครับ',
      NOW() - INTERVAL '9 days',
      NOW() - INTERVAL '10 days' + INTERVAL '3 hours'
    )
    ON CONFLICT (booking_id) DO NOTHING;

    INSERT INTO bookings (
      booking_code, venue_id, player_id, status,
      court_subtotal_satang, addon_subtotal_satang, discount_satang,
      total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
      cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
      booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
    )
    VALUES (
      'BD-SEED-BN-02', v_venue2_id, v_joiner_id, 'COMPLETED',
      22000, 0, 0, 22000, 800, 1760, 20240,
      'FLEXIBLE_6H', 'SEED-QR-BN-02', NOW() - INTERVAL '4 days', v_owner_id,
      NOW() - INTERVAL '4 days', NOW() - INTERVAL '4 days' + INTERVAL '60 minutes',
      'seed-booking-bn-02', NOW() - INTERVAL '6 days', NOW() - INTERVAL '4 days'
    )
    ON CONFLICT (booking_code) DO NOTHING;

    SELECT id INTO v_booking_id FROM bookings WHERE booking_code = 'BD-SEED-BN-02';
    INSERT INTO reviews (
      booking_id, venue_id, player_id,
      overall_rating, court_quality_rating, lighting_rating,
      cleanliness_rating, service_rating, comment,
      owner_reply, owner_replied_at, created_at
    )
    VALUES (
      v_booking_id, v_venue2_id, v_joiner_id,
      4, 4, 4, 4, 5,
      'สนามอากาศถ่ายเทดีแม้ไม่มีแอร์ ราคาเป็นมิตร ช่วงเย็นคนคึกคักแนะนำจองล่วงหน้าค่ะ',
      NULL, NULL,
      NOW() - INTERVAL '4 days' + INTERVAL '3 hours'
    )
    ON CONFLICT (booking_id) DO NOTHING;

    -- Venue 3: BKK Racket Hub ลาดพร้าว 71
    INSERT INTO bookings (
      booking_code, venue_id, player_id, status,
      court_subtotal_satang, addon_subtotal_satang, discount_satang,
      total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
      cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
      booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
    )
    VALUES (
      'BD-SEED-LP-01', v_venue3_id, v_player_id, 'COMPLETED',
      64000, 0, 0, 64000, 1000, 6400, 57600,
      'CREDIT_ONLY_12H', 'SEED-QR-LP-01', NOW() - INTERVAL '8 days', v_owner_id,
      NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days' + INTERVAL '120 minutes',
      'seed-booking-lp-01', NOW() - INTERVAL '10 days', NOW() - INTERVAL '8 days'
    )
    ON CONFLICT (booking_code) DO NOTHING;

    SELECT id INTO v_booking_id FROM bookings WHERE booking_code = 'BD-SEED-LP-01';
    INSERT INTO reviews (
      booking_id, venue_id, player_id,
      overall_rating, court_quality_rating, lighting_rating,
      cleanliness_rating, service_rating, comment,
      owner_reply, owner_replied_at, created_at
    )
    VALUES (
      v_booking_id, v_venue3_id, v_player_id,
      5, 5, 5, 5, 5,
      'แอร์เย็นทุกคอร์ท ไฟ LED สว่างชัดไม่แสบตา พื้นคอร์ทใหม่มาก เหมาะกับตีจริงจังและจัดก๊วนครับ',
      'ขอบคุณมากครับ ยินดีที่ได้ดูแลทั้งคอร์ทและอุปกรณ์ให้พร้อมใช้งานเสมอครับ',
      NOW() - INTERVAL '7 days',
      NOW() - INTERVAL '8 days' + INTERVAL '3 hours'
    )
    ON CONFLICT (booking_id) DO NOTHING;

    INSERT INTO bookings (
      booking_code, venue_id, player_id, status,
      court_subtotal_satang, addon_subtotal_satang, discount_satang,
      total_paid_satang, gp_rate_bps_snapshot, gp_fee_satang, owner_net_satang,
      cancellation_policy_snapshot, checkin_qr_token, checked_in_at, checked_in_by,
      booking_start_at, booking_end_at, idempotency_key, created_at, updated_at
    )
    VALUES (
      'BD-SEED-LP-02', v_venue3_id, v_joiner_id, 'COMPLETED',
      32000, 0, 0, 32000, 1000, 3200, 28800,
      'CREDIT_ONLY_12H', 'SEED-QR-LP-02', NOW() - INTERVAL '3 days', v_owner_id,
      NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days' + INTERVAL '60 minutes',
      'seed-booking-lp-02', NOW() - INTERVAL '5 days', NOW() - INTERVAL '3 days'
    )
    ON CONFLICT (booking_code) DO NOTHING;

    SELECT id INTO v_booking_id FROM bookings WHERE booking_code = 'BD-SEED-LP-02';
    INSERT INTO reviews (
      booking_id, venue_id, player_id,
      overall_rating, court_quality_rating, lighting_rating,
      cleanliness_rating, service_rating, comment,
      owner_reply, owner_replied_at, created_at
    )
    VALUES (
      v_booking_id, v_venue3_id, v_joiner_id,
      5, 5, 5, 5, 4,
      'มีล็อกเกอร์และห้องอาบน้ำสะอาดมาก ใกล้ทางด่วนเดินทางสะดวกสุดๆ ค่ะ',
      NULL, NULL,
      NOW() - INTERVAL '3 days' + INTERVAL '3 hours'
    )
    ON CONFLICT (booking_id) DO NOTHING;

    -- Recompute avg_rating & review_count from actual reviews rows
    FOREACH v_vid IN ARRAY ARRAY[v_venue1_id, v_venue2_id, v_venue3_id]
    LOOP
      UPDATE venues v
      SET
        avg_rating = COALESCE(
          (SELECT ROUND(AVG(r.overall_rating)::numeric, 2) FROM reviews r WHERE r.venue_id = v.id),
          0.00
        ),
        review_count = (SELECT COUNT(*)::int FROM reviews r WHERE r.venue_id = v.id),
        updated_at = NOW()
      WHERE v.id = v_vid;
    END LOOP;
END $$;
