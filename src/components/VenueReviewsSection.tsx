"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  MessageSquare,
  ShieldCheck,
  Star,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface VenueReviewItem {
  id: string;
  booking_id: string;
  venue_id: string;
  player_id: string;
  display_name: string;
  overall_rating: number;
  court_quality_rating: number | null;
  lighting_rating: number | null;
  cleanliness_rating: number | null;
  service_rating: number | null;
  comment: string | null;
  owner_reply: string | null;
  owner_replied_at: string | null;
  created_at: string;
}

interface ReviewsApiResponse {
  summary: {
    avgRating: number;
    reviewCount: number;
  };
  reviews: VenueReviewItem[];
}

function StarRow({ rating }: { rating: number }) {
  return (
    <span
      className="inline-flex items-center gap-1"
      aria-label={`คะแนน ${rating} จาก 5`}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={
            star <= rating
              ? "size-4 fill-primary text-primary"
              : "size-4 text-border"
          }
        />
      ))}
    </span>
  );
}

export function VenueReviewsSection({ venueId }: { venueId: string }) {
  const [data, setData] = useState<ReviewsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadReviews() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/v1/venues/${venueId}/reviews`);
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error?.message ?? "ไม่สามารถโหลดรีวิวสนามได้");
        } else {
          setData(json);
        }
      } catch {
        if (!cancelled) {
          setError("ไม่สามารถเชื่อมต่อเพื่อโหลดรีวิวสนามได้");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadReviews();
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  const reviews = useMemo(() => data?.reviews ?? [], [data?.reviews]);

  // Strictly compute summary from actual fetched reviews to avoid contradicting counts
  const reviewCount = reviews.length;
  const avgRating = useMemo(() => {
    if (reviews.length === 0) return 0;
    const total = reviews.reduce(
      (sum, item) => sum + Number(item.overall_rating || 0),
      0
    );
    return total / reviews.length;
  }, [reviews]);

  const aggregateSubScores = useMemo(() => {
    const categories: {
      key: keyof Pick<
        VenueReviewItem,
        | "court_quality_rating"
        | "lighting_rating"
        | "cleanliness_rating"
        | "service_rating"
      >;
      label: string;
    }[] = [
      { key: "court_quality_rating", label: "คุณภาพพื้นคอร์ท" },
      { key: "lighting_rating", label: "แสงไฟ" },
      { key: "cleanliness_rating", label: "ความสะอาด" },
      { key: "service_rating", label: "การบริการ" },
    ];

    return categories
      .map(({ key, label }) => {
        const values = reviews
          .map((r) => r[key])
          .filter((v): v is number => typeof v === "number" && v > 0);
        if (values.length === 0) return null;
        const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
        return { label, avg };
      })
      .filter((item): item is { label: string; avg: number } => item !== null);
  }, [reviews]);

  return (
    <Card>
      <CardHeader className="border-b border-border p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-xl">รีวิวจากผู้ใช้งานจริง</CardTitle>
              <Badge variant="success">
                <ShieldCheck />
                <span>Verified Reviews</span>
              </Badge>
            </div>
            <CardDescription className="text-xs">
              เฉพาะผู้เล่นที่จองและเข้าใช้งานสนามจริงเท่านั้นที่สามารถเขียนรีวิวได้
            </CardDescription>
          </div>

          {!loading && !error && reviewCount > 0 && (
            <div className="flex items-center gap-4 self-start rounded-lg border border-border bg-secondary/50 px-4 py-2 sm:self-auto">
              <span className="text-2xl font-bold tabular-nums text-foreground">
                {avgRating.toFixed(1)}
              </span>
              <div className="space-y-1">
                <StarRow rating={Math.round(avgRating)} />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {reviewCount} รีวิวจากผู้เล่นจริง
                </p>
              </div>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 space-y-6">
        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div
                key={i}
                className="rounded-lg border border-border bg-background p-4 space-y-4"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <Skeleton className="size-9 rounded-full" />
                    <div className="space-y-1">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                  <Skeleton className="h-4 w-24" />
                </div>
                <Skeleton className="h-12 w-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : reviewCount === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background p-6 text-center">
            <MessageSquare className="size-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">
              ยังไม่มีรีวิวสำหรับสนามนี้
            </p>
            <p className="text-xs text-muted-foreground">
              เมื่อคุณจองและใช้งานเสร็จสิ้น สามารถเขียนรีวิวสนามได้จากหน้า
              &ldquo;การจองของฉัน&rdquo;
            </p>
          </div>
        ) : (
          <>
            {/* Aggregate Sub-score Bars */}
            {aggregateSubScores.length > 0 && (
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-background p-4 sm:grid-cols-2">
                {aggregateSubScores.map((item) => {
                  const pct = Math.min(100, Math.max(0, (item.avg / 5) * 100));
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-foreground">
                          {item.label}
                        </span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {item.avg.toFixed(1)} / 5.0
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Individual Verified Review Cards */}
            <div className="space-y-4">
              {reviews.map((review) => {
                const subScores = [
                  {
                    label: "คุณภาพพื้นคอร์ท",
                    value: review.court_quality_rating,
                  },
                  { label: "แสงไฟ", value: review.lighting_rating },
                  { label: "ความสะอาด", value: review.cleanliness_rating },
                  { label: "การบริการ", value: review.service_rating },
                ].filter(
                  (s): s is { label: string; value: number } => s.value !== null
                );

                const initial =
                  review.display_name
                    .trim()
                    .replace(/^[เแโใไ]+/, "")
                    .charAt(0)
                    .toUpperCase() || "P";

                return (
                  <article
                    key={review.id}
                    className="space-y-4 rounded-lg border border-border bg-background p-4"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-4">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-foreground">
                          {initial}
                        </div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {review.display_name}
                            </span>
                            <Badge variant="success">
                              <Check />
                              <span>ใช้งานจริง</span>
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {new Date(review.created_at).toLocaleDateString(
                              "th-TH",
                              {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              }
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <StarRow rating={review.overall_rating} />
                        <span className="text-sm font-semibold tabular-nums text-foreground">
                          {review.overall_rating}.0
                        </span>
                      </div>
                    </div>

                    {subScores.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {subScores.map((score) => (
                          <Badge key={score.label} variant="outline">
                            <span className="text-muted-foreground">
                              {score.label}
                            </span>
                            <Star className="fill-primary text-primary" />
                            <span className="font-semibold text-foreground">
                              {score.value}
                            </span>
                          </Badge>
                        ))}
                      </div>
                    )}

                    {review.comment && (
                      <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">
                        {review.comment}
                      </p>
                    )}

                    {review.owner_reply && (
                      <div className="space-y-1 rounded-lg border border-border bg-secondary/50 p-4 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                            <MessageSquare className="size-3.5 text-primary" />
                            <span>การตอบกลับจากเจ้าของสนาม</span>
                          </span>
                          {review.owner_replied_at && (
                            <span className="text-muted-foreground">
                              {new Date(
                                review.owner_replied_at
                              ).toLocaleDateString("th-TH", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-line leading-relaxed text-muted-foreground">
                          {review.owner_reply}
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
