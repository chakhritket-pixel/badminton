"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Fan,
  Landmark,
  Layers,
  Loader2,
  Lock,
  LogIn,
  Package,
  Phone,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Repeat,
  Save,
  Settings,
  ShieldCheck,
  Snowflake,
  Tag,
  Trash2,
  Unlock,
  User,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import { formatBaht } from "@/shared/money";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

type WorkspaceTab = "schedule" | "recurring" | "checkin" | "finance" | "settings";
type SurfaceType =
  | "BWF_RUBBER"
  | "STANDARD_RUBBER"
  | "PARQUET_WOOD"
  | "CONCRETE";

interface AuthUser {
  userId: string;
  globalRole: "PLAYER" | "PARTNER" | "ADMIN";
  displayName: string;
  email?: string | null;
}

interface Membership {
  venue_id: string;
  venue_name: string;
  role: "OWNER" | "STAFF";
}

interface CellBookingInfo {
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  playerName: string;
  playerPhone: string | null;
  totalPaidSatang: number;
  checkedInAt: string | null;
  addons: { name: string; quantity: number }[];
}

interface AvailabilitySlotCell {
  startTime: string;
  endTime: string;
  status: "AVAILABLE" | "HOLD" | "BOOKED" | "BLOCKED" | "PAST";
  priceSatang: number;
  ruleName: string;
  reservationId?: string;
  reservationType?: string;
  walkinNote?: string | null;
  bookingInfo?: CellBookingInfo;
}

interface CourtAvailabilityRow {
  courtId: string;
  courtCode: string;
  displayName: string;
  surface: string;
  hasAircon: boolean;
  courtCategory: string;
  cells: AvailabilitySlotCell[];
}

interface UpcomingOnlineBooking {
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  playerName: string;
  playerPhone: string | null;
  startTime: string;
  endTime: string;
  courtNames: string[];
  totalPaidSatang: number;
  checkedInAt: string | null;
  addons: { name: string; quantity: number }[];
}

interface RecurringBlockItem {
  id: string;
  courtId: string;
  courtCode: string;
  courtDisplayName: string;
  title: string;
  contactPhone: string | null;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  effectiveFrom: string;
  effectiveUntil: string;
}

interface VenueCourtSetting {
  id: string;
  courtCode: string;
  displayName: string;
  surface: string;
  hasAircon: boolean;
  courtCategory: string;
  sortOrder: number;
  isActive: boolean;
}

interface PricingRuleSetting {
  id: string;
  courtCategory: string;
  ruleName: string;
  appliesToHoliday: boolean;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  pricePerHourSatang: number;
  priority: number;
  isActive: boolean;
}

interface VenueAddonSetting {
  id: string;
  name: string;
  unitLabel: string;
  priceSatang: number;
  isActive: boolean;
}

interface StaffMemberSetting {
  membershipId: string;
  userId: string;
  role: "OWNER" | "STAFF";
  displayName: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
}

interface OwnerSettingsPayload {
  courts: VenueCourtSetting[];
  pricingRules: PricingRuleSetting[];
  addons: VenueAddonSetting[];
  staffMembers: StaffMemberSetting[];
}

interface OwnerScheduleResponse {
  venue: {
    id: string;
    slug: string;
    name: string;
    slotStepMinutes: 30 | 60;
    minBookingMinutes: number;
    cancellationPolicy: string;
  };
  dateStr: string;
  isClosed: boolean;
  timeHeaders: { startTime: string; endTime: string }[];
  courts: CourtAvailabilityRow[];
  venueStatus: string;
  venueRole: "OWNER" | "STAFF" | "ADMIN";
  upcomingOnlineBookings: UpcomingOnlineBooking[];
  recurringBlocks: RecurringBlockItem[];
  settings?: OwnerSettingsPayload;
}

interface SelectedBlockedSlot {
  courtId: string;
  courtName: string;
  dateStr: string;
  startTime: string;
  endTime: string;
  spanStartTime: string;
  spanEndTime: string;
  reservationId: string;
  reservationType?: string;
  walkinNote?: string | null;
}

interface SelectedBookingSlot {
  courtName: string;
  dateStr: string;
  spanStartTime: string;
  spanEndTime: string;
  cellStatus: "BOOKED" | "HOLD";
  bookingInfo: CellBookingInfo;
}

interface FinanceData {
  summary: {
    grossSatang: number;
    gpSatang: number;
    netSatang: number;
    confirmedCount: number;
  };
  payouts: {
    id: string;
    batch_date: string;
    total_amount_satang: number;
    status: string;
    gateway_transfer_id: string | null;
  }[];
}

const WEEKDAY_OPTIONS: { day: number; label: string }[] = [
  { day: 1, label: "จ." },
  { day: 2, label: "อ." },
  { day: 3, label: "พ." },
  { day: 4, label: "พฤ." },
  { day: 5, label: "ศ." },
  { day: 6, label: "ส." },
  { day: 0, label: "อา." },
];

const SURFACE_OPTIONS: { value: SurfaceType; label: string }[] = [
  { value: "BWF_RUBBER", label: "พื้นยาง BWF" },
  { value: "STANDARD_RUBBER", label: "พื้นยางมาตรฐาน" },
  { value: "PARQUET_WOOD", label: "พื้นไม้ปาร์เกต์" },
  { value: "CONCRETE", label: "พื้นปูน" },
];

const WALKIN_DURATION_HOURS = [1, 2, 3] as const;

function getBangkokDateStr(offsetDays = 0): string {
  return new Date(Date.now() + 7 * 3600 * 1000 + offsetDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const ts = Date.UTC(y, m - 1, d) + deltaDays * 86_400_000;
  return new Date(ts).toISOString().slice(0, 10);
}

function timeToMinutes(t: string): number {
  const [hh, mm] = t.split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0;
  return hh * 60 + mm;
}

function minutesToTime(totalMinutes: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, totalMinutes));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function addHoursToTime(startTime: string, hours: number): string {
  const startMin = timeToMinutes(startTime);
  const nextMin = Math.min(23 * 60 + 30, startMin + hours * 60);
  return minutesToTime(nextMin);
}

function formatThaiCheckInTime(isoStr: string | null): string {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  const bkk = new Date(d.getTime() + 7 * 3600 * 1000);
  return `${bkk.toISOString().slice(11, 16)} น.`;
}

function formatWeekdays(days: number[]): string {
  const ordered = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d));
  return ordered
    .map((d) => WEEKDAY_OPTIONS.find((w) => w.day === d)?.label ?? "")
    .filter(Boolean)
    .join(" ");
}

function getRoleLabel(role: "OWNER" | "STAFF"): string {
  return role === "OWNER" ? "เจ้าของสนาม" : "พนักงานหน้าสนาม";
}

function getSurfaceLabel(surface: string): string {
  if (surface === "BWF_RUBBER") return "พื้นยาง BWF";
  if (surface === "STANDARD_RUBBER") return "พื้นยางมาตรฐาน";
  if (surface === "PARQUET_WOOD") return "พื้นไม้ปาร์เกต์";
  if (surface === "CONCRETE") return "พื้นปูน";
  return surface;
}

function getBlockTypeLabel(reservationType?: string): string {
  if (reservationType === "RECURRING_BLOCK") return "ก๊วนประจำ";
  if (reservationType === "MAINTENANCE") return "ปิดปรับปรุง";
  return "Walk-in";
}

function getBookingStatusMeta(status: string): {
  label: string;
  variant: "success" | "warning" | "secondary" | "destructive" | "default";
} {
  if (status === "CHECKED_IN") {
    return { label: "เช็กอินแล้ว", variant: "default" };
  }
  if (status === "CONFIRMED") {
    return { label: "ยืนยันแล้ว (รอเช็กอิน)", variant: "success" };
  }
  if (status === "HOLD") {
    return { label: "รอชำระเงิน", variant: "warning" };
  }
  if (status === "COMPLETED") {
    return { label: "ใช้งานเสร็จสิ้น", variant: "secondary" };
  }
  return { label: status, variant: "secondary" };
}

function getPayoutStatusMeta(status: string): {
  label: string;
  variant: "success" | "warning" | "destructive" | "secondary";
} {
  if (status === "PAID" || status === "COMPLETED") {
    return { label: "โอนแล้ว", variant: "success" };
  }
  if (status === "PENDING") {
    return { label: "รอโอนเงิน", variant: "warning" };
  }
  if (status === "PROCESSING") {
    return { label: "กำลังดำเนินการ", variant: "secondary" };
  }
  if (status === "FAILED") {
    return { label: "โอนไม่สำเร็จ", variant: "destructive" };
  }
  return { label: "รอดำเนินการ", variant: "secondary" };
}

function openOwnerAuthDialog() {
  window.dispatchEvent(
    new CustomEvent("courtbook:open-auth", {
      detail: {
        mode: "login",
        reason: "เข้าสู่ระบบด้วยบัญชีเจ้าของสนามหรือพนักงานเพื่อจัดการสนาม",
      },
    })
  );
}

export default function OwnerPortalPage() {
  const [todayBkk] = useState(() => getBangkokDateStr(0));
  const [defaultUntilBkk] = useState(() => getBangkokDateStr(28));

  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("schedule");

  // Live schedule + owner workspace state
  const [scheduleDate, setScheduleDate] = useState(todayBkk);
  const [scheduleData, setScheduleData] =
    useState<OwnerScheduleResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  // Quick / Custom Walk-in Dialog state
  const [walkinDialogOpen, setWalkinDialogOpen] = useState(false);
  const [walkinMode, setWalkinMode] = useState<"quick" | "custom">("quick");
  const [walkinCourtId, setWalkinCourtId] = useState("");
  const [walkinDate, setWalkinDate] = useState(todayBkk);
  const [walkinStartTime, setWalkinStartTime] = useState("19:00");
  const [walkinEndTime, setWalkinEndTime] = useState("20:00");
  const [walkinNote, setWalkinNote] = useState("");
  const [walkinDialogError, setWalkinDialogError] = useState<string | null>(
    null
  );

  // Blocked Slot Detail Dialog state
  const [blockedSlotDetail, setBlockedSlotDetail] =
    useState<SelectedBlockedSlot | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);

  // Online Booking Detail & 1-Click Check-in Dialog state
  const [bookingSlotDetail, setBookingSlotDetail] =
    useState<SelectedBookingSlot | null>(null);

  // Recurring group form + cancel confirmation state
  const [recurringCourtId, setRecurringCourtId] = useState("");
  const [recurringTitle, setRecurringTitle] = useState("");
  const [recurringContactPhone, setRecurringContactPhone] = useState("");
  const [recurringDays, setRecurringDays] = useState<number[]>([2, 4]);
  const [recurringStartTime, setRecurringStartTime] = useState("19:00");
  const [recurringEndTime, setRecurringEndTime] = useState("21:00");
  const [recurringFrom, setRecurringFrom] = useState(todayBkk);
  const [recurringUntil, setRecurringUntil] = useState(defaultUntilBkk);
  const [recurringToDelete, setRecurringToDelete] =
    useState<RecurringBlockItem | null>(null);

  // Check-in form state
  const [qrInput, setQrInput] = useState("");
  const [checkingInCode, setCheckingInCode] = useState<string | null>(null);

  // Finance state
  const [finance, setFinance] = useState<FinanceData | null>(null);
  const [financeError, setFinanceError] = useState<string | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);

  // Settings tab state (Owner only)
  const [newCourtCode, setNewCourtCode] = useState("");
  const [newCourtName, setNewCourtName] = useState("");
  const [newCourtSurface, setNewCourtSurface] =
    useState<SurfaceType>("STANDARD_RUBBER");
  const [newCourtAircon, setNewCourtAircon] = useState(false);

  const [pricingDrafts, setPricingDrafts] = useState<Record<string, string>>(
    {}
  );

  const [newAddonName, setNewAddonName] = useState("");
  const [newAddonUnit, setNewAddonUnit] = useState("ชิ้น");
  const [newAddonPriceBaht, setNewAddonPriceBaht] = useState("");

  const [staffEmail, setStaffEmail] = useState("");
  const [staffToRemove, setStaffToRemove] =
    useState<StaffMemberSetting | null>(null);

  // Busy states
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadMemberships = useCallback(async () => {
    setAuthLoading(true);
    try {
      const r = await fetch("/api/auth/me");
      const d = await r.json();
      setUser(d.user ?? null);
      const list: Membership[] = d.venueMemberships ?? [];
      setMemberships(list);
      setSelectedVenueId((prev) => {
        if (prev && list.some((m) => m.venue_id === prev)) return prev;
        return list[0]?.venue_id ?? "";
      });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMemberships();
    const onAuthChanged = () => {
      loadMemberships();
    };
    window.addEventListener("courtbook:auth-changed", onAuthChanged);
    return () =>
      window.removeEventListener("courtbook:auth-changed", onAuthChanged);
  }, [loadMemberships]);

  const fetchOwnerSchedule = useCallback(
    async (venueId: string, date: string) => {
      if (!venueId) return;
      setScheduleLoading(true);
      setScheduleError(null);
      try {
        const res = await fetch(
          `/api/v1/owner/schedule?venueId=${encodeURIComponent(venueId)}&date=${encodeURIComponent(date)}`
        );
        const data = await res.json();
        if (!res.ok) {
          setScheduleError(
            data.error?.message ?? "ไม่สามารถโหลดตารางสนามได้ กรุณาลองใหม่"
          );
          setScheduleData(null);
          return;
        }
        const typed = data as OwnerScheduleResponse;
        setScheduleData(typed);

        const courtList = typed.courts ?? [];
        setRecurringCourtId((prev) => {
          if (prev && courtList.some((c) => c.courtId === prev)) return prev;
          return courtList[0]?.courtId ?? "";
        });

        if (typed.settings?.pricingRules) {
          const drafts: Record<string, string> = {};
          for (const rule of typed.settings.pricingRules) {
            drafts[rule.id] = String(Math.round(rule.pricePerHourSatang / 100));
          }
          setPricingDrafts(drafts);
        }
      } catch {
        setScheduleError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อโหลดตารางสนามได้");
      } finally {
        setScheduleLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!selectedVenueId) return;
    fetchOwnerSchedule(selectedVenueId, scheduleDate);
  }, [selectedVenueId, scheduleDate, fetchOwnerSchedule]);

  const currentMembership = memberships.find(
    (m) => m.venue_id === selectedVenueId
  );
  const activeRole = currentMembership?.role ?? null;
  const isOwner = activeRole === "OWNER" || user?.globalRole === "ADMIN";
  const isStaff = !isOwner;

  useEffect(() => {
    if (!selectedVenueId || !activeRole) {
      setFinance(null);
      setFinanceError(null);
      setFinanceLoading(false);
      return;
    }

    // Strict RBAC guard: STAFF must never call /api/v1/owner/finance (avoids 403 noise)
    if (!isOwner) {
      setFinance(null);
      setFinanceError(null);
      setFinanceLoading(false);
      return;
    }

    let cancelled = false;
    setFinance(null);
    setFinanceError(null);
    setFinanceLoading(true);

    fetch(`/api/v1/owner/finance?venueId=${selectedVenueId}`)
      .then(async (r) => {
        const json = await r.json();
        if (cancelled) return;
        if (!r.ok) {
          setFinanceError(
            json.error?.message ?? "ไม่สามารถโหลดข้อมูลการเงินของสนามนี้ได้"
          );
        } else {
          setFinance(json);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFinanceError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อโหลดข้อมูลการเงินได้");
        }
      })
      .finally(() => {
        if (!cancelled) setFinanceLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedVenueId, activeRole, isOwner]);

  const courts = scheduleData?.courts ?? [];
  const upcomingBookings = scheduleData?.upcomingOnlineBookings ?? [];
  const recurringBlocks = scheduleData?.recurringBlocks ?? [];
  const venueStatus = scheduleData?.venueStatus;
  const ownerSettings = scheduleData?.settings;

  function openQuickWalkin(
    court: CourtAvailabilityRow,
    cell: AvailabilitySlotCell
  ) {
    setWalkinMode("quick");
    setWalkinCourtId(court.courtId);
    setWalkinDate(scheduleDate);
    setWalkinStartTime(cell.startTime);
    setWalkinEndTime(cell.endTime);
    setWalkinNote("");
    setWalkinDialogError(null);
    setWalkinDialogOpen(true);
  }

  function openCustomWalkin() {
    setWalkinMode("custom");
    setWalkinCourtId(courts[0]?.courtId ?? "");
    setWalkinDate(scheduleDate);
    setWalkinStartTime("19:00");
    setWalkinEndTime("21:00");
    setWalkinNote("");
    setWalkinDialogError(null);
    setWalkinDialogOpen(true);
  }

  function openBlockedSlotDetail(
    court: CourtAvailabilityRow,
    cell: AvailabilitySlotCell
  ) {
    if (!cell.reservationId) return;
    const matchingCells = court.cells.filter(
      (c) => c.reservationId === cell.reservationId
    );
    const spanStartTime = matchingCells[0]?.startTime ?? cell.startTime;
    const spanEndTime =
      matchingCells[matchingCells.length - 1]?.endTime ?? cell.endTime;

    setReleaseError(null);
    setBlockedSlotDetail({
      courtId: court.courtId,
      courtName: court.displayName,
      dateStr: scheduleDate,
      startTime: cell.startTime,
      endTime: cell.endTime,
      spanStartTime,
      spanEndTime,
      reservationId: cell.reservationId,
      reservationType: cell.reservationType,
      walkinNote: cell.walkinNote,
    });
  }

  function openBookingSlotDetail(
    court: CourtAvailabilityRow,
    cell: AvailabilitySlotCell
  ) {
    if (!cell.bookingInfo) return;
    const matchingCells = court.cells.filter(
      (c) =>
        (cell.reservationId && c.reservationId === cell.reservationId) ||
        c.bookingInfo?.bookingId === cell.bookingInfo?.bookingId
    );
    const spanStartTime = matchingCells[0]?.startTime ?? cell.startTime;
    const spanEndTime =
      matchingCells[matchingCells.length - 1]?.endTime ?? cell.endTime;

    setBookingSlotDetail({
      courtName: court.displayName,
      dateStr: scheduleDate,
      spanStartTime,
      spanEndTime,
      cellStatus: cell.status === "HOLD" ? "HOLD" : "BOOKED",
      bookingInfo: cell.bookingInfo,
    });
  }

  function toggleRecurringDay(day: number) {
    setRecurringDays((prev) => {
      if (prev.includes(day)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== day);
      }
      return [...prev, day];
    });
  }

  async function executeCheckIn(
    codeOrToken: string,
    opts?: { clearInput?: boolean; closeBookingDialog?: boolean }
  ) {
    const trimmed = codeOrToken.trim();
    if (!trimmed) return;
    setBusyAction("CHECK_IN");
    setCheckingInCode(trimmed);
    try {
      const res = await fetch("/api/v1/owner/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHECK_IN",
          venueId: selectedVenueId,
          qrTokenOrBookingCode: trimmed,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "เช็กอินไม่สำเร็จ",
          description: json.error?.message ?? "ไม่พบใบจองหรือสถานะไม่ถูกต้อง",
        });
        return;
      }

      if (json.alreadyCheckedIn) {
        emitToast({
          variant: "warning",
          title: `ใบจอง ${json.bookingCode} เช็กอินไปแล้ว`,
          description: "รายการนี้ถูกยืนยันเช็กอินก่อนหน้านี้แล้ว",
        });
      } else {
        emitToast({
          variant: "success",
          title: `เช็กอินใบจอง ${json.bookingCode} สำเร็จ`,
          description: "ลูกค้าสามารถเข้าใช้คอร์ทได้ทันที",
        });
      }

      if (opts?.clearInput) setQrInput("");
      if (opts?.closeBookingDialog) setBookingSlotDetail(null);
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
        description: "กรุณาลองเช็กอินใหม่อีกครั้ง",
      });
    } finally {
      setBusyAction(null);
      setCheckingInCode(null);
    }
  }

  async function handleWalkinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!walkinCourtId) {
      setWalkinDialogError("กรุณาเลือกคอร์ท");
      return;
    }
    if (walkinEndTime <= walkinStartTime) {
      setWalkinDialogError("เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น");
      return;
    }

    setBusyAction("WALK_IN");
    setWalkinDialogError(null);
    try {
      const res = await fetch("/api/v1/owner/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "WALK_IN",
          venueId: selectedVenueId,
          courtId: walkinCourtId,
          dateStr: walkinDate,
          startTime: walkinStartTime,
          endTime: walkinEndTime,
          note: walkinNote.trim() || "ลูกค้า Walk-in",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setWalkinDialogError(
          json.error?.message ?? "ไม่สามารถบันทึกคิว Walk-in ได้"
        );
        return;
      }

      const selectedCourtName =
        courts.find((c) => c.courtId === walkinCourtId)?.displayName ?? "คอร์ท";
      setWalkinDialogOpen(false);
      setWalkinNote("");
      emitToast({
        variant: "success",
        title: "บันทึกคิว Walk-in สำเร็จ",
        description: `${selectedCourtName} (${walkinStartTime}–${walkinEndTime} น.)`,
      });

      if (walkinDate === scheduleDate) {
        await fetchOwnerSchedule(selectedVenueId, scheduleDate);
      } else {
        setScheduleDate(walkinDate);
      }
    } catch {
      setWalkinDialogError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReleaseBlock() {
    if (!blockedSlotDetail) return;
    setBusyAction("RELEASE_BLOCK");
    setReleaseError(null);
    try {
      const res = await fetch("/api/v1/owner/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RELEASE_BLOCK",
          venueId: selectedVenueId,
          reservationId: blockedSlotDetail.reservationId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setReleaseError(
          json.error?.message ?? "ไม่สามารถปลดล็อกคอร์ทได้ กรุณาลองใหม่"
        );
        return;
      }

      const releasedLabel = `${blockedSlotDetail.courtName} (${blockedSlotDetail.spanStartTime}–${blockedSlotDetail.spanEndTime} น.)`;
      setBlockedSlotDetail(null);
      emitToast({
        variant: "success",
        title: "ปลดล็อกคอร์ทสำเร็จ",
        description: `${releasedLabel} กลับมาเปิดรับจองแล้ว`,
      });
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      setReleaseError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRecurring(e: React.FormEvent) {
    e.preventDefault();
    if (recurringDays.length === 0) {
      emitToast({
        variant: "destructive",
        title: "กรุณาเลือกวันในสัปดาห์",
        description: "ต้องเลือกอย่างน้อย 1 วันเพื่อสร้างตารางก๊วนประจำ",
      });
      return;
    }
    if (recurringEndTime <= recurringStartTime) {
      emitToast({
        variant: "destructive",
        title: "ช่วงเวลาไม่ถูกต้อง",
        description: "เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น",
      });
      return;
    }

    setBusyAction("RECURRING_BLOCK");
    try {
      const res = await fetch("/api/v1/owner/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RECURRING_BLOCK",
          venueId: selectedVenueId,
          courtId: recurringCourtId,
          title: recurringTitle.trim() || "ก๊วนประจำรายเดือน",
          contactPhone: recurringContactPhone.trim() || undefined,
          daysOfWeek: recurringDays,
          startTime: recurringStartTime,
          endTime: recurringEndTime,
          effectiveFrom: recurringFrom,
          effectiveUntil: recurringUntil,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        emitToast({
          variant: "success",
          title: "สร้างตารางก๊วนประจำสำเร็จ",
          description: `กันช่วงเวลาล่วงหน้า ${json.slotsBlocked} รอบเรียบร้อยแล้ว`,
        });
        setRecurringTitle("");
        setRecurringContactPhone("");
        await fetchOwnerSchedule(selectedVenueId, scheduleDate);
      } else {
        emitToast({
          variant: "destructive",
          title: "สร้างตารางก๊วนประจำไม่สำเร็จ",
          description: json.error?.message ?? "ไม่สามารถสร้างตารางก๊วนประจำได้",
        });
      }
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
        description: "กรุณาลองใหม่อีกครั้ง",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDeleteRecurring() {
    if (!recurringToDelete) return;
    setBusyAction(`DELETE_RECURRING:${recurringToDelete.id}`);
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DELETE_RECURRING_BLOCK",
          venueId: selectedVenueId,
          recurringBlockId: recurringToDelete.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "ยกเลิกก๊วนประจำไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }

      const title = recurringToDelete.title;
      setRecurringToDelete(null);
      emitToast({
        variant: "success",
        title: `ยกเลิกก๊วน "${title}" เรียบร้อย`,
        description: `ปลดล็อกช่วงเวลาในอนาคตคืนแล้ว ${json.releasedCount ?? 0} รอบ`,
      });
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
        description: "กรุณาลองใหม่อีกครั้ง",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCheckInForm(e: React.FormEvent) {
    e.preventDefault();
    await executeCheckIn(qrInput, { clearInput: true });
  }

  // Settings mutations
  async function handleToggleCourt(court: VenueCourtSetting) {
    setBusyAction(`TOGGLE_COURT:${court.id}`);
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TOGGLE_COURT",
          venueId: selectedVenueId,
          courtId: court.id,
          isActive: !court.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "อัปเดตสถานะคอร์ทไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }
      emitToast({
        variant: "success",
        title: !court.isActive
          ? `เปิดใช้งาน ${court.displayName} แล้ว`
          : `ปิดปรับปรุง ${court.displayName} แล้ว`,
      });
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddCourt(e: React.FormEvent) {
    e.preventDefault();
    if (!newCourtCode.trim() || !newCourtName.trim()) {
      emitToast({
        variant: "destructive",
        title: "กรุณากรอกข้อมูลคอร์ทให้ครบ",
        description: "ระบุทั้งรหัสคอร์ทและชื่อคอร์ท",
      });
      return;
    }

    setBusyAction("ADD_COURT");
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADD_COURT",
          venueId: selectedVenueId,
          courtCode: newCourtCode.trim(),
          displayName: newCourtName.trim(),
          surface: newCourtSurface,
          hasAircon: newCourtAircon,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "เพิ่มคอร์ทไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาตรวจสอบข้อมูลแล้วลองใหม่",
        });
        return;
      }
      emitToast({
        variant: "success",
        title: `เพิ่มคอร์ท ${json.court?.displayName ?? newCourtName.trim()} สำเร็จ`,
      });
      setNewCourtCode("");
      setNewCourtName("");
      setNewCourtSurface("STANDARD_RUBBER");
      setNewCourtAircon(false);
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUpdatePricingRule(rule: PricingRuleSetting) {
    const raw = (pricingDrafts[rule.id] ?? "").trim();
    const parsedBaht = Number(raw);
    if (raw === "" || !Number.isFinite(parsedBaht) || parsedBaht < 0) {
      emitToast({
        variant: "destructive",
        title: "ราคาไม่ถูกต้อง",
        description: "กรุณาระบุราคาเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป",
      });
      return;
    }
    const satang = Math.round(parsedBaht * 100);

    setBusyAction(`UPDATE_PRICE:${rule.id}`);
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_PRICING_RULE",
          venueId: selectedVenueId,
          ruleId: rule.id,
          pricePerHourSatang: satang,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "บันทึกราคาไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }
      emitToast({
        variant: "success",
        title: "บันทึกราคาคอร์ทเรียบร้อย",
        description: `${rule.ruleName}: ${formatBaht(satang)}/ชม.`,
      });
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddAddon(e: React.FormEvent) {
    e.preventDefault();
    const rawPrice = newAddonPriceBaht.trim();
    const parsedBaht = Number(rawPrice);
    if (!newAddonName.trim() || !newAddonUnit.trim()) {
      emitToast({
        variant: "destructive",
        title: "กรุณากรอกชื่อและหน่วยบริการเสริม",
      });
      return;
    }
    if (rawPrice === "" || !Number.isFinite(parsedBaht) || parsedBaht < 0) {
      emitToast({
        variant: "destructive",
        title: "ราคาไม่ถูกต้อง",
        description: "กรุณาระบุราคาเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป",
      });
      return;
    }

    setBusyAction("ADD_ADDON");
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADD_ADDON",
          venueId: selectedVenueId,
          name: newAddonName.trim(),
          unitLabel: newAddonUnit.trim(),
          priceSatang: Math.round(parsedBaht * 100),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "เพิ่มบริการเสริมไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }
      emitToast({
        variant: "success",
        title: `เพิ่ม "${newAddonName.trim()}" เรียบร้อยแล้ว`,
      });
      setNewAddonName("");
      setNewAddonUnit("ชิ้น");
      setNewAddonPriceBaht("");
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleAddon(addon: VenueAddonSetting) {
    setBusyAction(`TOGGLE_ADDON:${addon.id}`);
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TOGGLE_ADDON",
          venueId: selectedVenueId,
          addonId: addon.id,
          isActive: !addon.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "อัปเดตสถานะบริการเสริมไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }
      emitToast({
        variant: "success",
        title: !addon.isActive
          ? `เปิดขาย "${addon.name}" แล้ว`
          : `ซ่อน "${addon.name}" ชั่วคราวแล้ว`,
      });
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleInviteStaff(e: React.FormEvent) {
    e.preventDefault();
    const email = staffEmail.trim();
    if (!email) return;
    setBusyAction("INVITE_STAFF");
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "INVITE_STAFF",
          venueId: selectedVenueId,
          email,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "เพิ่มพนักงานไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาตรวจสอบอีเมลแล้วลองใหม่",
        });
        return;
      }
      emitToast({
        variant: "success",
        title: "เพิ่มพนักงานหน้าสนามเรียบร้อย",
        description: `${json.staff?.displayName ?? email} มีสิทธิ์จัดการตารางและเช็กอินแล้ว`,
      });
      setStaffEmail("");
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmRemoveStaff() {
    if (!staffToRemove) return;
    setBusyAction(`REMOVE_STAFF:${staffToRemove.userId}`);
    try {
      const res = await fetch("/api/v1/owner/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REMOVE_STAFF",
          venueId: selectedVenueId,
          userId: staffToRemove.userId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        emitToast({
          variant: "destructive",
          title: "ลบสิทธิ์พนักงานไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }
      const name = staffToRemove.displayName;
      setStaffToRemove(null);
      emitToast({
        variant: "success",
        title: `ยกเลิกสิทธิ์พนักงาน "${name}" แล้ว`,
      });
      await fetchOwnerSchedule(selectedVenueId, scheduleDate);
    } catch {
      emitToast({
        variant: "destructive",
        title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
      });
    } finally {
      setBusyAction(null);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Card>
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-4 w-40" />
            </div>
            <Skeleton className="h-10 w-64" />
          </CardContent>
        </Card>
        <div className="grid grid-cols-5 gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-72" />
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
              <Building2 className="size-6" />
            </div>
            <div className="max-w-md space-y-2">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                ระบบจัดการสนามแบดมินตัน
              </h1>
              <p className="text-sm text-muted-foreground">
                เข้าสู่ระบบด้วยบัญชีเจ้าของสนามหรือพนักงานหน้าสนาม เพื่อดูตารางคอร์ทแบบเรียลไทม์ ลงคิว Walk-in เช็กอินลูกค้า และตรวจสอบการเงิน
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <Button type="button" onClick={openOwnerAuthDialog}>
                <LogIn className="size-4" />
                เข้าสู่ระบบ
              </Button>
              <Link
                href="/owner/register"
                className={buttonVariants({ variant: "outline" })}
              >
                <Plus className="size-4" />
                ลงทะเบียนเปิดสนามใหม่
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (memberships.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
              <Building2 className="size-6" />
            </div>
            <div className="max-w-md space-y-2">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                ยังไม่มีสนามที่ผูกกับบัญชีนี้
              </h1>
              <p className="text-sm text-muted-foreground">
                บัญชี{" "}
                <strong className="font-semibold text-foreground">
                  {user.displayName}
                </strong>{" "}
                ยังไม่มีสิทธิ์จัดการสนาม คุณสามารถลงทะเบียนเปิดสนามใหม่ หรือเข้าสู่ระบบด้วยบัญชีเจ้าของสนามหรือพนักงานได้
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <Link
                href="/owner/register"
                className={buttonVariants({ variant: "default" })}
              >
                <Plus className="size-4" />
                ลงทะเบียนเปิดสนามใหม่
              </Link>
              <Button
                type="button"
                variant="outline"
                onClick={openOwnerAuthDialog}
              >
                <LogIn className="size-4" />
                เข้าสู่ระบบบัญชีอื่น
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const tabs: {
    id: WorkspaceTab;
    label: string;
    icon: typeof CalendarDays;
    locked?: boolean;
  }[] = [
    { id: "schedule", label: "ตารางวันนี้", icon: CalendarDays },
    { id: "recurring", label: "ก๊วนประจำ", icon: Repeat },
    { id: "checkin", label: "เช็กอิน", icon: QrCode },
    {
      id: "finance",
      label: "การเงิน",
      icon: Wallet,
      locked: isStaff,
    },
    {
      id: "settings",
      label: "ตั้งค่าสนาม",
      icon: Settings,
      locked: isStaff,
    },
  ];

  const selectedWalkinCourt = courts.find((c) => c.courtId === walkinCourtId);
  const currentWalkinDurationMin =
    timeToMinutes(walkinEndTime) - timeToMinutes(walkinStartTime);
  const pendingCheckinCount = upcomingBookings.filter(
    (b) => b.bookingStatus === "CONFIRMED"
  ).length;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Top Venue Selector Bar with Role Badge */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                จัดการหน้างานสนาม
              </h1>
              {currentMembership && (
                <Badge
                  variant={
                    currentMembership.role === "OWNER" ? "default" : "secondary"
                  }
                >
                  <ShieldCheck className="size-3" />
                  {getRoleLabel(currentMembership.role)}
                </Badge>
              )}
              {venueStatus === "PENDING_REVIEW" && (
                <Badge variant="warning">รอตรวจสอบ</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              เลือกสนามเพื่อจัดการตารางคอร์ท ลงคิว Walk-in ก๊วนประจำ เช็กอินลูกค้า และตั้งค่าสนาม
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 sm:min-w-60">
              <Building2 className="size-4 shrink-0 text-muted-foreground" />
              <Select
                aria-label="เลือกสนามที่ต้องการจัดการ"
                value={selectedVenueId}
                onChange={(e) => setSelectedVenueId(e.target.value)}
              >
                {memberships.map((m) => (
                  <option key={m.venue_id} value={m.venue_id}>
                    {m.venue_name}
                  </option>
                ))}
              </Select>
            </div>
            <Link
              href="/owner/register"
              className={buttonVariants({
                variant: "outline",
                size: "sm",
                className: "whitespace-nowrap",
              })}
            >
              <Plus className="size-4" />
              เพิ่มสนาม
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Pending Review / Non-Active Venue Notice */}
      {venueStatus === "PENDING_REVIEW" && (
        <Alert variant="warning">
          <AlertTriangle className="size-4" />
          <AlertTitle>สนามนี้ยังอยู่ในสถานะรอตรวจสอบ (PENDING_REVIEW)</AlertTitle>
          <AlertDescription>
            สนามจะยังไม่แสดงให้ลูกค้าค้นหาและจองออนไลน์จนกว่าทีมงานจะอนุมัติข้อมูลและ KYC ระหว่างนี้คุณสามารถตั้งค่าคอร์ท ราคา บริการเสริม และเตรียมพร้อมหน้างานไว้ล่วงหน้าได้ทันที
          </AlertDescription>
        </Alert>
      )}

      {venueStatus === "SUSPENDED" && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>สนามถูกระงับการเปิดรับจองชั่วคราว</AlertTitle>
          <AlertDescription>
            กรุณาติดต่อทีมงานเพื่อตรวจสอบสถานะบัญชีสนามของคุณ
          </AlertDescription>
        </Alert>
      )}

      {/* 5 Workspace Tabs */}
      <div
        role="tablist"
        aria-label="เมนูจัดการสนาม"
        className="grid grid-cols-5 gap-1 rounded-lg border border-border bg-card p-1 sm:gap-2 sm:p-2"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 rounded-md px-1 py-2 text-[11px] font-medium transition-colors cursor-pointer sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ${
                isActive
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Icon className="size-4 shrink-0" />
              <span className="inline-flex items-center gap-1 whitespace-nowrap leading-none">
                {tab.label}
                {tab.locked && <Lock className="size-3 shrink-0 opacity-80" />}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ตารางวันนี้ (Interactive Live Court Schedule) */}
      {activeTab === "schedule" && (
        <div className="space-y-4">
          {/* Toolbar: Date Stepper, Refresh, Custom Walk-in, Legend */}
          <Card>
            <CardContent className="space-y-4 p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setScheduleDate((prev) => shiftDateStr(prev, -1))
                    }
                  >
                    <ChevronLeft className="size-4" />
                    วันก่อน
                  </Button>

                  <div className="flex items-center">
                    <Label htmlFor="schedule-date" className="sr-only">
                      เลือกวันที่ดูตาราง
                    </Label>
                    <Input
                      id="schedule-date"
                      type="date"
                      value={scheduleDate}
                      onChange={(e) => {
                        if (e.target.value) setScheduleDate(e.target.value);
                      }}
                      className="w-40"
                    />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setScheduleDate((prev) => shiftDateStr(prev, 1))
                    }
                  >
                    วันถัดไป
                    <ChevronRight className="size-4" />
                  </Button>

                  {scheduleDate !== todayBkk && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setScheduleDate(todayBkk)}
                    >
                      วันนี้
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={scheduleLoading}
                    onClick={() =>
                      fetchOwnerSchedule(selectedVenueId, scheduleDate)
                    }
                  >
                    <RefreshCw
                      className={`size-4 ${scheduleLoading ? "animate-spin" : ""}`}
                    />
                    รีเฟรช
                  </Button>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={courts.length === 0}
                  onClick={openCustomWalkin}
                  className="w-full sm:w-auto"
                >
                  <Plus className="size-4" />
                  ลงคิว Walk-in แบบกำหนดเวลาเอง
                </Button>
              </div>

              {/* Compact Status Legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-primary/50 bg-card" />
                  ว่าง (แตะลงคิว Walk-in)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-emerald-300 bg-emerald-50" />
                  จองออนไลน์ (แตะดูข้อมูล/เช็กอิน)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-amber-300 bg-amber-50" />
                  รอชำระ (แตะดูรายละเอียด)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-zinc-300 bg-muted" />
                  Walk-in / ก๊วนประจำ (แตะปลดล็อก)
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Schedule Error */}
          {scheduleError && (
            <Alert variant="destructive">
              <XCircle className="size-4" />
              <AlertDescription>{scheduleError}</AlertDescription>
            </Alert>
          )}

          {/* Loading Skeleton */}
          {scheduleLoading && !scheduleData ? (
            <div className="space-y-4">
              {Array.from({ length: 2 }).map((_, idx) => (
                <Card key={idx}>
                  <CardHeader>
                    <Skeleton className="h-5 w-36" />
                    <Skeleton className="h-4 w-48" />
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                      {Array.from({ length: 12 }).map((__, i) => (
                        <Skeleton key={i} className="h-20 w-full" />
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : scheduleData?.isClosed ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-2 p-6 text-center">
                <Clock className="size-6 text-muted-foreground" />
                <p className="text-sm font-semibold text-foreground">
                  สนามปิดให้บริการในวันที่ {scheduleDate}
                </p>
                <p className="text-xs text-muted-foreground">
                  กรุณาเลือกวันอื่นเพื่อดูตารางคอร์ท
                </p>
              </CardContent>
            </Card>
          ) : courts.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-2 p-6 text-center">
                <CalendarDays className="size-6 text-muted-foreground" />
                <p className="text-sm font-semibold text-foreground">
                  ไม่พบคอร์ทที่เปิดใช้งานในสนามนี้
                </p>
                {isOwner && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab("settings")}
                  >
                    <Settings className="size-4" />
                    ไปตั้งค่าคอร์ท
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            /* Court Cards with Live Slot Grids */
            <div className="space-y-4">
              {courts.map((court) => {
                const availableCount = court.cells.filter(
                  (c) => c.status === "AVAILABLE"
                ).length;
                const totalCount = court.cells.length;

                return (
                  <Card key={court.courtId}>
                    <CardHeader className="pb-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="font-mono">
                            {court.courtCode}
                          </Badge>
                          <CardTitle className="text-base">
                            {court.displayName}
                          </CardTitle>
                          <Badge
                            variant={court.hasAircon ? "success" : "secondary"}
                          >
                            {court.hasAircon ? (
                              <Snowflake className="size-3" />
                            ) : (
                              <Fan className="size-3" />
                            )}
                            {court.hasAircon ? "แอร์" : "พัดลม"}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {getSurfaceLabel(court.surface)}
                          </span>
                        </div>
                        <span className="text-xs font-medium tabular-nums text-muted-foreground">
                          ว่าง {availableCount}/{totalCount} รอบ
                        </span>
                      </div>
                    </CardHeader>

                    <CardContent>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                        {court.cells.map((cell) => {
                          const timeRange = `${cell.startTime}–${cell.endTime}`;

                          if (cell.status === "AVAILABLE") {
                            return (
                              <button
                                key={`${court.courtId}-${cell.startTime}`}
                                type="button"
                                onClick={() => openQuickWalkin(court, cell)}
                                className="flex min-h-20 flex-col justify-between rounded-lg border border-border bg-card p-2 text-left transition-colors hover:border-primary hover:bg-primary/5 cursor-pointer"
                              >
                                <span className="text-xs font-semibold tabular-nums text-foreground">
                                  {timeRange}
                                </span>
                                <div className="space-y-1">
                                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                                    <Plus className="size-3" />
                                    ว่าง
                                  </span>
                                  <div className="text-[11px] tabular-nums text-muted-foreground">
                                    {formatBaht(cell.priceSatang)}
                                  </div>
                                </div>
                              </button>
                            );
                          }

                          if (cell.status === "BOOKED") {
                            const isCheckedIn =
                              cell.bookingInfo?.bookingStatus === "CHECKED_IN";
                            return (
                              <button
                                key={`${court.courtId}-${cell.startTime}`}
                                type="button"
                                onClick={() => openBookingSlotDetail(court, cell)}
                                className={`flex min-h-20 flex-col justify-between rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                                  isCheckedIn
                                    ? "border-primary/40 bg-primary/10 hover:border-primary"
                                    : "border-emerald-200 bg-emerald-50 hover:border-emerald-400"
                                }`}
                              >
                                <span className="text-xs font-semibold tabular-nums text-emerald-950">
                                  {timeRange}
                                </span>
                                <div className="min-w-0 space-y-1">
                                  <Badge
                                    variant={isCheckedIn ? "default" : "success"}
                                    className="px-1.5 py-0.5 text-[10px]"
                                  >
                                    {isCheckedIn ? "เช็กอินแล้ว" : "จองออนไลน์"}
                                  </Badge>
                                  <p className="truncate text-[11px] font-medium text-emerald-900">
                                    {cell.bookingInfo?.playerName ??
                                      formatBaht(cell.priceSatang)}
                                  </p>
                                </div>
                              </button>
                            );
                          }

                          if (cell.status === "HOLD") {
                            return (
                              <button
                                key={`${court.courtId}-${cell.startTime}`}
                                type="button"
                                onClick={() => openBookingSlotDetail(court, cell)}
                                className="flex min-h-20 flex-col justify-between rounded-lg border border-amber-200 bg-amber-50 p-2 text-left transition-colors hover:border-amber-400 cursor-pointer"
                              >
                                <span className="text-xs font-semibold tabular-nums text-amber-900">
                                  {timeRange}
                                </span>
                                <div className="min-w-0 space-y-1">
                                  <Badge
                                    variant="warning"
                                    className="px-1.5 py-0.5 text-[10px]"
                                  >
                                    รอชำระ
                                  </Badge>
                                  <p className="truncate text-[11px] text-amber-800">
                                    {cell.bookingInfo?.playerName ??
                                      formatBaht(cell.priceSatang)}
                                  </p>
                                </div>
                              </button>
                            );
                          }

                          if (cell.status === "PAST") {
                            return (
                              <div
                                key={`${court.courtId}-${cell.startTime}`}
                                aria-disabled="true"
                                className="flex min-h-20 flex-col justify-between rounded-lg border border-border/60 bg-muted/40 p-2 text-left opacity-60"
                              >
                                <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                                  {timeRange}
                                </span>
                                <span className="text-[11px] font-medium text-muted-foreground">
                                  ผ่านแล้ว
                                </span>
                              </div>
                            );
                          }

                          // BLOCKED (Walk-in / Recurring / Maintenance)
                          return (
                            <button
                              key={`${court.courtId}-${cell.startTime}`}
                              type="button"
                              onClick={() => openBlockedSlotDetail(court, cell)}
                              className="flex min-h-20 flex-col justify-between rounded-lg border border-zinc-300 bg-muted p-2 text-left transition-colors hover:border-foreground/40 hover:bg-secondary cursor-pointer"
                            >
                              <span className="text-xs font-semibold tabular-nums text-foreground">
                                {timeRange}
                              </span>
                              <div className="min-w-0 space-y-1">
                                <Badge
                                  variant="outline"
                                  className="px-1.5 py-0.5 text-[10px]"
                                >
                                  {getBlockTypeLabel(cell.reservationType)}
                                </Badge>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {cell.walkinNote || "กันคอร์ทหน้าสนาม"}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ก๊วนประจำ */}
      {activeTab === "recurring" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Repeat className="size-4 text-primary" />
                <CardTitle>ตั้งคิวก๊วนประจำล่วงหน้า</CardTitle>
              </div>
              <CardDescription>
                เลือกคอร์ท วันในสัปดาห์ และช่วงวันที่ ระบบจะกันเวลาทุกสัปดาห์ให้อัตโนมัติ
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRecurring} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="rec-title">ชื่อก๊วนประจำ</Label>
                    <Input
                      id="rec-title"
                      value={recurringTitle}
                      onChange={(e) => setRecurringTitle(e.target.value)}
                      placeholder="เช่น ก๊วนประจำรายเดือน (อังคาร/พฤหัส)"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rec-phone">เบอร์โทรติดต่อก๊วน (ถ้ามี)</Label>
                    <Input
                      id="rec-phone"
                      type="tel"
                      value={recurringContactPhone}
                      onChange={(e) => setRecurringContactPhone(e.target.value)}
                      placeholder="เช่น 081-234-5678"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rec-court">คอร์ท</Label>
                    {scheduleLoading && courts.length === 0 ? (
                      <Skeleton className="h-10 w-full" />
                    ) : (
                      <Select
                        id="rec-court"
                        value={recurringCourtId}
                        onChange={(e) => setRecurringCourtId(e.target.value)}
                      >
                        {courts.map((c) => (
                          <option key={c.courtId} value={c.courtId}>
                            {c.displayName} ({c.courtCode})
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label>วันในสัปดาห์</Label>
                    <div className="flex flex-wrap gap-1">
                      {WEEKDAY_OPTIONS.map((w) => {
                        const selected = recurringDays.includes(w.day);
                        return (
                          <button
                            key={w.day}
                            type="button"
                            onClick={() => toggleRecurringDay(w.day)}
                            className={`h-10 min-w-10 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
                              selected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-foreground hover:bg-muted"
                            }`}
                          >
                            {w.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rec-start">เวลาเริ่ม</Label>
                    <Input
                      id="rec-start"
                      type="time"
                      value={recurringStartTime}
                      onChange={(e) => setRecurringStartTime(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rec-end">เวลาสิ้นสุด</Label>
                    <Input
                      id="rec-end"
                      type="time"
                      value={recurringEndTime}
                      onChange={(e) => setRecurringEndTime(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rec-from">เริ่มตั้งแต่วันที่</Label>
                    <Input
                      id="rec-from"
                      type="date"
                      value={recurringFrom}
                      onChange={(e) => setRecurringFrom(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rec-until">ถึงวันที่</Label>
                    <Input
                      id="rec-until"
                      type="date"
                      value={recurringUntil}
                      onChange={(e) => setRecurringUntil(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end border-t border-border pt-4">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={busyAction !== null || !recurringCourtId}
                  >
                    {busyAction === "RECURRING_BLOCK" ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Repeat className="size-4" />
                    )}
                    สร้างตารางก๊วนประจำ
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Active Recurring Blocks Manager */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="size-4 text-primary" />
                  <CardTitle>ก๊วนประจำที่กำลังใช้งาน</CardTitle>
                </div>
                <Badge variant="secondary">{recurringBlocks.length} รายการ</Badge>
              </div>
              <CardDescription>
                รายการก๊วนประจำที่กันคอร์ทไว้อัตโนมัติ สามารถยกเลิกทั้งชุดเพื่อคืนคอร์ทในอนาคตได้ทันที
              </CardDescription>
            </CardHeader>
            <CardContent>
              {recurringBlocks.length === 0 ? (
                <div className="rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
                  ยังไม่มีรายการก๊วนประจำที่กำลังใช้งานในสนามนี้
                </div>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border bg-background">
                  {recurringBlocks.map((block) => (
                    <div
                      key={block.id}
                      className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {block.title}
                          </span>
                          <Badge variant="outline" className="font-mono">
                            {block.courtCode}
                          </Badge>
                          <span className="text-xs font-medium text-muted-foreground">
                            {block.courtDisplayName}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Repeat className="size-3.5 shrink-0" />
                            ทุกวัน {formatWeekdays(block.daysOfWeek)}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="size-3.5 shrink-0" />
                            {block.startTime}–{block.endTime} น.
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <CalendarDays className="size-3.5 shrink-0" />
                            {block.effectiveFrom} ถึง {block.effectiveUntil}
                          </span>
                          {block.contactPhone && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Phone className="size-3.5 shrink-0" />
                              {block.contactPhone}
                            </span>
                          )}
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={busyAction !== null}
                        onClick={() => setRecurringToDelete(block)}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <Trash2 className="size-4" />
                        ยกเลิกก๊วนประจำทั้งชุด
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: เช็กอิน */}
      {activeTab === "checkin" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <QrCode className="size-4 text-primary" />
                <CardTitle>เช็กอินลูกค้าหน้าสนาม</CardTitle>
              </div>
              <CardDescription>
                วางรหัสใบจอง (เช่น BD-261208-XXXX) หรือสแกนรหัส QR จากหน้าจอมือถือลูกค้าเพื่อยืนยันการเข้าใช้คอร์ท
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCheckInForm} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="ops-qr">รหัสใบจอง หรือรหัส QR</Label>
                  <Input
                    id="ops-qr"
                    value={qrInput}
                    onChange={(e) => setQrInput(e.target.value)}
                    placeholder="BD-XXXXXX-XXXX หรือ QR-..."
                    className="font-mono"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    หลังยืนยันสำเร็จ สถานะใบจองของลูกค้าจะเปลี่ยนเป็นเช็กอินแล้วทันที
                  </p>
                </div>

                <div className="flex items-center justify-end border-t border-border pt-4">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={busyAction !== null || !qrInput.trim()}
                  >
                    {busyAction === "CHECK_IN" &&
                    checkingInCode === qrInput.trim() ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="size-4" />
                    )}
                    ยืนยันเช็กอิน
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* 1-Click Today's Online Bookings Queue */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="size-4 text-primary" />
                  <CardTitle>คิวออนไลน์วันนี้ (เช็กอิน 1 คลิก)</CardTitle>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={pendingCheckinCount > 0 ? "warning" : "secondary"}>
                    รอเช็กอิน {pendingCheckinCount} รายการ
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={scheduleLoading}
                    onClick={() =>
                      fetchOwnerSchedule(selectedVenueId, scheduleDate)
                    }
                  >
                    <RefreshCw
                      className={`size-4 ${scheduleLoading ? "animate-spin" : ""}`}
                    />
                    รีเฟรช
                  </Button>
                </div>
              </div>
              <CardDescription>
                รายการลูกค้าที่จองและชำระเงินออนไลน์สำหรับวันนี้ ({todayBkk}) กดเช็กอินได้ทันทีโดยไม่ต้องพิมพ์รหัส
              </CardDescription>
            </CardHeader>
            <CardContent>
              {upcomingBookings.length === 0 ? (
                <div className="rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
                  ยังไม่มีคิวลูกค้าจองออนไลน์สำหรับวันนี้
                </div>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border bg-background">
                  {upcomingBookings.map((booking) => {
                    const isCheckedIn = booking.bookingStatus === "CHECKED_IN";
                    const isBusyRow =
                      busyAction === "CHECK_IN" &&
                      checkingInCode === booking.bookingCode;
                    return (
                      <div
                        key={booking.bookingId}
                        className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-foreground">
                              {booking.bookingCode}
                            </span>
                            <Badge
                              variant={isCheckedIn ? "default" : "success"}
                            >
                              {isCheckedIn ? "เช็กอินแล้ว" : "รอเช็กอิน"}
                            </Badge>
                            <span className="text-sm font-semibold text-foreground">
                              {booking.playerName}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="size-3.5 shrink-0" />
                              {booking.startTime}–{booking.endTime} น.
                            </span>
                            {booking.courtNames.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Layers className="size-3.5 shrink-0" />
                                {booking.courtNames.join(", ")}
                              </span>
                            )}
                            {booking.playerPhone && (
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Phone className="size-3.5 shrink-0" />
                                {booking.playerPhone}
                              </span>
                            )}
                            <span className="font-medium tabular-nums text-foreground">
                              ชำระแล้ว {formatBaht(booking.totalPaidSatang)}
                            </span>
                          </div>

                          {booking.addons.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              <Package className="size-3.5 text-muted-foreground" />
                              {booking.addons.map((addon, idx) => (
                                <Badge
                                  key={`${booking.bookingId}-addon-${idx}`}
                                  variant="outline"
                                >
                                  {addon.name} x{addon.quantity}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {isCheckedIn ? (
                            <div className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-medium text-primary">
                              <CheckCircle2 className="size-4" />
                              เช็กอินแล้ว
                              {booking.checkedInAt
                                ? ` (${formatThaiCheckInTime(booking.checkedInAt)})`
                                : ""}
                            </div>
                          ) : (
                            <Button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => executeCheckIn(booking.bookingCode)}
                            >
                              {isBusyRow ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="size-4" />
                              )}
                              เช็กอินทันที
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: การเงิน */}
      {activeTab === "finance" && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="size-4 text-primary" />
                <CardTitle>สรุปรายได้และรอบโอนเงิน (T+1/T+2)</CardTitle>
              </div>
              <Badge variant="outline">
                <Lock className="size-3" />
                เฉพาะเจ้าของสนาม
              </Badge>
            </div>
            <CardDescription>
              ติดตามยอดขายรวม ค่าบริการแพลตฟอร์ม รายได้สุทธิ และประวัติการโอนเงินเข้าบัญชี
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            {!isOwner ? (
              <Alert variant="warning">
                <Lock className="size-4" />
                <AlertTitle>จำกัดสิทธิ์การเข้าถึงข้อมูลการเงิน</AlertTitle>
                <AlertDescription>
                  ไม่มีสิทธิ์เข้าถึงข้อมูลการเงินของสนามนี้ — บัญชีพนักงานหน้าสนามสามารถใช้งานเฉพาะเมนูตารางวันนี้ ก๊วนประจำ และเช็กอินลูกค้าเท่านั้น
                </AlertDescription>
              </Alert>
            ) : financeLoading ? (
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : financeError ? (
              <Alert variant="destructive">
                <XCircle className="size-4" />
                <AlertTitle>ไม่สามารถโหลดข้อมูลการเงินได้</AlertTitle>
                <AlertDescription>{financeError}</AlertDescription>
              </Alert>
            ) : finance ? (
              <div className="space-y-6">
                {/* Equal-Height Metric Cards */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-background p-4">
                    <span className="text-xs font-medium text-muted-foreground">
                      จำนวนจองสำเร็จ
                    </span>
                    <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                      {finance.summary.confirmedCount}
                    </span>
                  </div>

                  <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-background p-4">
                    <span className="text-xs font-medium text-muted-foreground">
                      ยอดขายรวม
                    </span>
                    <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                      {formatBaht(finance.summary.grossSatang)}
                    </span>
                  </div>

                  <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-background p-4">
                    <span className="text-xs font-medium text-muted-foreground">
                      ค่าบริการแพลตฟอร์ม (GP)
                    </span>
                    <span className="text-2xl font-semibold tabular-nums tracking-tight text-muted-foreground">
                      -{formatBaht(finance.summary.gpSatang)}
                    </span>
                  </div>

                  <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-primary/40 bg-card p-4">
                    <span className="text-xs font-medium text-primary">
                      รายได้สุทธิสนาม
                    </span>
                    <span className="text-2xl font-semibold tabular-nums tracking-tight text-primary">
                      {formatBaht(finance.summary.netSatang)}
                    </span>
                  </div>
                </div>

                {/* Payout History */}
                <div className="space-y-2 border-t border-border pt-4">
                  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <Landmark className="size-4" />
                    ประวัติรอบโอนเงินล่าสุด ({finance.payouts.length})
                  </div>

                  {finance.payouts.length === 0 ? (
                    <div className="rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
                      ยังไม่มีประวัติรอบโอนเงิน ระบบจะสรุปรอบโอนอัตโนมัติตามกำหนด T+1/T+2
                    </div>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border bg-background">
                      {finance.payouts.map((payout) => {
                        const statusMeta = getPayoutStatusMeta(payout.status);
                        return (
                          <div
                            key={payout.id}
                            className="flex flex-col gap-2 px-4 py-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs text-muted-foreground">
                                {payout.batch_date}
                              </span>
                              {payout.gateway_transfer_id && (
                                <span className="font-mono text-xs text-muted-foreground">
                                  อ้างอิง: {payout.gateway_transfer_id}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold tabular-nums text-foreground">
                                {formatBaht(payout.total_amount_satang)}
                              </span>
                              <Badge variant={statusMeta.variant}>
                                {statusMeta.label}
                              </Badge>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* TAB 5: ตั้งค่าสนาม (Owner Only) */}
      {activeTab === "settings" && (
        <div className="space-y-6">
          {!isOwner ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Settings className="size-4 text-primary" />
                    <CardTitle>ตั้งค่าสนาม</CardTitle>
                  </div>
                  <Badge variant="outline">
                    <Lock className="size-3" />
                    เฉพาะเจ้าของสนาม
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <Alert variant="warning">
                  <Lock className="size-4" />
                  <AlertTitle>จำกัดสิทธิ์การตั้งค่าสนาม</AlertTitle>
                  <AlertDescription>
                    เฉพาะบัญชีเจ้าของสนามเท่านั้นที่สามารถจัดการคอร์ท อัตราค่าเช่า บริการเสริม และสิทธิ์พนักงานได้
                  </AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          ) : !ownerSettings ? (
            <Card>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ) : (
            <>
              {/* 1. Courts Management */}
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="size-4 text-primary" />
                      <CardTitle>จัดการคอร์ทในสนาม</CardTitle>
                    </div>
                    <Badge variant="secondary">
                      {ownerSettings.courts.length} คอร์ท
                    </Badge>
                  </div>
                  <CardDescription>
                    เปิด/ปิดปรับปรุงคอร์ท หรือเพิ่มคอร์ทใหม่เข้าสู่ระบบตารางจองได้ทันที
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="divide-y divide-border rounded-lg border border-border bg-background">
                    {ownerSettings.courts.map((court) => {
                      const isRowBusy =
                        busyAction === `TOGGLE_COURT:${court.id}`;
                      return (
                        <div
                          key={court.id}
                          className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="font-mono">
                              {court.courtCode}
                            </Badge>
                            <span className="text-sm font-semibold text-foreground">
                              {court.displayName}
                            </span>
                            <Badge
                              variant={court.hasAircon ? "success" : "secondary"}
                            >
                              {court.hasAircon ? (
                                <Snowflake className="size-3" />
                              ) : (
                                <Fan className="size-3" />
                              )}
                              {court.hasAircon ? "แอร์" : "พัดลม"}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {getSurfaceLabel(court.surface)}
                            </span>
                            <Badge
                              variant={court.isActive ? "success" : "warning"}
                            >
                              {court.isActive ? "เปิดใช้งาน" : "ปิดปรับปรุง"}
                            </Badge>
                          </div>

                          <Button
                            type="button"
                            variant={court.isActive ? "outline" : "default"}
                            size="sm"
                            disabled={busyAction !== null}
                            onClick={() => handleToggleCourt(court)}
                            className="shrink-0"
                          >
                            {isRowBusy ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Power className="size-4" />
                            )}
                            {court.isActive ? "ปิดปรับปรุง" : "เปิดใช้งาน"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Add New Court Form */}
                  <form
                    onSubmit={handleAddCourt}
                    className="space-y-4 rounded-lg border border-border bg-background p-4"
                  >
                    <p className="text-sm font-semibold text-foreground">
                      เพิ่มคอร์ทใหม่
                    </p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-1">
                        <Label htmlFor="add-court-code" className="text-xs">
                          รหัสคอร์ท
                        </Label>
                        <Input
                          id="add-court-code"
                          value={newCourtCode}
                          onChange={(e) => setNewCourtCode(e.target.value)}
                          placeholder={`เช่น C${ownerSettings.courts.length + 1}`}
                          className="font-mono uppercase"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="add-court-name" className="text-xs">
                          ชื่อคอร์ท
                        </Label>
                        <Input
                          id="add-court-name"
                          value={newCourtName}
                          onChange={(e) => setNewCourtName(e.target.value)}
                          placeholder={`เช่น คอร์ท ${ownerSettings.courts.length + 1}`}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="add-court-surface" className="text-xs">
                          ประเภทพื้น
                        </Label>
                        <Select
                          id="add-court-surface"
                          value={newCourtSurface}
                          onChange={(e) =>
                            setNewCourtSurface(e.target.value as SurfaceType)
                          }
                        >
                          {SURFACE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">ระบบอากาศ</Label>
                        <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-card p-1">
                          <button
                            type="button"
                            onClick={() => setNewCourtAircon(true)}
                            className={`inline-flex h-8 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                              newCourtAircon
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <Snowflake className="size-3.5" />
                            แอร์
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewCourtAircon(false)}
                            className={`inline-flex h-8 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                              !newCourtAircon
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <Fan className="size-3.5" />
                            พัดลม
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={busyAction !== null}
                      >
                        {busyAction === "ADD_COURT" ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Plus className="size-4" />
                        )}
                        เพิ่มคอร์ท
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              {/* 2. Pricing Rules */}
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Tag className="size-4 text-primary" />
                    <CardTitle>อัตราค่าเช่าคอร์ท (บาท / ชั่วโมง)</CardTitle>
                  </div>
                  <CardDescription>
                    ปรับราคาตามช่วงเวลาและประเภทคอร์ทได้ทันที ราคาใหม่จะมีผลกับการจองรอบถัดไป
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {ownerSettings.pricingRules.length === 0 ? (
                    <div className="rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
                      ยังไม่มีกฎราคาที่ตั้งไว้สำหรับสนามนี้
                    </div>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border bg-background">
                      {ownerSettings.pricingRules.map((rule) => {
                        const isVip = rule.courtCategory === "VIP_AIRCON";
                        const draftVal =
                          pricingDrafts[rule.id] ??
                          String(Math.round(rule.pricePerHourSatang / 100));
                        const isDirty =
                          Number(draftVal) * 100 !== rule.pricePerHourSatang;
                        const isRowBusy =
                          busyAction === `UPDATE_PRICE:${rule.id}`;

                        return (
                          <div
                            key={rule.id}
                            className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={isVip ? "success" : "secondary"}>
                                  {isVip ? (
                                    <Snowflake className="size-3" />
                                  ) : (
                                    <Fan className="size-3" />
                                  )}
                                  {isVip ? "คอร์ทแอร์" : "คอร์ทพัดลม"}
                                </Badge>
                                <span className="text-sm font-semibold text-foreground">
                                  {rule.ruleName}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                <span>
                                  {rule.appliesToHoliday
                                    ? "วันหยุดนักขัตฤกษ์"
                                    : `วัน ${formatWeekdays(rule.daysOfWeek)}`}
                                </span>
                                <span className="tabular-nums">
                                  {rule.startTime}–{rule.endTime} น.
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <div className="flex items-center gap-2">
                                <Input
                                  aria-label={`ราคา ${rule.ruleName}`}
                                  type="number"
                                  min={0}
                                  value={draftVal}
                                  onChange={(e) =>
                                    setPricingDrafts((prev) => ({
                                      ...prev,
                                      [rule.id]: e.target.value,
                                    }))
                                  }
                                  className="w-28 text-right tabular-nums"
                                />
                                <span className="whitespace-nowrap text-xs text-muted-foreground">
                                  บาท/ชม.
                                </span>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant={isDirty ? "default" : "outline"}
                                disabled={!isDirty || busyAction !== null}
                                onClick={() => handleUpdatePricingRule(rule)}
                              >
                                {isRowBusy ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : (
                                  <Save className="size-4" />
                                )}
                                บันทึก
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* 3. Add-ons Management */}
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Package className="size-4 text-primary" />
                      <CardTitle>บริการเสริมและอุปกรณ์เช่า (Add-ons)</CardTitle>
                    </div>
                    <Badge variant="secondary">
                      {ownerSettings.addons.length} รายการ
                    </Badge>
                  </div>
                  <CardDescription>
                    รายการที่ลูกค้าสามารถกดสั่งเพิ่มพร้อมจองคอร์ท เช่น เช่าไม้แบด ลูกแบดมินตัน หรือน้ำดื่ม
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  {ownerSettings.addons.length === 0 ? (
                    <div className="rounded-lg border border-border bg-background p-6 text-center text-sm text-muted-foreground">
                      ยังไม่มีบริการเสริม เพิ่มรายการด้านล่างเพื่อให้ลูกค้าเลือกตอนจองออนไลน์ได้
                    </div>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border bg-background">
                      {ownerSettings.addons.map((addon) => {
                        const isRowBusy =
                          busyAction === `TOGGLE_ADDON:${addon.id}`;
                        return (
                          <div
                            key={addon.id}
                            className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {addon.name}
                              </span>
                              <span className="text-xs font-medium tabular-nums text-primary">
                                {formatBaht(addon.priceSatang)} / {addon.unitLabel}
                              </span>
                              <Badge
                                variant={addon.isActive ? "success" : "secondary"}
                              >
                                {addon.isActive ? "เปิดขาย" : "ปิดชั่วคราว"}
                              </Badge>
                            </div>

                            <Button
                              type="button"
                              variant={addon.isActive ? "outline" : "default"}
                              size="sm"
                              disabled={busyAction !== null}
                              onClick={() => handleToggleAddon(addon)}
                            >
                              {isRowBusy ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : (
                                <Power className="size-4" />
                              )}
                              {addon.isActive ? "ปิดชั่วคราว" : "เปิดขาย"}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add Addon Form */}
                  <form
                    onSubmit={handleAddAddon}
                    className="space-y-4 rounded-lg border border-border bg-background p-4"
                  >
                    <p className="text-sm font-semibold text-foreground">
                      เพิ่มบริการเสริมใหม่
                    </p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label htmlFor="addon-name" className="text-xs">
                          ชื่อรายการ
                        </Label>
                        <Input
                          id="addon-name"
                          value={newAddonName}
                          onChange={(e) => setNewAddonName(e.target.value)}
                          placeholder="เช่น เช่าไม้แบดมินตัน"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="addon-unit" className="text-xs">
                          หน่วยนับ
                        </Label>
                        <Input
                          id="addon-unit"
                          value={newAddonUnit}
                          onChange={(e) => setNewAddonUnit(e.target.value)}
                          placeholder="เช่น ไม้ / หลอด / ขวด"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="addon-price" className="text-xs">
                          ราคา (บาท)
                        </Label>
                        <Input
                          id="addon-price"
                          type="number"
                          min={0}
                          value={newAddonPriceBaht}
                          onChange={(e) => setNewAddonPriceBaht(e.target.value)}
                          placeholder="เช่น 50"
                          className="tabular-nums"
                          required
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={busyAction !== null}
                      >
                        {busyAction === "ADD_ADDON" ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Plus className="size-4" />
                        )}
                        เพิ่มบริการเสริม
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              {/* 4. Staff Members Management */}
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="size-4 text-primary" />
                      <CardTitle>ผู้ดูแลและพนักงานหน้าสนาม</CardTitle>
                    </div>
                    <Badge variant="secondary">
                      {ownerSettings.staffMembers.length} คน
                    </Badge>
                  </div>
                  <CardDescription>
                    เพิ่มพนักงานด้วยอีเมลที่สมัครไว้ในระบบ พนักงานจะจัดการตารางคอร์ท ก๊วนประจำ และเช็กอินได้ แต่ไม่สามารถดูการเงินหรือตั้งค่าสนามได้
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="divide-y divide-border rounded-lg border border-border bg-background">
                    {ownerSettings.staffMembers.map((member) => (
                      <div
                        key={member.membershipId}
                        className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {member.displayName}
                            </span>
                            <Badge
                              variant={
                                member.role === "OWNER"
                                  ? "default"
                                  : "secondary"
                              }
                            >
                              {getRoleLabel(member.role)}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {member.email || "ไม่ระบุอีเมล"}
                            {member.phone ? ` · ${member.phone}` : ""}
                          </p>
                        </div>

                        {member.role === "STAFF" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busyAction !== null}
                            onClick={() => setStaffToRemove(member)}
                            className="shrink-0 text-destructive hover:bg-red-50 hover:text-destructive"
                          >
                            <Trash2 className="size-4" />
                            ลบสิทธิ์พนักงาน
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Invite Staff Form */}
                  <form
                    onSubmit={handleInviteStaff}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4 sm:flex-row sm:items-end"
                  >
                    <div className="flex-1 space-y-1">
                      <Label htmlFor="invite-staff-email" className="text-xs">
                        เชิญพนักงานหน้าสนามด้วยอีเมล
                      </Label>
                      <Input
                        id="invite-staff-email"
                        type="email"
                        value={staffEmail}
                        onChange={(e) => setStaffEmail(e.target.value)}
                        placeholder="staff@example.com"
                        required
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={busyAction !== null || !staffEmail.trim()}
                    >
                      {busyAction === "INVITE_STAFF" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <UserPlus className="size-4" />
                      )}
                      เพิ่มพนักงาน
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* Quick / Custom Walk-in Dialog */}
      <Dialog
        open={walkinDialogOpen}
        onOpenChange={(open) => {
          setWalkinDialogOpen(open);
          if (!open) setWalkinDialogError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {walkinMode === "quick"
                ? "ลงคิว Walk-in ด่วน"
                : "ลงคิว Walk-in แบบกำหนดเวลาเอง"}
            </DialogTitle>
            <DialogDescription>
              กันคอร์ททันทีเพื่อป้องกันการจองซ้อนจากลูกค้าออนไลน์
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleWalkinSubmit} className="mt-4 space-y-4">
            {walkinMode === "quick" && selectedWalkinCourt && (
              <div className="rounded-lg border border-border bg-background p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {selectedWalkinCourt.displayName}
                  </span>
                  <Badge variant="outline" className="font-mono">
                    {walkinDate}
                  </Badge>
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  ช่วงเวลา {walkinStartTime} – {walkinEndTime} น.
                </p>
              </div>
            )}

            {walkinMode === "custom" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="dialog-walkin-court">คอร์ท</Label>
                  <Select
                    id="dialog-walkin-court"
                    value={walkinCourtId}
                    onChange={(e) => setWalkinCourtId(e.target.value)}
                  >
                    {courts.map((c) => (
                      <option key={c.courtId} value={c.courtId}>
                        {c.displayName} ({c.courtCode})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="dialog-walkin-date">วันที่เข้าเล่น</Label>
                  <Input
                    id="dialog-walkin-date"
                    type="date"
                    value={walkinDate}
                    onChange={(e) => setWalkinDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="dialog-walkin-start">เวลาเริ่ม</Label>
                  <Input
                    id="dialog-walkin-start"
                    type="time"
                    value={walkinStartTime}
                    onChange={(e) => setWalkinStartTime(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="dialog-walkin-end">เวลาสิ้นสุด</Label>
                  <Input
                    id="dialog-walkin-end"
                    type="time"
                    value={walkinEndTime}
                    onChange={(e) => setWalkinEndTime(e.target.value)}
                    required
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="quick-walkin-start">เวลาเริ่ม</Label>
                  <Input
                    id="quick-walkin-start"
                    type="time"
                    value={walkinStartTime}
                    onChange={(e) => setWalkinStartTime(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="quick-walkin-end">เวลาสิ้นสุด</Label>
                  <Input
                    id="quick-walkin-end"
                    type="time"
                    value={walkinEndTime}
                    onChange={(e) => setWalkinEndTime(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            {/* 1-Tap Duration Pills */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">
                เลือกระยะเวลาด่วน
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {WALKIN_DURATION_HOURS.map((hrs) => {
                  const isSelected = currentWalkinDurationMin === hrs * 60;
                  return (
                    <Button
                      key={hrs}
                      type="button"
                      size="sm"
                      variant={isSelected ? "default" : "outline"}
                      onClick={() =>
                        setWalkinEndTime(addHoursToTime(walkinStartTime, hrs))
                      }
                    >
                      <Clock className="size-3.5" />
                      {hrs} ชม.
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="dialog-walkin-note">ชื่อลูกค้า / หมายเหตุ</Label>
              <Input
                id="dialog-walkin-note"
                value={walkinNote}
                onChange={(e) => setWalkinNote(e.target.value)}
                placeholder="เช่น คุณบอย 081-xxx-xxxx"
                autoFocus
              />
            </div>

            {walkinDialogError && (
              <Alert variant="destructive">
                <XCircle className="size-4" />
                <AlertDescription>{walkinDialogError}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busyAction === "WALK_IN"}
                onClick={() => setWalkinDialogOpen(false)}
              >
                ยกเลิก
              </Button>
              <Button type="submit" disabled={busyAction === "WALK_IN"}>
                {busyAction === "WALK_IN" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CalendarDays className="size-4" />
                )}
                ยืนยันลงคิว Walk-in
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Online Booking Detail & 1-Click Check-In Dialog */}
      <Dialog
        open={bookingSlotDetail !== null}
        onOpenChange={(open) => {
          if (!open) setBookingSlotDetail(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>รายละเอียดการจองออนไลน์</DialogTitle>
            <DialogDescription>
              ตรวจสอบข้อมูลผู้จอง บริการเสริม และยืนยันเช็กอินลูกค้าหน้าสนาม
            </DialogDescription>
          </DialogHeader>

          {bookingSlotDetail && (() => {
            const info = bookingSlotDetail.bookingInfo;
            const statusMeta = getBookingStatusMeta(info.bookingStatus);
            const canCheckIn = info.bookingStatus === "CONFIRMED";
            const isCheckedIn = info.bookingStatus === "CHECKED_IN";
            const isChecking =
              busyAction === "CHECK_IN" && checkingInCode === info.bookingCode;

            return (
              <div className="mt-4 space-y-4">
                <div className="space-y-4 rounded-lg border border-border bg-background p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-base font-semibold text-foreground">
                      {info.bookingCode}
                    </span>
                    <Badge variant={statusMeta.variant}>
                      {statusMeta.label}
                    </Badge>
                  </div>

                  <div className="space-y-2 border-t border-border pt-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">คอร์ทและเวลา</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {bookingSlotDetail.courtName} ·{" "}
                        {bookingSlotDetail.spanStartTime}–
                        {bookingSlotDetail.spanEndTime} น.
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <User className="size-3.5" />
                        ผู้จอง
                      </span>
                      <span className="font-semibold text-foreground">
                        {info.playerName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Phone className="size-3.5" />
                        เบอร์ติดต่อ
                      </span>
                      <span className="tabular-nums text-foreground">
                        {info.playerPhone || "ไม่ได้ระบุ"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">ยอดชำระรวม</span>
                      <span className="font-semibold tabular-nums text-primary">
                        {formatBaht(info.totalPaidSatang)}
                      </span>
                    </div>

                    {isCheckedIn && info.checkedInAt && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">เวลาเช็กอิน</span>
                        <span className="font-medium tabular-nums text-foreground">
                          {formatThaiCheckInTime(info.checkedInAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-border pt-2">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <Package className="size-3.5" />
                      บริการเสริมที่สั่งไว้
                    </span>
                    {info.addons.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        ไม่มีรายการบริการเสริม
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {info.addons.map((addon, idx) => (
                          <Badge key={idx} variant="outline">
                            {addon.name} x{addon.quantity}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {isCheckedIn && (
                  <Alert variant="success">
                    <CheckCircle2 className="size-4" />
                    <AlertDescription>
                      ลูกค้าใบจองนี้เช็กอินเข้าใช้คอร์ทเรียบร้อยแล้ว
                    </AlertDescription>
                  </Alert>
                )}

                {bookingSlotDetail.cellStatus === "HOLD" && (
                  <Alert variant="warning">
                    <Clock className="size-4" />
                    <AlertDescription>
                      ใบจองนี้อยู่ระหว่างรอลูกค้าชำระเงิน ยังไม่สามารถเช็กอินได้
                    </AlertDescription>
                  </Alert>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isChecking}
                    onClick={() => setBookingSlotDetail(null)}
                  >
                    ปิด
                  </Button>
                  {canCheckIn && (
                    <Button
                      type="button"
                      size="lg"
                      disabled={busyAction !== null}
                      onClick={() =>
                        executeCheckIn(info.bookingCode, {
                          closeBookingDialog: true,
                        })
                      }
                    >
                      {isChecking ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      เช็กอินลูกค้าทันที
                    </Button>
                  )}
                </DialogFooter>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Blocked Slot Detail & 1-Click Release Dialog */}
      <Dialog
        open={blockedSlotDetail !== null}
        onOpenChange={(open) => {
          if (!open) {
            setBlockedSlotDetail(null);
            setReleaseError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>รายละเอียดการกันคอร์ท</DialogTitle>
            <DialogDescription>
              ตรวจสอบข้อมูลผู้จองหน้าสนามหรือปลดล็อกคอร์ทเพื่อให้ลูกค้าจองออนไลน์ได้
            </DialogDescription>
          </DialogHeader>

          {blockedSlotDetail && (
            <div className="mt-4 space-y-4">
              <div className="space-y-2 rounded-lg border border-border bg-background p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {blockedSlotDetail.courtName}
                  </span>
                  <Badge variant="secondary">
                    {getBlockTypeLabel(blockedSlotDetail.reservationType)}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Clock className="size-3.5 shrink-0" />
                  <span className="tabular-nums">
                    วันที่ {blockedSlotDetail.dateStr} ·{" "}
                    {blockedSlotDetail.spanStartTime}–
                    {blockedSlotDetail.spanEndTime} น.
                  </span>
                </div>
                <div className="flex items-start gap-2 border-t border-border pt-2 text-xs text-foreground">
                  <User className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <span>
                    {blockedSlotDetail.walkinNote || "ไม่ได้ระบุหมายเหตุ"}
                  </span>
                </div>
              </div>

              {releaseError && (
                <Alert variant="destructive">
                  <XCircle className="size-4" />
                  <AlertDescription>{releaseError}</AlertDescription>
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction === "RELEASE_BLOCK"}
                  onClick={() => setBlockedSlotDetail(null)}
                >
                  ปิด
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busyAction === "RELEASE_BLOCK"}
                  onClick={handleReleaseBlock}
                >
                  {busyAction === "RELEASE_BLOCK" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Unlock className="size-4" />
                  )}
                  ปลดล็อกคอร์ท
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Recurring Block Dialog */}
      <Dialog
        open={recurringToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setRecurringToDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ยืนยันยกเลิกก๊วนประจำทั้งชุด</DialogTitle>
            <DialogDescription>
              ระบบจะปิดใช้งานก๊วนประจำนี้และปลดล็อกช่วงเวลาที่กันไว้ในอนาคตทั้งหมดเพื่อให้ลูกค้าจองออนไลน์ได้
            </DialogDescription>
          </DialogHeader>

          {recurringToDelete && (
            <div className="mt-4 space-y-4">
              <div className="space-y-1 rounded-lg border border-border bg-background p-4 text-sm">
                <p className="font-semibold text-foreground">
                  {recurringToDelete.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {recurringToDelete.courtDisplayName} · ทุกวัน{" "}
                  {formatWeekdays(recurringToDelete.daysOfWeek)} เวลา{" "}
                  {recurringToDelete.startTime}–{recurringToDelete.endTime} น.
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  ช่วงวันที่ {recurringToDelete.effectiveFrom} ถึง{" "}
                  {recurringToDelete.effectiveUntil}
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => setRecurringToDelete(null)}
                >
                  เก็บไว้ก่อน
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busyAction !== null}
                  onClick={handleConfirmDeleteRecurring}
                >
                  {busyAction === `DELETE_RECURRING:${recurringToDelete.id}` ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Trash2 className="size-4" />
                  )}
                  ยืนยันยกเลิกทั้งชุด
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm Remove Staff Dialog */}
      <Dialog
        open={staffToRemove !== null}
        onOpenChange={(open) => {
          if (!open) setStaffToRemove(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ยืนยันลบสิทธิ์พนักงานหน้าสนาม</DialogTitle>
            <DialogDescription>
              บัญชีนี้จะไม่สามารถเข้าดูตารางหรือเช็กอินลูกค้าของสนามนี้ได้อีกต่อไป
            </DialogDescription>
          </DialogHeader>

          {staffToRemove && (
            <div className="mt-4 space-y-4">
              <div className="space-y-1 rounded-lg border border-border bg-background p-4 text-sm">
                <p className="font-semibold text-foreground">
                  {staffToRemove.displayName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {staffToRemove.email || "ไม่ระบุอีเมล"}
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => setStaffToRemove(null)}
                >
                  ยกเลิก
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busyAction !== null}
                  onClick={handleConfirmRemoveStaff}
                >
                  {busyAction === `REMOVE_STAFF:${staffToRemove.userId}` ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Trash2 className="size-4" />
                  )}
                  ยืนยันลบสิทธิ์
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
