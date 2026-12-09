"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CalendarCheck,
  Check,
  ChevronDown,
  Info,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  PlusCircle,
  Search,
  ShieldCheck,
  Smartphone,
  Trophy,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { emitToast } from "@/components/ui/toast";
import { previewRoles, type PreviewRole } from "@/modules/preview/roles";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AuthMeResponse {
  user: {
    userId: string;
    globalRole: "PLAYER" | "PARTNER" | "ADMIN";
    displayName: string;
    email?: string | null;
  } | null;
  venueMemberships: { venue_id: string; venue_name: string; role: string }[];
}

interface OpenAuthEventDetail {
  mode?: "login" | "register";
  reason?: string;
}

const DEMO_ACCOUNTS = [
  { label: "ผู้เล่น", roleHint: "จองคอร์ท / ก๊วน", email: "player@badminton.th" },
  { label: "เจ้าของสนาม", roleHint: "จัดการสนาม", email: "owner@smasharena.th" },
  {
    label: "พนักงานเคาน์เตอร์",
    roleHint: "วอล์กอิน / เช็กอิน",
    email: "staff@smasharena.th",
  },
  { label: "ผู้ดูแลระบบ", roleHint: "อนุมัติสนาม", email: "admin@courtbook.th" },
];

const PRIMARY_LINKS = [
  { href: "/", label: "ค้นหาสนาม", icon: Search },
  { href: "/matches", label: "ก๊วนตีแบด", icon: Users },
  { href: "/bookings", label: "การจองของฉัน", icon: CalendarCheck },
];

const MOBILE_PRIMARY_LINKS = [
  { href: "/", label: "ค้นหา", icon: Search },
  { href: "/matches", label: "ก๊วน", icon: Users },
  { href: "/bookings", label: "ใบจอง", icon: CalendarCheck },
];

const PARTNER_LINKS = [
  {
    href: "/owner",
    label: "จัดการสนาม",
    description: "ตารางจอง วอล์กอิน และสรุปรายได้",
    icon: LayoutDashboard,
  },
  {
    href: "/owner/register",
    label: "ลงทะเบียนสนามใหม่",
    description: "เปิดรับจองออนไลน์กับ CourtBook",
    icon: PlusCircle,
  },
];

function getRoleLabel(auth: AuthMeResponse): string {
  if (!auth.user) return "";
  if (auth.user.globalRole === "ADMIN") return "ผู้ดูแลระบบ";
  if (auth.user.globalRole === "PLAYER") return "ผู้เล่น";
  if (auth.venueMemberships.some((m) => m.role === "OWNER")) {
    return "เจ้าของสนาม";
  }
  if (auth.venueMemberships.some((m) => m.role === "STAFF")) {
    return "พนักงานเคาน์เตอร์";
  }
  return "เจ้าของสนาม";
}

export function Navbar({ preview = false }: { preview?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const headerRef = useRef<HTMLElement>(null);
  const previewStarting = useRef(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewSelection, setPreviewSelection] = useState<PreviewRole | null>(null);

  const [auth, setAuth] = useState<AuthMeResponse>({
    user: null,
    venueMemberships: [],
  });
  const [openMenu, setOpenMenu] = useState<"partner" | "account" | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [showLogin, setShowLogin] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [email, setEmail] = useState("player@badminton.th");
  const [password, setPassword] = useState("Demo1234!");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regDisplayName, setRegDisplayName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regRole, setRegRole] = useState<"PLAYER" | "PARTNER">("PLAYER");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (res.ok) {
        setAuth(await res.json());
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const startPreview = useCallback(async (role: PreviewRole, navigate: boolean) => {
    if (previewStarting.current) return;
    previewStarting.current = true;
    setPreviewLoading(true);
    try {
      const response = await fetch("/api/preview/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        emitToast({
          variant: "destructive",
          title: data?.error?.message ?? "เปิดโหมดทดลองไม่ได้ กรุณาลองอีกครั้ง",
        });
        return;
      }

      setOpenMenu(null);
      setMobileOpen(false);
      setPreviewSelection(null);
      const destination = previewRoles[role].href;
      if (navigate && pathname !== destination) {
        window.location.assign(destination);
        return;
      }
      await refreshMe();
      window.dispatchEvent(new Event("courtbook:auth-changed"));
      if (navigate) router.refresh();
    } catch {
      emitToast({ variant: "destructive", title: "เชื่อมต่อไม่ได้ ลองกดเริ่มทดลองอีกครั้ง" });
    } finally {
      previewStarting.current = false;
      setPreviewLoading(false);
    }
  }, [pathname, refreshMe, router]);

  const openAuthModal = useCallback(
    (tab: "login" | "register", reason?: string | null) => {
      if (preview) {
        const role = pathname.startsWith("/admin") ? "admin" : pathname.startsWith("/owner") ? "owner" : "player";
        void startPreview(role, false);
        return;
      }
      setOpenMenu(null);
      setMobileOpen(false);
      setAuthTab(tab);
      setAuthReason(reason && reason.trim() ? reason.trim() : null);
      setError(null);
      setShowLogin(true);
    },
    [pathname, preview, startPreview]
  );

  function handleDialogOpenChange(nextOpen: boolean) {
    setShowLogin(nextOpen);
    if (!nextOpen) {
      setAuthReason(null);
      setError(null);
    }
  }

  useEffect(() => {
    refreshMe();
    setOpenMenu(null);
    setMobileOpen(false);
  }, [pathname, refreshMe]);

  useEffect(() => {
    function handleAuthChanged() {
      refreshMe();
    }
    function handleOpenAuth(event: Event) {
      const custom = event as CustomEvent<OpenAuthEventDetail | undefined>;
      const mode = custom.detail?.mode === "register" ? "register" : "login";
      const reason =
        typeof custom.detail?.reason === "string" ? custom.detail.reason : null;
      openAuthModal(mode, reason);
    }

    window.addEventListener("courtbook:auth-changed", handleAuthChanged);
    window.addEventListener("courtbook:open-auth", handleOpenAuth);
    return () => {
      window.removeEventListener("courtbook:auth-changed", handleAuthChanged);
      window.removeEventListener("courtbook:open-auth", handleOpenAuth);
    };
  }, [refreshMe, openAuthModal]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  async function handleLogin(loginEmail: string, loginPassword: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "เข้าสู่ระบบไม่สำเร็จ");
      } else {
        setShowLogin(false);
        setAuthReason(null);
        setOpenMenu(null);
        setMobileOpen(false);
        await refreshMe();
        window.dispatchEvent(new Event("courtbook:auth-changed"));
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: regEmail,
          password: regPassword,
          displayName: regDisplayName,
          phone: regPhone,
          role: regRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "สมัครสมาชิกไม่สำเร็จ");
      } else {
        setShowLogin(false);
        setAuthReason(null);
        setOpenMenu(null);
        setMobileOpen(false);
        setRegEmail("");
        setRegPassword("");
        setRegDisplayName("");
        setRegPhone("");
        await refreshMe();
        window.dispatchEvent(new Event("courtbook:auth-changed"));
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setOpenMenu(null);
    setMobileOpen(false);
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshMe();
    window.dispatchEvent(new Event("courtbook:auth-changed"));
    router.refresh();
  }

  function isRouteActive(href: string) {
    if (href === "/") return pathname === "/" || pathname.startsWith("/venues");
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const isPartnerRoute = pathname.startsWith("/owner");
  const isAdminUser = auth.user?.globalRole === "ADMIN";
  const showOwnerInBottomNav = auth.venueMemberships.length > 0 || isAdminUser;
  const userInitial =
    auth.user?.displayName?.trim().charAt(0).toUpperCase() || "U";
  const userRoleLabel = getRoleLabel(auth);
  const previewRole = (Object.keys(previewRoles) as PreviewRole[])
    .find(role => previewRoles[role].email === auth.user?.email);
  const selectedPreviewRole = previewSelection ?? previewRole ?? "player";

  return (
    <>
      <header
        ref={headerRef}
        className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur"
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Brand + 3 Primary Player Links */}
          <div className="flex min-w-0 items-center gap-4">
            <Link
              href="/"
              className="flex h-9 shrink-0 items-center gap-2 rounded-lg text-base font-semibold tracking-tight text-foreground"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Trophy className="size-4" />
              </span>
              <span>CourtBook</span>
            </Link>

            <nav aria-label="หลัก" className="hidden items-center gap-1 md:flex">
              {PRIMARY_LINKS.map((item) => {
                const Icon = item.icon;
                const active = isRouteActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors",
                      active
                        ? "bg-emerald-50 text-primary"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Partner Dropdown + Admin Pill (if ADMIN) + Unified Auth/Account Control */}
          <div className="hidden shrink-0 items-center gap-2 md:flex">
            {/* Partner Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openMenu === "partner"}
                aria-haspopup="menu"
                onClick={() =>
                  setOpenMenu((prev) => (prev === "partner" ? null : "partner"))
                }
                className={cn(
                  "inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors",
                  isPartnerRoute || openMenu === "partner"
                    ? "bg-emerald-50 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <Building2 className="size-4 shrink-0" />
                <span>สำหรับเจ้าของสนาม</span>
                <ChevronDown
                  className={cn(
                    "size-4 shrink-0 transition-transform",
                    openMenu === "partner" && "rotate-180"
                  )}
                />
              </button>

              {openMenu === "partner" && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-lg"
                >
                  <div className="space-y-1">
                    {PARTNER_LINKS.map((item) => {
                      const Icon = item.icon;
                      const active = pathname === item.href;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          aria-current={active ? "page" : undefined}
                          onClick={() => setOpenMenu(null)}
                          className={cn(
                            "flex items-start gap-2 rounded-md p-2 transition-colors",
                            active
                              ? "bg-emerald-50 text-primary"
                              : "text-foreground hover:bg-accent"
                          )}
                        >
                          <span
                            className={cn(
                              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                              active
                                ? "border-emerald-200 bg-card text-primary"
                                : "border-border bg-secondary text-muted-foreground"
                            )}
                          >
                            <Icon className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium leading-tight">
                              {item.label}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {item.description}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Compact Admin Pill (visible only when logged in as ADMIN) */}
            {isAdminUser && (
              <Link
                href="/admin"
                aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                className={cn(
                  "inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors",
                  pathname.startsWith("/admin")
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-emerald-200 bg-emerald-50 text-primary hover:bg-emerald-100"
                )}
              >
                <ShieldCheck className="size-3.5 shrink-0" />
                <span>ผู้ดูแลระบบ</span>
              </Link>
            )}

            {/* Unified Auth / Account Control: Single Login CTA when signed out, Account Menu when signed in */}
            {!auth.user ? (
              preview ? null : <Button onClick={() => openAuthModal("login")}>
                <LogIn className="size-4" />
                <span>เข้าสู่ระบบ</span>
              </Button>
            ) : (
              <div className="relative">
                <button
                  type="button"
                  aria-expanded={openMenu === "account"}
                  aria-haspopup="menu"
                  aria-label="เมนูบัญชีผู้ใช้"
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev === "account" ? null : "account"
                    )
                  }
                  className={cn(
                    "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2 text-sm font-medium text-foreground transition-colors hover:bg-accent",
                    openMenu === "account" && "border-primary/50 bg-accent"
                  )}
                >
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                    {userInitial}
                  </span>
                  <span className="max-w-32 truncate text-sm font-medium">
                    {auth.user.displayName}
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      openMenu === "account" && "rotate-180"
                    )}
                  />
                </button>

                {openMenu === "account" && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-72 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-lg"
                  >
                    <div className="border-b border-border px-2 pb-2 pt-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {auth.user.displayName}
                      </p>
                      {auth.user.email && (
                        <p className="truncate text-xs text-muted-foreground">
                          {auth.user.email}
                        </p>
                      )}
                      <p className="mt-1 inline-flex items-center rounded-md bg-secondary px-2 py-1 text-xs font-medium text-secondary-foreground">
                        {userRoleLabel}
                      </p>
                    </div>

                    {/* System & Tool Links */}
                    <div className="space-y-1 border-b border-border py-2">
                      {isAdminUser && (
                        <Link
                          href="/admin"
                          role="menuitem"
                          aria-current={
                            pathname.startsWith("/admin") ? "page" : undefined
                          }
                          onClick={() => setOpenMenu(null)}
                          className={cn(
                            "flex items-center gap-2 rounded-md px-2 py-2 text-sm transition-colors",
                            pathname.startsWith("/admin")
                              ? "bg-emerald-50 font-medium text-primary"
                              : "text-foreground hover:bg-accent"
                          )}
                        >
                          <ShieldCheck className="size-4 text-muted-foreground" />
                          <span>ผู้ดูแลระบบ</span>
                        </Link>
                      )}
                      <Link
                        href="/liff"
                        role="menuitem"
                        aria-current={
                          pathname.startsWith("/liff") ? "page" : undefined
                        }
                        onClick={() => setOpenMenu(null)}
                        className={cn(
                          "flex items-center gap-2 rounded-md px-2 py-2 text-sm transition-colors",
                          pathname.startsWith("/liff")
                            ? "bg-emerald-50 font-medium text-primary"
                            : "text-foreground hover:bg-accent"
                        )}
                      >
                        <Smartphone className="size-4 text-muted-foreground" />
                        <span>LINE LIFF</span>
                      </Link>
                    </div>

                    {/* Quick Demo Role Switcher */}
                    {!preview && <div className="space-y-1 py-2">
                      <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                        สลับบัญชีทดสอบด่วน
                      </p>
                      {DEMO_ACCOUNTS.map((acc) => {
                        const isCurrent = auth.user?.email === acc.email;
                        return (
                          <button
                            key={acc.email}
                            type="button"
                            role="menuitem"
                            disabled={loading}
                            onClick={() => handleLogin(acc.email, "Demo1234!")}
                            className={cn(
                              "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors disabled:opacity-50",
                              isCurrent
                                ? "bg-emerald-50 font-medium text-primary"
                                : "text-foreground hover:bg-accent"
                            )}
                          >
                            <span className="truncate">
                              {acc.label}{" "}
                              <span className="text-muted-foreground">
                                · {acc.roleHint}
                              </span>
                            </span>
                            {isCurrent && (
                              <Check className="size-3.5 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>}

                    {/* Sign out */}
                    <div className="border-t border-border pt-2">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleLogout}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm font-medium text-destructive transition-colors hover:bg-red-50"
                      >
                        <LogOut className="size-4" />
                        <span>ออกจากระบบ</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Mobile Right Action: Single Crisp Top-Right Control */}
          <div className="flex items-center md:hidden">
            {!auth.user ? (
              <Button
                variant="outline"
                size="icon"
                aria-label={mobileOpen ? "ปิดเมนู" : "เปิดเมนู"}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((prev) => !prev)}
              >
                {mobileOpen ? (
                  <X className="size-4" />
                ) : (
                  <Menu className="size-4" />
                )}
              </Button>
            ) : (
              <button
                type="button"
                onClick={() => setMobileOpen((prev) => !prev)}
                aria-label={
                  mobileOpen ? "ปิดเมนูบัญชีผู้ใช้" : "เปิดเมนูบัญชีผู้ใช้"
                }
                aria-expanded={mobileOpen}
                className={cn(
                  "inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent",
                  mobileOpen && "border-primary/50 bg-accent"
                )}
              >
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {userInitial}
                </span>
                <span className="max-w-24 truncate">
                  {auth.user.displayName}
                </span>
                {mobileOpen ? (
                  <X className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Clean Mobile Drawer Menu */}
        {mobileOpen && (
          <div className="border-t border-border bg-card px-4 py-4 shadow-lg md:hidden">
            <div className="mx-auto max-w-7xl space-y-4">
              {/* Account Summary or Login CTA */}
              {auth.user ? (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-secondary p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {auth.user.displayName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {userRoleLabel}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={handleLogout}
                  >
                    <LogOut className="size-4" />
                    <span>ออกจากระบบ</span>
                  </Button>
                </div>
              ) : (
                <Button
                  className="w-full"
                  onClick={() => openAuthModal("login")}
                >
                  <LogIn className="size-4" />
                  <span>{preview ? "ทดลองจอง" : "เข้าสู่ระบบ / สมัครสมาชิก"}</span>
                </Button>
              )}

              {/* Partner Section */}
              <div className="space-y-1">
                <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                  สำหรับเจ้าของสนาม
                </p>
                {PARTNER_LINKS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors",
                        active
                          ? "bg-emerald-50 text-primary"
                          : "text-foreground hover:bg-accent"
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              {/* System Tools & Quick Switch */}
              <div className="space-y-2 border-t border-border pt-4">
                <div
                  className={cn(
                    "grid gap-2",
                    isAdminUser ? "grid-cols-2" : "grid-cols-1"
                  )}
                >
                  {isAdminUser && (
                    <Link
                      href="/admin"
                      aria-current={
                        pathname.startsWith("/admin") ? "page" : undefined
                      }
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex h-10 items-center justify-center gap-2 rounded-lg border border-border text-xs font-medium transition-colors",
                        pathname.startsWith("/admin")
                          ? "border-primary bg-emerald-50 text-primary"
                          : "bg-card text-foreground hover:bg-accent"
                      )}
                    >
                      <ShieldCheck className="size-4" />
                      <span>ผู้ดูแลระบบ</span>
                    </Link>
                  )}
                  <Link
                    href="/liff"
                    aria-current={
                      pathname.startsWith("/liff") ? "page" : undefined
                    }
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex h-10 items-center justify-center gap-2 rounded-lg border border-border text-xs font-medium transition-colors",
                      pathname.startsWith("/liff")
                        ? "border-primary bg-emerald-50 text-primary"
                        : "bg-card text-foreground hover:bg-accent"
                    )}
                  >
                    <Smartphone className="size-4" />
                    <span>LINE LIFF</span>
                  </Link>
                </div>

                {!preview && auth.user && (
                  <div className="space-y-2 pt-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      สลับบัญชีทดสอบด่วน
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {DEMO_ACCOUNTS.map((acc) => {
                        const isCurrent = auth.user?.email === acc.email;
                        return (
                          <Button
                            key={acc.email}
                            type="button"
                            variant={isCurrent ? "default" : "outline"}
                            size="sm"
                            disabled={loading}
                            onClick={() => handleLogin(acc.email, "Demo1234!")}
                            className="justify-start px-3 text-xs"
                          >
                            <span className="truncate">{acc.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {preview && (
        <section aria-label="โหมดทดลอง" className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-5 gap-y-3 px-4 py-3 sm:px-6">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {previewRole ? `กำลังทดลองเป็น${previewRoles[previewRole].label}` : "โหมดทดลอง CourtBook"}
              </p>
              <p className="text-xs text-muted-foreground">ใช้ข้อมูลตัวอย่างเท่านั้น · จ่ายเงินจำลอง</p>
            </div>
            <form
              className="flex w-full items-center gap-2 sm:w-auto"
              onSubmit={event => {
                event.preventDefault();
                void startPreview(selectedPreviewRole, true);
              }}
            >
              <label htmlFor="courtbook-preview-role" className="sr-only">เลือกบทบาททดลอง</label>
              <Select
                id="courtbook-preview-role"
                wrapperClassName="min-w-0 flex-1 sm:w-44 sm:flex-none"
                className="h-11"
                value={selectedPreviewRole}
                disabled={previewLoading}
                onChange={event => setPreviewSelection(event.target.value as PreviewRole)}
              >
                {Object.entries(previewRoles).map(([value, role]) => (
                  <option key={value} value={value}>{role.label}</option>
                ))}
              </Select>
              <Button type="submit" disabled={previewLoading} className="h-11 shrink-0 transition-[background-color,transform] duration-150 motion-safe:active:scale-[0.97]">
                {previewLoading ? "กำลังเตรียม…" : selectedPreviewRole === "player" && !previewRole ? "ทดลองจอง" : "เปิดบทบาทนี้"}
              </Button>
            </form>
            <span className="sr-only" role="status">{previewLoading ? "กำลังเปิดโหมดทดลอง" : ""}</span>
          </div>
        </section>
      )}

      {/* Role-Aware Mobile Bottom Navigation Bar */}
      <nav
        aria-label="เมนูนำทางมือถือ"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-4 items-center gap-1 px-2">
          {MOBILE_PRIMARY_LINKS.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-12 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium transition-colors",
                  active
                    ? "bg-emerald-50 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="truncate leading-none">{item.label}</span>
              </Link>
            );
          })}

          {showOwnerInBottomNav ? (
            <Link
              href="/owner"
              aria-current={isRouteActive("/owner") ? "page" : undefined}
              className={cn(
                "flex h-12 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium transition-colors",
                isRouteActive("/owner")
                  ? "bg-emerald-50 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Building2 className="size-4 shrink-0" />
              <span className="truncate leading-none">สนามของฉัน</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-expanded={auth.user ? mobileOpen : undefined}
              onClick={() => {
                if (!auth.user) {
                  openAuthModal("login");
                } else {
                  setMobileOpen((prev) => !prev);
                }
              }}
              className={cn(
                "flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium transition-colors",
                auth.user && mobileOpen
                  ? "bg-emerald-50 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <User className="size-4 shrink-0" />
              <span className="truncate leading-none">{preview && !auth.user ? "ทดลอง" : "บัญชี"}</span>
            </button>
          )}
        </div>
      </nav>

      {/* Auth Modal (Login / Sign-up) */}
      <Dialog open={showLogin} onOpenChange={handleDialogOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {authTab === "login"
                ? "เข้าสู่ระบบ CourtBook"
                : "สมัครสมาชิก CourtBook"}
            </DialogTitle>
            <DialogDescription>
              {authTab === "login"
                ? "เข้าสู่ระบบเพื่อจองคอร์ท ตั้งก๊วน หรือจัดการสนามของคุณ"
                : "สร้างบัญชีผู้เล่นหรือเจ้าของสนามเพื่อเริ่มใช้งานได้ทันที"}
            </DialogDescription>
          </DialogHeader>

          {authReason && (
            <Alert variant="success" className="mt-4">
              <Info className="size-4" />
              <AlertDescription>{authReason}</AlertDescription>
            </Alert>
          )}

          {/* Auth Mode Tabs */}
          <div
            role="tablist"
            aria-label="โหมดยืนยันตัวตน"
            className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1"
          >
            <button
              id="auth-tab-login"
              type="button"
              role="tab"
              aria-selected={authTab === "login"}
              aria-controls="auth-panel-login"
              onClick={() => {
                setAuthTab("login");
                setError(null);
              }}
              className={cn(
                "inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors",
                authTab === "login"
                  ? "border border-border bg-card text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LogIn className="size-4" />
              <span>เข้าสู่ระบบ</span>
            </button>
            <button
              id="auth-tab-register"
              type="button"
              role="tab"
              aria-selected={authTab === "register"}
              aria-controls="auth-panel-register"
              onClick={() => {
                setAuthTab("register");
                setError(null);
              }}
              className={cn(
                "inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors",
                authTab === "register"
                  ? "border border-border bg-card text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <UserPlus className="size-4" />
              <span>สมัครสมาชิก</span>
            </button>
          </div>

          {error && (
            <Alert variant="destructive" className="mt-4">
              <AlertCircle className="size-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {authTab === "login" ? (
            <div
              id="auth-panel-login"
              role="tabpanel"
              aria-labelledby="auth-tab-login"
              className="mt-4 space-y-4"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleLogin(email, password);
                }}
                className="space-y-4"
              >
                <div className="space-y-2">
                  <Label htmlFor="navbar-login-email">อีเมล</Label>
                  <Input
                    id="navbar-login-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="navbar-login-password">รหัสผ่าน</Label>
                  <Input
                    id="navbar-login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" disabled={loading} className="w-full">
                  {loading ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
                </Button>
              </form>

              <div className="border-t border-border pt-4">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  สลับบัญชีทดสอบด่วน (รหัสผ่าน Demo1234!):
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <Button
                      key={acc.email}
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => handleLogin(acc.email, "Demo1234!")}
                      className="h-9 justify-start px-2 text-xs font-medium"
                    >
                      <span className="truncate">{acc.label}</span>
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <form
              id="auth-panel-register"
              role="tabpanel"
              aria-labelledby="auth-tab-register"
              onSubmit={handleRegister}
              className="mt-4 space-y-4"
            >
              <div className="space-y-2">
                <Label>ประเภทบัญชี</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={regRole === "PLAYER" ? "default" : "outline"}
                    onClick={() => setRegRole("PLAYER")}
                    className="h-9 text-xs"
                  >
                    <User className="size-4" />
                    <span>ผู้เล่น</span>
                  </Button>
                  <Button
                    type="button"
                    variant={regRole === "PARTNER" ? "default" : "outline"}
                    onClick={() => setRegRole("PARTNER")}
                    className="h-9 text-xs"
                  >
                    <Building2 className="size-4" />
                    <span>เจ้าของสนาม</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="navbar-reg-name">ชื่อที่แสดง</Label>
                <Input
                  id="navbar-reg-name"
                  type="text"
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder="เช่น คุณต้น (สายตบ)"
                  required
                  minLength={2}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="navbar-reg-email">อีเมล</Label>
                <Input
                  id="navbar-reg-email"
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="navbar-reg-phone">เบอร์โทรศัพท์</Label>
                <Input
                  id="navbar-reg-phone"
                  type="tel"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="08x-xxx-xxxx"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="navbar-reg-password">
                  รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)
                </Label>
                <Input
                  id="navbar-reg-password"
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="อย่างน้อย 6 ตัวอักษร"
                  required
                  minLength={6}
                />
              </div>

              <Button type="submit" disabled={loading} className="w-full">
                {loading ? "กำลังสมัครสมาชิก..." : "สมัครสมาชิกและเข้าสู่ระบบ"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
