"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  ExternalLink,
  Fan,
  Filter,
  Loader2,
  LogIn,
  MapPin,
  Minus,
  Phone,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Snowflake,
  Star,
  Tag,
  X,
} from "lucide-react";
import { formatBaht } from "@/shared/money";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { emitToast } from "@/components/ui/toast";

interface AuthUser {
  userId: string;
  email?: string;
  displayName?: string;
  globalRole?: string;
}

interface SlotCell {
  startTime: string;
  endTime: string;
  status: "AVAILABLE" | "HOLD" | "BOOKED" | "BLOCKED" | "PAST";
  priceSatang: number;
  ruleName: string;
}

interface CourtRow {
  courtId: string;
  courtCode: string;
  displayName: string;
  surface: string;
  hasAircon: boolean;
  courtCategory: string;
  cells: SlotCell[];
}

interface AddonItem {
  id: string;
  name: string;
  unitLabel: string;
  priceSatang: number;
}

interface AvailabilityResponse {
  venue: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    addressText: string;
    province: string;
    district: string;
    latitude: number;
    longitude: number;
    phone: string;
    amenities: string[];
    coverImage: string | null;
    avgRating: number;
    reviewCount: number;
    openTime: string;
    closeTime: string;
    slotStepMinutes: 30 | 60;
    minBookingMinutes: number;
    cancellationPolicy: string;
  };
  dateStr: string;
  isClosed: boolean;
  timeHeaders: { startTime: string; endTime: string }[];
  courts: CourtRow[];
  addons: AddonItem[];
}

interface CouponPreviewResult {
  valid: true;
  code: string;
  issuerType: "PLATFORM" | "OWNER";
  discountSatang: number;
  playerTotalPaidSatang: number;
}

interface HoldCheckoutResult {
  bookingId: string;
  bookingCode: string;
  holdExpiresAt: string;
  settlement: {
    grossTotalSatang: number;
    discountSatang: number;
    playerTotalPaidSatang: number;
  };
  payment: {
    gatewayChargeId: string;
    paymentMethod?: "PROMPTPAY" | "CREDIT_CARD";
    qrDataUrl?: string;
    isMock: boolean;
  };
}

interface MergedSelectedSlot {
  courtId: string;
  courtName: string;
  startTime: string;
  endTime: string;
  priceSatang: number;
  keys: string[];
}

type CourtTypeFilter = "ALL" | "AIRCON" | "FAN";
type TimeOfDayFilter = "ALL" | "DAY" | "EVENING";

const AUTH_REQUIRED_REASON =
  "กรุณาเข้าสู่ระบบเพื่อยืนยันการจองคอร์ทที่เลือกไว้";

const CANCELLATION_POLICY_LABELS: Record<string, string> = {
  STANDARD_24H: "ยกเลิกฟรีก่อน 24 ชม.",
  FLEXIBLE_6H: "ยกเลิกฟรีก่อน 6 ชม.",
  STRICT_48H: "ยกเลิกฟรีก่อน 48 ชม.",
  CREDIT_ONLY_12H: "คืนเครดิตก่อน 12 ชม.",
};

const SURFACE_LABELS: Record<string, string> = {
  BWF_RUBBER: "พื้นยาง BWF",
  STANDARD_RUBBER: "พื้นยาง",
  PARQUET_WOOD: "พื้นไม้ปาร์เกต์",
  CONCRETE: "พื้นปูน",
};

const AMENITY_LABELS: Record<string, string> = {
  AIRCON: "แอร์",
  PARKING: "ที่จอดรถ",
  SHOWER: "ห้องอาบน้ำ",
  SHOP: "ร้านอุปกรณ์",
  STRINGING: "ขึ้นเอ็น",
  LOCKER: "ล็อกเกอร์",
  WATER: "น้ำดื่ม",
  CAFE: "คาเฟ่",
  WIFI: "Wi-Fi",
  TOILET: "ห้องน้ำ",
};

const COURT_TYPE_OPTIONS: { value: CourtTypeFilter; label: string }[] = [
  { value: "ALL", label: "ทุกคอร์ท" },
  { value: "AIRCON", label: "คอร์ทแอร์" },
  { value: "FAN", label: "คอร์ทพัดลม" },
];

const TIME_OF_DAY_OPTIONS: { value: TimeOfDayFilter; label: string }[] = [
  { value: "ALL", label: "ทุกช่วงเวลา" },
  { value: "DAY", label: "เช้า–บ่าย (08:00–17:00)" },
  { value: "EVENING", label: "เย็น–ค่ำ (17:00+)" },
];

const THAI_WEEKDAYS_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const THAI_MONTHS_SHORT = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

function getCancellationPolicyLabel(code: string): string {
  return CANCELLATION_POLICY_LABELS[code] ?? "ตามเงื่อนไขของสนาม";
}

function getSurfaceLabel(surface: string): string {
  return SURFACE_LABELS[surface] ?? "พื้นมาตรฐาน";
}

function getAmenityLabel(code: string): string {
  return AMENITY_LABELS[code.toUpperCase()] ?? code;
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function buildQuickDates(baseDateStr: string) {
  const [year, month, day] = baseDateStr.split("-").map(Number);
  return Array.from({ length: 7 }, (_, offset) => {
    const dt = new Date(Date.UTC(year, month - 1, day + offset));
    const value = dt.toISOString().slice(0, 10);
    const weekday = THAI_WEEKDAYS_SHORT[dt.getUTCDay()];
    const dayNum = dt.getUTCDate();
    const monthLabel = THAI_MONTHS_SHORT[dt.getUTCMonth()];
    const topLabel = offset === 0 ? "วันนี้" : weekday;
    return {
      value,
      topLabel,
      dayNum: String(dayNum),
      monthLabel,
    };
  });
}

function formatThaiDateFull(dateStr: string): string {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const [year, month, day] = parts;
  const dt = new Date(Date.UTC(year, month - 1, day));
  const weekday = THAI_WEEKDAYS_SHORT[dt.getUTCDay()];
  const monthLabel = THAI_MONTHS_SHORT[dt.getUTCMonth()];
  return `${weekday} ${day} ${monthLabel} ${year + 543}`;
}

function formatDurationLabel(totalMinutes: number): string {
  if (totalMinutes <= 0) return "0 ชม.";
  if (totalMinutes % 60 === 0) return `${totalMinutes / 60} ชม.`;
  return `${(totalMinutes / 60).toFixed(1)} ชม.`;
}

function matchesTimeOfDay(startTime: string, filter: TimeOfDayFilter): boolean {
  if (filter === "ALL") return true;
  const hour = Number.parseInt(startTime.slice(0, 2), 10);
  if (Number.isNaN(hour)) return true;
  if (filter === "DAY") return hour < 17;
  return hour >= 17;
}

export function BookingMatrixClient({ venueId, preview = false }: { venueId: string; preview?: boolean }) {
  const router = useRouter();
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const todayBkk = useMemo(
    () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10),
    []
  );
  const quickDates = useMemo(() => buildQuickDates(todayBkk), [todayBkk]);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [pendingCheckoutOpen, setPendingCheckoutOpen] = useState(false);

  const [dateStr, setDateStr] = useState(todayBkk);
  const [courtTypeFilter, setCourtTypeFilter] =
    useState<CourtTypeFilter>("ALL");
  const [timeFilter, setTimeFilter] = useState<TimeOfDayFilter>("ALL");

  const [data, setData] = useState<AvailabilityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [addonQty, setAddonQty] = useState<Record<string, number>>({});
  const [addonsExpanded, setAddonsExpanded] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponPreview, setCouponPreview] =
    useState<CouponPreviewResult | null>(null);
  const [couponPreviewError, setCouponPreviewError] = useState<string | null>(
    null
  );
  const [couponChecking, setCouponChecking] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<
    "PROMPTPAY" | "CREDIT_CARD"
  >("PROMPTPAY");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutDialogOpen, setCheckoutDialogOpen] = useState(false);
  const [checkout, setCheckout] = useState<HoldCheckoutResult | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const fetchAuthUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setAuthUser(null);
        return null;
      }
      const json = await res.json();
      const user: AuthUser | null = json?.user ?? null;
      setAuthUser(user);
      return user;
    } catch {
      setAuthUser(null);
      return null;
    } finally {
      setAuthLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchAuthUser();

    function handleAuthChanged() {
      void fetchAuthUser().then((user) => {
        if (user) {
          setAuthNotice(null);
          setError(null);
        }
      });
    }

    window.addEventListener("courtbook:auth-changed", handleAuthChanged);
    return () => {
      window.removeEventListener("courtbook:auth-changed", handleAuthChanged);
    };
  }, [fetchAuthUser]);

  // Live 1s countdown for HOLD payment modal
  useEffect(() => {
    if (!checkout) {
      setRemainingSeconds(0);
      return;
    }
    const expiresAtMs = new Date(checkout.holdExpiresAt).getTime();
    const tick = () => {
      const diffSec = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
      setRemainingSeconds(diffSec);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [checkout]);

  // If user completed login after trying to checkout, automatically open Checkout Dialog
  useEffect(() => {
    if (authUser && pendingCheckoutOpen) {
      setPendingCheckoutOpen(false);
      setAuthNotice(null);
      if (selectedKeys.length > 0) {
        setCheckoutDialogOpen(true);
      }
    }
  }, [authUser, pendingCheckoutOpen, selectedKeys.length]);

  // Auto-close checkout dialog if all selected slots are removed inside it
  useEffect(() => {
    if (checkoutDialogOpen && selectedKeys.length === 0) {
      setCheckoutDialogOpen(false);
    }
  }, [checkoutDialogOpen, selectedKeys.length]);

  const loadMatrix = useCallback(
    async (targetDate: string) => {
      setLoading(true);
      setError(null);
      setSelectedKeys([]);
      setCheckoutDialogOpen(false);
      setCouponPreview(null);
      setCouponPreviewError(null);
      try {
        const res = await fetch(
          `/api/v1/venues/${venueId}/availability?date=${targetDate}`
        );
        const json = await res.json();
        if (!res.ok) {
          setError(json.error?.message ?? "โหลดตารางไม่สำเร็จ");
        } else {
          setData(json);
        }
      } catch {
        setError("ไม่สามารถเชื่อมต่อเพื่อโหลดตารางคอร์ทได้");
      } finally {
        setLoading(false);
      }
    },
    [venueId]
  );

  useEffect(() => {
    void loadMatrix(dateStr);
  }, [dateStr, loadMatrix]);

  function triggerAuthRecovery(reason = AUTH_REQUIRED_REASON) {
    setAuthNotice(preview ? null : reason);
    setPendingCheckoutOpen(true);
    setCheckoutDialogOpen(false);
    window.dispatchEvent(
      new CustomEvent("courtbook:open-auth", {
        detail: {
          mode: "login",
          reason,
        },
      })
    );
  }

  function toggleCell(courtId: string, cell: SlotCell) {
    if (cell.status !== "AVAILABLE") return;
    const key = `${courtId}|${cell.startTime}|${cell.endTime}|${cell.priceSatang}`;
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  function removeMergedSlot(keysToRemove: string[]) {
    const removeSet = new Set(keysToRemove);
    setSelectedKeys((prev) => prev.filter((k) => !removeSet.has(k)));
  }

  function clearSelectedSlots() {
    setSelectedKeys([]);
    setAuthNotice(null);
    setPendingCheckoutOpen(false);
    setCheckoutDialogOpen(false);
    setCouponPreview(null);
    setCouponPreviewError(null);
  }

  // Merge adjacent cells on the same court into contiguous booking ranges for UI & API
  const mergedSelectedSlots = useMemo<MergedSelectedSlot[]>(() => {
    const courtNameMap = new Map(
      (data?.courts ?? []).map((c) => [c.courtId, c.displayName])
    );
    const grouped = new Map<
      string,
      { startTime: string; endTime: string; priceSatang: number; key: string }[]
    >();

    for (const key of selectedKeys) {
      const [courtId, startTime, endTime, priceStr] = key.split("|");
      const list = grouped.get(courtId) ?? [];
      list.push({
        startTime,
        endTime,
        priceSatang: Number(priceStr),
        key,
      });
      grouped.set(courtId, list);
    }

    const merged: MergedSelectedSlot[] = [];
    for (const [courtId, items] of grouped.entries()) {
      items.sort((a, b) => a.startTime.localeCompare(b.startTime));
      for (const item of items) {
        const last = merged[merged.length - 1];
        if (
          last &&
          last.courtId === courtId &&
          last.endTime === item.startTime
        ) {
          last.endTime = item.endTime;
          last.priceSatang += item.priceSatang;
          last.keys.push(item.key);
        } else {
          merged.push({
            courtId,
            courtName: courtNameMap.get(courtId) ?? "คอร์ท",
            startTime: item.startTime,
            endTime: item.endTime,
            priceSatang: item.priceSatang,
            keys: [item.key],
          });
        }
      }
    }
    return merged;
  }, [selectedKeys, data?.courts]);

  const filteredCourts = useMemo(() => {
    if (!data?.courts) return [];
    return data.courts.filter((court) => {
      if (courtTypeFilter === "AIRCON") return court.hasAircon;
      if (courtTypeFilter === "FAN") return !court.hasAircon;
      return true;
    });
  }, [data?.courts, courtTypeFilter]);

  const visibleDemoCoupons = useMemo(() => {
    const coupons: { code: string; label: string }[] = [
      { code: "SMASH50", label: "SMASH50 ลด 50฿" },
    ];
    if (data?.venue.slug === "smash-arena-rama9") {
      coupons.push({ code: "RAMA9OFF15", label: "RAMA9OFF15 ลด 15%" });
    }
    return coupons;
  }, [data?.venue.slug]);

  const selectedCountByCourt = useMemo(() => {
    const counts = new Map<string, number>();
    for (const key of selectedKeys) {
      const courtId = key.split("|")[0];
      counts.set(courtId, (counts.get(courtId) ?? 0) + 1);
    }
    return counts;
  }, [selectedKeys]);

  function buildMergedSlots() {
    return mergedSelectedSlots.map(({ courtId, startTime, endTime }) => ({
      courtId,
      startTime,
      endTime,
    }));
  }

  const selectedCourtTotal = selectedKeys.reduce(
    (sum, k) => sum + Number(k.split("|")[3]),
    0
  );
  const selectedAddonTotal = (data?.addons ?? []).reduce(
    (sum, a) => sum + a.priceSatang * (addonQty[a.id] ?? 0),
    0
  );
  const selectedAddonCount = Object.values(addonQty).reduce(
    (sum, qty) => sum + qty,
    0
  );
  const grandTotalSatang = selectedCourtTotal + selectedAddonTotal;
  const totalSelectedMinutes =
    selectedKeys.length * (data?.venue.slotStepMinutes ?? 60);

  const previewCoupon = useCallback(
    async (
      codeRaw: string,
      grossSatang: number,
      options?: { silent?: boolean }
    ) => {
      const trimmed = codeRaw.trim().toUpperCase();
      if (!trimmed) {
        setCouponPreview(null);
        setCouponPreviewError(null);
        return;
      }

      setCouponChecking(true);
      setCouponPreviewError(null);
      try {
        const res = await fetch("/api/v1/coupons/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venueId,
            grossTotalSatang: grossSatang,
            couponCode: trimmed,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          const msg = json.error?.message ?? "ไม่สามารถใช้คูปองนี้ได้";
          setCouponPreview(null);
          setCouponPreviewError(msg);
          if (!options?.silent) {
            emitToast({
              variant: "warning",
              title: "ไม่สามารถใช้คูปองได้",
              description: msg,
            });
          }
        } else {
          setCouponPreview(json);
          setCouponPreviewError(null);
          if (!options?.silent) {
            emitToast({
              variant: "success",
              title: `ใช้คูปอง ${json.code} สำเร็จ`,
              description: `ส่วนลด ${formatBaht(json.discountSatang)} · ยอดสุทธิ ${formatBaht(json.playerTotalPaidSatang)}`,
            });
          }
        }
      } catch {
        const msg = "ไม่สามารถเชื่อมต่อเพื่อตรวจสอบคูปองได้";
        setCouponPreview(null);
        setCouponPreviewError(msg);
        if (!options?.silent) {
          emitToast({
            variant: "destructive",
            title: "ตรวจสอบคูปองไม่สำเร็จ",
            description: msg,
          });
        }
      } finally {
        setCouponChecking(false);
      }
    },
    [venueId]
  );

  // Keep applied coupon preview synchronized when add-ons or slots change inside checkout dialog
  const appliedCouponCode = couponPreview?.code ?? null;
  useEffect(() => {
    if (!checkoutDialogOpen || !appliedCouponCode || grandTotalSatang <= 0) {
      return;
    }
    void previewCoupon(appliedCouponCode, grandTotalSatang, { silent: true });
  }, [checkoutDialogOpen, appliedCouponCode, grandTotalSatang, previewCoupon]);

  function validateMinBookingMinutes(): boolean {
    const minMinutes = data?.venue.minBookingMinutes ?? 60;
    const tooShort = mergedSelectedSlots.find(
      (slot) => timeToMinutes(slot.endTime) - timeToMinutes(slot.startTime) < minMinutes
    );
    if (tooShort) {
      const selectedDuration =
        timeToMinutes(tooShort.endTime) - timeToMinutes(tooShort.startTime);
      emitToast({
        variant: "warning",
        title: `สนามนี้กำหนดจองขั้นต่ำ ${minMinutes} นาที`,
        description: `${tooShort.courtName} (${tooShort.startTime}–${tooShort.endTime}) เลือกไว้ ${selectedDuration} นาที กรุณาเลือกช่วงเวลาต่อเนื่องเพิ่ม`,
      });
      return false;
    }
    return true;
  }

  async function handleOpenCheckout() {
    if (selectedKeys.length === 0) return;
    setError(null);

    if (!validateMinBookingMinutes()) return;

    let currentUser = authUser;
    if (!authLoaded) {
      currentUser = await fetchAuthUser();
    }

    if (!currentUser) {
      triggerAuthRecovery(AUTH_REQUIRED_REASON);
      return;
    }

    setAuthNotice(null);
    setCheckoutDialogOpen(true);
  }

  async function handleHoldBooking() {
    if (selectedKeys.length === 0) return;
    if (!validateMinBookingMinutes()) return;

    let currentUser = authUser;
    if (!authLoaded) {
      currentUser = await fetchAuthUser();
    }
    if (!currentUser) {
      triggerAuthRecovery(AUTH_REQUIRED_REASON);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const slots = buildMergedSlots();
      const addons = Object.entries(addonQty)
        .filter(([, qty]) => qty > 0)
        .map(([addonId, quantity]) => ({ addonId, quantity }));

      const res = await fetch("/api/v1/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          dateStr,
          slots,
          addons,
          couponCode: (couponPreview?.code ?? couponCode.trim()) || undefined,
          paymentMethod,
          idempotencyKey: crypto.randomUUID(),
        }),
      });

      if (res.status === 401) {
        setAuthUser(null);
        triggerAuthRecovery(AUTH_REQUIRED_REASON);
        return;
      }

      const json = await res.json();
      if (!res.ok) {
        const msg = json.error?.message ?? "จองคอร์ทไม่สำเร็จ";
        setError(msg);
        emitToast({
          variant: "destructive",
          title: "ไม่สามารถสร้างใบจองได้",
          description: msg,
        });
      } else {
        setCheckoutDialogOpen(false);
        setAddonQty({});
        setCouponCode("");
        setCouponPreview(null);
        setCouponPreviewError(null);
        setCheckout({
          ...json,
          payment: {
            ...json.payment,
            paymentMethod: json.payment?.paymentMethod ?? paymentMethod,
          },
        });
        emitToast({
          variant: "success",
          title: "ล็อกคอร์ทสำเร็จ 10 นาที",
          description: `รหัสใบจอง ${json.bookingCode} กรุณาชำระเงินภายในเวลาที่กำหนด`,
        });
        await loadMatrix(dateStr);
      }
    } catch {
      const msg = "ไม่สามารถเชื่อมต่อเพื่อสร้างรายการจองได้";
      setError(msg);
      emitToast({
        variant: "destructive",
        title: "เกิดข้อผิดพลาดในการเชื่อมต่อ",
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSimulateMockPayment() {
    if (!checkout || remainingSeconds === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/webhooks/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gatewayChargeId: checkout.payment.gatewayChargeId,
          event: "payment.succeeded",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error?.message ?? "ยืนยันชำระเงินไม่สำเร็จ";
        setError(msg);
        emitToast({
          variant: "destructive",
          title: "ยืนยันชำระเงินไม่สำเร็จ",
          description: msg,
        });
      } else {
        emitToast({
          variant: "success",
          title: "ชำระเงินและยืนยันการจองสำเร็จ",
          description: `ใบจอง ${checkout.bookingCode} พร้อมใช้งานแล้ว`,
        });
        router.push("/bookings");
      }
    } catch {
      const msg = "ไม่สามารถเชื่อมต่อเพื่อยืนยันการชำระเงินได้";
      setError(msg);
      emitToast({
        variant: "destructive",
        title: "เกิดข้อผิดพลาดในการเชื่อมต่อ",
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const isCustomDateOutsideQuickStrip = !quickDates.some(
    (d) => d.value === dateStr
  );
  const isHoldExpired = Boolean(checkout) && remainingSeconds === 0;
  const isCheckoutCreditCard =
    checkout?.payment.paymentMethod === "CREDIT_CARD";
  const stickySummaryText = useMemo(() => {
    if (mergedSelectedSlots.length === 1) {
      const slot = mergedSelectedSlots[0];
      return `${slot.courtName} · ${slot.startTime}–${slot.endTime}`;
    }
    return `${mergedSelectedSlots.length} ช่วงเวลา · ${formatDurationLabel(totalSelectedMinutes)}`;
  }, [mergedSelectedSlots, totalSelectedMinutes]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-5 w-32" />
        <Card className="overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <Skeleton className="h-48 w-full rounded-none lg:col-span-5 lg:h-full lg:min-h-64" />
            <div className="space-y-4 p-4 sm:p-6 lg:col-span-7">
              <Skeleton className="h-7 w-64" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-6 w-28" />
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-6 w-20" />
              </div>
            </div>
          </div>
        </Card>
        <Card className="p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        </Card>
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Card key={idx} className="p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-5 w-20" />
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                {Array.from({ length: 6 }).map((_, cellIdx) => (
                  <Skeleton key={cellIdx} className="h-14 w-full rounded-lg" />
                ))}
              </div>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          <ArrowLeft className="size-4" />
          <span>กลับหน้าค้นหา</span>
        </Link>
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>ไม่สามารถโหลดข้อมูลสนามได้</AlertTitle>
          <AlertDescription>{error ?? "ไม่พบข้อมูลสนาม"}</AlertDescription>
        </Alert>
      </div>
    );
  }

  const mapsDirectionsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${data.venue.latitude},${data.venue.longitude}`
  )}`;

  return (
    <div
      className={`space-y-6 ${selectedKeys.length > 0 ? "pb-24 md:pb-20" : ""}`}
    >
      {/* Back Link */}
      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <ArrowLeft className="size-4 shrink-0" />
          <span>กลับหน้าค้นหา</span>
        </Link>
      </div>

      {/* Rich Venue Info Hero Card */}
      <Card className="overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Cover Photo */}
          <div className="relative h-48 w-full bg-muted sm:h-56 lg:col-span-5 lg:h-auto lg:min-h-64">
            {data.venue.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.venue.coverImage}
                alt={data.venue.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                <Building2 className="size-5" />
                <span>สนามแบดมินตัน</span>
              </div>
            )}

            <Badge
              variant="outline"
              className="absolute right-4 top-4 bg-card/95 text-foreground"
            >
              <Star className="fill-primary text-primary" />
              <span className="font-semibold tabular-nums">
                {data.venue.avgRating.toFixed(1)}
              </span>
              <span className="text-muted-foreground tabular-nums">
                ({data.venue.reviewCount} รีวิว)
              </span>
            </Badge>
          </div>

          {/* Venue Details */}
          <div className="flex flex-col justify-between gap-4 p-4 sm:p-6 lg:col-span-7">
            <div className="space-y-4">
              <div className="space-y-2">
                <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  {data.venue.name}
                </h1>
                {data.venue.description && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {data.venue.description}
                  </p>
                )}
              </div>

              {/* Address + Directions + Phone + Operating Hours */}
              <div className="space-y-2 text-sm text-muted-foreground">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="flex min-w-0 flex-1 items-start gap-2">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                    <span className="text-foreground">
                      {data.venue.addressText}
                    </span>
                  </p>
                  <a
                    href={mapsDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-primary transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>เปิด Google Maps</span>
                    <ExternalLink className="size-3.5 shrink-0" />
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm">
                  {data.venue.phone && (
                    <a
                      href={`tel:${data.venue.phone}`}
                      className="inline-flex items-center gap-2 text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                    >
                      <Phone className="size-4 shrink-0 text-primary" />
                      <span className="tabular-nums">{data.venue.phone}</span>
                    </a>
                  )}
                  <span className="inline-flex items-center gap-2">
                    <Clock className="size-4 shrink-0 text-primary" />
                    <span className="tabular-nums">
                      {data.isClosed
                        ? "ปิดให้บริการในวันที่เลือก"
                        : `เปิดบริการ ${data.venue.openTime}–${data.venue.closeTime} น.`}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            {/* Policy & Thai Amenity Badges */}
            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success" className="font-normal">
                  <ShieldCheck />
                  <span>
                    {getCancellationPolicyLabel(data.venue.cancellationPolicy)}
                  </span>
                </Badge>
                <Badge variant="outline" className="font-normal">
                  <Clock className="text-muted-foreground" />
                  <span>
                    ขั้นต่ำ {data.venue.minBookingMinutes} นาที · ช่วงละ{" "}
                    {data.venue.slotStepMinutes} นาที
                  </span>
                </Badge>
              </div>

              {data.venue.amenities.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {data.venue.amenities.map((am) => {
                    const isAirconAmenity = am.toUpperCase() === "AIRCON";
                    return (
                      <Badge
                        key={am}
                        variant="secondary"
                        className="font-normal"
                      >
                        {isAirconAmenity && <Snowflake className="text-primary" />}
                        <span>{getAmenityLabel(am)}</span>
                      </Badge>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Zero-Scroll 7-Day Date Strip */}
      <Card className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              เลือกวันที่ต้องการจอง
            </h2>
            <p className="text-xs text-muted-foreground">
              {formatThaiDateFull(dateStr)}
            </p>
          </div>

          {/* Compact Native Date Picker Button */}
          <div className="relative">
            <label
              htmlFor="booking-date"
              onClick={() => {
                try {
                  dateInputRef.current?.showPicker?.();
                } catch {
                  // Fallback to native input click
                }
              }}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-4 text-xs font-medium transition-colors ${
                isCustomDateOutsideQuickStrip
                  ? "border-primary bg-primary/5 text-primary"
                  : "border-border bg-background text-foreground hover:bg-accent"
              }`}
            >
              <Calendar className="size-3.5 shrink-0 text-primary" />
              <span className="whitespace-nowrap">
                {isCustomDateOutsideQuickStrip
                  ? formatThaiDateFull(dateStr)
                  : "เลือกวันอื่น"}
              </span>
            </label>
            <input
              ref={dateInputRef}
              id="booking-date"
              type="date"
              aria-label="เลือกวันที่ต้องการจอง"
              value={dateStr}
              min={todayBkk}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  // Fallback to native browser date picker behavior
                }
              }}
              onChange={(e) => {
                if (e.target.value) setDateStr(e.target.value);
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {quickDates.map((d) => {
            const active = dateStr === d.value;
            return (
              <button
                key={d.value}
                type="button"
                onClick={() => setDateStr(d.value)}
                className={`flex min-w-0 w-full cursor-pointer flex-col items-center justify-center rounded-lg border px-1 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2 ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-accent"
                }`}
              >
                <span className="w-full truncate text-[10px] font-medium leading-tight sm:text-xs">
                  {d.topLabel}
                </span>
                <span className="mt-1 text-sm font-bold leading-none tabular-nums sm:text-base">
                  {d.dayNum}
                </span>
                <span
                  className={`mt-1 hidden text-[10px] leading-tight sm:block ${
                    active
                      ? "text-primary-foreground/90"
                      : "text-muted-foreground"
                  }`}
                >
                  {d.monthLabel}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Auth Required Inline Alert (preserved selection recovery) */}
      {authNotice && !authUser && (
        <Alert variant="warning">
          <LogIn />
          <AlertTitle>กรุณาเข้าสู่ระบบเพื่อดำเนินการต่อ</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {authNotice} (ระบบเก็บช่วงเวลาที่เลือกไว้{" "}
              {selectedKeys.length} ช่วงให้เรียบร้อยแล้ว)
            </span>
            <Button
              size="sm"
              onClick={() => triggerAuthRecovery(authNotice)}
              className="self-start sm:self-auto"
            >
              <LogIn className="size-3.5" />
              <span>เข้าสู่ระบบ</span>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* General Error Alert */}
      {error && !checkoutDialogOpen && !checkout && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Filter Row + Legend */}
      <Card className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
            {/* Court Type Chips */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Filter className="size-3.5" />
                <span>ประเภทคอร์ท</span>
              </span>
              {COURT_TYPE_OPTIONS.map((option) => {
                const active = courtTypeFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setCourtTypeFilter(option.value)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-accent"
                    }`}
                  >
                    {option.value === "AIRCON" && (
                      <Snowflake className="size-3.5" />
                    )}
                    {option.value === "FAN" && <Fan className="size-3.5" />}
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Time of Day Chips */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Clock className="size-3.5" />
                <span>ช่วงเวลา</span>
              </span>
              {TIME_OF_DAY_OPTIONS.map((option) => {
                const active = timeFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setTimeFilter(option.value)}
                    className={`inline-flex h-8 cursor-pointer items-center rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-accent"
                    }`}
                  >
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {loading && (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin text-primary" />
              <span>กำลังอัปเดตตาราง...</span>
            </span>
          )}
        </div>

        {/* Slot State Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <span className="size-3 rounded-sm border border-primary/30 bg-card" />
            <span>ว่าง</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="size-3 rounded-sm bg-primary" />
            <span>ที่เลือกอยู่</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="size-3 rounded-sm border border-amber-200 bg-amber-50" />
            <span>รอชำระ</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="size-3 rounded-sm border border-border bg-muted" />
            <span>ไม่ว่าง</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="size-3 rounded-sm border border-border/50 bg-muted/50 opacity-60" />
            <span>ผ่านแล้ว</span>
          </span>
        </div>
      </Card>

      {/* Vertical Stack of Court Cards */}
      {data.isClosed ? (
        <Card className="p-6">
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background p-6 text-center">
            <Calendar className="size-6 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">
              สนามปิดให้บริการในวันที่เลือก
            </p>
            <p className="text-xs text-muted-foreground">
              กรุณาเลือกวันอื่นจากแถบวันที่ด้านบน
            </p>
          </div>
        </Card>
      ) : filteredCourts.length === 0 ? (
        <Card className="p-6">
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background p-6 text-center">
            <Filter className="size-6 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">
              ไม่พบคอร์ทที่ตรงกับตัวกรองที่เลือก
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCourtTypeFilter("ALL");
                setTimeFilter("ALL");
              }}
              className="mt-2"
            >
              แสดงทุกคอร์ทและทุกช่วงเวลา
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredCourts.map((court) => {
            const visibleCells = court.cells.filter((cell) =>
              matchesTimeOfDay(cell.startTime, timeFilter)
            );
            const availableCount = visibleCells.filter(
              (c) => c.status === "AVAILABLE"
            ).length;
            const selectedOnCourt = selectedCountByCourt.get(court.courtId) ?? 0;

            return (
              <Card key={court.courtId} className="overflow-hidden">
                {/* Court Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-4 sm:px-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-foreground">
                      {court.displayName}
                    </h2>
                    <Badge variant="secondary">
                      {getSurfaceLabel(court.surface)}
                    </Badge>
                    <Badge variant={court.hasAircon ? "success" : "outline"}>
                      {court.hasAircon ? <Snowflake /> : <Fan />}
                      <span>{court.hasAircon ? "คอร์ทแอร์" : "คอร์ทพัดลม"}</span>
                    </Badge>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    {selectedOnCourt > 0 && (
                      <Badge variant="default">
                        <Check />
                        <span>เลือกแล้ว {selectedOnCourt} ช่วง</span>
                      </Badge>
                    )}
                    <span className="text-muted-foreground tabular-nums">
                      ว่าง {availableCount} ช่วง
                    </span>
                  </div>
                </div>

                {/* Responsive Zero-Scroll Slot Grid */}
                <div className="p-4 sm:p-6">
                  {visibleCells.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border bg-background p-4 text-center text-xs text-muted-foreground">
                      ไม่มีรอบเวลาในช่วงเวลาที่เลือก
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                      {visibleCells.map((cell) => {
                        const key = `${court.courtId}|${cell.startTime}|${cell.endTime}|${cell.priceSatang}`;
                        const isSelected = selectedKeys.includes(key);
                        const isAvailable = cell.status === "AVAILABLE";
                        const isHold = cell.status === "HOLD";
                        const isPast = cell.status === "PAST";
                        const priceBaht = Math.round(cell.priceSatang / 100);

                        let slotClass =
                          "border-primary/25 bg-card text-foreground hover:border-primary hover:bg-primary/5 cursor-pointer";
                        if (isSelected) {
                          slotClass =
                            "border-primary bg-primary text-primary-foreground cursor-pointer";
                        } else if (isPast) {
                          slotClass =
                            "border-border/50 bg-muted/50 text-muted-foreground/60 cursor-not-allowed opacity-70";
                        } else if (isHold) {
                          slotClass =
                            "border-amber-200 bg-amber-50 text-amber-800 cursor-not-allowed";
                        } else if (!isAvailable) {
                          slotClass =
                            "border-border/60 bg-muted text-muted-foreground cursor-not-allowed";
                        }

                        return (
                          <button
                            key={cell.startTime}
                            type="button"
                            disabled={!isAvailable}
                            aria-pressed={isSelected}
                            onClick={() => toggleCell(court.courtId, cell)}
                            title={
                              isPast
                                ? `${court.displayName} · ${cell.startTime}–${cell.endTime} (ผ่านแล้ว)`
                                : `${court.displayName} · ${cell.startTime}–${cell.endTime} (${cell.ruleName})`
                            }
                            className={`flex min-h-14 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-center transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${slotClass}`}
                          >
                            <span className="inline-flex items-center gap-1 text-sm font-semibold leading-tight tabular-nums">
                              {isSelected && (
                                <Check className="size-3.5 shrink-0" />
                              )}
                              <span>{cell.startTime}</span>
                            </span>

                            {isSelected ? (
                              <span className="text-xs font-medium leading-tight tabular-nums text-primary-foreground/90">
                                {priceBaht}฿
                              </span>
                            ) : isAvailable ? (
                              <span className="text-xs font-medium leading-tight tabular-nums text-primary">
                                {priceBaht}฿
                              </span>
                            ) : isPast ? (
                              <span className="text-xs leading-tight text-muted-foreground/80">
                                ผ่านแล้ว
                              </span>
                            ) : isHold ? (
                              <span className="text-xs font-medium leading-tight text-amber-700">
                                รอชำระ
                              </span>
                            ) : (
                              <span className="text-xs leading-tight text-muted-foreground">
                                ไม่ว่าง
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Sticky Bottom Checkout Bar */}
      {selectedKeys.length > 0 && (
        <div className="fixed bottom-16 md:bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-4 sm:gap-4 sm:px-6">
            <div className="min-w-0 space-y-1">
              <p className="truncate text-xs font-medium text-foreground tabular-nums">
                {stickySummaryText}
                {selectedAddonCount > 0
                  ? ` · บริการเสริม ${selectedAddonCount}`
                  : ""}
              </p>
              <p className="text-lg font-bold leading-none tabular-nums text-primary sm:text-xl">
                {formatBaht(grandTotalSatang)}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={clearSelectedSlots}
                className="h-10 px-2 sm:px-4"
              >
                ล้างที่เลือก
              </Button>
              <Button
                size="lg"
                onClick={handleOpenCheckout}
                className="px-4 sm:px-6"
              >
                ดำเนินการจอง
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Dialog */}
      <Dialog open={checkoutDialogOpen} onOpenChange={setCheckoutDialogOpen}>
        <DialogContent className="max-w-lg space-y-4">
          <DialogHeader>
            <DialogTitle>สรุปรายการจองคอร์ท</DialogTitle>
            <DialogDescription>
              {data.venue.name} · {formatThaiDateFull(dateStr)}
            </DialogDescription>
          </DialogHeader>

          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {/* Selected Merged Slots Summary */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                ช่วงเวลาที่เลือก ({selectedKeys.length} ช่วง ·{" "}
                {formatDurationLabel(totalSelectedMinutes)})
              </span>
              <button
                type="button"
                onClick={clearSelectedSlots}
                className="cursor-pointer font-medium text-muted-foreground transition-colors hover:text-destructive"
              >
                ล้างที่เลือก
              </button>
            </div>

            <div className="space-y-2">
              {mergedSelectedSlots.map((slot) => (
                <div
                  key={`${slot.courtId}-${slot.startTime}-${slot.endTime}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 px-4 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">
                      {slot.courtName} · {slot.startTime}–{slot.endTime}
                    </p>
                    <p className="text-muted-foreground tabular-nums">
                      {formatBaht(slot.priceSatang)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeMergedSlot(slot.keys)}
                    aria-label={`ลบ ${slot.courtName} ${slot.startTime}–${slot.endTime}`}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Collapsible Optional Add-ons Section */}
          {data.addons.length > 0 && (
            <div className="rounded-lg border border-border bg-background">
              <button
                type="button"
                onClick={() => setAddonsExpanded((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent/60"
              >
                <span className="inline-flex items-center gap-2">
                  <ShoppingBag className="size-4 text-primary" />
                  <span>บริการเสริม (เช่าไม้ / ลูกแบด)</span>
                  {selectedAddonCount > 0 && (
                    <Badge variant="success">{selectedAddonCount} รายการ</Badge>
                  )}
                </span>
                {addonsExpanded ? (
                  <ChevronUp className="size-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-4 text-muted-foreground" />
                )}
              </button>

              {addonsExpanded && (
                <div className="space-y-2 border-t border-border p-4">
                  {data.addons.map((a) => {
                    const qty = addonQty[a.id] ?? 0;
                    return (
                      <div
                        key={a.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2 transition-colors ${
                          qty > 0
                            ? "border-primary/40 bg-primary/5"
                            : "border-border bg-card"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {a.name}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {formatBaht(a.priceSatang)} / {a.unitLabel}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            disabled={qty === 0}
                            aria-label={`ลดจำนวน ${a.name}`}
                            onClick={() =>
                              setAddonQty((prev) => ({
                                ...prev,
                                [a.id]: Math.max(0, (prev[a.id] ?? 0) - 1),
                              }))
                            }
                          >
                            <Minus className="size-3.5" />
                          </Button>
                          <span className="w-6 text-center text-sm font-semibold tabular-nums text-foreground">
                            {qty}
                          </span>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={`เพิ่มจำนวน ${a.name}`}
                            onClick={() =>
                              setAddonQty((prev) => ({
                                ...prev,
                                [a.id]: (prev[a.id] ?? 0) + 1,
                              }))
                            }
                          >
                            <Plus className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Coupon Input + Real-time Preview + 1-Click Demo Coupon Pills */}
          <div className="space-y-2">
            <Label
              htmlFor="coupon-input"
              className="flex items-center gap-1 text-xs text-muted-foreground"
            >
              <Tag className="size-3.5 text-primary" />
              <span>โค้ดคูปองส่วนลด</span>
            </Label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  id="coupon-input"
                  type="text"
                  value={couponCode}
                  onChange={(e) => {
                    const nextVal = e.target.value.toUpperCase();
                    setCouponCode(nextVal);
                    if (
                      couponPreview &&
                      nextVal.trim() !== couponPreview.code
                    ) {
                      setCouponPreview(null);
                    }
                    if (couponPreviewError) {
                      setCouponPreviewError(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && couponCode.trim()) {
                      e.preventDefault();
                      void previewCoupon(couponCode, grandTotalSatang);
                    }
                  }}
                  placeholder="กรอกโค้ด หรือกดเลือกด้านล่าง"
                  className="pr-8 uppercase"
                />
                {couponCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setCouponCode("");
                      setCouponPreview(null);
                      setCouponPreviewError(null);
                    }}
                    aria-label="ล้างโค้ดคูปอง"
                    className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="default"
                disabled={!couponCode.trim() || couponChecking}
                onClick={() => void previewCoupon(couponCode, grandTotalSatang)}
                className="shrink-0"
              >
                {couponChecking ? (
                  <>
                    <Loader2 className="animate-spin" />
                    <span>กำลังตรวจ...</span>
                  </>
                ) : (
                  <span>ตรวจสอบคูปอง</span>
                )}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {visibleDemoCoupons.map((coupon) => {
                const isApplied = couponPreview?.code === coupon.code;
                const isSelectedText = couponCode.trim() === coupon.code;
                return (
                  <button
                    key={coupon.code}
                    type="button"
                    disabled={couponChecking}
                    onClick={() => {
                      if (isApplied) {
                        setCouponCode("");
                        setCouponPreview(null);
                        setCouponPreviewError(null);
                      } else {
                        setCouponCode(coupon.code);
                        void previewCoupon(coupon.code, grandTotalSatang);
                      }
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                      isApplied || isSelectedText
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/15"
                    }`}
                  >
                    {isApplied ? (
                      <Check className="size-3" />
                    ) : (
                      <Tag className="size-3" />
                    )}
                    <span>{coupon.label}</span>
                  </button>
                );
              })}
            </div>

            {couponPreview && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
                <span className="inline-flex items-center gap-2 font-medium">
                  <CheckCircle2 className="size-4 shrink-0 text-primary" />
                  <span>
                    ใช้คูปอง {couponPreview.code} แล้ว (
                    {couponPreview.issuerType === "PLATFORM"
                      ? "คูปองแพลตฟอร์ม"
                      : "คูปองจากสนาม"}
                    )
                  </span>
                </span>
                <span className="font-semibold tabular-nums text-primary">
                  -{formatBaht(couponPreview.discountSatang)}
                </span>
              </div>
            )}

            {couponPreviewError && (
              <p className="flex items-center gap-1 text-xs text-destructive">
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{couponPreviewError}</span>
              </p>
            )}
          </div>

          {/* Payment Method Selector */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              วิธีชำระเงิน
            </Label>
            <div className="grid grid-cols-2 gap-2">
              {(["PROMPTPAY", "CREDIT_CARD"] as const).map((m) => {
                const active = paymentMethod === m;
                return (
                  <Button
                    key={m}
                    variant={active ? "default" : "outline"}
                    className="h-9 px-2 text-xs"
                    onClick={() => setPaymentMethod(m)}
                  >
                    {m === "PROMPTPAY" ? (
                      <>
                        <QrCode className="size-3.5" />
                        <span>PromptPay QR</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="size-3.5" />
                        <span>บัตรเครดิต</span>
                      </>
                    )}
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Price Breakdown */}
          <div className="space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>ค่าคอร์ท ({selectedKeys.length} ช่วง)</span>
              <span className="tabular-nums text-foreground">
                {formatBaht(selectedCourtTotal)}
              </span>
            </div>
            {selectedAddonTotal > 0 && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>บริการเสริม ({selectedAddonCount} รายการ)</span>
                <span className="tabular-nums text-foreground">
                  {formatBaht(selectedAddonTotal)}
                </span>
              </div>
            )}
            {couponPreview && couponPreview.discountSatang > 0 && (
              <div className="flex items-center justify-between text-primary">
                <span>ส่วนลด ({couponPreview.code})</span>
                <span className="font-medium tabular-nums">
                  -{formatBaht(couponPreview.discountSatang)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border pt-2 text-base font-semibold text-foreground">
              <span>
                {couponPreview
                  ? "ยอดสุทธิที่ต้องชำระ"
                  : couponCode.trim()
                    ? "ยอดรวมก่อนหักคูปอง"
                    : "ยอดสุทธิที่ต้องชำระ"}
              </span>
              <span className="tabular-nums text-primary">
                {formatBaht(
                  couponPreview
                    ? couponPreview.playerTotalPaidSatang
                    : grandTotalSatang
                )}
              </span>
            </div>
          </div>

          <DialogFooter className="pt-0 sm:flex-col">
            <Button
              size="lg"
              disabled={selectedKeys.length === 0 || submitting}
              onClick={handleHoldBooking}
              className="w-full"
            >
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  <span>กำลังล็อกคอร์ท...</span>
                </>
              ) : (
                <span>ล็อกคอร์ท 10 นาที และชำระเงิน</span>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payment Checkout Modal (PromptPay QR / Credit Card) */}
      <Dialog
        open={Boolean(checkout)}
        onOpenChange={(open) => {
          if (!open) setCheckout(null);
        }}
      >
        {checkout && (
          <DialogContent className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {isCheckoutCreditCard ? (
                  <CreditCard className="size-5 text-primary" />
                ) : (
                  <QrCode className="size-5 text-primary" />
                )}
                <span>ชำระเงิน ({checkout.bookingCode})</span>
              </DialogTitle>
              <DialogDescription>
                {checkout.payment.isMock
                  ? "นี่คือการชำระเงินจำลอง กดปุ่มด้านล่างเพื่อยืนยันการจอง"
                  : isCheckoutCreditCard
                    ? "ยืนยันการชำระเงินด้วยบัตรเครดิต/เดบิตเพื่อออกใบจองคอร์ทของคุณ"
                    : "สแกน PromptPay QR Code เพื่อยืนยันการจองคอร์ทของคุณ"}
              </DialogDescription>
            </DialogHeader>

            {error && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {isHoldExpired ? (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertTitle>หมดเวลาล็อกคอร์ทแล้ว (00:00)</AlertTitle>
                <AlertDescription className="text-xs">
                  รายการล็อกคอร์ทหมดอายุแล้ว กรุณาปิดหน้าต่างนี้และเลือกช่วงเวลาเพื่อทำการจองใหม่
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="warning">
                <Clock />
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>
                    ระบบล็อกคอร์ทให้คุณแล้วถึง{" "}
                    <strong className="font-semibold tabular-nums">
                      {new Date(checkout.holdExpiresAt).toLocaleTimeString(
                        "th-TH"
                      )}
                    </strong>
                  </span>
                  <Badge variant="outline" className="bg-card font-semibold tabular-nums">
                    เหลือเวลา {formatCountdown(remainingSeconds)}
                  </Badge>
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col items-center gap-4 py-2 text-center">
              {isCheckoutCreditCard ? (
                <div className="flex w-full flex-col items-center gap-2 rounded-lg border border-border bg-secondary/40 p-6">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-card">
                    <CreditCard className="size-6 text-primary" />
                  </div>
                  <p className="text-sm font-semibold text-foreground">
                    ชำระผ่านบัตรเครดิต / เดบิต
                  </p>
                  <p className="text-xs text-muted-foreground">
                    รหัสรายการชำระเงิน:{" "}
                    <span className="font-mono text-foreground">
                      {checkout.payment.gatewayChargeId}
                    </span>
                  </p>
                </div>
              ) : (
                checkout.payment.qrDataUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={checkout.payment.qrDataUrl}
                    alt="PromptPay QR"
                    className="size-52 rounded-lg border border-border bg-card p-2"
                  />
                )
              )}

              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  ยอดสุทธิที่ต้องชำระ{" "}
                  <span className="text-xl font-bold tabular-nums text-primary">
                    {formatBaht(checkout.settlement.playerTotalPaidSatang)}
                  </span>
                </p>
                {checkout.settlement.discountSatang > 0 && (
                  <Badge variant="success">
                    <Tag />
                    <span>
                      ประหยัดจากคูปอง{" "}
                      {formatBaht(checkout.settlement.discountSatang)}
                    </span>
                  </Badge>
                )}
              </div>
            </div>

            {checkout.payment.isMock && (
              <DialogFooter className="pt-0 sm:flex-col">
                <Button
                  size="lg"
                  disabled={submitting || isHoldExpired}
                  onClick={handleSimulateMockPayment}
                  className="w-full"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      <span>กำลังยืนยัน...</span>
                    </>
                  ) : isHoldExpired ? (
                    <span>หมดเวลาชำระเงินแล้ว</span>
                  ) : (
                    <>
                      <CheckCircle2 />
                      <span>
                        ยืนยันการจ่ายเงินจำลอง
                      </span>
                    </>
                  )}
                </Button>
              </DialogFooter>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
