"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Fan,
  Image as ImageIcon,
  Landmark,
  Layers,
  Loader2,
  LocateFixed,
  Lock,
  LogIn,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { emitToast } from "@/components/ui/toast";

type SurfaceType =
  | "BWF_RUBBER"
  | "STANDARD_RUBBER"
  | "PARQUET_WOOD"
  | "CONCRETE";
type CancellationPolicy =
  | "FLEXIBLE_6H"
  | "STANDARD_24H"
  | "STRICT_48H"
  | "CREDIT_ONLY_12H";
type WizardStep = 1 | 2 | 3;

interface CourtDraft {
  id: string;
  courtCode: string;
  displayName: string;
  surface: SurfaceType;
  hasAircon: boolean;
}

interface AuthUser {
  userId: string;
  globalRole: "PLAYER" | "PARTNER" | "ADMIN";
  displayName: string;
  email?: string | null;
}

interface OwnedVenueSummary {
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
}

interface SubmissionSuccess {
  venue: { id: string; slug: string; name: string; status: string };
  kyc: { id: string; status: string; bankCode: string; bankAccountLast4: string };
  courts: { id: string; courtCode: string; displayName: string }[];
  pricingRuleCount: number;
}

const WIZARD_STEPS: {
  step: WizardStep;
  title: string;
  shortTitle: string;
  description: string;
  icon: typeof Building2;
}[] = [
  {
    step: 1,
    title: "ข้อมูลสนาม",
    shortTitle: "ข้อมูลสนาม",
    description: "ชื่อ ที่ตั้ง สิ่งอำนวยความสะดวก และนโยบายการจอง",
    icon: Building2,
  },
  {
    step: 2,
    title: "คอร์ทและราคา",
    shortTitle: "คอร์ท & ราคา",
    description: "เพิ่มคอร์ท พื้นสนาม ระบบอากาศ และอัตราค่าเช่าต่อชั่วโมง",
    icon: Layers,
  },
  {
    step: 3,
    title: "บัญชีรับเงิน (KYC) & ยืนยัน",
    shortTitle: "บัญชี KYC",
    description: "ข้อมูลผู้จดทะเบียน บัญชีธนาคาร และตรวจสอบก่อนส่ง",
    icon: Landmark,
  },
];

const SURFACE_OPTIONS: { value: SurfaceType; label: string }[] = [
  { value: "BWF_RUBBER", label: "พื้นยาง BWF" },
  { value: "STANDARD_RUBBER", label: "พื้นยางมาตรฐาน" },
  { value: "PARQUET_WOOD", label: "พื้นไม้ปาร์เกต์" },
  { value: "CONCRETE", label: "พื้นปูน" },
];

const CANCELLATION_OPTIONS: {
  value: CancellationPolicy;
  title: string;
  desc: string;
}[] = [
  {
    value: "STANDARD_24H",
    title: "มาตรฐาน · ยกเลิกฟรีก่อน 24 ชม.",
    desc: "ยกเลิกล่วงหน้า 24 ชม. คืนเงิน 100% หากยกเลิก 6–24 ชม. คืน 50%",
  },
  {
    value: "FLEXIBLE_6H",
    title: "ยืดหยุ่น · ยกเลิกฟรีก่อน 6 ชม.",
    desc: "เหมาะสำหรับสนามที่ต้องการดึงดูดผู้เล่นใหม่ คืนเงินเต็มก่อน 6 ชม.",
  },
  {
    value: "CREDIT_ONLY_12H",
    title: "คืนเครดิต · ก่อน 12 ชม.",
    desc: "ยกเลิกล่วงหน้า 12 ชม. ระบบคืนเป็นเครดิตใช้จองรอบถัดไป",
  },
  {
    value: "STRICT_48H",
    title: "เข้มงวด · ยกเลิกฟรีก่อน 48 ชม.",
    desc: "คืนเงิน 100% เมื่อแจ้งล่วงหน้า 48 ชม. น้อยกว่านั้นไม่คืนเงิน",
  },
];

const AMENITY_OPTIONS = [
  { code: "AIRCON", label: "ห้องแอร์" },
  { code: "PARKING", label: "ที่จอดรถ" },
  { code: "SHOWER", label: "ห้องอาบน้ำ" },
  { code: "SHOP", label: "ร้านค้า" },
  { code: "STRINGING", label: "ขึ้นเอ็น" },
  { code: "LOCKER", label: "ล็อกเกอร์" },
];

const BANK_OPTIONS = [
  { code: "KBANK", label: "ธนาคารกสิกรไทย (KBANK)" },
  { code: "SCB", label: "ธนาคารไทยพาณิชย์ (SCB)" },
  { code: "BBL", label: "ธนาคารกรุงเทพ (BBL)" },
  { code: "KTB", label: "ธนาคารกรุงไทย (KTB)" },
  { code: "TTB", label: "ธนาคารทหารไทยธนชาต (TTB)" },
  { code: "BAY", label: "ธนาคารกรุงศรีอยุธยา (BAY)" },
  { code: "GSB", label: "ธนาคารออมสิน (GSB)" },
  { code: "KKP", label: "ธนาคารเกียรตินาคินภัทร (KKP)" },
];

const TEXTAREA_CLASS =
  "w-full rounded-lg border border-input bg-background px-4 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50";

function parseNonNegativeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function getVenueStatusMeta(status: string): {
  label: string;
  variant: "success" | "warning" | "destructive" | "secondary";
} {
  if (status === "ACTIVE") return { label: "เปิดให้บริการ", variant: "success" };
  if (status === "PENDING_REVIEW") return { label: "รอตรวจสอบ", variant: "warning" };
  if (status === "SUSPENDED") return { label: "ระงับชั่วคราว", variant: "destructive" };
  if (status === "REJECTED") return { label: "ไม่ผ่านอนุมัติ", variant: "destructive" };
  return { label: "แบบร่าง", variant: "secondary" };
}

function getKycStatusMeta(status: string): {
  label: string;
  variant: "success" | "destructive" | "warning" | "secondary";
} {
  if (status === "APPROVED") return { label: "อนุมัติแล้ว", variant: "success" };
  if (status === "REJECTED") return { label: "ปฏิเสธ", variant: "destructive" };
  if (status === "PENDING") return { label: "รออนุมัติ", variant: "warning" };
  return { label: "รอข้อมูล", variant: "secondary" };
}

export default function OwnerRegisterVenuePage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [existingVenues, setExistingVenues] = useState<OwnedVenueSummary[]>([]);
  const [showSubmittedVenues, setShowSubmittedVenues] = useState(false);

  // Wizard step & validation
  const [step, setStep] = useState<WizardStep>(1);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showCoordsEditor, setShowCoordsEditor] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  // Step 1: Venue info
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [district, setDistrict] = useState("");
  const [province, setProvince] = useState("กรุงเทพมหานคร");
  const [phone, setPhone] = useState("");
  const [lineOaId, setLineOaId] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [coverPreviewError, setCoverPreviewError] = useState(false);
  const [latitude, setLatitude] = useState("13.7563");
  const [longitude, setLongitude] = useState("100.5018");
  const [slotStepMinutes, setSlotStepMinutes] = useState<30 | 60>(60);
  const [cancellationPolicy, setCancellationPolicy] =
    useState<CancellationPolicy>("STANDARD_24H");
  const [amenities, setAmenities] = useState<string[]>(["PARKING", "SHOWER"]);

  // Step 2: Courts & pricing
  const [courts, setCourts] = useState<CourtDraft[]>([
    {
      id: "court-1",
      courtCode: "C1",
      displayName: "คอร์ท 1",
      surface: "BWF_RUBBER",
      hasAircon: true,
    },
    {
      id: "court-2",
      courtCode: "C2",
      displayName: "คอร์ท 2",
      surface: "STANDARD_RUBBER",
      hasAircon: false,
    },
  ]);
  const [confirmPresetDialogOpen, setConfirmPresetDialogOpen] = useState(false);

  const [standardOffPeakBaht, setStandardOffPeakBaht] = useState("160");
  const [standardPeakBaht, setStandardPeakBaht] = useState("220");
  const [standardWeekendBaht, setStandardWeekendBaht] = useState("240");
  const [vipOffPeakBaht, setVipOffPeakBaht] = useState("240");
  const [vipPeakBaht, setVipPeakBaht] = useState("320");
  const [vipWeekendBaht, setVipWeekendBaht] = useState("340");

  // Step 3: KYC & Bank details
  const [entityType, setEntityType] = useState<"INDIVIDUAL" | "JURISTIC">("INDIVIDUAL");
  const [legalName, setLegalName] = useState("");
  const [taxOrIdNumber, setTaxOrIdNumber] = useState("");
  const [bankCode, setBankCode] = useState("KBANK");
  const [bankAccountNo, setBankAccountNo] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SubmissionSuccess | null>(null);

  const loadSessionAndVenues = useCallback(async () => {
    setAuthLoading(true);
    try {
      const meRes = await fetch("/api/auth/me");
      if (meRes.ok) {
        const data = await meRes.json();
        setUser(data.user ?? null);
        if (data.user) {
          const vRes = await fetch("/api/v1/owner/venues");
          if (vRes.ok) {
            const vData = await vRes.json();
            setExistingVenues(vData.venues ?? []);
          }
        } else {
          setExistingVenues([]);
        }
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessionAndVenues();
    const onAuthChanged = () => {
      loadSessionAndVenues();
    };
    window.addEventListener("courtbook:auth-changed", onAuthChanged);
    return () => window.removeEventListener("courtbook:auth-changed", onAuthChanged);
  }, [loadSessionAndVenues]);

  function clearFieldError(key: string) {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function toggleAmenity(code: string) {
    setAmenities((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }

  function addCourt() {
    const nextNum = courts.length + 1;
    setCourts((prev) => [
      ...prev,
      {
        id: `court-${Date.now()}-${nextNum}`,
        courtCode: `C${nextNum}`,
        displayName: `คอร์ท ${nextNum}`,
        surface: "STANDARD_RUBBER",
        hasAircon: false,
      },
    ]);
    clearFieldError("courts");
  }

  function applyFourStandardPreset() {
    const ts = Date.now();
    setCourts([
      {
        id: `preset-${ts}-1`,
        courtCode: "C1",
        displayName: "คอร์ท 1",
        surface: "STANDARD_RUBBER",
        hasAircon: false,
      },
      {
        id: `preset-${ts}-2`,
        courtCode: "C2",
        displayName: "คอร์ท 2",
        surface: "STANDARD_RUBBER",
        hasAircon: false,
      },
      {
        id: `preset-${ts}-3`,
        courtCode: "C3",
        displayName: "คอร์ท 3",
        surface: "STANDARD_RUBBER",
        hasAircon: false,
      },
      {
        id: `preset-${ts}-4`,
        courtCode: "C4",
        displayName: "คอร์ท 4",
        surface: "STANDARD_RUBBER",
        hasAircon: false,
      },
    ]);
    setConfirmPresetDialogOpen(false);
    clearFieldError("courts");
    emitToast({
      variant: "success",
      title: "ตั้งค่า 4 คอร์ทมาตรฐานแล้ว",
      description: "สร้างคอร์ท C1–C4 พื้นยางมาตรฐาน (พัดลม) เรียบร้อย",
    });
  }

  function updateCourt(id: string, patch: Partial<CourtDraft>) {
    setCourts((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    clearFieldError("courts");
  }

  function removeCourt(id: string) {
    if (courts.length <= 1) return;
    setCourts((prev) => prev.filter((c) => c.id !== id));
    clearFieldError("courts");
  }

  function handleUseCurrentLocation() {
    if (!navigator.geolocation) {
      const msg = "เบราว์เซอร์ไม่รองรับการดึงพิกัดปัจจุบัน";
      setError(msg);
      emitToast({ variant: "destructive", title: msg });
      return;
    }
    setLocating(true);
    setError(null);
    setLocationNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocationNotice("อัปเดตพิกัดจากตำแหน่งปัจจุบันเรียบร้อยแล้ว");
        setLocating(false);
        clearFieldError("coords");
        emitToast({
          variant: "success",
          title: "อัปเดตพิกัดปัจจุบันแล้ว",
        });
      },
      () => {
        const msg =
          "ไม่สามารถดึงพิกัดปัจจุบันได้ สามารถใช้ค่าเริ่มต้นหรือกรอกพิกัดเองได้";
        setError(msg);
        setLocating(false);
        emitToast({ variant: "warning", title: "ดึงพิกัดไม่สำเร็จ", description: msg });
      }
    );
  }

  function validateStep(targetStep: WizardStep): boolean {
    const nextErrors: Record<string, string> = {};

    if (targetStep === 1) {
      if (name.trim().length < 2) {
        nextErrors.name = "กรุณากรอกชื่อสนามอย่างน้อย 2 ตัวอักษร";
      }
      if (!district.trim()) {
        nextErrors.district = "กรุณาระบุเขตหรืออำเภอ";
      }
      if (!province.trim()) {
        nextErrors.province = "กรุณาระบุจังหวัด";
      }
      if (address.trim().length < 5) {
        nextErrors.address = "กรุณากรอกที่อยู่สนามอย่างน้อย 5 ตัวอักษร";
      }
      if (phone.trim().length < 8) {
        nextErrors.phone = "กรุณากรอกเบอร์โทรศัพท์ติดต่ออย่างน้อย 8 หลัก";
      }
      if (coverImageUrl.trim() && !isValidHttpUrl(coverImageUrl.trim())) {
        nextErrors.coverImageUrl =
          "กรุณาระบุลิงก์รูปภาพที่ขึ้นต้นด้วย http:// หรือ https://";
      }
      const latNum = Number(latitude);
      const lngNum = Number(longitude);
      if (
        !Number.isFinite(latNum) ||
        !Number.isFinite(lngNum) ||
        latNum < -90 ||
        latNum > 90 ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        nextErrors.coords = "กรุณาระบุพิกัดละติจูดและลองจิจูดให้ถูกต้อง";
        setShowCoordsEditor(true);
      }
    }

    if (targetStep === 2) {
      if (courts.length < 1) {
        nextErrors.courts = "กรุณาเพิ่มคอร์ทอย่างน้อย 1 สนาม";
      } else {
        const seen = new Set<string>();
        for (const c of courts) {
          const code = c.courtCode.trim().toUpperCase();
          if (!code || !c.displayName.trim()) {
            nextErrors.courts = "กรุณากรอกรหัสและชื่อคอร์ทให้ครบทุกสนาม";
            break;
          }
          if (seen.has(code)) {
            nextErrors.courts = `รหัสคอร์ท ${code} ซ้ำกัน กรุณาปรับให้ไม่ซ้ำ`;
            break;
          }
          seen.add(code);
        }
      }

      const priceValues = [
        standardOffPeakBaht,
        standardPeakBaht,
        standardWeekendBaht,
        vipOffPeakBaht,
        vipPeakBaht,
        vipWeekendBaht,
      ];
      if (priceValues.some((v) => parseNonNegativeNumber(v) === null)) {
        nextErrors.pricing = "กรุณาระบุอัตราค่าเช่าเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป";
      }
    }

    if (targetStep === 3) {
      if (legalName.trim().length < 2) {
        nextErrors.legalName = "กรุณากรอกชื่อ-นามสกุล หรือชื่อนิติบุคคล";
      }
      if (!bankCode.trim()) {
        nextErrors.bankCode = "กรุณาเลือกธนาคารรับโอนเงิน";
      }
      const cleanAcc = bankAccountNo.replace(/[\s-]/g, "");
      if (cleanAcc.length < 6 || !/^[0-9\s-]+$/.test(bankAccountNo.trim())) {
        nextErrors.bankAccountNo =
          "กรุณากรอกเลขที่บัญชีธนาคารให้ถูกต้อง (ตัวเลขอย่างน้อย 6 หลัก)";
      }
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError("กรุณาตรวจสอบข้อมูลที่ทำเครื่องหมายให้ครบถ้วนก่อนดำเนินการต่อ");
      return false;
    }

    setError(null);
    return true;
  }

  function handleNextStep() {
    if (!validateStep(step)) return;
    setStep((prev) => (prev < 3 ? ((prev + 1) as WizardStep) : prev));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handlePrevStep() {
    setError(null);
    setFieldErrors({});
    setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStep) : prev));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleStepperClick(target: WizardStep) {
    if (target === step) return;
    if (target < step) {
      setError(null);
      setFieldErrors({});
      setStep(target);
      return;
    }
    if (target === 2) {
      if (validateStep(1)) {
        setStep(2);
      } else {
        setStep(1);
      }
    } else if (target === 3) {
      if (!validateStep(1)) {
        setStep(1);
        return;
      }
      if (!validateStep(2)) {
        setStep(2);
        return;
      }
      setStep(3);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }
    if (!validateStep(3)) {
      setStep(3);
      return;
    }

    const parsedStdOffPeak = parseNonNegativeNumber(standardOffPeakBaht);
    const parsedStdPeak = parseNonNegativeNumber(standardPeakBaht);
    const parsedStdWeekend = parseNonNegativeNumber(standardWeekendBaht);
    const parsedVipOffPeak = parseNonNegativeNumber(vipOffPeakBaht);
    const parsedVipPeak = parseNonNegativeNumber(vipPeakBaht);
    const parsedVipWeekend = parseNonNegativeNumber(vipWeekendBaht);

    if (
      parsedStdOffPeak === null ||
      parsedStdPeak === null ||
      parsedStdWeekend === null ||
      parsedVipOffPeak === null ||
      parsedVipPeak === null ||
      parsedVipWeekend === null
    ) {
      setFieldErrors({
        pricing: "กรุณาระบุอัตราค่าเช่าเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป",
      });
      setError("กรุณาตรวจสอบอัตราค่าเช่าคอร์ทในขั้นตอนที่ 2 ให้ครบถ้วน");
      setStep(2);
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const latNum = Number(latitude);
      const lngNum = Number(longitude);

      const payload = {
        name: name.trim(),
        description: description.trim(),
        address: address.trim(),
        district: district.trim(),
        province: province.trim(),
        phone: phone.trim(),
        lineOaId: lineOaId.trim(),
        coverImageUrl: coverImageUrl.trim(),
        latitude: Number.isFinite(latNum) ? latNum : 13.7563,
        longitude: Number.isFinite(lngNum) ? lngNum : 100.5018,
        slotStepMinutes,
        cancellationPolicy,
        amenities,
        courts: courts.map((c) => ({
          courtCode: c.courtCode.trim(),
          displayName: c.displayName.trim(),
          surface: c.surface,
          hasAircon: c.hasAircon,
        })),
        defaultPricing: {
          standardOffPeakBaht: parsedStdOffPeak,
          standardPeakBaht: parsedStdPeak,
          standardWeekendBaht: parsedStdWeekend,
          vipOffPeakBaht: parsedVipOffPeak,
          vipPeakBaht: parsedVipPeak,
          vipWeekendBaht: parsedVipWeekend,
        },
        kyc: {
          entityType,
          legalName: legalName.trim(),
          taxOrIdNumber: taxOrIdNumber.trim(),
          bankCode,
          bankAccountNo: bankAccountNo.trim(),
          bankAccountName: bankAccountName.trim() || legalName.trim(),
        },
      };

      const res = await fetch("/api/v1/owner/venues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok) {
        const msg =
          json.error?.message ?? "ส่งคำขอลงทะเบียนสนามไม่สำเร็จ กรุณาตรวจสอบข้อมูล";
        setError(msg);
        emitToast({
          variant: "destructive",
          title: "ลงทะเบียนสนามไม่สำเร็จ",
          description: msg,
        });
        return;
      }

      setSuccess(json);
      emitToast({
        variant: "success",
        title: "ส่งคำขอเปิดสนามเรียบร้อยแล้ว",
        description: `สนาม ${json.venue?.name ?? name.trim()} อยู่ในสถานะรอตรวจสอบ`,
      });
      await loadSessionAndVenues();
      router.refresh();
    } catch {
      const msg = "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง";
      setError(msg);
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  }

  function resetWizardForAnotherVenue() {
    setSuccess(null);
    setStep(1);
    setError(null);
    setFieldErrors({});
    setName("");
    setDescription("");
    setAddress("");
    setDistrict("");
    setPhone("");
    setLineOaId("");
    setCoverImageUrl("");
    setCoverPreviewError(false);
  }

  const airconCourtCount = courts.filter((c) => c.hasAircon).length;
  const fanCourtCount = courts.filter((c) => !c.hasAircon).length;
  const hasAirconCourt = airconCourtCount > 0;
  const hasStandardCourt = fanCourtCount > 0;

  const activePrices: number[] = [];
  if (hasStandardCourt) {
    activePrices.push(
      parseNonNegativeNumber(standardOffPeakBaht) ?? 0,
      parseNonNegativeNumber(standardPeakBaht) ?? 0,
      parseNonNegativeNumber(standardWeekendBaht) ?? 0
    );
  }
  if (hasAirconCourt) {
    activePrices.push(
      parseNonNegativeNumber(vipOffPeakBaht) ?? 0,
      parseNonNegativeNumber(vipPeakBaht) ?? 0,
      parseNonNegativeNumber(vipWeekendBaht) ?? 0
    );
  }
  const minPrice = activePrices.length > 0 ? Math.min(...activePrices) : 0;
  const maxPrice = activePrices.length > 0 ? Math.max(...activePrices) : 0;

  const selectedPolicy = CANCELLATION_OPTIONS.find(
    (o) => o.value === cancellationPolicy
  );
  const selectedBank = BANK_OPTIONS.find((b) => b.code === bankCode);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Compact Page Title */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              ลงทะเบียนเปิดสนามแบดมินตัน
            </h1>
            <p className="text-sm text-muted-foreground">
              กรอกข้อมูลเพียง 3 ขั้นตอน เพื่อเปิดรับจองออนไลน์และรับโอนเงินอัตโนมัติ
            </p>
          </div>
          <Badge variant="outline">
            <Clock className="size-3" />
            ใช้เวลาประมาณ 3 นาที
          </Badge>
        </div>
      </div>

      {/* Collapsible Existing Submitted Venues Card */}
      {existingVenues.length > 0 && (
        <Card>
          <div className="flex items-center justify-between gap-2 p-4 sm:gap-4">
            <button
              type="button"
              onClick={() => setShowSubmittedVenues((prev) => !prev)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Building2 className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="text-sm font-semibold text-foreground">
                    สถานะสนามที่ส่งไว้
                  </span>
                  {showSubmittedVenues ? (
                    <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {existingVenues.length} แห่ง ·{" "}
                  {showSubmittedVenues ? "แตะเพื่อซ่อนรายการ" : "แตะเพื่อดูสถานะ"}
                </p>
              </div>
            </button>
            <Link
              href="/owner"
              className={buttonVariants({
                variant: "outline",
                size: "sm",
                className: "shrink-0 whitespace-nowrap",
              })}
            >
              จัดการสนาม
              <ArrowRight className="size-4" />
            </Link>
          </div>

          {showSubmittedVenues && (
            <CardContent className="border-t border-border pt-4">
              <div className="divide-y divide-border rounded-lg border border-border bg-background">
                {existingVenues.map((v) => {
                  const venueMeta = getVenueStatusMeta(v.venue_status);
                  const kycMeta = v.kyc_status
                    ? getKycStatusMeta(v.kyc_status)
                    : null;
                  return (
                    <div
                      key={v.venue_id}
                      className="flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <p className="font-semibold text-foreground">{v.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {v.district}, {v.province} · {v.court_count} คอร์ท
                          {v.bank_code && v.bank_account_last4
                            ? ` · บัญชี ${v.bank_code} xxxx-${v.bank_account_last4}`
                            : ""}
                        </p>
                        {v.rejection_reason && (
                          <p className="text-xs font-medium text-destructive">
                            หมายเหตุ: {v.rejection_reason}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={venueMeta.variant}>
                          สนาม: {venueMeta.label}
                        </Badge>
                        {kycMeta && (
                          <Badge variant={kycMeta.variant}>
                            KYC: {kycMeta.label}
                          </Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          )}
        </Card>
      )}

      {/* Auth Gate / Success / 3-Step Wizard */}
      {authLoading ? (
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-72" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-12 w-full" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
            <Skeleton className="h-24 w-full" />
          </CardContent>
        </Card>
      ) : !user ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
              <Lock className="size-6" />
            </div>
            <div className="max-w-md space-y-2">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                กรุณาเข้าสู่ระบบก่อนลงทะเบียนเปิดสนาม
              </h2>
              <p className="text-sm text-muted-foreground">
                เข้าสู่ระบบหรือสมัครสมาชิก เพื่อเริ่มลงทะเบียนสนามแบดมินตันและติดตามสถานะการอนุมัติ
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <Button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent("courtbook:open-auth", {
                      detail: {
                        mode: "login",
                        reason: "เข้าสู่ระบบเพื่อลงทะเบียนเปิดสนามแบดมินตัน",
                      },
                    })
                  )
                }
              >
                <LogIn className="size-4" />
                เข้าสู่ระบบ
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={loadSessionAndVenues}
              >
                <RefreshCw className="size-4" />
                ตรวจสอบสถานะอีกครั้ง
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : success ? (
        <Card>
          <CardHeader className="space-y-4">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                <CheckCircle2 className="size-5" />
              </div>
              <div className="space-y-1">
                <CardTitle className="text-xl">
                  ส่งคำขอเปิดสนามเรียบร้อยแล้ว
                </CardTitle>
                <CardDescription className="flex flex-wrap items-center gap-2">
                  <span>
                    สนาม <strong className="text-foreground">{success.venue.name}</strong>{" "}
                    อยู่ในสถานะ
                  </span>
                  <Badge variant={getVenueStatusMeta(success.venue.status).variant}>
                    {getVenueStatusMeta(success.venue.status).label}
                  </Badge>
                  <span>ทีมงานจะตรวจสอบข้อมูลและอนุมัติให้เร็วที่สุด</span>
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex min-h-20 flex-col justify-between gap-1 rounded-lg border border-border bg-background p-4">
                <span className="text-xs text-muted-foreground">จำนวนคอร์ทที่สร้าง</span>
                <span className="text-base font-semibold text-foreground">
                  {success.courts.length} คอร์ท
                </span>
              </div>
              <div className="flex min-h-20 flex-col justify-between gap-1 rounded-lg border border-border bg-background p-4">
                <span className="text-xs text-muted-foreground">
                  เวลาเปิด-ปิด / กฎราคา
                </span>
                <span className="text-base font-semibold text-foreground">
                  08:00–23:00 ({success.pricingRuleCount} กฎ)
                </span>
              </div>
              <div className="flex min-h-20 flex-col justify-between gap-1 rounded-lg border border-border bg-background p-4">
                <span className="text-xs text-muted-foreground">
                  บัญชีรับโอนเงิน
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-foreground">
                    {success.kyc.bankCode} xxxx-{success.kyc.bankAccountLast4}
                  </span>
                  <Badge variant={getKycStatusMeta(success.kyc.status).variant}>
                    {getKycStatusMeta(success.kyc.status).label}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link href="/owner" className={buttonVariants({ variant: "default" })}>
                ไปที่หน้าจัดการสนาม
                <ArrowRight className="size-4" />
              </Link>
              <Button
                type="button"
                variant="secondary"
                onClick={resetWizardForAnotherVenue}
              >
                <Plus className="size-4" />
                ลงทะเบียนสนามเพิ่ม
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* 3-Step Visual Progress Stepper */}
          <nav aria-label="ขั้นตอนการลงทะเบียนสนาม">
            <ol className="grid grid-cols-3 gap-2 sm:gap-4">
              {WIZARD_STEPS.map((item) => {
                const isCompleted = step > item.step;
                const isCurrent = step === item.step;
                const Icon = item.icon;
                return (
                  <li key={item.step}>
                    <button
                      type="button"
                      onClick={() => handleStepperClick(item.step)}
                      className={`flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border p-2 text-center transition-colors cursor-pointer sm:flex-row sm:justify-start sm:gap-2 sm:p-4 sm:text-left ${
                        isCurrent
                          ? "border-primary bg-card text-foreground"
                          : isCompleted
                          ? "border-primary/40 bg-primary/5 text-foreground hover:border-primary"
                          : "border-border bg-card text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors sm:h-8 sm:w-8 ${
                          isCurrent
                            ? "bg-primary text-primary-foreground"
                            : isCompleted
                            ? "bg-primary/15 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {isCompleted ? (
                          <Check className="size-4" />
                        ) : (
                          item.step
                        )}
                      </span>
                      <div className="min-w-0 sm:flex-1">
                        <div className="flex items-center justify-center gap-1 sm:justify-start">
                          <Icon className="hidden size-3 shrink-0 sm:inline-block" />
                          <span className="whitespace-nowrap text-xs font-semibold leading-tight sm:text-sm">
                            {item.shortTitle}
                          </span>
                        </div>
                        <span className="hidden text-xs text-muted-foreground sm:block">
                          ขั้นตอน {item.step} จาก 3
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {error && (
            <Alert variant="destructive">
              <XCircle className="size-4" />
              <AlertDescription className="font-medium">{error}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSubmit} noValidate>
            {/* STEP 1: ข้อมูลสนาม */}
            {step === 1 && (
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Building2 className="size-4 text-primary" />
                    <CardTitle>ขั้นตอนที่ 1: ข้อมูลสนาม</CardTitle>
                  </div>
                  <CardDescription>
                    กรอกรายละเอียดพื้นฐานของสนาม ระบบตั้งเวลาเปิด-ปิดเริ่มต้น 08:00–23:00 น. ทุกวัน
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-6">
                  {/* Basic info */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="venue-name">
                        ชื่อสนามแบดมินตัน <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="venue-name"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          clearFieldError("name");
                        }}
                        placeholder="เช่น สแมช แบดมินตัน อารีย์"
                      />
                      {fieldErrors.name && (
                        <p className="text-xs font-medium text-destructive">
                          {fieldErrors.name}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="venue-district">
                        เขต / อำเภอ <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="venue-district"
                        value={district}
                        onChange={(e) => {
                          setDistrict(e.target.value);
                          clearFieldError("district");
                        }}
                        placeholder="เช่น พญาไท / บางนา"
                      />
                      {fieldErrors.district && (
                        <p className="text-xs font-medium text-destructive">
                          {fieldErrors.district}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="venue-province">
                        จังหวัด <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="venue-province"
                        value={province}
                        onChange={(e) => {
                          setProvince(e.target.value);
                          clearFieldError("province");
                        }}
                        placeholder="กรุงเทพมหานคร"
                      />
                      {fieldErrors.province && (
                        <p className="text-xs font-medium text-destructive">
                          {fieldErrors.province}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="venue-address">
                        ที่อยู่สนาม <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="venue-address"
                        value={address}
                        onChange={(e) => {
                          setAddress(e.target.value);
                          clearFieldError("address");
                        }}
                        placeholder="เลขที่ ถนน ซอย แขวง/ตำบล"
                      />
                      {fieldErrors.address && (
                        <p className="text-xs font-medium text-destructive">
                          {fieldErrors.address}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="venue-phone">
                        เบอร์โทรศัพท์สนาม <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="venue-phone"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          clearFieldError("phone");
                        }}
                        placeholder="02-xxx-xxxx หรือ 08x-xxx-xxxx"
                      />
                      {fieldErrors.phone && (
                        <p className="text-xs font-medium text-destructive">
                          {fieldErrors.phone}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="venue-line">LINE OA (ถ้ามี)</Label>
                      <Input
                        id="venue-line"
                        value={lineOaId}
                        onChange={(e) => setLineOaId(e.target.value)}
                        placeholder="@yourbadminton"
                      />
                    </div>

                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="venue-description">
                        คำแนะนำสนามสั้นๆ (ไม่บังคับ)
                      </Label>
                      <textarea
                        id="venue-description"
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="จุดเด่นของสนาม เช่น พื้นยางนุ่ม ไฟไม่แยงตา จอดรถฟรี"
                        className={TEXTAREA_CLASS}
                      />
                    </div>

                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="venue-cover-url">
                        ลิงก์รูปภาพหน้าปกสนาม (ไม่บังคับ)
                      </Label>
                      <Input
                        id="venue-cover-url"
                        type="url"
                        value={coverImageUrl}
                        onChange={(e) => {
                          setCoverImageUrl(e.target.value);
                          setCoverPreviewError(false);
                          clearFieldError("coverImageUrl");
                        }}
                        placeholder="https://images.unsplash.com/..."
                      />
                      {fieldErrors.coverImageUrl && (
                        <p className="text-xs font-medium text-destructive">
                          {fieldErrors.coverImageUrl}
                        </p>
                      )}
                      {coverImageUrl.trim() && isValidHttpUrl(coverImageUrl.trim()) && (
                        <div className="overflow-hidden rounded-lg border border-border bg-muted">
                          {coverPreviewError ? (
                            <div className="flex h-36 flex-col items-center justify-center gap-2 p-4 text-center text-xs text-muted-foreground">
                              <ImageIcon className="size-5" />
                              <span>
                                ไม่สามารถโหลดตัวอย่างรูปภาพจากลิงก์นี้ได้ กรุณาตรวจสอบ URL
                              </span>
                            </div>
                          ) : (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={coverImageUrl.trim()}
                              alt="ตัวอย่างรูปหน้าปกสนาม"
                              onError={() => setCoverPreviewError(true)}
                              className="h-44 w-full object-cover"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Collapsible Map Coordinates */}
                  <div className="rounded-lg border border-border bg-background p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCoordsEditor((prev) => !prev)}
                        className="inline-flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer"
                      >
                        <MapPin className="size-4 text-primary" />
                        <span>ปรับพิกัดแผนที่เอง</span>
                        <span className="text-xs font-normal text-muted-foreground">
                          (ค่าเริ่มต้น: กรุงเทพฯ)
                        </span>
                        {showCoordsEditor ? (
                          <ChevronUp className="size-4 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="size-4 text-muted-foreground" />
                        )}
                      </button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={locating}
                        onClick={handleUseCurrentLocation}
                      >
                        {locating ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <LocateFixed className="size-4" />
                        )}
                        ใช้ตำแหน่งปัจจุบัน
                      </Button>
                    </div>

                    {locationNotice && (
                      <p className="mt-2 text-xs font-medium text-primary">
                        {locationNotice}
                      </p>
                    )}

                    {fieldErrors.coords && (
                      <p className="mt-2 text-xs font-medium text-destructive">
                        {fieldErrors.coords}
                      </p>
                    )}

                    {showCoordsEditor && (
                      <div className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="venue-lat">ละติจูด (Latitude)</Label>
                          <Input
                            id="venue-lat"
                            type="number"
                            step="any"
                            value={latitude}
                            onChange={(e) => {
                              setLatitude(e.target.value);
                              clearFieldError("coords");
                            }}
                            className="font-mono"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="venue-lng">ลองจิจูด (Longitude)</Label>
                          <Input
                            id="venue-lng"
                            type="number"
                            step="any"
                            value={longitude}
                            onChange={(e) => {
                              setLongitude(e.target.value);
                              clearFieldError("coords");
                            }}
                            className="font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Amenity Toggle Chips */}
                  <div className="space-y-2">
                    <Label>สิ่งอำนวยความสะดวก</Label>
                    <div className="flex flex-wrap gap-2">
                      {AMENITY_OPTIONS.map((a) => {
                        const selected = amenities.includes(a.code);
                        return (
                          <button
                            key={a.code}
                            type="button"
                            onClick={() => toggleAmenity(a.code)}
                            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
                              selected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-card text-foreground hover:bg-muted"
                            }`}
                          >
                            {selected ? (
                              <Check className="size-4" />
                            ) : (
                              <Plus className="size-4 text-muted-foreground" />
                            )}
                            {a.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Slot Step */}
                  <div className="space-y-2">
                    <Label>ช่วงเวลาการจองต่อรอบ</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {([60, 30] as const).map((stepMin) => (
                        <Button
                          key={stepMin}
                          type="button"
                          variant={slotStepMinutes === stepMin ? "default" : "outline"}
                          onClick={() => setSlotStepMinutes(stepMin)}
                          className="w-full"
                        >
                          <Clock className="size-4" />
                          ทุก {stepMin} นาที
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Cancellation Policy Visual Radio Cards */}
                  <div className="space-y-2">
                    <Label>นโยบายการยกเลิกการจอง</Label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {CANCELLATION_OPTIONS.map((opt) => {
                        const selected = cancellationPolicy === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setCancellationPolicy(opt.value)}
                            className={`flex items-start gap-2 rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                              selected
                                ? "border-primary bg-primary/5"
                                : "border-border bg-card hover:bg-muted/40"
                            }`}
                          >
                            <span
                              className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                selected
                                  ? "border-primary bg-primary"
                                  : "border-muted-foreground/40 bg-background"
                              }`}
                            >
                              {selected && (
                                <span className="h-2 w-2 rounded-full bg-primary-foreground" />
                              )}
                            </span>
                            <div className="space-y-1">
                              <div className="text-sm font-semibold text-foreground">
                                {opt.title}
                              </div>
                              <p className="text-xs leading-relaxed text-muted-foreground">
                                {opt.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 1 Footer */}
                  <div className="flex items-center justify-end border-t border-border pt-6">
                    <Button type="button" size="lg" onClick={handleNextStep}>
                      ถัดไป: ตั้งค่าคอร์ทและราคา
                      <ArrowRight className="size-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* STEP 2: คอร์ทและราคา */}
            {step === 2 && (
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Layers className="size-4 text-primary" />
                        <CardTitle>ขั้นตอนที่ 2: คอร์ทและราคา</CardTitle>
                      </div>
                      <CardDescription>
                        จัดการจำนวนคอร์ท ประเภทพื้น และราคาค่าเช่าต่อชั่วโมง
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addCourt}
                      >
                        <Plus className="size-4" />
                        เพิ่มคอร์ท 1 สนาม
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmPresetDialogOpen(true)}
                      >
                        <Sparkles className="size-4" />
                        สร้าง 4 คอร์ทมาตรฐาน
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-6">
                  {fieldErrors.courts && (
                    <Alert variant="destructive">
                      <XCircle className="size-4" />
                      <AlertDescription>{fieldErrors.courts}</AlertDescription>
                    </Alert>
                  )}

                  {/* Compact Horizontal Court Cards */}
                  <div className="space-y-2">
                    {courts.map((court, idx) => (
                      <div
                        key={court.id}
                        className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4 sm:flex-row sm:items-center"
                      >
                        <div className="flex items-center gap-2 sm:w-56">
                          <Input
                            aria-label={`รหัสคอร์ท ${idx + 1}`}
                            value={court.courtCode}
                            onChange={(e) =>
                              updateCourt(court.id, { courtCode: e.target.value })
                            }
                            className="w-16 shrink-0 px-2 text-center font-mono uppercase"
                            placeholder={`C${idx + 1}`}
                          />
                          <Input
                            aria-label={`ชื่อคอร์ท ${idx + 1}`}
                            value={court.displayName}
                            onChange={(e) =>
                              updateCourt(court.id, { displayName: e.target.value })
                            }
                            placeholder={`คอร์ท ${idx + 1}`}
                            className="flex-1"
                          />
                        </div>

                        <div className="flex flex-1 flex-wrap items-center gap-2 sm:flex-nowrap">
                          <Select
                            aria-label={`พื้นสนามคอร์ท ${idx + 1}`}
                            value={court.surface}
                            onChange={(e) =>
                              updateCourt(court.id, {
                                surface: e.target.value as SurfaceType,
                              })
                            }
                            wrapperClassName="flex-1"
                          >
                            {SURFACE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>

                          {/* Aircon / Fan Pill Toggle */}
                          <div className="inline-flex shrink-0 rounded-lg border border-border bg-card p-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateCourt(court.id, { hasAircon: true })
                              }
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                                court.hasAircon
                                  ? "bg-primary text-primary-foreground"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Snowflake className="size-3" />
                              แอร์
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateCourt(court.id, { hasAircon: false })
                              }
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                                !court.hasAircon
                                  ? "bg-primary text-primary-foreground"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Fan className="size-3" />
                              พัดลม
                            </button>
                          </div>

                          {courts.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`ลบคอร์ท ${court.displayName}`}
                              onClick={() => removeCourt(court.id)}
                              className="shrink-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Clean Hourly Pricing Cards */}
                  <div className="space-y-4 border-t border-border pt-6">
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-foreground">
                        อัตราค่าเช่าคอร์ท (บาท / ชั่วโมง)
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        ตั้งราคาช่วงกลางวัน (Off-Peak) และช่วงเย็น/ค่ำ (Peak) ระบบจะสร้างกฎราคาให้อัตโนมัติ
                      </p>
                    </div>

                    {fieldErrors.pricing && (
                      <p className="text-xs font-medium text-destructive">
                        {fieldErrors.pricing}
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {hasStandardCourt && (
                        <div className="space-y-4 rounded-lg border border-border bg-background p-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                              <Fan className="size-4 text-muted-foreground" />
                              คอร์ทพัดลม
                            </span>
                            <Badge variant="secondary">{fanCourtCount} คอร์ท</Badge>
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1">
                              <Label
                                htmlFor="price-std-offpeak"
                                className="text-xs text-muted-foreground"
                              >
                                ช่วงปกติ (08:00–17:00)
                              </Label>
                              <Input
                                id="price-std-offpeak"
                                type="number"
                                min={0}
                                value={standardOffPeakBaht}
                                onChange={(e) => {
                                  setStandardOffPeakBaht(e.target.value);
                                  clearFieldError("pricing");
                                }}
                                className="tabular-nums"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor="price-std-peak"
                                className="text-xs text-muted-foreground"
                              >
                                ช่วงเวลาเร่งด่วน (17:00–23:00)
                              </Label>
                              <Input
                                id="price-std-peak"
                                type="number"
                                min={0}
                                value={standardPeakBaht}
                                onChange={(e) => {
                                  setStandardPeakBaht(e.target.value);
                                  clearFieldError("pricing");
                                }}
                                className="tabular-nums"
                              />
                            </div>
                            <div className="col-span-2 space-y-1">
                              <Label
                                htmlFor="price-std-weekend"
                                className="text-xs text-muted-foreground"
                              >
                                เสาร์–อาทิตย์ และวันหยุดนักขัตฤกษ์
                              </Label>
                              <Input
                                id="price-std-weekend"
                                type="number"
                                min={0}
                                value={standardWeekendBaht}
                                onChange={(e) => {
                                  setStandardWeekendBaht(e.target.value);
                                  clearFieldError("pricing");
                                }}
                                className="tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {hasAirconCourt && (
                        <div className="space-y-4 rounded-lg border border-primary/40 bg-card p-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
                              <Snowflake className="size-4" />
                              คอร์ทแอร์
                            </span>
                            <Badge variant="success">{airconCourtCount} คอร์ท</Badge>
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1">
                              <Label
                                htmlFor="price-vip-offpeak"
                                className="text-xs text-muted-foreground"
                              >
                                ช่วงปกติ (08:00–17:00)
                              </Label>
                              <Input
                                id="price-vip-offpeak"
                                type="number"
                                min={0}
                                value={vipOffPeakBaht}
                                onChange={(e) => {
                                  setVipOffPeakBaht(e.target.value);
                                  clearFieldError("pricing");
                                }}
                                className="tabular-nums"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor="price-vip-peak"
                                className="text-xs text-muted-foreground"
                              >
                                ช่วงเวลาเร่งด่วน (17:00–23:00)
                              </Label>
                              <Input
                                id="price-vip-peak"
                                type="number"
                                min={0}
                                value={vipPeakBaht}
                                onChange={(e) => {
                                  setVipPeakBaht(e.target.value);
                                  clearFieldError("pricing");
                                }}
                                className="tabular-nums"
                              />
                            </div>
                            <div className="col-span-2 space-y-1">
                              <Label
                                htmlFor="price-vip-weekend"
                                className="text-xs text-muted-foreground"
                              >
                                เสาร์–อาทิตย์ และวันหยุดนักขัตฤกษ์
                              </Label>
                              <Input
                                id="price-vip-weekend"
                                type="number"
                                min={0}
                                value={vipWeekendBaht}
                                onChange={(e) => {
                                  setVipWeekendBaht(e.target.value);
                                  clearFieldError("pricing");
                                }}
                                className="tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Step 2 Footer */}
                  <div className="flex flex-col-reverse items-stretch justify-between gap-2 border-t border-border pt-6 sm:flex-row sm:items-center sm:gap-4">
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={handlePrevStep}
                    >
                      <ArrowLeft className="size-4" />
                      ย้อนกลับ
                    </Button>
                    <Button type="button" size="lg" onClick={handleNextStep}>
                      ถัดไป: บัญชีรับเงินและยืนยัน
                      <ArrowRight className="size-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* STEP 3: บัญชีรับเงิน (KYC) & ยืนยัน */}
            {step === 3 && (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Landmark className="size-4 text-primary" />
                          <CardTitle>
                            ขั้นตอนที่ 3: บัญชีรับเงิน (KYC) และยืนยัน
                          </CardTitle>
                        </div>
                        <CardDescription>
                          ข้อมูลบัญชีและเลขบัตรจะถูกเข้ารหัสอย่างปลอดภัยก่อนบันทึก
                        </CardDescription>
                      </div>
                      <Badge variant="success">
                        <Lock className="size-3" />
                        เข้ารหัสปลอดภัย
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {/* Entity Type Pill Toggle */}
                    <div className="space-y-2">
                      <Label>ประเภทผู้จดทะเบียน</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { value: "INDIVIDUAL", label: "บุคคลธรรมดา" },
                            { value: "JURISTIC", label: "นิติบุคคล" },
                          ] as const
                        ).map((opt) => (
                          <Button
                            key={opt.value}
                            type="button"
                            variant={entityType === opt.value ? "default" : "outline"}
                            onClick={() => setEntityType(opt.value)}
                            className="w-full"
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="kyc-legal-name">
                          {entityType === "JURISTIC"
                            ? "ชื่อนิติบุคคล / บริษัท"
                            : "ชื่อ-นามสกุลผู้จดทะเบียน"}{" "}
                          <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="kyc-legal-name"
                          value={legalName}
                          onChange={(e) => {
                            setLegalName(e.target.value);
                            clearFieldError("legalName");
                          }}
                          placeholder={
                            entityType === "JURISTIC"
                              ? "เช่น บริษัท แกรนด์สแมช สปอร์ต จำกัด"
                              : "เช่น นายสมชาย ใจดี"
                          }
                        />
                        {fieldErrors.legalName && (
                          <p className="text-xs font-medium text-destructive">
                            {fieldErrors.legalName}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="kyc-tax-id">
                          {entityType === "JURISTIC"
                            ? "เลขประจำตัวผู้เสียภาษี (13 หลัก)"
                            : "เลขบัตรประชาชน (13 หลัก)"}
                        </Label>
                        <Input
                          id="kyc-tax-id"
                          value={taxOrIdNumber}
                          onChange={(e) => setTaxOrIdNumber(e.target.value)}
                          placeholder="1-xxxx-xxxxx-xx-x (ไม่บังคับ)"
                          className="font-mono"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="kyc-bank-code">
                          ธนาคารรับโอนเงิน <span className="text-destructive">*</span>
                        </Label>
                        <Select
                          id="kyc-bank-code"
                          value={bankCode}
                          onChange={(e) => {
                            setBankCode(e.target.value);
                            clearFieldError("bankCode");
                          }}
                        >
                          {BANK_OPTIONS.map((bank) => (
                            <option key={bank.code} value={bank.code}>
                              {bank.label}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="kyc-bank-no">
                          เลขที่บัญชีธนาคาร <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="kyc-bank-no"
                          value={bankAccountNo}
                          onChange={(e) => {
                            setBankAccountNo(e.target.value);
                            clearFieldError("bankAccountNo");
                          }}
                          placeholder="เช่น 012-3-45678-9"
                          className="font-mono"
                        />
                        {fieldErrors.bankAccountNo && (
                          <p className="text-xs font-medium text-destructive">
                            {fieldErrors.bankAccountNo}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="kyc-bank-name">
                          ชื่อบัญชีธนาคาร (เว้นว่างเพื่อใช้ชื่อผู้จดทะเบียนด้านบน)
                        </Label>
                        <Input
                          id="kyc-bank-name"
                          value={bankAccountName}
                          onChange={(e) => setBankAccountName(e.target.value)}
                          placeholder="ชื่อที่ปรากฏบนหน้าสมุดบัญชี"
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Live Summary Card before Submit */}
                <Card>
                  <CardHeader>
                    <CardTitle>สรุปข้อมูลก่อนส่งคำขอเปิดสนาม</CardTitle>
                    <CardDescription>
                      ตรวจสอบความถูกต้องของข้อมูลสนาม คอร์ท และบัญชีรับโอนเงิน
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="space-y-2 rounded-lg border border-border bg-background p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground">
                            ข้อมูลสนาม
                          </span>
                          <button
                            type="button"
                            onClick={() => setStep(1)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                          >
                            <Pencil className="size-3" />
                            แก้ไข
                          </button>
                        </div>
                        <p className="text-sm font-semibold text-foreground">
                          {name.trim() || "ยังไม่ระบุชื่อสนาม"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {district.trim() || "-"}, {province.trim() || "-"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          จองทุก {slotStepMinutes} นาที · {selectedPolicy?.title}
                        </p>
                      </div>

                      <div className="space-y-2 rounded-lg border border-border bg-background p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground">
                            คอร์ทและราคา
                          </span>
                          <button
                            type="button"
                            onClick={() => setStep(2)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                          >
                            <Pencil className="size-3" />
                            แก้ไข
                          </button>
                        </div>
                        <p className="text-sm font-semibold text-foreground">
                          ทั้งหมด {courts.length} คอร์ท
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {airconCourtCount > 0 ? `แอร์ ${airconCourtCount} คอร์ท` : ""}
                          {airconCourtCount > 0 && fanCourtCount > 0 ? " · " : ""}
                          {fanCourtCount > 0 ? `พัดลม ${fanCourtCount} คอร์ท` : ""}
                        </p>
                        <p className="text-xs font-medium tabular-nums text-primary">
                          {minPrice === maxPrice
                            ? `${minPrice} บาท/ชม.`
                            : `${minPrice} – ${maxPrice} บาท/ชม.`}
                        </p>
                      </div>

                      <div className="space-y-2 rounded-lg border border-border bg-background p-4">
                        <span className="block text-xs font-medium text-muted-foreground">
                          บัญชีรับโอนเงิน
                        </span>
                        <p className="text-sm font-semibold text-foreground">
                          {selectedBank?.label ?? bankCode}
                        </p>
                        <p className="font-mono text-xs text-foreground">
                          {bankAccountNo.trim() || "ยังไม่ระบุเลขที่บัญชี"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {entityType === "JURISTIC" ? "นิติบุคคล" : "บุคคลธรรมดา"} ·{" "}
                          {bankAccountName.trim() || legalName.trim() || "-"}
                        </p>
                      </div>
                    </div>

                    {/* Step 3 Footer */}
                    <div className="flex flex-col-reverse items-stretch justify-between gap-2 border-t border-border pt-6 sm:flex-row sm:items-center">
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        disabled={submitting}
                        onClick={handlePrevStep}
                      >
                        <ArrowLeft className="size-4" />
                        ย้อนกลับ
                      </Button>
                      <Button
                        type="submit"
                        size="lg"
                        disabled={submitting}
                        className="sm:min-w-52"
                      >
                        {submitting ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="size-4" />
                        )}
                        {submitting ? "กำลังส่งคำขอ..." : "ส่งคำขอเปิดสนาม"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Confirmation Dialog before overwriting courts with 4-standard preset */}
      <Dialog
        open={confirmPresetDialogOpen}
        onOpenChange={setConfirmPresetDialogOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ยืนยันสร้าง 4 คอร์ทมาตรฐาน</DialogTitle>
            <DialogDescription>
              รายการคอร์ทที่คุณตั้งค่าไว้ปัจจุบัน ({courts.length} คอร์ท) จะถูกแทนที่ทั้งหมดด้วยคอร์ท C1–C4 แบบพื้นยางมาตรฐาน (พัดลม)
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmPresetDialogOpen(false)}
            >
              ยกเลิก
            </Button>
            <Button type="button" onClick={applyFourStandardPreset}>
              <Sparkles className="size-4" />
              ยืนยันแทนที่คอร์ททั้งหมด
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
