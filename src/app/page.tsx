import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Snowflake,
  Star,
  Users,
  X,
} from "lucide-react";
import { isDatabaseConfigured } from "@/db";
import { searchActiveVenues } from "@/modules/venue/venue.service";
import { formatBaht } from "@/shared/money";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const dynamic = "force-dynamic";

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

function getAmenityLabel(code: string): string {
  return AMENITY_LABELS[code.toUpperCase()] ?? code;
}

const QUICK_FILTERS = [
  { id: "all", label: "ทั้งหมด" },
  { id: "aircon", label: "ติดแอร์", isAircon: true },
  { id: "rama9", label: "พระราม 9", query: "พระราม 9" },
  { id: "bangna", label: "บางนา", query: "บางนา" },
  { id: "ladprao", label: "ลาดพร้าว", query: "ลาดพร้าว" },
] as const;

function buildFilterHref(q: string, aircon: boolean): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (aircon) params.set("aircon", "true");
  const qs = params.toString();
  return qs ? `/?${qs}` : "/";
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; aircon?: string }>;
}) {
  const sp = await searchParams;
  const currentQ = (sp.q ?? "").trim();
  const isAirconOnly = sp.aircon === "true";
  const hasActiveFilter = Boolean(currentQ || isAirconOnly);
  const dbReady = isDatabaseConfigured();

  let venues: Awaited<ReturnType<typeof searchActiveVenues>> = [];
  let dbError: string | null = null;

  if (dbReady) {
    try {
      venues = await searchActiveVenues({
        q: currentQ || undefined,
        airconOnly: isAirconOnly,
      });
    } catch (err) {
      dbError = err instanceof Error ? err.message : "Database connection error";
    }
  }

  return (
    <div className="space-y-6">
      {/* Compact Hero, Unified Search Bar & Quick Filter Chips */}
      <section className="space-y-4">
        <div className="max-w-3xl space-y-2">
          <Badge variant="success" className="w-fit">
            <ShieldCheck />
            <span>จองคอร์ทแบบเรียลไทม์ · ไม่มีการจองซ้อน</span>
          </Badge>

          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-3xl">
            ค้นหาและจองสนามแบดมินตันได้ทันที
          </h1>

          <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
            เลือกเลขคอร์ทที่ชอบ เช็กราคาแต่ละช่วงเวลาชัดเจน ชำระผ่าน PromptPay
            พร้อมเปิดก๊วนหารค่าคอร์ทได้ในคลิกเดียว
          </p>
        </div>

        {/* Unified Modern Search Bar Card */}
        <div className="max-w-4xl space-y-2 sm:space-y-4">
          <Card className="p-2 shadow-xs">
            <form
              action="/"
              method="GET"
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  name="q"
                  defaultValue={currentQ}
                  placeholder="ค้นหาชื่อสนาม หรือย่าน เช่น พระราม 9, บางนา, ลาดพร้าว..."
                  className="h-10 border-transparent bg-transparent pl-10 focus-visible:border-input focus-visible:bg-background"
                />
              </div>

              <div
                aria-hidden="true"
                className="hidden h-6 w-px shrink-0 bg-border sm:block"
              />

              <div className="flex items-center gap-2 sm:contents">
                <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-border bg-secondary px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent has-[:checked]:border-primary/40 has-[:checked]:bg-emerald-50 has-[:checked]:text-primary">
                  <input
                    type="checkbox"
                    name="aircon"
                    value="true"
                    defaultChecked={isAirconOnly}
                    className="size-4 rounded border-input accent-primary"
                  />
                  <Snowflake className="size-4 shrink-0" />
                  <span className="whitespace-nowrap">ติดแอร์</span>
                </label>

                <Button
                  type="submit"
                  size="lg"
                  className="h-10 flex-1 shrink-0 px-4 sm:flex-initial sm:px-6"
                >
                  <Search />
                  <span>ค้นหาสนาม</span>
                </Button>
              </div>
            </form>
          </Card>

          {/* Clickable Quick Filter Chips */}
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_FILTERS.map((chip) => {
              const isAll = chip.id === "all";
              const isAirconChip = "isAircon" in chip;
              const isAreaChip = "query" in chip;

              const isActive = isAll
                ? !currentQ && !isAirconOnly
                : isAirconChip
                  ? isAirconOnly
                  : currentQ === chip.query;

              const href = isAll
                ? "/"
                : isAirconChip
                  ? buildFilterHref(currentQ, !isAirconOnly)
                  : buildFilterHref(
                      currentQ === chip.query ? "" : chip.query,
                      isAirconOnly
                    );

              return (
                <Link
                  key={chip.id}
                  href={href}
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    isActive
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                  )}
                >
                  {isAirconChip && <Snowflake className="size-3.5 shrink-0" />}
                  {isAreaChip && <MapPin className="size-3.5 shrink-0" />}
                  <span>{chip.label}</span>
                </Link>
              );
            })}

            {hasActiveFilter && (
              <Link
                href="/"
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5 shrink-0" />
                <span>ล้างตัวกรอง</span>
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Friendly Service Unavailable / Retry Notice */}
      {(!dbReady || dbError) && (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertTitle>ไม่สามารถโหลดรายชื่อสนามได้ในขณะนี้</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed sm:text-sm">
              ระบบกำลังเชื่อมต่อข้อมูลสนาม กรุณารอสักครู่แล้วลองใหม่อีกครั้ง
            </p>
            <Link
              href={buildFilterHref(currentQ, isAirconOnly)}
              className={buttonVariants({
                variant: "outline",
                size: "sm",
                className: "self-start sm:self-auto",
              })}
            >
              <RefreshCw />
              <span>ลองใหม่อีกครั้ง</span>
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {/* Venue Cards Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
              {currentQ && isAirconOnly
                ? `ผลการค้นหา "${currentQ}" · ติดแอร์`
                : currentQ
                  ? `ผลการค้นหา "${currentQ}"`
                  : isAirconOnly
                    ? "สนามแบดมินตันติดแอร์"
                    : "สนามแบดมินตันที่เปิดให้บริการ"}
            </h2>
            <Badge variant="secondary">{venues.length} สนาม</Badge>
          </div>
          <Link
            href="/matches"
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "h-9 w-fit px-4",
            })}
          >
            <Users />
            <span>ดูก๊วนตีแบดที่เปิดรับ</span>
            <ArrowRight />
          </Link>
        </div>

        {venues.length === 0 && dbReady && !dbError ? (
          <Card className="border-dashed p-6">
            <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
              <Building2 className="size-8 text-muted-foreground" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  ไม่พบสนามที่ตรงกับเงื่อนไขการค้นหา
                </p>
                <p className="text-xs text-muted-foreground">
                  ลองเปลี่ยนคำค้นหาหรือยกเลิกตัวกรองเพื่อดูสนามทั้งหมดที่เปิดให้บริการ
                </p>
              </div>
              {hasActiveFilter && (
                <Link
                  href="/"
                  className={buttonVariants({
                    variant: "outline",
                    size: "sm",
                    className: "h-9 px-4",
                  })}
                >
                  ดูสนามทั้งหมด
                </Link>
              )}
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {venues.map((v) => {
              const displayedAmenities = v.amenities.slice(0, 4);
              const extraAmenityCount = Math.max(
                0,
                v.amenities.length - displayedAmenities.length
              );

              return (
                <Link
                  key={v.id}
                  href={`/venues/${v.id}`}
                  className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <Card className="flex h-full flex-col overflow-hidden transition-colors group-hover:border-primary/50">
                    <div className="relative h-44 w-full overflow-hidden bg-muted sm:h-48">
                      {v.coverImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={v.coverImage}
                          alt={v.name}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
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
                        <span className="font-semibold">
                          {v.avgRating.toFixed(1)}
                        </span>
                        <span className="text-muted-foreground">
                          ({v.reviewCount})
                        </span>
                      </Badge>

                      <Badge
                        variant="secondary"
                        className="absolute bottom-4 left-4 bg-card/95 text-foreground"
                      >
                        {v.courtCount} คอร์ท · ขั้นต่ำ {v.minBookingMinutes} นาที
                      </Badge>
                    </div>

                    <CardHeader className="space-y-1 p-4 pb-2 sm:p-6 sm:pb-2">
                      <h3 className="text-base font-semibold leading-tight text-foreground transition-colors group-hover:text-primary">
                        {v.name}
                      </h3>
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" />
                        <span>
                          {v.district}, {v.province}
                        </span>
                      </p>
                    </CardHeader>

                    <CardContent className="flex flex-1 flex-col gap-4 p-4 pt-2 sm:p-6 sm:pt-2">
                      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {v.description}
                      </p>

                      <div className="mt-auto flex flex-wrap gap-2">
                        {displayedAmenities.map((am) => (
                          <Badge key={am} variant="secondary">
                            {getAmenityLabel(am)}
                          </Badge>
                        ))}
                        {extraAmenityCount > 0 && (
                          <Badge
                            variant="outline"
                            className="text-muted-foreground"
                          >
                            +{extraAmenityCount}
                          </Badge>
                        )}
                      </div>
                    </CardContent>

                    <CardFooter className="justify-between border-t border-border px-4 py-4 sm:px-6">
                      <div>
                        <p className="text-xs text-muted-foreground">เริ่มต้น</p>
                        <p className="text-lg font-bold tracking-tight text-primary">
                          {formatBaht(v.minPricePerHourSatang)}
                          <span className="text-xs font-normal text-muted-foreground">
                            {" "}
                            / ชม.
                          </span>
                        </p>
                      </div>
                      <span className="inline-flex h-9 items-center gap-1 rounded-lg bg-secondary px-4 text-xs font-medium text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                        <span>ดูตารางว่าง</span>
                        <ArrowRight className="size-3.5" />
                      </span>
                    </CardFooter>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
