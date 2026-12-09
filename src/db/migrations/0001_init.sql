-- 0001_init.sql
-- Badminton Court Booking Marketplace - Full PostgreSQL Schema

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
