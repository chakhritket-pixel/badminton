# System Architecture Document
## แพลตฟอร์มจองสนามแบดมินตันออนไลน์ (Modular Monolith Architecture)

**รูปแบบสถาปัตยกรรม:** Modular Monolith Full-Stack  
**Core Stack:** Next.js (App Router + TypeScript) + PostgreSQL + Redis + Background Workers + LINE LIFF / LINE OA

---

## 1. ภาพรวมสถาปัตยกรรมระบบ (High-Level System Context)

ระบบออกแบบเป็น **Modular Monolith** ที่แยกโดเมนทางธุรกิจ (Bounded Contexts) ออกจากกันชัดเจนภายใน Codebase เดียว เพื่อความเร็วในการพัฒนาช่วง MVP ลดความซับซ้อนของ Distributed Transaction และสามารถแยกโมดูลที่มีโหลดสูง (เช่น Booking Engine หรือ Notification Worker) ออกเป็น Service แยกในอนาคตได้ทันที

```mermaid
flowchart TB
    subgraph Clients["ช่องทางผู้ใช้งาน (Clients)"]
        P_LIFF["Player: LINE LIFF App"]
        P_WEB["Player: Responsive Web"]
        O_WEB["Owner & Staff: Venue Dashboard"]
        A_WEB["Admin: Backoffice Portal"]
    end

    subgraph App["Next.js Modular Monolith (App Router + API/Server Actions)"]
        AUTH["Auth & RBAC Module"]
        CATALOG["Venue & Search Module"]
        BOOKING["Booking & Pricing Engine"]
        MATCH["Open Match & Split Module"]
        FINANCE["Payment, Ledger & Payout Module"]
        COUPON["Coupon & Review Module"]
        OPS["Venue Ops & Recurring Block"]
    end

    subgraph Async["Background Workers (BullMQ / Cron)"]
        W_HOLD["Slot Hold Expiry Worker"]
        W_PAYOUT["T+1/T+2 Settlement Worker"]
        W_NOTI["LINE OA / Email Notification Worker"]
        W_RECUR["Recurring Block Generator"]
    end

    subgraph Data["Data & Storage Layer"]
        PG[("PostgreSQL 16 + PostGIS")]
        REDIS[("Redis (Locks, Cache, Queue)")]
        OBJ[("Object Storage (Cloudflare R2 / S3)")]
    end

    subgraph External["External Services"]
        PGW["Payment Gateway (Opn / Stripe TH)"]
        LINE["LINE Platform (LIFF / Login / Messaging API)"]
        MAPS["Google Maps / Mapbox API"]
        MAIL["Transactional Email (Resend / SES)"]
    end

    Clients --> App
    App --> PG
    App --> REDIS
    App --> OBJ
    REDIS --> Async
    Async --> PG
    FINANCE <--> PGW
    W_PAYOUT <--> PGW
    AUTH <--> LINE
    W_NOTI --> LINE
    W_NOTI --> MAIL
    CATALOG --> MAPS
```

---

## 2. รายละเอียด Technology Stack ที่แนะนำ

| ชั้นระบบ (Layer) | เทคโนโลยีที่แนะนำ | เหตุผลเชิงสถาปัตยกรรม |
| :--- | :--- | :--- |
| **Frontend & API Framework** | **Next.js (App Router) + TypeScript + Tailwind CSS** | ทำได้ทั้ง SEO สำหรับหน้าค้นหาสนาม (SSR/ISR), หน้า Dashboard แบบ Interactive และรองรับ LINE LIFF SDK ในโปรเจกต์เดียว |
| **Database** | **PostgreSQL 16 + PostGIS** | รองรับ `EXCLUDE USING gist` เพื่อการันตี **Zero Double Booking** ระดับฐานข้อมูล, รองรับ ACID Transaction สำหรับ Ledger และ PostGIS สำหรับค้นหาสนามใกล้ฉัน (Geo-radius) |
| **ORM / Query Layer** | **Prisma หรือ Drizzle ORM** | Type-safe ตลอดทั้ง Stack; แนะนำใช้ Raw SQL / Migration เสริมสำหรับ Constraint เฉพาะของ PostgreSQL (เช่น `btree_gist`) |
| **Cache, Lock & Queue** | **Redis + BullMQ** | ใช้ทำ Distributed Lock ชั่วคราวตอนกดจอง, Cache ตารางเวลาว่างที่อ่านบ่อย และคิวงาน Background (ส่ง LINE, ปลดล็อกสล็อตหมดอายุ, รันรอบโอนเงิน) |
| **Authentication** | **Auth.js / Better Auth + TOTP 2FA** | รองรับ LINE Login + Google + Phone OTP ฝั่งผู้เล่น และ Email/Password + TOTP 2FA สำหรับ Owner/Admin |
| **Payment Gateway** | **Opn Payments (Omise) หรือ Stripe Thailand** | รองรับ PromptPay QR + บัตรเครดิต พร้อม Webhook ยืนยันจ่ายเงินอัตโนมัติ และมี API โอนเงินออก (Recipient / Transfer / Payout) |
| **File Storage & CDN** | **Cloudflare R2 + Image Transformations** | เก็บรูปสนาม รูปโปรไฟล์ รูปเอกสาร KYC (แยก Private Bucket พร้อม Signed URL) ไม่มีค่า Egress Fee |
| **Maps & Geocoding** | **Google Maps Platform** (หรือ Mapbox) | ปักหมุดตำแหน่งสนาม คำนวณระยะทาง และเปิดนำทางในมือถือได้แม่นยำในประเทศไทย |

---

## 3. โครงสร้างโมดูลภายใน (Modular Monolith Structure)

แยกโค้ดตามโดเมนเพื่อให้แต่ละทีม/นักพัฒนาดูแลได้โดยไม่พันกัน:

```text
src/
├── app/                      # Next.js App Router (Routes)
│   ├── (player)/             # หน้าค้นหา, รายละเอียดสนาม, จอง, ก๊วน, โปรไฟล์
│   ├── liff/                 # Entry points สำหรับ LINE LIFF
│   ├── (owner)/              # Venue Portal (Owner & Staff)
│   ├── (admin)/              # Platform Admin Portal
│   └── api/
│       ├── webhooks/         # Payment Gateway & LINE OA Webhooks (Idempotent)
│       └── v1/               # REST APIs สำหรับ Client / LIFF
├── modules/                  # Domain Business Logic (ห้ามข้ามไป Query ตารางโดเมนอื่นตรงๆ)
│   ├── auth/                 # Login, Session, RBAC, 2FA, KYC
│   ├── venue/                # สนาม, คอร์ท, สิ่งอำนวยความสะดวก, Search/Geo
│   ├── pricing/              # Rule-based Pricing Engine, Add-ons
│   ├── booking/              # Availability Matrix, Slot Hold, Reservation, Cancellation
│   ├── operations/           # Walk-in, Recurring Blocks, QR Check-in
│   ├── open-match/           # สร้างก๊วน, Joiner, Split Settlement
│   ├── coupon/               # Validation, Redemption, Budget Cap
│   ├── finance/              # Payment Gateway Adapter, Double-entry Ledger, T+1/T+2 Payout
│   ├── review/               # Verified Reviews & Rating Aggregation
│   └── notification/         # LINE Flex Message Templates, Email Templates
├── workers/                  # Background Job Consumers (BullMQ)
└── shared/                   # DB Client, Redis Client, Logger, Crypto, Error Handling
```

---

## 4. สถาปัตยกรรมจุดวิกฤต (Critical Technical Designs)

### 4.1 กลไกป้องกันการจองซ้อน (Zero Double-Booking Architecture)

การป้องกันจองซ้อนใช้หลัก **Defense-in-Depth 2 ชั้น** เพื่อให้เร็วทั้งตอนคนแย่งกด และปลอดภัย 100% ในระดับข้อมูล:

1. **ชั้นที่ 1 — Redis Short Lock (Fast Fail):** ตอนกดล็อกสล็อต ระบบขอ Mutex Lock ใน Redis บนคีย์ `lock:court:{courtId}:{date}` เพื่อลด Contention บน Database
2. **ชั้นที่ 2 — PostgreSQL `EXCLUDE USING gist` Constraint (Source of Truth):**
   - ตาราง `court_reservations` (รวมทั้งการจองออนไลน์, Slot Hold ที่ยังไม่หมดอายุ, Walk-in และ Recurring Block ที่ถูกขยายเป็นรายการแล้ว) ใช้คอลัมน์ `time_range tstzrange` พร้อม Constraint:
     ```sql
     EXCLUDE USING gist (
       court_id WITH =,
       time_range WITH &&
     ) WHERE (status IN ('HOLD', 'CONFIRMED', 'BLOCKED'))
     ```
   - แม้จะมี Request ชนกันพร้อมกันระดับมิลลิวินาที PostgreSQL จะปฏิเสธ Request ที่มาทีหลังด้วย Error `23P01 (exclusion_violation)` ทันที รับประกัน **Double Booking = 0%**

```mermaid
sequenceDiagram
    participant U as Player (LIFF/Web)
    participant API as Booking Engine
    participant R as Redis (Lock/Queue)
    participant DB as PostgreSQL (GiST Constraint)
    participant PGW as Payment Gateway

    U->>API: เลือกคอร์ท + ช่วงเวลา + Add-ons + คูปอง
    API->>R: Acquire Short Lock (TTL 5s)
    API->>DB: BEGIN TX -> คำนวณราคา -> INSERT booking (HOLD, expires_at = +10m)
    alt สล็อตซ้อนทับ (Exclusion Violation)
        DB-->>API: Error 23P01
        API-->>U: 409 Conflict (มีผู้กำลังทำรายการคอร์ทนี้แล้ว)
    else ล็อกสล็อตสำเร็จ
        DB-->>API: COMMIT OK
        API->>R: Release Short Lock + Enqueue Expiry Job (Delay 10m)
        API->>PGW: สร้าง PromptPay QR / Payment Intent
        PGW-->>API: QR Payload / Checkout URL
        API-->>U: แสดงหน้าชำระเงินพร้อมเวลานับถอยหลัง 10 นาที
    end

    alt ผู้เล่นชำระเงินทันเวลา
        PGW->>API: Webhook payment.succeeded (Idempotent Key)
        API->>DB: TX -> อัปเดต booking = CONFIRMED + บันทึก Ledger + ออก QR Check-in
        API->>R: Enqueue LINE OA Confirmation Notification
    else หมดเวลา 10 นาทีแล้วยังไม่จ่าย
        R->>API: Expiry Worker Trigger
        API->>DB: อัปเดต booking (HOLD -> EXPIRED) และปล่อยสล็อตว่าง + คืนสิทธิ์คูปอง
    end
```

> **ข้อควรระวัง (Edge Case):** กรณี Webhook จ่ายเงินเข้าช้ากว่านาทีที่ 10 เพียงไม่กี่วินาทีและสถานะถูกเปลี่ยนเป็น `EXPIRED` ไปแล้ว ระบบ Webhook Handler ต้องตรวจสอบก่อนว่าสล็อตยังว่างอยู่หรือไม่ หากว่างให้ลอง Re-confirm กลับเป็น `CONFIRMED` แต่หากมีคนอื่นจองตัดหน้าไปแล้ว ให้สร้างเคส **Auto-Refund 100%** ทันทีและแจ้งผู้เล่นผ่าน LINE OA

---

### 4.2 กลไกการคำนวณราคาและการเลือกเวลา (Pricing & Slot Matrix)

- **Time Slot Granularity:** ใช้หน่วยพื้นฐานในระบบเป็น **30 นาที (30-min ticks)** เสมอ แต่ละสนามมีค่าตั้งต้น `slot_step_minutes` เป็น `60` (ค่าเริ่มต้น) หรือ `30` (ตัวเลือกเสริม)
- **Pricing Rule Resolution:** เมื่อคำนวณราคาช่วงเวลาที่เลือก (เช่น 16:00–18:00 ที่คาบเกี่ยว Off-peak กับ Peak):
  1. แตกช่วงเวลาที่เลือกออกเป็นหน่วยย่อยตาม `slot_step_minutes` (เช่น 16:00–17:00 และ 17:00–18:00)
  2. ตรวจเช็กปฏิทินวันหยุดนักขัตฤกษ์ (`public_holidays`) ก่อน ถ้าไม่ใช่วันหยุดให้ดูวันในสัปดาห์ (`day_of_week`)
  3. Match กฎราคาที่มี Priority สูงสุดตาม `court_type` และช่วงเวลา
  4. เก็บ **Price Snapshot** (`booking_items`) ณ เวลาที่จองเสมอ เพื่อไม่ให้การเปลี่ยนราคาของเจ้าของสนามในอนาคตกระทบยอดใบจองเดิม

---

### 4.3 สถาปัตยกรรมทางการเงิน, Ledger และรอบโอน T+1/T+2

เนื่องจากระบบรับเงินเต็มจำนวน, หัก GP %, รองรับคูปอง (2 ผู้รับผิดชอบ), รองรับเงินก๊วน (Open Match) และต้องโอนเร็วแบบ **T+1/T+2** จึงต้องออกแบบระบบบัญชีแบบ **Double-Entry Ledger**

#### A. สถานะของเงิน (Booking Settlement Lifecycle)
```mermaid
stateDiagram-v2
    [*] --> PAID: ผู้เล่นจ่ายเงินสำเร็จ
    PAID --> CHECKED_IN: สแกน QR หน้าสนาม
    PAID --> COMPLETED: เลยเวลาจบคอร์ท (Auto-complete)
    CHECKED_IN --> COMPLETED: เลยเวลาจบคอร์ท
    COMPLETED --> ELIGIBLE_FOR_PAYOUT: ผ่านช่วง Dispute Window (เช่น +12 ชม.)
    ELIGIBLE_FOR_PAYOUT --> PAYOUT_PROCESSING: Settlement Worker รวบยอดประจำวัน
    PAYOUT_PROCESSING --> SETTLED: โอนเงินเข้าบัญชีเจ้าของสนามสำเร็จ (T+1/T+2)
    PAID --> CANCELLED_REFUNDED: ยกเลิกตามนโยบาย / สนามยกเลิก
    COMPLETED --> DISPUTED: ผู้เล่นร้องเรียนภายใน Dispute Window
    DISPUTED --> ELIGIBLE_FOR_PAYOUT: แอดมินตัดสินยกประโยชน์ให้สนาม
    DISPUTED --> CANCELLED_REFUNDED: แอดมินอนุมัติคืนเงินผู้เล่น
```

#### B. ข้อควรคำนึงเชิงปฏิบัติของ Payout T+1/T+2 กับ Payment Gateway ในไทย
- **PromptPay QR** จาก Payment Gateway (เช่น Opn / Stripe) มักโอนเข้าบัญชีแพลตฟอร์มภายใน **T+1 วันทำการ** — จึงสามารถโอนให้เจ้าของสนามในรอบ T+1/T+2 ได้พอดี
- **บัตรเครดิต/เดบิต** มักมีรอบ Settlement จากธนาคาร **T+3 ถึง T+7 วันทำการ**
- **แนวทางออกแบบ:**
  1. แพลตฟอร์มต้องมี **Working Capital Float (เงินสำรองหมุนเวียน)** ในบัญชีสำหรับจ่ายออก (Payout Account) เพื่อให้โอน T+1/T+2 ได้สม่ำเสมอไม่ว่าผู้เล่นจะจ่ายด้วย PromptPay หรือบัตรเครดิต
  2. ระบบ Ledger จะติดตามแยกชัดเจนระหว่าง `gateway_clearing_account` (เงินรอเข้าจาก Gateway) กับ `owner_payable_account` (ยอดค้างจ่ายให้สนาม) เพื่อตรวจกระทบยอด (Reconciliation) รายวันอัตโนมัติ
  3. หากเจ้าของสนามยังไม่ได้รับอนุมัติ KYC บัญชีธนาคาร หรือสนามถูกตั้งค่า `payout_hold = true` ระบบจะพักยอดไว้ไม่โอนออกจนกว่าแอดมินจะปลดล็อก

#### C. การคำนวณส่วนลดคูปองและค่า GP
- **Platform-funded Coupon (แพลตฟอร์มออกส่วนลด):**
  - เจ้าของสนามได้ยอดเต็มหัก GP จากราคาเต็ม (ตัวอย่าง: ค่าคอร์ท 200, GP 10% = 20, คูปองแพลตฟอร์มลด 30 -> ผู้เล่นจ่าย 170, สนามได้ 180, แพลตฟอร์มรับภาระการตลาด 30)
- **Owner-funded Coupon (เจ้าของสนามออกส่วนลดเอง):**
  - ส่วนลดหักออกจากยอดขายของสนามก่อนคิด GP (ตัวอย่าง: ค่าคอร์ท 200, คูปองสนามลด 30 -> ยอดสุทธิ 170, GP 10% = 17, สนามได้ 153)

---

### 4.4 กลไกการเงินของระบบตั้งก๊วน (Open Match — Host-backed)

1. **Booking หลัก:** Host จ่ายค่าคอร์ท 400 บาท -> เข้า Ledger ของ `booking` -> โอนให้เจ้าของสนามตามรอบปกติ (T+1/T+2 หลังตีเสร็จ) โดย **ไม่ผูกติดว่าก๊วนจะมีคนเข้าครบหรือไม่**
2. **Open Match Pool:** แยกตารางและบัญชี Escrow ชัดเจน (`match_pool_account`)
   - Joiner 3 คนจ่ายคนละ 100 บาท (รวม 300 บาท) -> บันทึกเข้า `match_pool_account`
   - หาก Joiner กดออกก่อน Deadline -> คืนเงินจาก `match_pool_account` กลับ Joiner
   - หาก Host ยกเลิก Booking -> Trigger ยกเลิก Open Match และคืนเงิน Joiner ทุกคน 100% จาก `match_pool_account`
   - เมื่อเวลาจองเสร็จสิ้น + ผ่าน Dispute Window (12 ชม.) -> Settlement Worker สร้างรายการโอนคืน (Host Payout) ยอด 300 บาท (หัก Gateway Processing Fee ตามเงื่อนไข) เข้าบัญชี PromptPay/ธนาคารที่ Host ผูกไว้ (หรือเก็บเป็น Wallet Credit หาก Host เลือกใช้จองต่อ)

---

### 4.5 สถาปัตยกรรม LINE LIFF และ LINE OA Notifications

- **LINE LIFF Flow:**
  1. ผู้เล่นกดเมนู Rich Menu ใน LINE OA -> เปิดหน้า Web App ภายใน LINE Browser พร้อม LIFF SDK
  2. ระบบแลก `liff.getIDToken()` กับ Backend -> ตรวจสอบความถูกต้องกับ LINE API -> ออก Session Cookie (HttpOnly) และผูก `line_user_id` อัตโนมัติ
  3. ผู้เล่นสามารถแชร์การ์ดชวนเข้าก๊วน (Open Match) เข้าแชทกลุ่มเพื่อนใน LINE ได้ทันทีผ่าน `liff.shareTargetPicker()` (Flex Message พร้อมปุ่มกดจ่ายเงินเข้าก๊วน)
- **Notification Queue (Asynchronous):**
  - ทุกเหตุการณ์ (จองสำเร็จ, แจ้งเตือนก่อนตี 1 ชม., มีคนเข้าก๊วน, ขอลิงก์รีวิว, เจ้าของสนามได้รับจองใหม่/ยกเลิก) จะถูกส่งเข้า BullMQ Queue `notifications` พร้อม Retry Policy (Exponential Backoff) เพื่อไม่ให้ LINE API ช้ามาหน่วง Response การจอง

---

## 5. ความปลอดภัยและการปฏิบัติตามกฎหมาย (Security, RBAC & PDPA)

1. **Authentication & 2FA:**
   - **Player:** LINE Login (OAuth2/OIDC), Google OAuth, Phone OTP (จำกัด Rate Limit ป้องกัน SMS Flooding)
   - **Owner / Staff / Admin:** Email + Password (Argon2id hashing), บังคับเปิด **TOTP 2FA** สำหรับ Owner และ Admin โดยเฉพาะก่อนแก้ไขเลขบัญชีรับเงินหรืออนุมัติ Payout
2. **Authorization (Tenant Isolation):**
   - ทุก API ฝั่ง Venue Portal ต้องผ่าน Middleware ตรวจสอบ `venue_memberships` (`OWNER` vs `STAFF`) เพื่อป้องกัน Staff ยิง API ตรงเพื่อดึงข้อมูลรายได้ หรือ Owner สนาม A แอบแก้ข้อมูลสนาม B (IDOR Prevention)
3. **Webhook & Idempotency Security:**
   - ตรวจสอบ Cryptographic Signature ของ Payment Gateway Webhook และ LINE Webhook ทุกครั้ง
   - บังคับใช้ `idempotency_key` บน Endpoint สร้างการจอง, การจ่ายเงิน และการสั่งโอน Payout เพื่อป้องกันการตัดเงินหรือโอนเงินซ้ำเมื่อเน็ตกระตุก
4. **Data Protection & PDPA:**
   - เอกสาร KYC (รูปบัตรประชาชน, หน้าสมุดบัญชี) เก็บใน Private Bucket ที่เข้ารหัส Server-Side Encryption และเข้าดูได้เฉพาะ Admin ผ่าน Short-lived Signed URL (อายุ 60 วินาที) พร้อมบันทึก Audit Log ทุกครั้งที่เปิดดู
   - เลขบัญชีธนาคารและเลขบัตรประชาชนใน DB เข้ารหัสแบบ Application-level Encryption (AES-256-GCM)

---

## 6. การติดตั้งและแนวทางการขยายระบบ (Deployment & Scaling)

### Phase 1 (เปิดตัว MVP — รองรับ 50–300 สนาม, ~5,000 การจอง/วัน)
- **Web App + API:** Deploy บน Vercel หรือ Cloud Container (AWS ECS / Railway / Fly.io Region **Singapore `ap-southeast-1`** เพื่อ Latency ต่ำสุดในไทย)
- **Database:** Managed PostgreSQL (Supabase / AWS RDS / Neon — Region Singapore) พร้อม Daily Backup + PITR
- **Redis & Workers:** Managed Redis (Upstash / AWS ElastiCache) + Dedicated Worker Container 1–2 Instances สำหรับรัน BullMQ และ Cron Jobs
- **Observability:** Sentry (Error Tracking), Structured JSON Logging, Alerting เข้า Slack/LINE เมื่อ Webhook ล้มเหลว หรือ Settlement Reconciliation ไม่ลงตัว

### Phase 2+ (เมื่อทราฟฟิกโตระดับ 1,000+ สนาม)
- เปิดใช้ **PostgreSQL Read Replica** สำหรับหน้าค้นหาสนามและรายงานสถิติเจ้าของสนาม
- ทำ **Availability Read Cache** ใน Redis (Invalidate ทันทีที่มี Event จอง/บล็อก/ยกเลิก) เพื่อรองรับคนเปิดดูตารางพร้อมกันช่วงเย็นวันศุกร์
- แยกโมดูล `finance` (Ledger & Payout) และ `workers` ออกเป็น Service อิสระโดยใช้ Event Bus เดิมที่มีอยู่แล้ว
