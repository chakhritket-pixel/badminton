"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Loader2,
  QrCode,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { emitToast } from "@/components/ui/toast";

export default function LineLiffPage() {
  const router = useRouter();
  const [status, setStatus] = useState<string>(
    "พร้อมเชื่อมต่อ LINE LIFF (Sandbox Mode)"
  );
  const [statusVariant, setStatusVariant] = useState<
    "default" | "success" | "destructive"
  >("default");
  const [loading, setLoading] = useState(false);
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  async function handleLiffLogin() {
    setLoading(true);
    setStatusVariant("default");
    setStatus("กำลังยืนยัน LINE ID Token กับระบบ...");
    try {
      const res = await fetch("/api/auth/liff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken: "U_LINE_DEMO_PLAYER_1",
          mockDisplayName: "นัท (สายตบหน้าเน็ต)",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg =
          json.error?.message ?? "ไม่สามารถยืนยันบัญชี LINE ได้ กรุณาลองใหม่";
        setStatusVariant("destructive");
        setStatus(`เกิดข้อผิดพลาด: ${errMsg}`);
        emitToast({
          variant: "destructive",
          title: "เข้าสู่ระบบผ่าน LINE ไม่สำเร็จ",
          description: errMsg,
        });
      } else {
        const displayName = json.user?.displayName ?? "ผู้เล่น";
        setStatusVariant("success");
        setStatus(
          `เชื่อมต่อสำเร็จในชื่อ ${displayName} กำลังพาไปหน้าจองสนาม...`
        );
        window.dispatchEvent(new Event("courtbook:auth-changed"));
        router.refresh();
        emitToast({
          variant: "success",
          title: "เข้าสู่ระบบผ่าน LINE สำเร็จ",
          description: `ยินดีต้อนรับคุณ ${displayName}`,
        });
        redirectTimerRef.current = window.setTimeout(() => {
          router.push("/");
        }, 600);
      }
    } catch {
      const errMsg =
        "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง";
      setStatusVariant("destructive");
      setStatus(errMsg);
      emitToast({
        variant: "destructive",
        title: "เข้าสู่ระบบผ่าน LINE ไม่สำเร็จ",
        description: errMsg,
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <Card>
        <CardHeader className="items-center space-y-4 p-6 text-center">
          <div className="flex size-12 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Smartphone className="size-6" />
          </div>

          <Badge variant="success">
            <ShieldCheck />
            <span>LINE LIFF · Sandbox Mode</span>
          </Badge>

          <div className="space-y-1">
            <CardTitle className="text-xl">เข้าใช้งานผ่าน LINE LIFF</CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              ไม่ต้องกรอกรหัสผ่าน ผูกบัญชี LINE OA เพื่อรับ E-Ticket QR Code
              และแจ้งเตือนก่อนถึงเวลาตี 1 ชั่วโมงอัตโนมัติ
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 p-6 pt-0">
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-xs text-muted-foreground">
              <QrCode className="size-4 shrink-0 text-primary" />
              <span>E-Ticket QR Code</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-xs text-muted-foreground">
              <Bell className="size-4 shrink-0 text-primary" />
              <span>แจ้งเตือนก่อนตี 1 ชม.</span>
            </div>
          </div>

          <Alert variant={statusVariant}>
            {loading ? (
              <Loader2 className="animate-spin" />
            ) : statusVariant === "success" ? (
              <CheckCircle2 />
            ) : statusVariant === "destructive" ? (
              <AlertCircle />
            ) : (
              <ShieldCheck />
            )}
            <AlertDescription className="text-xs">{status}</AlertDescription>
          </Alert>
        </CardContent>

        <CardFooter className="p-6 pt-0">
          <Button
            size="lg"
            disabled={loading}
            onClick={handleLiffLogin}
            className="w-full"
          >
            {loading ? (
              <>
                <Loader2 className="animate-spin" />
                <span>กำลังเข้าสู่ระบบ...</span>
              </>
            ) : (
              <>
                <Smartphone />
                <span>เข้าสู่ระบบด้วย LINE ทันที</span>
              </>
            )}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
