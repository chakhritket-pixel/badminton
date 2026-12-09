# คู่มือการ Deploy ระบบจองสนามแบดมินตัน (Supabase + Vercel)

คู่มือนี้สรุปขั้นตอนนำโปรเจกต์ขึ้นระบบจริงแบบทีละขั้น สามารถทำตามและทดสอบได้ภายใน ~10 นาที โดยใช้ **GitHub + Supabase (PostgreSQL) + Vercel**

---

## ขั้นตอนที่ 1: นำโปรเจกต์ขึ้น GitHub

> **สำคัญ:** ไฟล์ `.env` และ `.env.local` ถูกตั้งค่าไว้ใน `.gitignore` แล้ว ห้ามอัปโหลดรหัสผ่านหรือ API Key ขึ้น GitHub

### วิธี A: ใช้ GitHub Desktop (แนะนำสำหรับมือใหม่)
1. เปิด **GitHub Desktop** แล้วเลือก **File → Add Local Repository...**
2. เลือกโฟลเดอร์โปรเจกต์นี้ (หากยังไม่มี Git repo ให้กด **Create a repository** ในโฟลเดอร์เดิม)
3. ตรวจสอบรายการไฟล์ที่จะ commit (ต้องไม่มี `.env.local` หรือ `node_modules`)
4. พิมพ์ Commit message เช่น `Initial CourtBook deployment` แล้วกด **Commit to main**
5. กด **Publish repository** ตั้งชื่อ Repo (แนะนำตั้งเป็น Private) แล้วกด **Publish**

### วิธี B: ใช้คำสั่ง Git (Terminal / PowerShell)
```powershell
git init
git add .
git commit -m "Initial CourtBook deployment"
git branch -M main
git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
git push -u origin main
```

---

## ขั้นตอนที่ 2: ตั้งค่าฐานข้อมูลบน Supabase

1. สร้างโปรเจกต์ใหม่ที่ [supabase.com](https://supabase.com) (เลือก Region เป็น **Southeast Asia (Singapore)** เพื่อความเร็วสูงสุดในไทย) และจดรหัสผ่าน Database ไว้
2. เข้าเมนู **SQL Editor** → กด **+ New query**
3. เปิดไฟล์ [`supabase/setup_all.sql`](../supabase/setup_all.sql) คัดลอกเนื้อหาทั้งหมดมาวางใน SQL Editor แล้วกด **Run**
   - สคริปต์นี้เป็นแบบ **Idempotent** (รันซ้ำได้ไม่พัง)
   - สร้างตารางทั้งหมด + Extension `pgcrypto` และ `btree_gist` (ตัวล็อกกันจองคอร์ทซ้อน) + บันทึก `_schema_migrations`
   - ใส่ข้อมูลตัวอย่างพร้อมใช้งานทันที: สนามแบด 3 แห่ง (10 คอร์ท), ราคา Peak/Off-Peak, อุปกรณ์เสริม, คูปอง `SMASH50` / `RAMA9OFF15`, และบัญชีเดโม
4. คัดลอก **DATABASE_URL** จากปุ่ม **Connect** ด้านบนของหน้า Supabase:
   - เลือกแท็บ **Transaction pooler** (พอร์ต `6543`, host ลงท้ายด้วย `.pooler.supabase.com`) — **แนะนำสำหรับ Vercel Serverless**
   - รูปแบบตัวอย่าง:
     ```text
     postgresql://postgres.<project-ref>:<YOUR_DB_PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
     ```
   - แทนที่ `[YOUR-PASSWORD]` ด้วยรหัสผ่าน Database จริง (หากรหัสผ่านมีอักขระพิเศษ เช่น `@`, `#`, `?`, `%` ให้ทำ URL-encode ก่อน เช่น `@` → `%40`)
   - *(หมายเหตุ: โค้ด `src/db/index.ts` รองรับทั้ง Transaction Pooler พอร์ต `6543` และ Direct พอร์ต `5432` พร้อมตั้งค่า SSL อัตโนมัติ)*

---

## ขั้นตอนที่ 3: Deploy บน Vercel และตั้งค่า Environment Variables

1. เข้า [vercel.com](https://vercel.com) → กด **Add New... → Project**
2. เลือก Import Repository จาก GitHub ที่เพิ่งอัปโหลดในขั้นตอนที่ 1 (Framework Preset จะตรวจพบเป็น **Next.js** อัตโนมัติ)
3. เปิดส่วน **Environment Variables** แล้วเพิ่มค่าต่อไปนี้:

| ตัวแปร | จำเป็น? | ตัวอย่างค่า / วิธีสร้าง |
| --- | :---: | --- |
| `DATABASE_URL` | **จำเป็น** | Connection String (Transaction Pooler พอร์ต `6543`) จาก Supabase |
| `AUTH_SECRET` | **จำเป็น** | สตริงสุ่มอย่างน้อย 32 ตัวอักษร (สำหรับเซ็น JWT Session) |
| `DATA_ENCRYPTION_KEY` | **จำเป็น** | เลขฐาน 16 (Hex) ความยาว **64 ตัวอักษร** (สำหรับเข้ารหัสเลขบัญชีธนาคาร/KYC) |
| `CRON_SECRET` | แนะนำ | สตริงสุ่มสำหรับป้องกัน endpoint `/api/cron/settlement` |
| `NEXT_PUBLIC_APP_URL` | แนะนำ | URL จริงของเว็บ เช่น `https://your-app.vercel.app` (อัปเดตหลัง Deploy เสร็จได้) |
| `PAYMENT_GATEWAY_MODE` | ไม่บังคับ | ค่าเริ่มต้น `MOCK` (เปลี่ยนเป็น `OPN` หรือ `STRIPE` เมื่อเชื่อมต่อจริง) |
| `LINE_MODE` | ไม่บังคับ | ค่าเริ่มต้น `MOCK` (เปลี่ยนเป็น `LIVE` เมื่อใส่ LINE Channel / LIFF จริง) |
| `EMAIL_MODE` | ไม่บังคับ | ค่าเริ่มต้น `MOCK` (เปลี่ยนเป็น `RESEND` เมื่อใส่ `RESEND_API_KEY`) |

> **วิธีสุ่มคีย์อย่างเร็วด้วย PowerShell / Node.js:**
> ```powershell
> node -e "console.log('AUTH_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
> node -e "console.log('DATA_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
> node -e "console.log('CRON_SECRET=' + require('crypto').randomBytes(24).toString('hex'))"
> ```

4. กด **Deploy** แล้วรอจน Build สำเร็จ

---

## ขั้นตอนที่ 4: ตรวจสอบหลัง Deploy (Verification Checklist)

### 1. เช็คสถานะระบบใน 1 คลิกผ่าน `/api/health`
เปิดเบราว์เซอร์ไปที่ `https://<your-domain>.vercel.app/api/health` ควรเห็นผลลัพธ์ JSON ดังนี้:
```json
{
  "status": "ok",
  "databaseConfigured": true,
  "dbConnected": true,
  "migrationsApplied": ["0001_init.sql"],
  "migrationsCount": 1,
  "activeVenueCount": 3,
  "gatewayMode": "MOCK",
  "lineMode": "MOCK"
}
```
- หาก `databaseConfigured: false` → ยังไม่ได้ตั้งค่า `DATABASE_URL` ใน Vercel (ตั้งค่าแล้วกด Redeploy)
- หาก `dbConnected: false` → ตรวจสอบรหัสผ่านใน `DATABASE_URL` หรือเปลี่ยนมาใช้ Supabase Transaction Pooler พอร์ต `6543`
- หาก `activeVenueCount: 0` → กลับไปรัน `supabase/setup_all.sql` ใน Supabase SQL Editor

### 2. ทดสอบเข้าสู่ระบบด้วยบัญชีเดโม
รหัสผ่านสำหรับทุกบัญชีเดโมคือ **`Demo1234!`**

| บทบาท | อีเมล | หน้าที่ทดสอบ |
| --- | --- | --- |
| **ผู้เล่น (Player)** | `player@badminton.th` | จองคอร์ท, ใช้คูปอง `SMASH50` / `RAMA9OFF15`, เขียนรีวิว, ร่วมก๊วน |
| **เจ้าของสนาม (Owner)** | `owner@smasharena.th` | จัดการสนาม `/owner`, ลงทะเบียนสนามใหม่ `/owner/register`, ดูยอดเงิน |
| **พนักงาน (Staff)** | `staff@smasharena.th` | เช็กอินหน้าเคาน์เตอร์และลงจอง Walk-in ที่ Smash Arena พระราม 9 |
| **ผู้ดูแลระบบ (Admin)** | `admin@courtbook.th` | อนุมัติ/ปฏิเสธ KYC สนามใหม่ที่ `/admin` และกำหนด % GP |

### 3. หมายเหตุเรื่อง Cron Job (`vercel.json`)
- ไฟล์ `vercel.json` ตั้งเวลารัน `/api/cron/settlement` วันละ 1 ครั้ง (`0 2 * * *` = 09:00 น. เวลาไทย) ซึ่งรองรับทั้งแพ็กเกจ **Vercel Hobby** และ **Pro**
- หากต้องการทดสอบยิง Cron ด้วยตนเอง สามารถส่งคำสั่ง `GET` หรือ `POST` พร้อม Header `Authorization: Bearer <CRON_SECRET>` ไปที่ `/api/cron/settlement` (Vercel Cron จะเรียกแบบ `GET` อัตโนมัติพร้อม Header นี้)
