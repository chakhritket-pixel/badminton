# CourtBook — Badminton Court Booking Marketplace

แพลตฟอร์มจองสนามแบดมินตันออนไลน์แบบ Multi-vendor Marketplace (Next.js App Router + TypeScript + PostgreSQL/Supabase + LINE LIFF)

## เอกสารออกแบบระบบ
- [docs/PRD.md](./docs/PRD.md) — Product Requirements Document
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — สถาปัตยกรรมระบบ Modular Monolith
- [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) — โครงสร้างฐานข้อมูล PostgreSQL พร้อม `EXCLUDE USING gist` กันจองซ้อน

## เริ่มต้นใช้งาน (เชื่อมต่อ Supabase / PostgreSQL)

1. คัดลอกไฟล์ `.env.example` เป็น `.env.local` และใส่ `DATABASE_URL` (เช่น PostgreSQL Connection String จาก Supabase):
   ```bash
   cp .env.example .env.local
   ```
2. ติดตั้งแพ็กเกจ:
   ```bash
   npm install
   ```
3. รัน Migration เพื่อสร้างตารางและ `EXCLUDE USING gist` Constraint กันจองซ้อน:
   ```bash
   npm run db:migrate
   ```
4. เติมข้อมูลสนามแบดตัวอย่างและบัญชีทดสอบ 4 บทบาท:
   ```bash
   npm run db:seed
   ```
5. รันเซิร์ฟเวอร์พัฒนา:
   ```bash
   npm run dev
   ```

## บัญชีทดสอบ (รหัสผ่านทั้งหมด: `Demo1234!`)
- **Player:** `player@badminton.th`
- **Owner:** `owner@smasharena.th`
- **Staff (หน้าเคาน์เตอร์):** `staff@smasharena.th` (ไม่สามารถเข้าดูรายงานการเงินได้)
- **Admin:** `admin@courtbook.th`

## คูปองทดสอบ
- `SMASH50` — คูปองแพลตฟอร์ม ลด 50 บาท (Platform-funded)
- `RAMA9OFF15` — คูปองสนาม Smash Arena พระราม 9 ลด 15% สูงสุด 100 บาท (Owner-funded)

## คำสั่งตรวจสอบและทดสอบ
```bash
npm run typecheck
npm run test
npm run build
```
