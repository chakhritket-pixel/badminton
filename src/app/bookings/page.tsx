"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Info,
  LayoutGrid,
  Link2,
  Loader2,
  LogIn,
  Maximize2,
  Package,
  QrCode,
  Search,
  ShieldCheck,
  Star,
  Ticket,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  evaluateCancellation,
  type CancellationPolicyCode,
} from "@/modules/booking/cancellation.policy";
import { formatBaht } from "@/shared/money";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { emitToast } from "@/components/ui/toast";

interface AuthUser {
  userId: string;
  globalRole: "PLAYER" | "PARTNER" | "ADMIN";
  displayName: string;
  email?: string | null;
}

interface BookingSlot {
  courtName: string;
  startAt: string;
  endAt: string;
}

interface BookingAddon {
  name: string;
  quantity: number;
  subtotalSatang: number;
}

interface MyBooking {
  id: string;
  booking_code: string;
  status: string;
  venue_id: string;
  venue_name: string;
  total_paid_satang: number;
  discount_satang: number;
  cancellation_policy_snapshot: string;
  reschedule_count?: number;
  checkin_qr_token: string | null;
  qr_data_url: string | null;
  payment_qr_data_url: string | null;
  booking_start_at: string;
  booking_end_at: string;
  hold_expires_at: string | null;
  gateway_charge_id: string | null;
  open_match_id: string | null;
  open_match_invite_code: string | null;
  review_id: string | null;
  slots: BookingSlot[];
  addons: BookingAddon[];
}

interface JoinedMatch {
  matchId: string;
  title: string;
  inviteCode: string;
  matchStatus: string;
  participantStatus: string;
  amountPaidSatang: number;
  withdrawDeadlineAt: string;
  bookingStartAt: string;
  bookingEndAt: string;
  venueName: string;
  venueDistrict: string;
  hostName: string;
  courtNames: string[];
}

type FilterTab = "UPCOMING" | "JOINED_MATCHES" | "ALL";

const BOOKING_STATUS_CONFIG: Record<
  string,
  { label: string; variant: BadgeVariant }
> = {
  HOLD: { label: "รอชำระเงิน", variant: "warning" },
  CONFIRMED: { label: "ยืนยันแล้ว", variant: "success" },
  CHECKED_IN: { label: "เช็กอินแล้ว", variant: "default" },
  COMPLETED: { label: "ใช้งานเสร็จสิ้น", variant: "secondary" },
  CANCELLED: { label: "ยกเลิกแล้ว", variant: "destructive" },
  CANCELLED_BY_PLAYER: { label: "ยกเลิกแล้ว", variant: "destructive" },
  CANCELLED_BY_VENUE: { label: "ยกเลิกแล้ว", variant: "destructive" },
  EXPIRED: { label: "หมดเวลาชำระ", variant: "destructive" },
  DISPUTED: { label: "อยู่ระหว่างตรวจสอบ", variant: "warning" },
};

const CANCELLATION_POLICY_LABELS: Record<string, string> = {
  STANDARD_24H: "ยกเลิกฟรีก่อน 24 ชม.",
  FLEXIBLE_6H: "ยกเลิกฟรีก่อน 6 ชม.",
  STRICT_48H: "ยกเลิกฟรีก่อน 48 ชม.",
  CREDIT_ONLY_12H: "คืนเครดิตก่อน 12 ชม.",
};

const SKILL_LEVEL_OPTIONS = [
  { value: "BG", label: "มือใหม่ (BG)" },
  { value: "N", label: "มือสมัครเล่น (N)" },
  { value: "S", label: "มือกลาง (S)" },
  { value: "P", label: "มือแข็ง (P)" },
  { value: "C", label: "มือแข่งขัน (C)" },
] as const;

const UPCOMING_STATUSES = new Set(["HOLD", "CONFIRMED", "CHECKED_IN"]);
const VALID_POLICIES = new Set<CancellationPolicyCode>([
  "FLEXIBLE_6H",
  "STANDARD_24H",
  "STRICT_48H",
  "CREDIT_ONLY_12H",
]);

function normalizePolicy(code: string): CancellationPolicyCode {
  if (VALID_POLICIES.has(code as CancellationPolicyCode)) {
    return code as CancellationPolicyCode;
  }
  return "STANDARD_24H";
}

function isUpcomingBooking(b: MyBooking): boolean {
  return (
    UPCOMING_STATUSES.has(b.status) &&
    new Date(b.booking_end_at).getTime() > Date.now()
  );
}

function getBookingStatusMeta(status: string): {
  label: string;
  variant: BadgeVariant;
} {
  return (
    BOOKING_STATUS_CONFIG[status] ?? {
      label: "รอดำเนินการ",
      variant: "secondary",
    }
  );
}

function getCancellationPolicyLabel(code: string): string {
  return CANCELLATION_POLICY_LABELS[code] ?? "ตามเงื่อนไขของสนาม";
}

function formatThaiDate(iso: string): string {
  return new Date(iso).toLocaleDateString("th-TH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatThaiTimeRange(startIso: string, endIso: string): string {
  const opts: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  const start = new Date(startIso).toLocaleTimeString("th-TH", opts);
  const end = new Date(endIso).toLocaleTimeString("th-TH", opts);
  return `${start} – ${end} น.`;
}

function formatHoldRemaining(
  expiresAtIso: string | null,
  nowMs: number
): { label: string; expired: boolean } | null {
  if (!expiresAtIso) return null;
  const diffSec = Math.floor(
    (new Date(expiresAtIso).getTime() - nowMs) / 1000
  );
  if (diffSec <= 0) {
    return { label: "หมดเวลาชำระแล้ว", expired: true };
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `เหลือเวลาชำระ ${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} น.`,
    expired: false,
  };
}

function computeSuggestedSplitBaht(
  totalPaidSatang: number,
  maxJoiners: number
): number {
  const totalPlayers = Math.max(2, maxJoiners + 1);
  const rawBaht = Math.ceil(totalPaidSatang / 100 / totalPlayers);
  return Math.max(10, rawBaht);
}

function StarRatingInput({
  label,
  value,
  onChange,
  size = "md",
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  size?: "md" | "lg";
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            aria-label={`${label} ${star} ดาว`}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Star
              className={`${size === "lg" ? "size-5" : "size-4"} ${
                star <= value ? "fill-primary text-primary" : "text-border"
              }`}
            />
          </button>
        ))}
        <span className="ml-1 w-6 text-right text-xs font-semibold tabular-nums text-muted-foreground">
          {value}/5
        </span>
      </div>
    </div>
  );
}

export default function MyBookingsPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bookings, setBookings] = useState<MyBooking[]>([]);
  const [joinedMatches, setJoinedMatches] = useState<JoinedMatch[]>([]);
  const [creditBalanceSatang, setCreditBalanceSatang] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<FilterTab>("UPCOMING");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [message, setMessage] = useState<{
    text: string;
    variant: "default" | "success" | "destructive";
  } | null>(null);
  const requestIdRef = useRef(0);

  // Expanded Check-in QR Dialog state
  const [qrDialogBooking, setQrDialogBooking] = useState<MyBooking | null>(
    null
  );

  // HOLD Payment Recovery Dialog state
  const [paymentBooking, setPaymentBooking] = useState<MyBooking | null>(null);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Cancel Confirmation Dialog state
  const [cancelBooking, setCancelBooking] = useState<MyBooking | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Create Open Match Dialog state
  const [matchBooking, setMatchBooking] = useState<MyBooking | null>(null);
  const [matchTitle, setMatchTitle] = useState(
    "ก๊วนตีแบดสนุกๆ มือใหม่–มือสมัครเล่น"
  );
  const [skillLevelMin, setSkillLevelMin] = useState("BG");
  const [skillLevelMax, setSkillLevelMax] = useState("N");
  const [visibility, setVisibility] = useState<"PUBLIC" | "LINK_ONLY">(
    "PUBLIC"
  );
  const [maxJoiners, setMaxJoiners] = useState(3);
  const [priceBaht, setPriceBaht] = useState(120);
  const [priceManuallyEdited, setPriceManuallyEdited] = useState(false);
  const [matchNotes, setMatchNotes] = useState("");
  const [matchSubmitting, setMatchSubmitting] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  // Verified Review Dialog state
  const [reviewBooking, setReviewBooking] = useState<MyBooking | null>(null);
  const [overallRating, setOverallRating] = useState(5);
  const [courtQualityRating, setCourtQualityRating] = useState(5);
  const [lightingRating, setLightingRating] = useState(5);
  const [cleanlinessRating, setCleanlinessRating] = useState(5);
  const [serviceRating, setServiceRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  const openLoginModal = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent("courtbook:open-auth", {
        detail: {
          mode: "login",
          reason: "เข้าสู่ระบบเพื่อดูประวัติการจองและตั๋ว QR ของคุณ",
        },
      })
    );
  }, []);

  const loadBookings = useCallback(async (showSkeleton = true) => {
    const reqId = ++requestIdRef.current;
    if (showSkeleton) setLoading(true);
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      const meJson = meRes.ok ? await meRes.json() : { user: null };
      if (reqId !== requestIdRef.current) return;

      const nextUser: AuthUser | null = meJson.user ?? null;
      setUser(nextUser);

      if (!nextUser) {
        setBookings([]);
        setJoinedMatches([]);
        setCreditBalanceSatang(0);
        setMessage(null);
        return;
      }

      const res = await fetch("/api/v1/bookings", { cache: "no-store" });
      if (reqId !== requestIdRef.current) return;

      if (res.status === 401) {
        setUser(null);
        setBookings([]);
        setJoinedMatches([]);
        setCreditBalanceSatang(0);
        return;
      }
      const json = await res.json();
      if (reqId !== requestIdRef.current) return;
      setBookings(json.bookings ?? []);
      setJoinedMatches(json.joinedMatches ?? []);
      setCreditBalanceSatang(Number(json.creditBalanceSatang ?? 0));
      setNowMs(Date.now());
    } catch {
      if (reqId !== requestIdRef.current) return;
      setMessage({
        text: "ไม่สามารถโหลดรายการจองได้ กรุณาลองใหม่อีกครั้ง",
        variant: "destructive",
      });
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadBookings(true);
    const onAuthChanged = () => {
      loadBookings(true);
    };
    window.addEventListener("courtbook:auth-changed", onAuthChanged);
    return () => {
      window.removeEventListener("courtbook:auth-changed", onAuthChanged);
    };
  }, [loadBookings]);

  const hasActiveHold = useMemo(
    () =>
      bookings.some((b) => b.status === "HOLD" && Boolean(b.hold_expires_at)) ||
      Boolean(paymentBooking?.hold_expires_at),
    [bookings, paymentBooking]
  );

  useEffect(() => {
    if (!hasActiveHold) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveHold]);

  const upcomingCount = useMemo(
    () => bookings.filter((b) => isUpcomingBooking(b)).length,
    [bookings]
  );

  const visibleBookings = useMemo(() => {
    if (activeTab === "UPCOMING") {
      return bookings.filter((b) => isUpcomingBooking(b));
    }
    return bookings;
  }, [bookings, activeTab]);

  const unreviewedCompletedBookings = useMemo(
    () => bookings.filter((b) => b.status === "COMPLETED" && !b.review_id),
    [bookings]
  );

  const cancelPreview = useMemo(() => {
    if (!cancelBooking) return null;
    const evaluation = evaluateCancellation({
      policy: normalizePolicy(cancelBooking.cancellation_policy_snapshot),
      initiatedBy: "PLAYER",
      totalPaidSatang: cancelBooking.total_paid_satang,
      bookingStartAt: new Date(cancelBooking.booking_start_at),
      rescheduleCount: cancelBooking.reschedule_count ?? 0,
      now: new Date(nowMs),
    });
    return evaluation;
  }, [cancelBooking, nowMs]);

  async function handleCopyText(
    key: string,
    text: string,
    toastTitle: string,
    toastDescription?: string
  ) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      emitToast({
        variant: "success",
        title: toastTitle,
        description: toastDescription,
      });
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch {
      emitToast({
        variant: "destructive",
        title: "ไม่สามารถคัดลอกข้อความอัตโนมัติได้",
        description: "กรุณาคัดลอกข้อความด้วยตนเอง",
      });
    }
  }

  function handleCopyInviteLink(booking: MyBooking) {
    const inviteCode = booking.open_match_invite_code;
    const baseUrl =
      typeof window !== "undefined" ? window.location.origin : "";
    const inviteUrl = inviteCode
      ? `${baseUrl}/matches?invite=${encodeURIComponent(inviteCode)}`
      : `${baseUrl}/matches`;
    const copyPayload = inviteCode
      ? `ชวนตีแบดที่ ${booking.venue_name} (${formatThaiDate(booking.booking_start_at)} ${formatThaiTimeRange(booking.booking_start_at, booking.booking_end_at)}) รหัสก๊วน: ${inviteCode} เข้าร่วมได้ที่ ${inviteUrl}`
      : inviteUrl;

    void handleCopyText(
      `invite-${booking.id}`,
      copyPayload,
      "คัดลอกลิงก์ชวนเพื่อนแล้ว",
      inviteCode ? `รหัสชวนเพื่อน: ${inviteCode}` : "ส่งลิงก์ให้เพื่อนได้เลย"
    );
  }

  function openPaymentModal(booking: MyBooking) {
    setPaymentBooking(booking);
    setPaymentError(null);
  }

  async function handleConfirmPayment() {
    if (!paymentBooking || !paymentBooking.gateway_charge_id) return;
    setPaymentSubmitting(true);
    setPaymentError(null);
    try {
      const res = await fetch("/api/webhooks/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gatewayChargeId: paymentBooking.gateway_charge_id,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const errMsg = json.error?.message ?? "ยืนยันการชำระเงินไม่สำเร็จ";
        setPaymentError(errMsg);
        emitToast({
          variant: "destructive",
          title: "ยืนยันการชำระเงินไม่สำเร็จ",
          description: errMsg,
        });
      } else {
        const code = paymentBooking.booking_code;
        setPaymentBooking(null);
        emitToast({
          variant: "success",
          title: "ยืนยันการชำระเงินสำเร็จ",
          description: `ใบจอง ${code} พร้อมใช้งานแล้ว แสดง QR Code หน้าสนามเพื่อเช็กอิน`,
        });
        await loadBookings(false);
      }
    } catch {
      const errMsg = "ไม่สามารถเชื่อมต่อระบบชำระเงินได้ กรุณาลองใหม่อีกครั้ง";
      setPaymentError(errMsg);
      emitToast({
        variant: "destructive",
        title: "เกิดข้อผิดพลาดเครือข่าย",
        description: errMsg,
      });
    } finally {
      setPaymentSubmitting(false);
    }
  }

  function openCancelModal(booking: MyBooking) {
    setNowMs(Date.now());
    setCancelBooking(booking);
    setCancelError(null);
  }

  async function handleConfirmCancel() {
    if (!cancelBooking) return;
    setCancelSubmitting(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/v1/bookings/${cancelBooking.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "ผู้เล่นขอยกเลิกผ่านระบบ" }),
      });
      const json = await res.json();
      if (!res.ok) {
        const errMsg = json.error?.message ?? "ยกเลิกการจองไม่สำเร็จ";
        setCancelError(errMsg);
        emitToast({
          variant: "destructive",
          title: "ยกเลิกการจองไม่สำเร็จ",
          description: errMsg,
        });
      } else {
        const reasonTh = json.evaluation?.reasonTh ?? "";
        const bookingCode = cancelBooking.booking_code;
        setCancelBooking(null);
        emitToast({
          variant: "success",
          title: `ยกเลิกใบจอง ${bookingCode} สำเร็จ`,
          description: reasonTh || "ระบบดำเนินการยกเลิกและปล่อยคอร์ทเรียบร้อยแล้ว",
        });
        await loadBookings(false);
      }
    } catch {
      const errMsg = "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง";
      setCancelError(errMsg);
      emitToast({
        variant: "destructive",
        title: "ยกเลิกการจองไม่สำเร็จ",
        description: errMsg,
      });
    } finally {
      setCancelSubmitting(false);
    }
  }

  function openMatchModal(booking: MyBooking) {
    const defaultJoiners = 3;
    setMatchBooking(booking);
    setMatchTitle(`ก๊วนตีแบด ${booking.venue_name}`);
    setSkillLevelMin("BG");
    setSkillLevelMax("N");
    setVisibility("PUBLIC");
    setMaxJoiners(defaultJoiners);
    setPriceBaht(
      computeSuggestedSplitBaht(booking.total_paid_satang, defaultJoiners)
    );
    setPriceManuallyEdited(false);
    setMatchNotes("");
    setMatchError(null);
  }

  function handleMaxJoinersChange(nextValue: number) {
    const clamped = Number.isFinite(nextValue)
      ? Math.max(1, Math.min(20, Math.round(nextValue)))
      : 1;
    setMaxJoiners(clamped);
    if (matchBooking && !priceManuallyEdited) {
      setPriceBaht(
        computeSuggestedSplitBaht(matchBooking.total_paid_satang, clamped)
      );
    }
  }

  async function handleCreateMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!matchBooking) return;
    setMatchSubmitting(true);
    setMatchError(null);
    try {
      const res = await fetch("/api/v1/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: matchBooking.id,
          title: matchTitle.trim(),
          visibility,
          skillLevelMin,
          skillLevelMax,
          maxJoiners,
          pricePerPersonSatang: Math.round(priceBaht * 100),
          notes: matchNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const errMsg = json.error?.message ?? "เปิดก๊วนไม่สำเร็จ";
        setMatchError(errMsg);
        emitToast({
          variant: "destructive",
          title: "เปิดก๊วนไม่สำเร็จ",
          description: errMsg,
        });
      } else {
        setMatchBooking(null);
        emitToast({
          variant: "success",
          title: "เปิดก๊วนหารค่าคอร์ทสำเร็จ",
          description: `รหัสชวนเพื่อน: ${json.inviteCode}`,
        });
        await loadBookings(false);
      }
    } catch {
      const errMsg = "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง";
      setMatchError(errMsg);
      emitToast({
        variant: "destructive",
        title: "เปิดก๊วนไม่สำเร็จ",
        description: errMsg,
      });
    } finally {
      setMatchSubmitting(false);
    }
  }

  function openReviewModal(booking: MyBooking) {
    setReviewBooking(booking);
    setOverallRating(5);
    setCourtQualityRating(5);
    setLightingRating(5);
    setCleanlinessRating(5);
    setServiceRating(5);
    setReviewComment("");
    setReviewError(null);
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewBooking) return;
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      const res = await fetch("/api/v1/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: reviewBooking.id,
          overallRating,
          courtQualityRating,
          lightingRating,
          cleanlinessRating,
          serviceRating,
          comment: reviewComment.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const errMsg = json.error?.message ?? "บันทึกรีวิวไม่สำเร็จ";
        setReviewError(errMsg);
        emitToast({
          variant: "destructive",
          title: "บันทึกรีวิวไม่สำเร็จ",
          description: errMsg,
        });
      } else {
        const venueName = reviewBooking.venue_name;
        setReviewBooking(null);
        emitToast({
          variant: "success",
          title: "ขอบคุณสำหรับรีวิว",
          description: `บันทึกรีวิวสนาม ${venueName} เรียบร้อยแล้ว`,
        });
        await loadBookings(false);
      }
    } catch {
      const errMsg = "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง";
      setReviewError(errMsg);
      emitToast({
        variant: "destructive",
        title: "บันทึกรีวิวไม่สำเร็จ",
        description: errMsg,
      });
    } finally {
      setReviewSubmitting(false);
    }
  }

  const suggestedSplitBaht = matchBooking
    ? computeSuggestedSplitBaht(matchBooking.total_paid_satang, maxJoiners)
    : 120;

  return (
    <div className="space-y-6">
      {/* Header & Filter Tabs */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            การจองของฉัน
          </h1>
          <p className="text-sm text-muted-foreground">
            จัดการบัตรเข้าสนาม สแกน QR เช็กอิน เปิดก๊วนหารค่าคอร์ท
            และเขียนรีวิวหลังใช้งาน
          </p>
        </div>

        {user && (
          <div
            role="tablist"
            aria-label="กรองรายการจอง"
            className="inline-flex items-center gap-1 self-start rounded-lg border border-border bg-muted p-1"
          >
            {(
              [
                {
                  id: "UPCOMING" as const,
                  label: "กำลังจะมาถึง",
                  count: upcomingCount,
                },
                {
                  id: "JOINED_MATCHES" as const,
                  label: "ก๊วนที่เข้าร่วม",
                  count: joinedMatches.length,
                },
                {
                  id: "ALL" as const,
                  label: "ประวัติทั้งหมด",
                  count: bookings.length,
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "bg-card text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex min-w-5 items-center justify-center rounded-md px-1 text-[11px] tabular-nums ${
                      active
                        ? "bg-primary/10 text-primary"
                        : "bg-background text-muted-foreground"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Platform Credit Balance Banner */}
      {!loading && user && creditBalanceSatang > 0 && (
        <Card className="border-border bg-card p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Wallet className="size-5" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    เครดิตคงเหลือในระบบ
                  </p>
                  <Badge variant="success">Platform Credit</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  ยอดเครดิตจากการคืนสิทธิ์ตามนโยบายยกเลิก
                  พร้อมใช้งานสำหรับการจองในระบบ
                </p>
              </div>
            </div>
            <p className="text-xl font-bold tabular-nums text-primary sm:text-right">
              {formatBaht(creditBalanceSatang)}
            </p>
          </div>
        </Card>
      )}

      {/* Pending Review Banner */}
      {!loading && user && unreviewedCompletedBookings.length > 0 && (
        <Card className="border-border bg-card p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                <Star className="size-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  คุณมี {unreviewedCompletedBookings.length}{" "}
                  รายการที่ใช้งานเสร็จสิ้นและรอรีวิวสนาม
                </p>
                <p className="text-xs text-muted-foreground">
                  แบ่งปันประสบการณ์ที่{" "}
                  {unreviewedCompletedBookings[0].venue_name}{" "}
                  เพื่อช่วยผู้เล่นคนอื่นตัดสินใจ
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openReviewModal(unreviewedCompletedBookings[0])}
              className="self-start sm:self-auto"
            >
              <Star className="text-primary" />
              <span>เขียนรีวิวเลย</span>
            </Button>
          </div>
        </Card>
      )}

      {message && (
        <Alert variant={message.variant}>
          {message.variant === "success" ? (
            <CheckCircle2 />
          ) : message.variant === "destructive" ? (
            <AlertCircle />
          ) : (
            <Info />
          )}
          <AlertDescription>{message.text}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="grid gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="overflow-hidden">
              <div className="space-y-4 p-4 sm:p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="h-4 w-64" />
                  </div>
                  <Skeleton className="h-6 w-24" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-dashed border-border pt-4">
                  <Skeleton className="h-9 w-56" />
                  <div className="flex gap-2">
                    <Skeleton className="h-9 w-32" />
                    <Skeleton className="h-9 w-28" />
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : !user ? (
        <Card className="p-6">
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-primary">
              <Ticket className="size-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">
                เข้าสู่ระบบเพื่อดูการจองของคุณ
              </h2>
              <p className="text-sm text-muted-foreground">
                ตรวจสอบประวัติการจอง บัตรเข้าสนาม สแกน QR เช็กอิน
                และเปิดก๊วนหารค่าคอร์ทได้ทันที
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={openLoginModal}>
                <LogIn className="size-4" />
                <span>เข้าสู่ระบบ</span>
              </Button>
              <Link
                href="/"
                className={buttonVariants({ variant: "outline" })}
              >
                <Search className="size-4" />
                <span>ค้นหาสนาม</span>
              </Link>
            </div>
          </div>
        </Card>
      ) : activeTab === "JOINED_MATCHES" ? (
        joinedMatches.length === 0 ? (
          <Card className="border-dashed p-6">
            <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
              <div className="space-y-1">
                <Users className="mx-auto size-8 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">
                  ยังไม่มีก๊วน Open Match ที่คุณเข้าร่วม
                </p>
                <p className="text-xs text-muted-foreground">
                  เลือกเข้าร่วมก๊วนกับผู้เล่นคนอื่นได้จากหน้าหาก๊วนตีแบด
                </p>
              </div>
              <Link
                href="/matches"
                className={buttonVariants({ variant: "default" })}
              >
                <Users className="size-4" />
                <span>ดูก๊วนที่เปิดรับทั้งหมด</span>
              </Link>
            </div>
          </Card>
        ) : (
          <div className="grid gap-4">
            {joinedMatches.map((jm) => {
              const isConfirmed = jm.participantStatus === "CONFIRMED";
              return (
                <Card
                  key={jm.matchId}
                  className="overflow-hidden border-primary/40 bg-card"
                >
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={isConfirmed ? "success" : "warning"}>
                          <CheckCircle2 />
                          <span>
                            {isConfirmed ? "เข้าร่วมก๊วนแล้ว" : "รอชำระเงินเข้าก๊วน"}
                          </span>
                        </Badge>
                        <Badge variant="outline">
                          รหัสก๊วน: {jm.inviteCode}
                        </Badge>
                      </div>

                      <h2 className="text-lg font-semibold tracking-tight text-foreground">
                        {jm.title}
                      </h2>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Ticket className="size-3.5 shrink-0 text-primary" />
                          <span className="font-medium text-foreground">
                            {jm.venueName} ({jm.venueDistrict})
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="size-3.5 shrink-0 text-primary" />
                          <span className="font-medium text-foreground">
                            {formatThaiDate(jm.bookingStartAt)}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3.5 shrink-0 text-primary" />
                          <span className="tabular-nums font-medium text-foreground">
                            {formatThaiTimeRange(jm.bookingStartAt, jm.bookingEndAt)}
                          </span>
                        </span>
                      </div>

                      {jm.courtNames.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {jm.courtNames.map((court) => (
                            <Badge key={court} variant="secondary">
                              {court}
                            </Badge>
                          ))}
                        </div>
                      )}

                      <p className="text-xs text-muted-foreground">
                        ผู้จัดก๊วน (Host):{" "}
                        <span className="font-medium text-foreground">
                          {jm.hostName}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-row items-center justify-between gap-4 border-t border-border pt-4 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                      <div className="sm:text-right">
                        <p className="text-xs text-muted-foreground">
                          ค่าเข้าร่วมที่ชำระ
                        </p>
                        <p className="text-lg font-bold tabular-nums text-primary">
                          {formatBaht(jm.amountPaidSatang)}
                        </p>
                      </div>
                      <Link
                        href="/matches?tab=mine"
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        <Users className="size-4" />
                        <span>ดูรายชื่อ / จัดการก๊วน</span>
                      </Link>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : bookings.length === 0 ? (
        <Card className="border-dashed p-6">
          <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="space-y-1">
              <Ticket className="mx-auto size-8 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                ยังไม่มีรายการจองคอร์ท
              </p>
              <p className="text-xs text-muted-foreground">
                เลือกสนามที่ต้องการจากหน้าหลักเพื่อเริ่มต้นจองคอร์ทแบบเรียลไทม์
              </p>
            </div>
            <Link href="/" className={buttonVariants({ variant: "default" })}>
              <Search className="size-4" />
              <span>ค้นหาสนามเพื่อจองคอร์ท</span>
            </Link>
          </div>
        </Card>
      ) : visibleBookings.length === 0 ? (
        <Card className="border-dashed p-6">
          <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="space-y-1">
              <Ticket className="mx-auto size-8 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                ไม่มีรายการจองที่กำลังจะมาถึง
              </p>
              <p className="text-xs text-muted-foreground">
                คุณสามารถดูรายการจองที่ผ่านมาหรือที่ยกเลิกแล้วได้ในแท็บประวัติทั้งหมด
              </p>
            </div>
            <Button variant="outline" onClick={() => setActiveTab("ALL")}>
              ดูประวัติทั้งหมด ({bookings.length})
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4">
          {visibleBookings.map((b) => {
            const statusMeta = getBookingStatusMeta(b.status);
            const isInactive = [
              "CANCELLED",
              "CANCELLED_BY_PLAYER",
              "CANCELLED_BY_VENUE",
              "EXPIRED",
            ].includes(b.status);
            const holdInfo =
              b.status === "HOLD"
                ? formatHoldRemaining(b.hold_expires_at, nowMs)
                : null;
            const codeCopyId = `code-${b.id}`;
            const qrCopyId = `qr-${b.id}`;
            const inviteCopyId = `invite-${b.id}`;
            const showCheckinQr = Boolean(b.qr_data_url) && !isInactive;

            return (
              <Card
                key={b.id}
                className="overflow-hidden border-border bg-card"
              >
                {/* E-Ticket Top Section */}
                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={statusMeta.variant}>
                        {statusMeta.label}
                      </Badge>
                      {holdInfo && (
                        <Badge
                          variant={holdInfo.expired ? "destructive" : "warning"}
                        >
                          <Clock />
                          <span className="tabular-nums">{holdInfo.label}</span>
                        </Badge>
                      )}
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <ShieldCheck className="size-3.5 shrink-0 text-primary" />
                        <span>
                          {getCancellationPolicyLabel(
                            b.cancellation_policy_snapshot
                          )}
                        </span>
                      </span>
                    </div>

                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                      {b.venue_name}
                    </h2>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="size-3.5 shrink-0 text-primary" />
                        <span className="font-medium text-foreground">
                          {formatThaiDate(b.booking_start_at)}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5 shrink-0 text-primary" />
                        <span className="tabular-nums font-medium text-foreground">
                          {formatThaiTimeRange(
                            b.booking_start_at,
                            b.booking_end_at
                          )}
                        </span>
                      </span>
                    </div>

                    {/* Booked Court Numbers & Time Ranges */}
                    {b.slots && b.slots.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {b.slots.map((slot, idx) => (
                          <span
                            key={`${slot.courtName}-${slot.startAt}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-1 text-xs text-foreground"
                          >
                            <LayoutGrid className="size-3.5 shrink-0 text-primary" />
                            <span className="font-medium">
                              {slot.courtName}
                            </span>
                            <span className="tabular-nums text-muted-foreground">
                              {formatThaiTimeRange(slot.startAt, slot.endAt)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Booked Add-ons */}
                    {b.addons && b.addons.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {b.addons.map((addon, idx) => (
                          <span
                            key={`${addon.name}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground"
                          >
                            <Package className="size-3.5 shrink-0 text-primary" />
                            <span className="font-medium text-foreground">
                              {addon.name} x{addon.quantity}
                            </span>
                            <span className="tabular-nums">
                              ({formatBaht(addon.subtotalSatang)})
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right Side: Price Block + Scannable QR Code Block */}
                  <div className="flex shrink-0 flex-row items-center justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="flex flex-col items-start gap-1 sm:items-end sm:text-right">
                      <span className="text-xs text-muted-foreground">
                        ยอดชำระสุทธิ
                      </span>
                      <span
                        className={`text-xl font-bold tabular-nums ${
                          isInactive ? "text-muted-foreground" : "text-primary"
                        }`}
                      >
                        {formatBaht(b.total_paid_satang)}
                      </span>
                      {b.discount_satang > 0 && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          ส่วนลด {formatBaht(b.discount_satang)}
                        </span>
                      )}
                    </div>

                    {showCheckinQr && b.qr_data_url && (
                      <div className="flex flex-col items-center gap-1 rounded-lg border border-border bg-background p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={b.qr_data_url}
                          alt={`QR Code เช็กอิน ${b.booking_code}`}
                          className="size-24 rounded-md bg-white p-1"
                        />
                        <button
                          type="button"
                          onClick={() => setQrDialogBooking(b)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Maximize2 className="size-3" />
                          <span>ขยาย QR</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* E-Ticket Perforation Stub: Codes & Actions */}
                <div className="flex flex-col gap-4 border-t border-dashed border-border bg-muted/40 p-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
                  {/* Booking Code & QR Check-in Token with 1-Click Copy */}
                  <div className="flex w-full min-w-0 flex-col gap-2 lg:w-auto lg:flex-1">
                    <div className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2 text-xs sm:w-fit">
                      <div className="flex min-w-0 items-center gap-2">
                        <Ticket className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                          รหัสจอง
                        </span>
                        <span className="break-all font-mono font-semibold text-foreground">
                          {b.booking_code}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText(
                            codeCopyId,
                            b.booking_code,
                            "คัดลอกรหัสจองแล้ว",
                            b.booking_code
                          )
                        }
                        aria-label={`คัดลอกรหัสจอง ${b.booking_code}`}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {copiedKey === codeCopyId ? (
                          <>
                            <Check className="size-3.5 shrink-0 text-primary" />
                            <span className="text-primary">คัดลอกแล้ว</span>
                          </>
                        ) : (
                          <>
                            <Copy className="size-3.5 shrink-0" />
                            <span>คัดลอก</span>
                          </>
                        )}
                      </button>
                    </div>

                    {b.checkin_qr_token && (
                      <div className="w-full space-y-1 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2 sm:max-w-md">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-muted-foreground">
                            <QrCode className="size-3.5 shrink-0 text-primary" />
                            <span>รหัสเช็กอิน</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(
                                qrCopyId,
                                b.checkin_qr_token!,
                                "คัดลอกรหัสเช็กอินแล้ว",
                                b.checkin_qr_token!
                              )
                            }
                            aria-label={`คัดลอกรหัสเช็กอิน ${b.checkin_qr_token}`}
                            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {copiedKey === qrCopyId ? (
                              <>
                                <Check className="size-3.5 shrink-0" />
                                <span>คัดลอกแล้ว</span>
                              </>
                            ) : (
                              <>
                                <Copy className="size-3.5 shrink-0" />
                                <span>คัดลอก</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="break-all font-mono text-xs font-semibold text-foreground">
                          {b.checkin_qr_token}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {b.status === "HOLD" && b.gateway_charge_id && (
                      <Button onClick={() => openPaymentModal(b)}>
                        <QrCode />
                        <span>ชำระเงิน / ดู QR</span>
                      </Button>
                    )}

                    {b.status === "CONFIRMED" && !b.open_match_id && (
                      <Button
                        variant="secondary"
                        onClick={() => openMatchModal(b)}
                      >
                        <Users />
                        <span>เปิดก๊วน / หารค่าคอร์ท</span>
                      </Button>
                    )}

                    {b.status === "CONFIRMED" && b.open_match_id && (
                      <>
                        <Badge variant="outline" className="h-10 px-4">
                          <Users className="text-primary" />
                          <span>
                            เปิดก๊วนแล้ว
                            {b.open_match_invite_code
                              ? ` (${b.open_match_invite_code})`
                              : ""}
                          </span>
                        </Badge>
                        <Button
                          variant="secondary"
                          onClick={() => handleCopyInviteLink(b)}
                        >
                          {copiedKey === inviteCopyId ? (
                            <>
                              <Check className="text-primary" />
                              <span>คัดลอกลิงก์แล้ว</span>
                            </>
                          ) : (
                            <>
                              <Link2 />
                              <span>คัดลอกลิงก์ชวนเพื่อน</span>
                            </>
                          )}
                        </Button>
                      </>
                    )}

                    {b.status === "COMPLETED" && !b.review_id && (
                      <Button
                        variant="outline"
                        onClick={() => openReviewModal(b)}
                      >
                        <Star className="text-primary" />
                        <span>เขียนรีวิวสนาม</span>
                      </Button>
                    )}

                    {b.status === "COMPLETED" && b.review_id && (
                      <Badge variant="success" className="h-10 px-4">
                        <CheckCircle2 />
                        <span>รีวิวแล้ว</span>
                      </Badge>
                    )}

                    {["HOLD", "CONFIRMED"].includes(b.status) && (
                      <Button
                        variant="outline"
                        onClick={() => openCancelModal(b)}
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <X />
                        <span>ยกเลิกการจอง</span>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Expanded Check-in QR Code Dialog */}
      <Dialog
        open={Boolean(qrDialogBooking)}
        onOpenChange={(open) => {
          if (!open) setQrDialogBooking(null);
        }}
      >
        {qrDialogBooking && qrDialogBooking.qr_data_url && (
          <DialogContent className="max-w-sm space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <QrCode className="size-5 text-primary" />
                <span>E-Ticket QR เช็กอิน</span>
              </DialogTitle>
              <DialogDescription>
                แสดง QR Code นี้ให้เจ้าหน้าที่หน้าสนามสแกนเพื่อเข้าใช้งานคอร์ท
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-center">
              <div className="rounded-lg border border-border bg-muted/40 p-4 text-left text-xs space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {qrDialogBooking.venue_name}
                </p>
                <p className="text-muted-foreground">
                  {formatThaiDate(qrDialogBooking.booking_start_at)} ·{" "}
                  {formatThaiTimeRange(
                    qrDialogBooking.booking_start_at,
                    qrDialogBooking.booking_end_at
                  )}
                </p>
                {qrDialogBooking.slots.length > 0 && (
                  <p className="font-medium text-foreground">
                    คอร์ท:{" "}
                    {qrDialogBooking.slots
                      .map(
                        (s) =>
                          `${s.courtName} (${formatThaiTimeRange(s.startAt, s.endAt)})`
                      )
                      .join(", ")}
                  </p>
                )}
              </div>

              <div className="flex flex-col items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDialogBooking.qr_data_url}
                  alt={`QR Code เช็กอิน ${qrDialogBooking.booking_code}`}
                  className="size-56 rounded-lg border border-border bg-white p-2"
                />
                <p className="font-mono text-xs font-semibold text-foreground">
                  {qrDialogBooking.booking_code}
                </p>
                {qrDialogBooking.checkin_qr_token && (
                  <p className="break-all font-mono text-[11px] text-muted-foreground">
                    {qrDialogBooking.checkin_qr_token}
                  </p>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setQrDialogBooking(null)}
                className="w-full"
              >
                ปิดหน้าต่าง
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* HOLD Booking Payment Recovery Dialog */}
      <Dialog
        open={Boolean(paymentBooking)}
        onOpenChange={(open) => {
          if (!open && !paymentSubmitting) setPaymentBooking(null);
        }}
      >
        {paymentBooking && (
          <DialogContent className="max-w-sm space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <QrCode className="size-5 text-primary" />
                <span>ชำระเงินค่าจองคอร์ท</span>
              </DialogTitle>
              <DialogDescription>
                สแกนพร้อมเพย์ QR เพื่อยืนยันใบจอง {paymentBooking.booking_code}
              </DialogDescription>
            </DialogHeader>

            {paymentError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{paymentError}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {paymentBooking.venue_name}
                </span>
                {(() => {
                  const holdInfo = formatHoldRemaining(
                    paymentBooking.hold_expires_at,
                    nowMs
                  );
                  if (!holdInfo) return null;
                  return (
                    <Badge
                      variant={holdInfo.expired ? "destructive" : "warning"}
                    >
                      <Clock />
                      <span className="tabular-nums">{holdInfo.label}</span>
                    </Badge>
                  );
                })()}
              </div>
              <p className="text-muted-foreground">
                {formatThaiDate(paymentBooking.booking_start_at)} ·{" "}
                {formatThaiTimeRange(
                  paymentBooking.booking_start_at,
                  paymentBooking.booking_end_at
                )}
              </p>
              {paymentBooking.slots.length > 0 && (
                <p className="font-medium text-foreground">
                  {paymentBooking.slots
                    .map(
                      (s) =>
                        `${s.courtName} (${formatThaiTimeRange(s.startAt, s.endAt)})`
                    )
                    .join(", ")}
                </p>
              )}
            </div>

            <div className="flex flex-col items-center gap-4 py-2 text-center">
              {paymentBooking.payment_qr_data_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={paymentBooking.payment_qr_data_url}
                  alt={`พร้อมเพย์ QR ${paymentBooking.booking_code}`}
                  className="size-48 rounded-lg border border-border bg-white p-2"
                />
              ) : (
                <div className="flex size-48 items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 p-4 text-xs text-muted-foreground">
                  ไม่พบภาพ QR พร้อมเพย์
                </div>
              )}

              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">ยอดชำระสุทธิ</p>
                <p className="text-xl font-bold tabular-nums text-primary">
                  {formatBaht(paymentBooking.total_paid_satang)}
                </p>
              </div>
            </div>

            <DialogFooter className="pt-0 sm:flex-col">
              <Button
                size="lg"
                disabled={paymentSubmitting}
                onClick={handleConfirmPayment}
                className="w-full"
              >
                {paymentSubmitting ? (
                  <>
                    <Loader2 className="animate-spin" />
                    <span>กำลังยืนยันการชำระเงิน...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 />
                    <span>จำลองจ่ายเงินสำเร็จ (Sandbox)</span>
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                disabled={paymentSubmitting}
                onClick={() => setPaymentBooking(null)}
                className="w-full"
              >
                ปิดหน้าต่าง
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* Cancel Confirmation Dialog with Live Refund Preview */}
      <Dialog
        open={Boolean(cancelBooking)}
        onOpenChange={(open) => {
          if (!open && !cancelSubmitting) setCancelBooking(null);
        }}
      >
        {cancelBooking && cancelPreview && (
          <DialogContent className="max-w-md space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-5 shrink-0" />
                <span>ยืนยันการยกเลิกการจอง</span>
              </DialogTitle>
              <DialogDescription>
                {cancelBooking.venue_name} · รหัสจอง{" "}
                {cancelBooking.booking_code}
              </DialogDescription>
            </DialogHeader>

            {cancelError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{cancelError}</AlertDescription>
              </Alert>
            )}

            {/* Refund Preview Box */}
            {cancelBooking.status === "HOLD" ? (
              <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    สถานะการชำระเงิน
                  </span>
                  <Badge variant="warning">ยังไม่ได้ชำระเงิน</Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    ยอดคืนเงิน
                  </span>
                  <span className="text-base font-bold tabular-nums text-foreground">
                    {formatBaht(0)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  ใบจองนี้ยังอยู่ในช่วงรอชำระเงิน
                  การยกเลิกจะปล่อยคอร์ทที่ล็อกไว้ทันทีโดยไม่มีค่าใช้จ่าย
                </p>
              </div>
            ) : (
              <div className="space-y-4 rounded-lg border border-border bg-muted/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    ยอดที่จะได้รับคืน
                  </span>
                  <span
                    className={`text-xl font-bold tabular-nums ${
                      cancelPreview.refundSatang > 0
                        ? "text-primary"
                        : "text-destructive"
                    }`}
                  >
                    {formatBaht(cancelPreview.refundSatang)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                  <span className="text-xs text-muted-foreground">
                    ช่องทางการคืนเงิน
                  </span>
                  {cancelPreview.refundMethod === "CASH" ? (
                    <Badge variant="success">คืนเงินสด</Badge>
                  ) : cancelPreview.refundMethod === "PLATFORM_CREDIT" ? (
                    <Badge variant="warning">คืนเป็นเครดิตในระบบ</Badge>
                  ) : (
                    <Badge variant="destructive">ไม่สามารถคืนเงินได้ ฿0</Badge>
                  )}
                </div>

                <div className="space-y-1 border-t border-border pt-2 text-xs">
                  <p className="font-medium text-foreground">
                    เงื่อนไข:{" "}
                    {getCancellationPolicyLabel(
                      cancelBooking.cancellation_policy_snapshot
                    )}
                  </p>
                  {cancelPreview.allowed && (
                    <p className="text-muted-foreground">
                      {cancelPreview.reasonTh}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Open Match Warning */}
            {cancelBooking.open_match_id && (
              <Alert variant="warning">
                <AlertTriangle />
                <AlertTitle>คำเตือน: ใบจองนี้มีก๊วน Open Match</AlertTitle>
                <AlertDescription className="text-xs">
                  การยกเลิกจะยุบก๊วน Open Match และคืนเงินเพื่อนทุกคน 100%
                </AlertDescription>
              </Alert>
            )}

            {!cancelPreview.allowed && cancelBooking.status !== "HOLD" && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription className="text-xs">
                  {cancelPreview.reasonTh}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button
                variant="outline"
                disabled={cancelSubmitting}
                onClick={() => setCancelBooking(null)}
              >
                เก็บการจองไว้
              </Button>
              <Button
                variant="destructive"
                disabled={
                  cancelSubmitting ||
                  (cancelBooking.status !== "HOLD" && !cancelPreview.allowed)
                }
                onClick={handleConfirmCancel}
              >
                {cancelSubmitting ? (
                  <>
                    <Loader2 className="animate-spin" />
                    <span>กำลังยกเลิกการจอง...</span>
                  </>
                ) : (
                  <>
                    <X />
                    <span>ยืนยันยกเลิกการจอง</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* Upgraded Open Match Creation Dialog */}
      <Dialog
        open={Boolean(matchBooking)}
        onOpenChange={(open) => {
          if (!open && !matchSubmitting) setMatchBooking(null);
        }}
      >
        {matchBooking && (
          <DialogContent className="max-w-lg">
            <form onSubmit={handleCreateMatch} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Users className="size-5 text-primary" />
                  <span>เปิดก๊วนหารค่าคอร์ท ({matchBooking.booking_code})</span>
                </DialogTitle>
                <DialogDescription>
                  คุณจ่ายค่าคอร์ทล็อกสนามแล้ว
                  ผู้ที่กดเข้าร่วมจะชำระเงินส่วนแบ่งผ่านระบบ
                  และระบบจะโอนเงินรวมคืนให้คุณหลังจบแมตช์
                </DialogDescription>
              </DialogHeader>

              {matchError && (
                <Alert variant="destructive">
                  <AlertCircle />
                  <AlertDescription>{matchError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="match-title">ชื่อก๊วน</Label>
                  <Input
                    id="match-title"
                    value={matchTitle}
                    onChange={(e) => setMatchTitle(e.target.value)}
                    minLength={3}
                    maxLength={120}
                    required
                    disabled={matchSubmitting}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="match-skill-min">ระดับฝีมือขั้นต่ำ</Label>
                    <Select
                      id="match-skill-min"
                      value={skillLevelMin}
                      onChange={(e) => setSkillLevelMin(e.target.value)}
                      disabled={matchSubmitting}
                    >
                      {SKILL_LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="match-skill-max">ระดับฝีมือสูงสุด</Label>
                    <Select
                      id="match-skill-max"
                      value={skillLevelMax}
                      onChange={(e) => setSkillLevelMax(e.target.value)}
                      disabled={matchSubmitting}
                    >
                      {SKILL_LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="match-visibility">การมองเห็นก๊วน</Label>
                  <Select
                    id="match-visibility"
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as "PUBLIC" | "LINK_ONLY")
                    }
                    disabled={matchSubmitting}
                  >
                    <option value="PUBLIC">
                      สาธารณะ — แสดงในหน้าหาก๊วนให้ทุกคนเข้าร่วมได้
                    </option>
                    <option value="LINK_ONLY">
                      เฉพาะผู้มีลิงก์/รหัสชวนเพื่อน (Private Link)
                    </option>
                  </Select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="match-max-joiners">รับเพิ่ม (คน)</Label>
                    <Input
                      id="match-max-joiners"
                      type="number"
                      min={1}
                      max={20}
                      value={maxJoiners}
                      onChange={(e) =>
                        handleMaxJoinersChange(Number(e.target.value))
                      }
                      disabled={matchSubmitting}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="match-price">ค่าเข้าต่อคน (บาท)</Label>
                    <Input
                      id="match-price"
                      type="number"
                      min={10}
                      value={priceBaht}
                      onChange={(e) => {
                        setPriceManuallyEdited(true);
                        setPriceBaht(Number(e.target.value));
                      }}
                      disabled={matchSubmitting}
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2 text-xs">
                  <span className="text-muted-foreground">
                    แนะนำหารเท่ากัน (ค่าคอร์ท{" "}
                    {formatBaht(matchBooking.total_paid_satang)} ÷{" "}
                    {maxJoiners + 1} คน):{" "}
                    <strong className="font-semibold tabular-nums text-foreground">
                      ฿{suggestedSplitBaht}/คน
                    </strong>
                  </span>
                  {priceBaht !== suggestedSplitBaht && (
                    <button
                      type="button"
                      onClick={() => {
                        setPriceBaht(suggestedSplitBaht);
                        setPriceManuallyEdited(false);
                      }}
                      className="cursor-pointer font-medium text-primary hover:underline"
                    >
                      ใช้ราคาแนะนำ
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="match-notes">
                    หมายเหตุเพิ่มเติม (ยี่ห้อลูกแบด / กติกา)
                  </Label>
                  <textarea
                    id="match-notes"
                    rows={2}
                    maxLength={400}
                    value={matchNotes}
                    onChange={(e) => setMatchNotes(e.target.value)}
                    disabled={matchSubmitting}
                    placeholder="เช่น ใช้ลูก RSL Silver หารค่าลูกตามจริง ตีคู่สลับวนทุกเกม..."
                    className="flex w-full rounded-lg border border-input bg-background px-4 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={matchSubmitting}
                  onClick={() => setMatchBooking(null)}
                >
                  ยกเลิก
                </Button>
                <Button type="submit" disabled={matchSubmitting}>
                  {matchSubmitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      <span>กำลังสร้างก๊วน...</span>
                    </>
                  ) : (
                    <span>
                      {visibility === "PUBLIC"
                        ? "สร้างก๊วนสาธารณะ"
                        : "สร้างก๊วนแบบลิงก์ชวนเพื่อน"}
                    </span>
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>

      {/* Verified Review Modal */}
      <Dialog
        open={Boolean(reviewBooking)}
        onOpenChange={(open) => {
          if (!open && !reviewSubmitting) setReviewBooking(null);
        }}
      >
        {reviewBooking && (
          <DialogContent>
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Star className="size-5 text-primary" />
                  <span>เขียนรีวิวสนาม</span>
                </DialogTitle>
                <DialogDescription>
                  {reviewBooking.venue_name} · รหัสจอง{" "}
                  {reviewBooking.booking_code}
                </DialogDescription>
              </DialogHeader>

              {reviewError && (
                <Alert variant="destructive">
                  <AlertCircle />
                  <AlertDescription>{reviewError}</AlertDescription>
                </Alert>
              )}

              <div className="rounded-lg border border-border bg-secondary/50 p-4">
                <StarRatingInput
                  label="คะแนนโดยรวม (จำเป็น)"
                  value={overallRating}
                  onChange={setOverallRating}
                  size="lg"
                />
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-background p-4">
                <p className="text-xs font-semibold text-muted-foreground">
                  คะแนนย่อยแต่ละด้าน
                </p>
                <StarRatingInput
                  label="คุณภาพพื้นคอร์ท"
                  value={courtQualityRating}
                  onChange={setCourtQualityRating}
                />
                <StarRatingInput
                  label="แสงไฟในสนาม"
                  value={lightingRating}
                  onChange={setLightingRating}
                />
                <StarRatingInput
                  label="ความสะอาด"
                  value={cleanlinessRating}
                  onChange={setCleanlinessRating}
                />
                <StarRatingInput
                  label="การบริการของพนักงาน"
                  value={serviceRating}
                  onChange={setServiceRating}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="review-comment">
                  ความคิดเห็นเพิ่มเติม (ไม่เกิน 1,000 ตัวอักษร)
                </Label>
                <textarea
                  id="review-comment"
                  rows={3}
                  maxLength={1000}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="เล่าประสบการณ์การใช้งานสนาม เช่น พื้นยาง แสงไฟ แอร์ ที่จอดรถ..."
                  className="flex w-full rounded-lg border border-input bg-background px-4 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={reviewSubmitting}
                  onClick={() => setReviewBooking(null)}
                >
                  ยกเลิก
                </Button>
                <Button type="submit" disabled={reviewSubmitting}>
                  {reviewSubmitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      <span>กำลังส่งรีวิว...</span>
                    </>
                  ) : (
                    <span>ส่งรีวิวสนาม</span>
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
