"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Landmark,
  LayoutGrid,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Phone,
  Play,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Unlock,
  X,
  XCircle,
} from "lucide-react";
import { formatBaht } from "@/shared/money";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";
import { emitToast } from "@/components/ui/toast";

type QueueFilter = "PENDING" | "ACTIVE" | "HELD" | "REJECTED" | "ALL";

interface AuthUser {
  userId: string;
  globalRole: "PLAYER" | "PARTNER" | "ADMIN";
  displayName: string;
  email?: string | null;
}

interface KycItem {
  kyc_id: string;
  venue_id: string;
  venue_name: string;
  venue_status: string;
  address_text: string;
  province: string;
  district: string;
  phone: string;
  gp_rate_bps: number;
  payout_hold: boolean;
  entity_type: string;
  legal_name: string;
  bank_code: string;
  bank_account_last4: string;
  bank_account_name: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | string;
  rejection_reason: string | null;
  court_count: number;
  created_at: string;
}

interface SettlementSummary {
  expiredHolds: number;
  venueBatchesCreated: number;
  hostBatchesCreated: number;
  totalSettledSatang: number;
}

interface ApproveConfirmState {
  item: KycItem;
  gpRateBps: number;
}

interface PayoutHoldConfirmState {
  item: KycItem;
  nextHold: boolean;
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

function getEntityTypeLabel(entityType: string): string {
  if (entityType === "JURISTIC") return "นิติบุคคล";
  if (entityType === "INDIVIDUAL") return "บุคคลธรรมดา";
  return "ผู้ประกอบการ";
}

function parseGpPercentToBps(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 50) return null;
  return Math.round(parsed * 100);
}

function KycStatusBadge({ status }: { status: string }) {
  if (status === "PENDING") {
    return (
      <Badge variant="warning">
        <Clock className="size-3" />
        รออนุมัติ
      </Badge>
    );
  }
  if (status === "APPROVED") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="size-3" />
        อนุมัติแล้ว
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <Badge variant="destructive">
        <XCircle className="size-3" />
        ปฏิเสธ
      </Badge>
    );
  }
  return <Badge variant="secondary">รอดำเนินการ</Badge>;
}

export default function AdminPortalPage() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [queue, setQueue] = useState<KycItem[]>([]);
  const [filterTab, setFilterTab] = useState<QueueFilter>("PENDING");
  const [searchQuery, setSearchQuery] = useState("");
  const hasUserSelectedTab = useRef(false);
  const requestIdRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [gpPercentInputs, setGpPercentInputs] = useState<Record<string, string>>(
    {}
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [runningSettlement, setRunningSettlement] = useState(false);
  const [settlementResult, setSettlementResult] =
    useState<SettlementSummary | null>(null);
  const [approveTarget, setApproveTarget] =
    useState<ApproveConfirmState | null>(null);
  const [rejectTarget, setRejectTarget] = useState<KycItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [payoutHoldTarget, setPayoutHoldTarget] =
    useState<PayoutHoldConfirmState | null>(null);
  const [settlementDialogOpen, setSettlementDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openAdminLoginModal = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent("courtbook:open-auth", {
        detail: {
          mode: "login",
          reason:
            "เข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบ (admin@courtbook.th) เพื่อจัดการคำขอ KYC และรอบโอนเงิน",
        },
      })
    );
  }, []);

  const loadQueue = useCallback(async (showSkeleton = false) => {
    const reqId = ++requestIdRef.current;
    if (showSkeleton) setLoading(true);
    setError(null);
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      const meJson = meRes.ok ? await meRes.json() : { user: null };
      if (reqId !== requestIdRef.current) return;

      const nextUser: AuthUser | null = meJson.user ?? null;
      setAuthUser(nextUser);

      if (nextUser?.globalRole !== "ADMIN") {
        setQueue([]);
        setSettlementResult(null);
        return;
      }

      const res = await fetch("/api/v1/admin/kyc", { cache: "no-store" });
      if (reqId !== requestIdRef.current) return;

      const json = await res.json();
      if (reqId !== requestIdRef.current) return;

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setAuthUser(null);
          setQueue([]);
          return;
        }
        setError(
          json.error?.message ??
            "ไม่สามารถโหลดรายการตรวจสอบ KYC ได้ กรุณาลองใหม่อีกครั้ง"
        );
      } else {
        const items: KycItem[] = json.queue ?? [];
        setQueue(items);
        if (!hasUserSelectedTab.current) {
          const hasPending = items.some((item) => item.status === "PENDING");
          setFilterTab(hasPending ? "PENDING" : "ALL");
        }
        setGpPercentInputs((prev) => {
          const next: Record<string, string> = {};
          for (const item of items) {
            next[item.kyc_id] =
              prev[item.kyc_id] ?? (item.gp_rate_bps / 100).toFixed(1);
          }
          return next;
        });
      }
    } catch {
      if (reqId !== requestIdRef.current) return;
      setError("เกิดข้อผิดพลาดในการเชื่อมต่อระบบ กรุณาลองใหม่อีกครั้ง");
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadQueue(true);
    const onAuthChanged = () => {
      loadQueue(true);
    };
    window.addEventListener("courtbook:auth-changed", onAuthChanged);
    return () =>
      window.removeEventListener("courtbook:auth-changed", onAuthChanged);
  }, [loadQueue]);

  function handleSelectFilterTab(nextTab: QueueFilter) {
    hasUserSelectedTab.current = true;
    setFilterTab(nextTab);
  }

  function handleRequestApprove(item: KycItem) {
    const rawPercent =
      gpPercentInputs[item.kyc_id] ?? (item.gp_rate_bps / 100).toFixed(1);
    const gpRateBps = parseGpPercentToBps(rawPercent);
    if (gpRateBps === null) {
      emitToast({
        title: "อัตรา GP % ไม่ถูกต้อง",
        description: "กรุณาระบุอัตรา GP ระหว่าง 0.0% ถึง 50.0%",
        variant: "destructive",
      });
      return;
    }
    setApproveTarget({ item, gpRateBps });
  }

  async function handleConfirmApprove() {
    if (!approveTarget) return;
    const { item, gpRateBps } = approveTarget;

    setBusyKey(`approve:${item.kyc_id}`);
    try {
      const res = await fetch("/api/v1/admin/kyc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REVIEW_KYC",
          kycId: item.kyc_id,
          decision: "APPROVED",
          gpRateBps,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setGpPercentInputs((prev) => ({
          ...prev,
          [item.kyc_id]: (gpRateBps / 100).toFixed(1),
        }));
        setApproveTarget(null);
        emitToast({
          title: "อนุมัติเปิดสนามเรียบร้อยแล้ว",
          description: `${item.venue_name} เปิดให้บริการออนไลน์แล้ว (GP ${(
            gpRateBps / 100
          ).toFixed(1)}%)`,
          variant: "success",
        });
        await loadQueue(false);
      } else {
        emitToast({
          title: "อนุมัติคำขอ KYC ไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
          variant: "destructive",
        });
      }
    } catch {
      emitToast({
        title: "เชื่อมต่อระบบไม่สำเร็จ",
        description: "ไม่สามารถอนุมัติคำขอ KYC ได้ในขณะนี้",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveApprovedGp(item: KycItem) {
    const rawPercent =
      gpPercentInputs[item.kyc_id] ?? (item.gp_rate_bps / 100).toFixed(1);
    const gpRateBps = parseGpPercentToBps(rawPercent);
    if (gpRateBps === null) {
      emitToast({
        title: "อัตรา GP % ไม่ถูกต้อง",
        description: "กรุณาระบุอัตรา GP ระหว่าง 0.0% ถึง 50.0%",
        variant: "destructive",
      });
      return;
    }

    setBusyKey(`gp:${item.venue_id}`);
    try {
      const res = await fetch("/api/v1/admin/kyc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_CONTROLS",
          venueId: item.venue_id,
          gpRateBps,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setGpPercentInputs((prev) => ({
          ...prev,
          [item.kyc_id]: (gpRateBps / 100).toFixed(1),
        }));
        emitToast({
          title: "บันทึกอัตรา GP เรียบร้อยแล้ว",
          description: `${item.venue_name} ปรับอัตรา GP เป็น ${(
            gpRateBps / 100
          ).toFixed(1)}%`,
          variant: "success",
        });
        await loadQueue(false);
      } else {
        emitToast({
          title: "บันทึกอัตรา GP ไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
          variant: "destructive",
        });
      }
    } catch {
      emitToast({
        title: "เชื่อมต่อระบบไม่สำเร็จ",
        description: "ไม่สามารถบันทึกอัตรา GP ได้ในขณะนี้",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;

    setBusyKey(`reject:${rejectTarget.kyc_id}`);
    try {
      const res = await fetch("/api/v1/admin/kyc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REVIEW_KYC",
          kycId: rejectTarget.kyc_id,
          decision: "REJECTED",
          rejectionReason: rejectionReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        const targetName = rejectTarget.venue_name;
        setRejectTarget(null);
        setRejectionReason("");
        emitToast({
          title: "ปฏิเสธคำขอ KYC เรียบร้อยแล้ว",
          description: `ส่งคืน "${targetName}" กลับเป็นแบบร่างเพื่อให้เจ้าของสนามแก้ไขแล้ว`,
          variant: "success",
        });
        await loadQueue(false);
      } else {
        emitToast({
          title: "ปฏิเสธคำขอ KYC ไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
          variant: "destructive",
        });
      }
    } catch {
      emitToast({
        title: "เชื่อมต่อระบบไม่สำเร็จ",
        description: "ไม่สามารถปฏิเสธคำขอ KYC ได้ในขณะนี้",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmPayoutHold() {
    if (!payoutHoldTarget) return;
    const { item, nextHold } = payoutHoldTarget;

    setBusyKey(`hold:${item.venue_id}`);
    try {
      const res = await fetch("/api/v1/admin/kyc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_CONTROLS",
          venueId: item.venue_id,
          payoutHold: nextHold,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setPayoutHoldTarget(null);
        emitToast({
          title: nextHold
            ? "พักการโอนเงินเรียบร้อยแล้ว"
            : "ปลดล็อกโอนเงินเรียบร้อยแล้ว",
          description: nextHold
            ? `ระงับการโอนเงินอัตโนมัติสำหรับ "${item.venue_name}" ชั่วคราวแล้ว`
            : `เปิดการโอนเงินปกติ (T+1/T+2) สำหรับ "${item.venue_name}" แล้ว`,
          variant: nextHold ? "warning" : "success",
        });
        await loadQueue(false);
      } else {
        emitToast({
          title: "อัปเดตสถานะการโอนเงินไม่สำเร็จ",
          description: json.error?.message ?? "กรุณาลองใหม่อีกครั้ง",
          variant: "destructive",
        });
      }
    } catch {
      emitToast({
        title: "เชื่อมต่อระบบไม่สำเร็จ",
        description: "ไม่สามารถอัปเดตสถานะการโอนเงินได้ในขณะนี้",
        variant: "destructive",
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmSettlementCron() {
    setRunningSettlement(true);
    try {
      const res = await fetch("/api/cron/settlement", { method: "POST" });
      const json = await res.json();
      if (res.ok) {
        const summary: SettlementSummary = {
          expiredHolds: json.expiredHolds ?? 0,
          venueBatchesCreated: json.settlement?.venueBatchesCreated ?? 0,
          hostBatchesCreated: json.settlement?.hostBatchesCreated ?? 0,
          totalSettledSatang: json.settlement?.totalSettledSatang ?? 0,
        };
        setSettlementResult(summary);
        setSettlementDialogOpen(false);
        emitToast({
          title: "รันรอบโอนเงิน (T+1/T+2) เรียบร้อยแล้ว",
          description: `ปลดคิวหมดอายุ ${summary.expiredHolds} รายการ · โอนสนาม ${summary.venueBatchesCreated} รอบ · คืนก๊วน ${summary.hostBatchesCreated} รอบ · รวม ${formatBaht(
            summary.totalSettledSatang
          )}`,
          variant: "success",
          durationMs: 6000,
        });
      } else {
        setSettlementResult(null);
        emitToast({
          title: "ไม่สามารถรันรอบโอนเงินได้",
          description: json.error?.message ?? "เกิดข้อผิดพลาดในการรันรอบโอนเงิน",
          variant: "destructive",
        });
      }
    } catch {
      emitToast({
        title: "เชื่อมต่อระบบไม่สำเร็จ",
        description: "ไม่สามารถรันรอบโอนเงินได้ในขณะนี้",
        variant: "destructive",
      });
    } finally {
      setRunningSettlement(false);
    }
  }

  const isAdmin = authUser?.globalRole === "ADMIN";
  const pendingCount = queue.filter((q) => q.status === "PENDING").length;
  const activeCount = queue.filter(
    (q) => q.status === "APPROVED" || q.venue_status === "ACTIVE"
  ).length;
  const heldCount = queue.filter((q) => q.payout_hold).length;
  const rejectedCount = queue.filter((q) => q.status === "REJECTED").length;

  const filterTabs: Array<{
    key: QueueFilter;
    label: string;
    count: number;
  }> = [
    { key: "PENDING", label: "รออนุมัติ KYC", count: pendingCount },
    { key: "ACTIVE", label: "เปิดให้บริการ", count: activeCount },
    { key: "HELD", label: "พักการโอน", count: heldCount },
    { key: "REJECTED", label: "ปฏิเสธ", count: rejectedCount },
    { key: "ALL", label: "ทั้งหมด", count: queue.length },
  ];

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredQueue = queue.filter((item) => {
    const matchesTab =
      filterTab === "ALL"
        ? true
        : filterTab === "PENDING"
          ? item.status === "PENDING"
          : filterTab === "ACTIVE"
            ? item.status === "APPROVED" || item.venue_status === "ACTIVE"
            : filterTab === "HELD"
              ? item.payout_hold
              : item.status === "REJECTED";

    if (!matchesTab) return false;
    if (!normalizedSearch) return true;

    return (
      item.venue_name.toLowerCase().includes(normalizedSearch) ||
      item.legal_name.toLowerCase().includes(normalizedSearch)
    );
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              ตรวจสอบและอนุมัติสนาม (KYC)
            </h1>
            <Badge variant="outline">
              <ShieldCheck className="size-3" />
              ผู้ดูแลระบบ
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            อนุมัติคำขอเปิดสนาม กำหนดอัตราค่าบริการ GP ควบคุมการพักโอน และรันรอบโอนเงิน
          </p>
        </div>

        {!loading && isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => loadQueue(true)}
            >
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
              รีเฟรชรายการ
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={runningSettlement}
              onClick={() => setSettlementDialogOpen(true)}
            >
              {runningSettlement ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Play className="size-4" />
              )}
              {runningSettlement
                ? "กำลังรันรอบโอนเงิน..."
                : "รันรอบโอนเงิน (T+1/T+2)"}
            </Button>
          </div>
        )}
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Card>
            <CardHeader>
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-72" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Access Restricted Card (Not Logged In or Non-Admin) */}
      {!loading && !isAdmin && (
        <Card className="p-6">
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-primary">
              <Lock className="size-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">
                จำกัดสิทธิ์เฉพาะผู้ดูแลระบบ
              </h2>
              <p className="text-sm text-muted-foreground">
                {authUser
                  ? `บัญชีปัจจุบัน (${authUser.displayName}) ไม่มีสิทธิ์เข้าถึงหน้าผู้ดูแลระบบ กรุณาเปลี่ยนไปใช้บัญชีแอดมิน (admin@courtbook.th)`
                  : "กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบเพื่อตรวจสอบคำขอเปิดสนาม (KYC) และจัดการรอบโอนเงิน"}
              </p>
            </div>
            <Button type="button" onClick={openAdminLoginModal}>
              <LogIn className="size-4" />
              <span>เข้าสู่ระบบด้วยบัญชีแอดมิน</span>
            </Button>
          </div>
        </Card>
      )}

      {/* Admin API Error */}
      {!loading && isAdmin && error && (
        <Alert variant="destructive">
          <XCircle className="size-4" />
          <AlertTitle>ไม่สามารถโหลดข้อมูลได้</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Settlement Summary Result */}
      {!loading && isAdmin && settlementResult && (
        <Alert variant="success">
          <CheckCircle2 className="size-4" />
          <div className="flex items-start justify-between gap-2">
            <AlertTitle>ผลการรันรอบโอนเงินอัตโนมัติ (T+1/T+2)</AlertTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="ปิดสรุปรอบโอนเงิน"
              onClick={() => setSettlementResult(null)}
              className="h-7 w-7 text-current opacity-70 hover:opacity-100"
            >
              <X className="size-4" />
            </Button>
          </div>
          <AlertDescription>
            <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-4">
              <div className="rounded-md bg-card px-4 py-2">
                <div className="text-xs text-muted-foreground">
                  ปลดคิวหมดอายุ
                </div>
                <div className="text-sm font-semibold tabular-nums text-foreground">
                  {settlementResult.expiredHolds} รายการ
                </div>
              </div>
              <div className="rounded-md bg-card px-4 py-2">
                <div className="text-xs text-muted-foreground">
                  รอบโอนสนาม
                </div>
                <div className="text-sm font-semibold tabular-nums text-foreground">
                  {settlementResult.venueBatchesCreated} รอบ
                </div>
              </div>
              <div className="rounded-md bg-card px-4 py-2">
                <div className="text-xs text-muted-foreground">
                  รอบคืนผู้จัดก๊วน
                </div>
                <div className="text-sm font-semibold tabular-nums text-foreground">
                  {settlementResult.hostBatchesCreated} รอบ
                </div>
              </div>
              <div className="rounded-md bg-card px-4 py-2">
                <div className="text-xs text-muted-foreground">
                  ยอดรวมโอน
                </div>
                <div className="text-sm font-semibold tabular-nums text-primary">
                  {formatBaht(settlementResult.totalSettledSatang)}
                </div>
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {/* Main Content */}
      {!loading && isAdmin && !error && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-card p-4">
              <span className="text-xs font-medium text-muted-foreground">
                รออนุมัติ KYC
              </span>
              <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {pendingCount}
              </span>
            </div>
            <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-card p-4">
              <span className="text-xs font-medium text-muted-foreground">
                เปิดให้บริการ
              </span>
              <span className="text-2xl font-semibold tabular-nums tracking-tight text-primary">
                {activeCount}
              </span>
            </div>
            <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-card p-4">
              <span className="text-xs font-medium text-muted-foreground">
                พักการโอนเงิน
              </span>
              <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {heldCount}
              </span>
            </div>
            <div className="flex min-h-24 flex-col justify-between gap-2 rounded-lg border border-border bg-card p-4">
              <span className="text-xs font-medium text-muted-foreground">
                ปฏิเสธ
              </span>
              <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {rejectedCount}
              </span>
            </div>
          </div>

          {/* KYC Queue Card with Search & Expanded Filter Tabs */}
          <Card>
            <CardHeader className="space-y-4">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="space-y-1">
                  <CardTitle>รายการคำขอตรวจสอบ KYC</CardTitle>
                  <CardDescription>
                    ตรวจสอบข้อมูลสนาม บัญชีรับเงิน กำหนดอัตรา GP และควบคุมการโอนเงิน
                  </CardDescription>
                </div>

                {/* Search Input */}
                <div className="relative w-full md:w-72">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อสนาม หรือผู้จดทะเบียน..."
                    aria-label="ค้นหาชื่อสนาม หรือผู้จดทะเบียน"
                    className="pl-9 pr-9"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="ล้างคำค้นหา"
                      className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Tabs */}
              <div
                role="tablist"
                aria-label="กรองรายการ KYC"
                className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-background p-1"
              >
                {filterTabs.map((tab) => {
                  const isSelected = filterTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => handleSelectFilterTab(tab.key)}
                      className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-2 py-1 text-xs leading-none tabular-nums ${
                          isSelected
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-muted text-foreground"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </CardHeader>

            <CardContent className="p-0">
              {filteredQueue.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 border-t border-border p-6 text-center">
                  <ShieldCheck className="size-6 text-muted-foreground" />
                  <p className="text-sm font-medium text-foreground">
                    {normalizedSearch
                      ? `ไม่พบสนามที่ตรงกับ "${searchQuery.trim()}"`
                      : filterTab === "PENDING"
                        ? "ไม่มีรายการรออนุมัติ KYC ในขณะนี้"
                        : filterTab === "HELD"
                          ? "ไม่มีสนามที่พักการโอนเงินในขณะนี้"
                          : filterTab === "REJECTED"
                            ? "ไม่มีรายการที่ถูกปฏิเสธ"
                            : "ยังไม่มีรายการคำขอ KYC ในหมวดนี้"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {normalizedSearch
                      ? "ลองค้นหาด้วยชื่อสนามหรือชื่อผู้จดทะเบียนอื่น หรือสลับหมวดตัวกรอง"
                      : filterTab === "PENDING"
                        ? "คำขอเปิดสนามทั้งหมดได้รับการตรวจสอบครบถ้วนแล้ว"
                        : "เมื่อมีข้อมูลสนามในสถานะนี้ รายการจะปรากฏที่นี่"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    {normalizedSearch && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSearchQuery("")}
                      >
                        ล้างคำค้นหา
                      </Button>
                    )}
                    {filterTab !== "ALL" && queue.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleSelectFilterTab("ALL")}
                      >
                        ดูรายการทั้งหมด ({queue.length})
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-border border-t border-border">
                  {filteredQueue.map((item) => {
                    const isPending = item.status === "PENDING";
                    const isApproved = item.status === "APPROVED";
                    const isRejected = item.status === "REJECTED";
                    const isRowBusy =
                      busyKey === `approve:${item.kyc_id}` ||
                      busyKey === `reject:${item.kyc_id}` ||
                      busyKey === `gp:${item.venue_id}` ||
                      busyKey === `hold:${item.venue_id}`;
                    const venueStatusMeta = getVenueStatusMeta(
                      item.venue_status
                    );
                    const rawGpInput =
                      gpPercentInputs[item.kyc_id] ??
                      (item.gp_rate_bps / 100).toFixed(1);
                    const parsedGpBps = parseGpPercentToBps(rawGpInput);
                    const isGpUnchanged =
                      parsedGpBps !== null && parsedGpBps === item.gp_rate_bps;

                    return (
                      <div
                        key={item.kyc_id}
                        className="space-y-4 p-4 transition-colors hover:bg-muted/20 sm:p-6"
                      >
                        {/* Top row: Venue title + Status Badges */}
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Building2 className="size-4 shrink-0 text-primary" />
                              <h3 className="text-base font-semibold text-foreground">
                                {item.venue_name}
                              </h3>
                              <Badge variant={venueStatusMeta.variant}>
                                {venueStatusMeta.label}
                              </Badge>
                              <Badge variant="secondary">
                                {getEntityTypeLabel(item.entity_type)}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              ผู้จดทะเบียน: {item.legal_name}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <KycStatusBadge status={item.status} />
                            {item.payout_hold && (
                              <Badge variant="destructive">
                                <Lock className="size-3" />
                                พักการโอนเงิน
                              </Badge>
                            )}
                          </div>
                        </div>

                        {/* Enriched Venue & Payout Metadata (flat grid, no nested box borders) */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                          <div className="space-y-1 sm:col-span-2 lg:col-span-2">
                            <span className="block text-xs text-muted-foreground">
                              ที่ตั้งสนาม
                            </span>
                            <div className="flex items-start gap-2 text-xs text-foreground">
                              <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                              <div className="min-w-0 space-y-1">
                                <p className="font-medium leading-relaxed">
                                  {item.address_text}
                                </p>
                                <p className="text-muted-foreground">
                                  {item.district}, {item.province}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-xs text-muted-foreground">
                              ติดต่อและจำนวนคอร์ท
                            </span>
                            <div className="space-y-1 text-xs text-foreground">
                              <span className="flex items-center gap-2 font-mono font-medium">
                                <Phone className="size-4 shrink-0 text-muted-foreground" />
                                {item.phone}
                              </span>
                              <span
                                className={`flex items-center gap-2 font-medium tabular-nums ${
                                  item.court_count === 0
                                    ? "text-amber-700"
                                    : "text-foreground"
                                }`}
                              >
                                <LayoutGrid className="size-4 shrink-0 text-muted-foreground" />
                                {item.court_count > 0
                                  ? `${item.court_count} คอร์ทพร้อมให้บริการ`
                                  : "0 คอร์ท (ยังไม่ได้เปิดใช้งานคอร์ท)"}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-xs text-muted-foreground">
                              บัญชีรับโอนเงิน · GP ปัจจุบัน
                            </span>
                            <div className="space-y-1 text-xs text-foreground">
                              <span className="flex items-center gap-2 font-mono font-medium">
                                <Landmark className="size-4 shrink-0 text-muted-foreground" />
                                {item.bank_code} · ***-{item.bank_account_last4}
                              </span>
                              <p className="truncate text-muted-foreground">
                                {item.bank_account_name || item.legal_name} ·{" "}
                                <span className="font-semibold tabular-nums text-foreground">
                                  GP {(item.gp_rate_bps / 100).toFixed(1)}%
                                </span>
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Rejection reason inline note when rejected */}
                        {isRejected && item.rejection_reason && (
                          <div className="flex items-start gap-2 rounded-md bg-destructive/10 px-4 py-2 text-xs text-destructive">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                            <span>
                              <strong className="font-medium">
                                เหตุผลที่ปฏิเสธ:
                              </strong>{" "}
                              {item.rejection_reason}
                            </span>
                          </div>
                        )}

                        {/* Action Bar (flat muted surface, no nested border) */}
                        <div className="flex flex-col gap-4 rounded-lg bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                          {/* Left: Approval or Post-Approval GP Edit Controls */}
                          <div className="flex flex-wrap items-center gap-2">
                            {isPending && (
                              <>
                                <div className="flex items-center gap-2">
                                  <Label
                                    htmlFor={`gp-${item.kyc_id}`}
                                    className="text-xs text-muted-foreground"
                                  >
                                    GP
                                  </Label>
                                  <Input
                                    id={`gp-${item.kyc_id}`}
                                    type="number"
                                    min={0}
                                    max={50}
                                    step={0.1}
                                    value={rawGpInput}
                                    onChange={(e) =>
                                      setGpPercentInputs((prev) => ({
                                        ...prev,
                                        [item.kyc_id]: e.target.value,
                                      }))
                                    }
                                    aria-label={`GP % สำหรับ ${item.venue_name}`}
                                    className="w-20 bg-card px-2 text-center font-mono text-xs tabular-nums"
                                  />
                                  <span className="text-xs text-muted-foreground">
                                    %
                                  </span>
                                </div>

                                <Button
                                  type="button"
                                  variant="default"
                                  disabled={isRowBusy}
                                  onClick={() => handleRequestApprove(item)}
                                >
                                  {busyKey === `approve:${item.kyc_id}` ? (
                                    <Loader2 className="size-4 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="size-4" />
                                  )}
                                  อนุมัติเปิดสนาม
                                </Button>

                                <Button
                                  type="button"
                                  variant="outline"
                                  disabled={isRowBusy}
                                  onClick={() => {
                                    setRejectTarget(item);
                                    setRejectionReason(
                                      item.rejection_reason ?? ""
                                    );
                                  }}
                                  className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <XCircle className="size-4" />
                                  ปฏิเสธ
                                </Button>
                              </>
                            )}

                            {isApproved && (
                              <>
                                <div className="flex items-center gap-2">
                                  <Label
                                    htmlFor={`gp-${item.kyc_id}`}
                                    className="text-xs text-muted-foreground"
                                  >
                                    ปรับ GP
                                  </Label>
                                  <Input
                                    id={`gp-${item.kyc_id}`}
                                    type="number"
                                    min={0}
                                    max={50}
                                    step={0.1}
                                    value={rawGpInput}
                                    onChange={(e) =>
                                      setGpPercentInputs((prev) => ({
                                        ...prev,
                                        [item.kyc_id]: e.target.value,
                                      }))
                                    }
                                    aria-label={`แก้ไข GP % สำหรับ ${item.venue_name}`}
                                    className="w-20 bg-card px-2 text-center font-mono text-xs tabular-nums"
                                  />
                                  <span className="text-xs text-muted-foreground">
                                    %
                                  </span>
                                </div>

                                <Button
                                  type="button"
                                  variant="outline"
                                  disabled={isRowBusy || isGpUnchanged}
                                  onClick={() => handleSaveApprovedGp(item)}
                                >
                                  {busyKey === `gp:${item.venue_id}` ? (
                                    <Loader2 className="size-4 animate-spin" />
                                  ) : (
                                    <Save className="size-4" />
                                  )}
                                  บันทึก GP
                                </Button>
                              </>
                            )}

                            {isRejected && (
                              <span className="text-xs text-muted-foreground">
                                ส่งคืนสถานะแบบร่างเพื่อให้เจ้าของสนามแก้ไขและส่งคำขอใหม่
                              </span>
                            )}
                          </div>

                          {/* Right: Action-oriented Payout Hold Control */}
                          <div className="flex flex-wrap items-center gap-2">
                            {item.payout_hold ? (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={isRowBusy}
                                onClick={() =>
                                  setPayoutHoldTarget({ item, nextHold: false })
                                }
                              >
                                {busyKey === `hold:${item.venue_id}` ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : (
                                  <Unlock className="size-4" />
                                )}
                                ปลดล็อกโอนเงิน
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={isRowBusy}
                                onClick={() =>
                                  setPayoutHoldTarget({ item, nextHold: true })
                                }
                                className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              >
                                {busyKey === `hold:${item.venue_id}` ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : (
                                  <Lock className="size-4" />
                                )}
                                พักการโอนเงิน
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* 1. Approve KYC Confirmation Dialog */}
      <Dialog
        open={Boolean(approveTarget)}
        onOpenChange={(open) => {
          if (
            !open &&
            (!approveTarget ||
              busyKey !== `approve:${approveTarget.item.kyc_id}`)
          ) {
            setApproveTarget(null);
          }
        }}
      >
        <DialogContent>
          {approveTarget && (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>ยืนยันการอนุมัติเปิดสนาม</DialogTitle>
                <DialogDescription>
                  ตรวจสอบข้อมูลและอัตราค่าบริการ GP ก่อนเปิดให้บริการออนไลน์
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2 rounded-lg bg-muted/40 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">ชื่อสนาม</span>
                  <span className="font-semibold text-foreground">
                    {approveTarget.item.venue_name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">ผู้จดทะเบียน</span>
                  <span className="text-foreground">
                    {approveTarget.item.legal_name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">คอร์ทพร้อมใช้</span>
                  <span className="tabular-nums text-foreground">
                    {approveTarget.item.court_count} คอร์ท
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">อัตราค่าบริการ GP</span>
                  <span className="font-semibold tabular-nums text-primary">
                    {(approveTarget.gpRateBps / 100).toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-md bg-amber-50 p-4 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
                <p className="leading-relaxed">
                  เมื่อยืนยันแล้ว สนามนี้จะเปลี่ยนสถานะเป็น{" "}
                  <strong>เปิดให้บริการ</strong>{" "}
                  และเปิดรับการจองออนไลน์จากผู้เล่นทันที
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyKey === `approve:${approveTarget.item.kyc_id}`}
                  onClick={() => setApproveTarget(null)}
                >
                  ยกเลิก
                </Button>
                <Button
                  type="button"
                  variant="default"
                  disabled={busyKey === `approve:${approveTarget.item.kyc_id}`}
                  onClick={handleConfirmApprove}
                >
                  {busyKey === `approve:${approveTarget.item.kyc_id}` ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="size-4" />
                  )}
                  {busyKey === `approve:${approveTarget.item.kyc_id}`
                    ? "กำลังอนุมัติ..."
                    : "อนุมัติเปิดสนาม"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 2. Payout Hold / Release Confirmation Dialog */}
      <Dialog
        open={Boolean(payoutHoldTarget)}
        onOpenChange={(open) => {
          if (
            !open &&
            (!payoutHoldTarget ||
              busyKey !== `hold:${payoutHoldTarget.item.venue_id}`)
          ) {
            setPayoutHoldTarget(null);
          }
        }}
      >
        <DialogContent>
          {payoutHoldTarget && (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>
                  {payoutHoldTarget.nextHold
                    ? "ยืนยันการพักการโอนเงิน"
                    : "ยืนยันการปลดล็อกโอนเงิน"}
                </DialogTitle>
                <DialogDescription>
                  {payoutHoldTarget.item.venue_name} (
                  {payoutHoldTarget.item.legal_name})
                </DialogDescription>
              </DialogHeader>

              <div
                className={`flex items-start gap-2 rounded-md p-4 text-xs leading-relaxed ${
                  payoutHoldTarget.nextHold
                    ? "bg-destructive/10 text-destructive"
                    : "bg-emerald-50 text-emerald-900"
                }`}
              >
                {payoutHoldTarget.nextHold ? (
                  <Lock className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <Unlock className="mt-0.5 size-4 shrink-0 text-primary" />
                )}
                <p>
                  {payoutHoldTarget.nextHold
                    ? "การพักการโอนเงินจะระงับการสร้างรอบโอนอัตโนมัติ (T+1/T+2) สำหรับสนามนี้ชั่วคราว จนกว่าผู้ดูแลระบบจะปลดล็อกอีกครั้ง"
                    : "การปลดล็อกจะเปิดให้สนามนี้กลับมารับเงินโอนอัตโนมัติตามรอบ (T+1/T+2) ในรอบการประมวลผลถัดไป"}
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyKey === `hold:${payoutHoldTarget.item.venue_id}`}
                  onClick={() => setPayoutHoldTarget(null)}
                >
                  ยกเลิก
                </Button>
                <Button
                  type="button"
                  variant={
                    payoutHoldTarget.nextHold ? "destructive" : "default"
                  }
                  disabled={busyKey === `hold:${payoutHoldTarget.item.venue_id}`}
                  onClick={handleConfirmPayoutHold}
                >
                  {busyKey === `hold:${payoutHoldTarget.item.venue_id}` ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : payoutHoldTarget.nextHold ? (
                    <Lock className="size-4" />
                  ) : (
                    <Unlock className="size-4" />
                  )}
                  {busyKey === `hold:${payoutHoldTarget.item.venue_id}`
                    ? "กำลังบันทึก..."
                    : payoutHoldTarget.nextHold
                      ? "พักการโอนเงิน"
                      : "ปลดล็อกโอนเงิน"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 3. Run Settlement Cron Confirmation Dialog */}
      <Dialog
        open={settlementDialogOpen}
        onOpenChange={(open) => {
          if (!open && !runningSettlement) {
            setSettlementDialogOpen(false);
          }
        }}
      >
        <DialogContent>
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>ยืนยันการรันรอบโอนเงิน (T+1/T+2)</DialogTitle>
              <DialogDescription>
                ระบบจะประมวลผลคิวค้างชำระและสร้างรอบการโอนเงินทันที
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 rounded-lg bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
                <div className="space-y-1 leading-relaxed">
                  <p className="font-medium">ผลกระทบจากการดำเนินการนี้:</p>
                  <ul className="list-disc space-y-1 pl-4">
                    <li>
                      ปลดรายการจองที่ค้างชำระเกินเวลาที่กำหนด (Expire stale
                      holds) เพื่อคืนคอร์ทให้ว่าง
                    </li>
                    <li>
                      สร้างรอบโอนเงินอัตโนมัติ (Settlement payout batches)
                      ให้เจ้าของสนามและคืนเงินผู้จัดก๊วนตามรอบ T+1/T+2
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={runningSettlement}
                onClick={() => setSettlementDialogOpen(false)}
              >
                ยกเลิก
              </Button>
              <Button
                type="button"
                variant="default"
                disabled={runningSettlement}
                onClick={handleConfirmSettlementCron}
              >
                {runningSettlement ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Play className="size-4" />
                )}
                {runningSettlement
                  ? "กำลังรันรอบโอนเงิน..."
                  : "รันรอบโอนเงิน (T+1/T+2)"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* 4. Rejection Reason Dialog */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (
            !open &&
            (!rejectTarget || busyKey !== `reject:${rejectTarget.kyc_id}`)
          ) {
            setRejectTarget(null);
          }
        }}
      >
        <DialogContent>
          {rejectTarget && (
            <form onSubmit={handleConfirmReject} className="space-y-4">
              <DialogHeader>
                <DialogTitle>ปฏิเสธคำขอ KYC</DialogTitle>
                <DialogDescription>
                  {rejectTarget.venue_name} ({rejectTarget.legal_name})
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="kyc-reject-reason">เหตุผลการปฏิเสธ</Label>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {rejectionReason.length}/400
                  </span>
                </div>
                <textarea
                  id="kyc-reject-reason"
                  rows={4}
                  maxLength={400}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="เช่น เอกสารหน้าสมุดบัญชีไม่ชัดเจน หรือชื่อบัญชีไม่ตรงกับชื่อผู้จดทะเบียน..."
                  className="w-full rounded-lg border border-input bg-background px-4 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                />
                <p className="text-xs text-muted-foreground">
                  เมื่อยืนยัน สนามจะถูกเปลี่ยนสถานะกลับเป็นแบบร่างเพื่อให้เจ้าของสนามแก้ไขข้อมูล
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyKey === `reject:${rejectTarget.kyc_id}`}
                  onClick={() => setRejectTarget(null)}
                >
                  ยกเลิก
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={busyKey === `reject:${rejectTarget.kyc_id}`}
                >
                  {busyKey === `reject:${rejectTarget.kyc_id}` ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <XCircle className="size-4" />
                  )}
                  {busyKey === `reject:${rejectTarget.kyc_id}`
                    ? "กำลังบันทึก..."
                    : "ยืนยันการปฏิเสธ"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
