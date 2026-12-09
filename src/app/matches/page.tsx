"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  FileText,
  Loader2,
  LogOut,
  MapPin,
  QrCode,
  Search,
  ShieldCheck,
  Ticket,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { formatBaht } from "@/shared/money";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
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
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { emitToast } from "@/components/ui/toast";

interface AuthUser {
  userId: string;
  globalRole: "PLAYER" | "PARTNER" | "ADMIN";
  displayName: string;
  email?: string | null;
}

interface OpenMatchItem {
  id: string;
  bookingId: string;
  hostUserId: string;
  isHost: boolean;
  title: string;
  visibility: string;
  inviteCode: string;
  skillLevelMin: string | null;
  skillLevelMax: string | null;
  maxJoiners: number;
  currentJoiners: number;
  pricePerPersonSatang: number;
  withdrawDeadlineAt: string;
  notes: string | null;
  status: string;
  bookingStartAt: string;
  bookingEndAt: string;
  venueId: string;
  venueName: string;
  venueDistrict: string;
  hostName: string;
  courtNames: string[];
  participants: { displayName: string }[];
  myParticipantStatus: string | null;
  myPendingChargeId: string | null;
}

type MatchTab = "ALL" | "MINE";

const SKILL_LEVEL_LABELS: Record<string, string> = {
  BG: "มือใหม่",
  BEGINNER: "มือใหม่",
  N: "มือสมัครเล่น",
  NOVICE: "มือสมัครเล่น",
  S: "มือกลาง",
  INTERMEDIATE: "มือกลาง",
  P: "มือแข็ง",
  PRO: "มือแข็ง",
  C: "มือแข่งขัน",
  COMPETITIVE: "มือแข่งขัน",
};

const SKILL_LEVEL_RANK: Record<string, number> = {
  BG: 1,
  BEGINNER: 1,
  N: 2,
  NOVICE: 2,
  S: 3,
  INTERMEDIATE: 3,
  P: 4,
  PRO: 4,
  C: 5,
  COMPETITIVE: 5,
};

const SKILL_FILTER_OPTIONS = [
  { value: "ALL", label: "ทุกระดับฝีมือ" },
  { value: "BG", label: "มือใหม่ (BG)" },
  { value: "N", label: "มือสมัครเล่น (N)" },
  { value: "S", label: "มือกลาง (S)" },
  { value: "P", label: "มือแข็ง (P)" },
  { value: "C", label: "มือแข่งขัน (C)" },
] as const;

function matchesSkillFilter(
  match: OpenMatchItem,
  selectedSkill: string
): boolean {
  if (selectedSkill === "ALL") return true;
  const targetRank = SKILL_LEVEL_RANK[selectedSkill];
  if (!targetRank) return true;

  const minRank = match.skillLevelMin
    ? SKILL_LEVEL_RANK[match.skillLevelMin.toUpperCase()]
    : undefined;
  const maxRank = match.skillLevelMax
    ? SKILL_LEVEL_RANK[match.skillLevelMax.toUpperCase()]
    : undefined;

  if (!minRank && !maxRank) return true;

  const low = minRank && maxRank ? Math.min(minRank, maxRank) : (minRank ?? maxRank)!;
  const high = minRank && maxRank ? Math.max(minRank, maxRank) : (maxRank ?? minRank)!;
  return targetRank >= low && targetRank <= high;
}

function formatSkillLabel(
  min: string | null,
  max: string | null
): string {
  const minLabel = min ? (SKILL_LEVEL_LABELS[min.toUpperCase()] ?? min) : null;
  const maxLabel = max ? (SKILL_LEVEL_LABELS[max.toUpperCase()] ?? max) : null;

  if (!minLabel && !maxLabel) return "ทุกระดับฝีมือ";
  if (minLabel && maxLabel && minLabel !== maxLabel) {
    return `${minLabel} – ${maxLabel}`;
  }
  return minLabel ?? maxLabel ?? "ทุกระดับฝีมือ";
}

function formatThaiDate(iso: string): string {
  return new Date(iso).toLocaleDateString("th-TH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatThaiDateTime(iso: string): string {
  return new Date(iso).toLocaleString("th-TH", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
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

function isMyMatch(m: OpenMatchItem): boolean {
  return (
    m.isHost ||
    m.myParticipantStatus === "CONFIRMED" ||
    m.myParticipantStatus === "PENDING_PAYMENT"
  );
}

export default function OpenMatchesPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [matches, setMatches] = useState<OpenMatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<MatchTab>("ALL");
  const [joiningMatchId, setJoiningMatchId] = useState<string | null>(null);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [withdrawTarget, setWithdrawTarget] = useState<OpenMatchItem | null>(
    null
  );
  const [withdrawing, setWithdrawing] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    variant: "success" | "destructive";
  } | null>(null);
  const [pendingCharge, setPendingCharge] = useState<{
    chargeId: string;
    qrDataUrl?: string;
    amountSatang: number;
    match: OpenMatchItem;
  } | null>(null);

  // Filter Bar state
  const [searchQuery, setSearchQuery] = useState("");
  const [skillFilter, setSkillFilter] = useState("ALL");
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const openLoginModal = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent("courtbook:open-auth", {
        detail: {
          mode: "login",
          reason: "เข้าสู่ระบบเพื่อเข้าร่วมก๊วนและดูก๊วนของคุณ",
        },
      })
    );
  }, []);

  const loadAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setUser(json.user ?? null);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setAuthLoaded(true);
    }
  }, []);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/matches", { cache: "no-store" });
      const json = await res.json();
      setMatches(json.matches ?? []);
    } catch {
      setMessage({
        text: "ไม่สามารถโหลดรายการก๊วนได้ กรุณาลองใหม่อีกครั้ง",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const inviteParam = params.get("invite");
      if (inviteParam) {
        setSearchQuery(inviteParam.trim());
      }
      if (params.get("tab") === "mine") {
        setActiveTab("MINE");
      }
    }
  }, []);

  useEffect(() => {
    loadAuth();
    loadMatches();
    const onAuthChanged = () => {
      loadAuth();
      loadMatches();
      setMessage(null);
    };
    window.addEventListener("courtbook:auth-changed", onAuthChanged);
    return () => {
      window.removeEventListener("courtbook:auth-changed", onAuthChanged);
    };
  }, [loadAuth, loadMatches]);

  const myMatchesCount = useMemo(
    () => matches.filter((m) => isMyMatch(m)).length,
    [matches]
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 || skillFilter !== "ALL" || onlyAvailable;

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      if (activeTab === "MINE" && !isMyMatch(m)) return false;
      if (q) {
        const haystack =
          `${m.title} ${m.venueName} ${m.venueDistrict} ${m.inviteCode} ${m.hostName} ${m.courtNames.join(" ")}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (!matchesSkillFilter(m, skillFilter)) return false;
      if (onlyAvailable && activeTab === "ALL") {
        const seatsLeft = Math.max(0, m.maxJoiners - m.currentJoiners);
        if (m.status !== "OPEN" || seatsLeft <= 0) return false;
      }
      return true;
    });
  }, [matches, activeTab, searchQuery, skillFilter, onlyAvailable]);

  function resetFilters() {
    setSearchQuery("");
    setSkillFilter("ALL");
    setOnlyAvailable(false);
  }

  async function handleJoin(match: OpenMatchItem) {
    setMessage(null);

    if (authLoaded && !user) {
      openLoginModal();
      return;
    }

    setJoiningMatchId(match.id);
    try {
      let currentUser = user;
      if (!authLoaded) {
        const meRes = await fetch("/api/auth/me", { cache: "no-store" });
        const meJson = meRes.ok ? await meRes.json() : { user: null };
        currentUser = meJson.user ?? null;
        setUser(currentUser);
        setAuthLoaded(true);
        if (!currentUser) {
          openLoginModal();
          return;
        }
      }

      if (match.isHost) {
        emitToast({
          variant: "warning",
          title: "คุณเป็นผู้จัดก๊วนนี้อยู่แล้ว",
        });
        return;
      }

      const res = await fetch(`/api/v1/matches/${match.id}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: "PROMPTPAY" }),
      });

      if (res.status === 401) {
        setUser(null);
        openLoginModal();
        return;
      }

      const json = await res.json();
      if (!res.ok) {
        const errMsg = json.error?.message ?? "เข้าร่วมก๊วนไม่สำเร็จ";
        setMessage({
          text: errMsg,
          variant: "destructive",
        });
        emitToast({
          variant: "destructive",
          title: "เข้าร่วมก๊วนไม่สำเร็จ",
          description: errMsg,
        });
      } else {
        setPendingCharge({
          chargeId: json.payment.gatewayChargeId,
          qrDataUrl: json.payment.qrDataUrl,
          amountSatang: json.payment.amountSatang,
          match,
        });
        emitToast({
          variant: "default",
          title: "สร้างรายการชำระเงินแล้ว",
          description: `กรุณาสแกน QR เพื่อยืนยันสิทธิ์เข้าก๊วน ${match.title}`,
        });
      }
    } catch {
      const errMsg = "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง";
      setMessage({ text: errMsg, variant: "destructive" });
      emitToast({
        variant: "destructive",
        title: "เข้าร่วมก๊วนไม่สำเร็จ",
        description: errMsg,
      });
    } finally {
      setJoiningMatchId(null);
    }
  }

  async function handleConfirmJoin() {
    if (!pendingCharge) return;
    setConfirmingPayment(true);
    try {
      const res = await fetch("/api/webhooks/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gatewayChargeId: pendingCharge.chargeId }),
      });
      const json = await res.json();
      if (res.ok) {
        const joinedTitle = pendingCharge.match.title;
        setPendingCharge(null);
        setMessage({
          text: `เข้าร่วมก๊วน "${joinedTitle}" สำเร็จแล้ว! ดูรายการได้ในแท็บ "ก๊วนของฉัน" และหน้า "การจองของฉัน"`,
          variant: "success",
        });
        emitToast({
          variant: "success",
          title: "เข้าร่วมก๊วนสำเร็จ",
          description: `เช็กคอร์ทและรายชื่อสมาชิกได้ที่แท็บ "ก๊วนของฉัน"`,
        });
        await loadMatches();
      } else {
        const errMsg = json.error?.message ?? "ยืนยันการชำระเงินไม่สำเร็จ";
        setMessage({
          text: errMsg,
          variant: "destructive",
        });
        emitToast({
          variant: "destructive",
          title: "ยืนยันการชำระเงินไม่สำเร็จ",
          description: errMsg,
        });
        setPendingCharge(null);
        await loadMatches();
      }
    } catch {
      const errMsg = "ไม่สามารถเชื่อมต่อระบบชำระเงินได้ กรุณาลองใหม่อีกครั้ง";
      setMessage({ text: errMsg, variant: "destructive" });
      emitToast({
        variant: "destructive",
        title: "เกิดข้อผิดพลาดเครือข่าย",
        description: errMsg,
      });
    } finally {
      setConfirmingPayment(false);
    }
  }

  async function handleConfirmWithdraw() {
    if (!withdrawTarget) return;
    setWithdrawing(true);
    try {
      const res = await fetch(`/api/v1/matches/${withdrawTarget.id}/withdraw`, {
        method: "POST",
      });
      const json = await res.json();
      if (res.ok) {
        emitToast({
          variant: "success",
          title: "ถอนตัวจากก๊วนเรียบร้อยแล้ว",
          description: `คืนเงิน ${formatBaht(json.refundSatang ?? withdrawTarget.pricePerPersonSatang)} เรียบร้อย`,
        });
        setWithdrawTarget(null);
        await loadMatches();
      } else {
        emitToast({
          variant: "destructive",
          title: "ไม่สามารถถอนตัวได้",
          description: json.error?.message ?? "เกิดข้อผิดพลาด",
        });
      }
    } catch {
      emitToast({
        variant: "destructive",
        title: "เกิดข้อผิดพลาดเครือข่าย",
      });
    } finally {
      setWithdrawing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Tabs */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            หาก๊วนตีแบดและหารค่าคอร์ท
          </h1>
          <p className="text-sm text-muted-foreground">
            ทุกก๊วนยืนยันการจองคอร์ทจริงแล้ว จ่ายส่วนแบ่งอย่างปลอดภัย
            พร้อมเช็กสถานะเข้าร่วมและเลขคอร์ทได้ทันที
          </p>
        </div>

        <div
          role="tablist"
          aria-label="มุมมองก๊วนตีแบด"
          className="inline-flex items-center gap-1 self-start rounded-lg border border-border bg-muted p-1"
        >
          {(
            [
              { id: "ALL" as const, label: "ก๊วนทั้งหมด", count: matches.length },
              { id: "MINE" as const, label: "ก๊วนของฉัน", count: myMatchesCount },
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
      </div>

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อก๊วน ชื่อสนาม คอร์ท หรือรหัสชวนเพื่อน..."
              aria-label="ค้นหาก๊วนตีแบด"
              className="pl-9 pr-9"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="ล้างคำค้นหา"
                className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              aria-label="กรองตามระดับฝีมือ"
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              wrapperClassName="sm:w-48"
            >
              {SKILL_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            {activeTab === "ALL" && (
              <button
                type="button"
                role="switch"
                aria-checked={onlyAvailable}
                onClick={() => setOnlyAvailable((prev) => !prev)}
                className={`inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  onlyAvailable
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <span
                  className={`inline-flex size-4 items-center justify-center rounded border ${
                    onlyAvailable
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-muted-foreground/40 bg-background"
                  }`}
                >
                  {onlyAvailable && <Check className="size-3" />}
                </span>
                <span>เฉพาะก๊วนที่ยังว่าง</span>
              </button>
            )}

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="shrink-0"
              >
                <X />
                <span>ล้างตัวกรอง</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {message && (
        <Alert variant={message.variant}>
          {message.variant === "success" ? <CheckCircle2 /> : <AlertCircle />}
          <AlertDescription>{message.text}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="flex h-full flex-col space-y-4 p-6">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-5 w-20" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
              <div className="mt-auto flex items-center justify-between border-t border-border pt-4">
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-9 w-32" />
              </div>
            </Card>
          ))}
        </div>
      ) : activeTab === "MINE" && !user ? (
        <Card className="border-dashed p-6">
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-primary">
              <Users className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">
                เข้าสู่ระบบเพื่อดูก๊วนที่คุณเข้าร่วม
              </p>
              <p className="text-sm text-muted-foreground">
                ดูก๊วนที่คุณเป็นเจ้าภาพ ก๊วนที่ชำระเงินเข้าร่วมแล้ว
                เลขคอร์ท และรายชื่อเพื่อนร่วมก๊วน
              </p>
            </div>
            <Button onClick={openLoginModal}>เข้าสู่ระบบ</Button>
          </div>
        </Card>
      ) : activeTab === "MINE" && myMatchesCount === 0 ? (
        <Card className="border-dashed p-6">
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
              <Users className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">
                คุณยังไม่ได้เข้าร่วมหรือจัดก๊วนที่กำลังจะมาถึง
              </p>
              <p className="text-sm text-muted-foreground">
                ลองเลือกดูก๊วนที่เปิดรับทั้งหมด หรือเปิดก๊วนจากใบจองของคุณเองได้เลย
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={() => setActiveTab("ALL")}>
                ดูก๊วนที่เปิดรับทั้งหมด
              </Button>
              <Link
                href="/bookings"
                className={buttonVariants({ variant: "outline" })}
              >
                <Ticket className="size-4" />
                <span>ไปที่การจองของฉัน</span>
              </Link>
            </div>
          </div>
        </Card>
      ) : matches.length === 0 ? (
        <Card className="border-dashed p-6">
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-primary">
              <Users className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">
                ยังไม่มีก๊วนสาธารณะที่เปิดรับในขณะนี้
              </p>
              <p className="text-sm text-muted-foreground">
                คุณสามารถจองคอร์ทแล้วกดเปิดก๊วนหารค่าคอร์ทได้จากหน้าการจองของฉัน
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link
                href="/bookings"
                className={buttonVariants({ variant: "default" })}
              >
                <Ticket className="size-4" />
                <span>ไปที่การจองของฉัน</span>
              </Link>
              <Link
                href="/"
                className={buttonVariants({ variant: "outline" })}
              >
                <Search className="size-4" />
                <span>ค้นหาสนามเพื่อเปิดก๊วน</span>
              </Link>
            </div>
          </div>
        </Card>
      ) : filteredMatches.length === 0 ? (
        <Card className="border-dashed p-6">
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
              <Search className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">
                ไม่พบก๊วนที่ตรงกับเงื่อนไขการค้นหา
              </p>
              <p className="text-sm text-muted-foreground">
                ลองเปลี่ยนคำค้นหา ปรับระดับฝีมือ หรือดูรายการก๊วนทั้งหมดที่มี
              </p>
            </div>
            <Button variant="outline" onClick={resetFilters}>
              <X />
              <span>ล้างตัวกรองทั้งหมด</span>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredMatches.map((m) => {
            const seatsLeft = Math.max(0, m.maxJoiners - m.currentJoiners);
            const isOpen = m.status === "OPEN" && seatsLeft > 0;
            const totalSeats = m.maxJoiners + 1;
            const filledSeats = Math.min(totalSeats, m.currentJoiners + 1);
            const fillPercent = Math.round((filledSeats / totalSeats) * 100);
            const isJoining = joiningMatchId === m.id;
            const isJoined = m.myParticipantStatus === "CONFIRMED";
            const isPendingPay = m.myParticipantStatus === "PENDING_PAYMENT";
            const canWithdraw =
              isJoined && Date.now() <= new Date(m.withdrawDeadlineAt).getTime();

            return (
              <Card
                key={m.id}
                className={`flex h-full flex-col overflow-hidden ${
                  isJoined ? "border-primary/50" : ""
                }`}
              >
                <CardHeader className="space-y-2 p-6 pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="secondary">
                      <Trophy className="text-primary" />
                      <span>
                        {formatSkillLabel(m.skillLevelMin, m.skillLevelMax)}
                      </span>
                    </Badge>
                    <div className="flex flex-wrap items-center gap-1">
                      {m.isHost && (
                        <Badge variant="default">
                          <Crown />
                          <span>ก๊วนของคุณ</span>
                        </Badge>
                      )}
                      {isJoined && (
                        <Badge variant="success">
                          <CheckCircle2 />
                          <span>เข้าร่วมแล้ว</span>
                        </Badge>
                      )}
                      {isPendingPay && (
                        <Badge variant="warning">
                          <Clock />
                          <span>รอชำระเงิน</span>
                        </Badge>
                      )}
                      {!isJoined && !isPendingPay && (
                        <Badge variant={isOpen ? "success" : "outline"}>
                          <Users />
                          <span>
                            {isOpen ? `ว่างอีก ${seatsLeft} ที่` : "เต็มแล้ว"}
                          </span>
                        </Badge>
                      )}
                    </div>
                  </div>
                  <CardTitle className="pt-1 text-lg leading-snug">
                    {m.title}
                  </CardTitle>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col gap-4 p-6 pt-0">
                  {/* Venue, Court, Date, Time, Host Info */}
                  <div className="space-y-2 text-xs text-muted-foreground">
                    <p className="flex items-center gap-2">
                      <MapPin className="size-3.5 shrink-0 text-primary" />
                      <span className="font-medium text-foreground">
                        {m.venueName}
                      </span>
                      <span className="truncate">· {m.venueDistrict}</span>
                    </p>
                    {m.courtNames.length > 0 && (
                      <p className="flex items-center gap-2">
                        <Ticket className="size-3.5 shrink-0 text-primary" />
                        <span className="font-medium text-foreground">
                          {m.courtNames.join(", ")}
                        </span>
                      </p>
                    )}
                    <p className="flex items-center gap-2">
                      <Calendar className="size-3.5 shrink-0 text-primary" />
                      <span>{formatThaiDate(m.bookingStartAt)}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Clock className="size-3.5 shrink-0 text-primary" />
                      <span className="tabular-nums">
                        {formatThaiTimeRange(m.bookingStartAt, m.bookingEndAt)}
                      </span>
                    </p>
                    <p className="flex items-center gap-2">
                      <ShieldCheck className="size-3.5 shrink-0 text-primary" />
                      <span>
                        ผู้จัดก๊วน: {m.hostName}
                        {m.isHost ? " (คุณ)" : ""}
                      </span>
                    </p>
                  </div>

                  {/* Roster of Confirmed Members */}
                  <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      รายชื่อสมาชิกในก๊วน ({filledSeats}/{totalSeats} คน)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline" className="bg-card text-[11px]">
                        <Crown className="size-3 text-primary" />
                        <span>{m.hostName}</span>
                      </Badge>
                      {m.participants.map((p, idx) => (
                        <Badge
                          key={`${m.id}-p-${idx}`}
                          variant={
                            user && p.displayName === user.displayName
                              ? "success"
                              : "secondary"
                          }
                          className="text-[11px]"
                        >
                          {p.displayName}
                          {user && p.displayName === user.displayName
                            ? " (คุณ)"
                            : ""}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  {/* Host Notes */}
                  {m.notes && m.notes.trim().length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                      <FileText className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      <p className="line-clamp-3 leading-relaxed text-foreground">
                        {m.notes.trim()}
                      </p>
                    </div>
                  )}

                  {/* Seat-Fill Progress Bar */}
                  <div className="mt-auto space-y-2">
                    <div
                      role="progressbar"
                      aria-valuenow={filledSeats}
                      aria-valuemin={0}
                      aria-valuemax={totalSeats}
                      aria-label={`จำนวนผู้เข้าร่วม ${filledSeats} จาก ${totalSeats} คน`}
                      className="h-2 w-full overflow-hidden rounded-full bg-secondary"
                    >
                      <div
                        className={`h-full rounded-full transition-all ${
                          isOpen ? "bg-primary" : "bg-muted-foreground"
                        }`}
                        style={{ width: `${fillPercent}%` }}
                      />
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="justify-between gap-2 border-t border-border bg-muted/30 p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      ค่าเข้าร่วมต่อคน
                    </p>
                    <p className="text-lg font-bold tabular-nums text-primary">
                      {formatBaht(m.pricePerPersonSatang)}
                    </p>
                  </div>

                  {m.isHost ? (
                    <Button variant="secondary" disabled>
                      <Crown />
                      <span>คุณเป็นผู้จัดก๊วน</span>
                    </Button>
                  ) : isJoined ? (
                    <div className="flex items-center gap-2">
                      {canWithdraw ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setWithdrawTarget(m)}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <LogOut className="size-3.5" />
                          <span>ถอนตัว</span>
                        </Button>
                      ) : (
                        <Badge variant="success">
                          <CheckCircle2 />
                          <span>ยืนยันสิทธิ์แล้ว</span>
                        </Badge>
                      )}
                    </div>
                  ) : isPendingPay ? (
                    <Button
                      variant="default"
                      disabled={isJoining}
                      onClick={() => handleJoin(m)}
                    >
                      <QrCode />
                      <span>ชำระเงินต่อ</span>
                    </Button>
                  ) : (
                    <Button
                      disabled={!isOpen || isJoining}
                      onClick={() => handleJoin(m)}
                    >
                      {isJoining ? (
                        <>
                          <Loader2 className="animate-spin" />
                          <span>กำลังสร้างรายการ...</span>
                        </>
                      ) : isOpen ? (
                        <span>เข้าร่วม &amp; จ่ายเงิน</span>
                      ) : (
                        <span>เต็มแล้ว</span>
                      )}
                    </Button>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* Join Match Payment Modal */}
      <Dialog
        open={Boolean(pendingCharge)}
        onOpenChange={(open) => {
          if (!open && !confirmingPayment) setPendingCharge(null);
        }}
      >
        {pendingCharge && (
          <DialogContent className="max-w-sm space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <QrCode className="size-5 text-primary" />
                <span>ชำระค่าเข้าร่วมก๊วน</span>
              </DialogTitle>
              <DialogDescription>
                สแกนพร้อมเพย์ QR เพื่อยืนยันสิทธิ์เข้าร่วมก๊วนทันที
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-4 text-xs">
              <p className="text-sm font-semibold text-foreground">
                {pendingCharge.match.title}
              </p>
              <p className="flex items-center gap-2 text-muted-foreground">
                <MapPin className="size-3.5 shrink-0 text-primary" />
                <span>{pendingCharge.match.venueName}</span>
              </p>
              {pendingCharge.match.courtNames.length > 0 && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Ticket className="size-3.5 shrink-0 text-primary" />
                  <span>{pendingCharge.match.courtNames.join(", ")}</span>
                </p>
              )}
              <p className="flex items-center gap-2 text-muted-foreground">
                <Clock className="size-3.5 shrink-0 text-primary" />
                <span className="tabular-nums">
                  {formatThaiDate(pendingCharge.match.bookingStartAt)} ·{" "}
                  {formatThaiTimeRange(
                    pendingCharge.match.bookingStartAt,
                    pendingCharge.match.bookingEndAt
                  )}
                </span>
              </p>
            </div>

            <div className="flex flex-col items-center gap-4 py-2 text-center">
              {pendingCharge.qrDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pendingCharge.qrDataUrl}
                  alt="พร้อมเพย์ QR"
                  className="size-48 rounded-lg border border-border bg-white p-2"
                />
              )}
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">ยอดชำระสุทธิ</p>
                <p className="text-xl font-bold tabular-nums text-primary">
                  {formatBaht(pendingCharge.amountSatang)}
                </p>
              </div>
            </div>

            <DialogFooter className="pt-0 sm:flex-col">
              <Button
                size="lg"
                disabled={confirmingPayment}
                onClick={handleConfirmJoin}
                className="w-full"
              >
                {confirmingPayment ? (
                  <>
                    <Loader2 className="animate-spin" />
                    <span>กำลังยืนยันการชำระเงิน...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 />
                    <span>จำลองจ่ายเงินเข้าก๊วนสำเร็จ (Sandbox)</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* Withdraw Confirmation Dialog */}
      <Dialog
        open={Boolean(withdrawTarget)}
        onOpenChange={(open) => {
          if (!open && !withdrawing) setWithdrawTarget(null);
        }}
      >
        {withdrawTarget && (
          <DialogContent className="max-w-md space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-5 shrink-0" />
                <span>ยืนยันการถอนตัวจากก๊วน</span>
              </DialogTitle>
              <DialogDescription>
                {withdrawTarget.title} · {withdrawTarget.venueName}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">ยอดเงินคืน 100%</span>
                <span className="text-base font-bold tabular-nums text-primary">
                  {formatBaht(withdrawTarget.pricePerPersonSatang)}
                </span>
              </div>
              <p className="text-muted-foreground">
                ถอนตัวได้ก่อน {formatThaiDateTime(withdrawTarget.withdrawDeadlineAt)} น.
                ระบบจะเปิดที่ว่างให้ผู้เล่นคนอื่นสมัครต่อได้ทันที
              </p>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                disabled={withdrawing}
                onClick={() => setWithdrawTarget(null)}
              >
                ยกเลิก
              </Button>
              <Button
                variant="destructive"
                disabled={withdrawing}
                onClick={handleConfirmWithdraw}
              >
                {withdrawing ? (
                  <>
                    <Loader2 className="animate-spin" />
                    <span>กำลังถอนตัว...</span>
                  </>
                ) : (
                  <span>ยืนยันถอนตัวและรับเงินคืน</span>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
