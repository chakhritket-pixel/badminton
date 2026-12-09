import { query } from "@/db";
import { minutesToTime, timeToMinutes, getDayOfWeekFromDateStr } from "@/modules/pricing/pricing.engine";

export interface VenueListItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  addressText: string;
  province: string;
  district: string;
  latitude: number;
  longitude: number;
  slotStepMinutes: 30 | 60;
  minBookingMinutes: number;
  cancellationPolicy: string;
  avgRating: number;
  reviewCount: number;
  amenities: string[];
  coverImage: string | null;
  courtCount: number;
  minPricePerHourSatang: number;
  distanceKm: number | null;
}

export async function searchActiveVenues(filters: {
  q?: string;
  province?: string;
  airconOnly?: boolean;
  lat?: number;
  lng?: number;
}): Promise<VenueListItem[]> {
  const conditions: string[] = ["v.status = 'ACTIVE'"];
  const params: unknown[] = [];

  if (filters.q && filters.q.trim()) {
    params.push(`%${filters.q.trim()}%`);
    conditions.push(`(v.name ILIKE $${params.length} OR v.district ILIKE $${params.length} OR v.address_text ILIKE $${params.length})`);
  }
  if (filters.province && filters.province.trim()) {
    params.push(filters.province.trim());
    conditions.push(`v.province = $${params.length}`);
  }
  if (filters.airconOnly) {
    conditions.push(`EXISTS (SELECT 1 FROM courts c2 WHERE c2.venue_id = v.id AND c2.has_aircon = TRUE AND c2.is_active = TRUE)`);
  }

  let distanceSelect = "NULL::double precision AS distance_km";
  let orderBy = "v.avg_rating DESC, v.review_count DESC";

  if (typeof filters.lat === "number" && typeof filters.lng === "number") {
    params.push(filters.lat, filters.lng);
    const latIdx = params.length - 1;
    const lngIdx = params.length;
    distanceSelect = `(6371 * acos(LEAST(1.0, GREATEST(-1.0, cos(radians($${latIdx})) * cos(radians(v.latitude)) * cos(radians(v.longitude) - radians($${lngIdx})) + sin(radians($${latIdx})) * sin(radians(v.latitude)))))) AS distance_km`;
    orderBy = "distance_km ASC";
  }

  const sql = `
    SELECT
      v.id, v.slug, v.name, v.description, v.address_text, v.province, v.district,
      v.latitude, v.longitude, v.slot_step_minutes, v.min_booking_minutes, v.cancellation_policy,
      v.avg_rating::double precision AS avg_rating, v.review_count,
      v.amenities_json, v.images_json,
      (SELECT COUNT(*)::int FROM courts c WHERE c.venue_id = v.id AND c.is_active = TRUE) AS court_count,
      COALESCE((SELECT MIN(pr.price_per_hour_satang)::bigint FROM pricing_rules pr JOIN courts c3 ON c3.venue_id = pr.venue_id AND c3.court_category = pr.court_category AND c3.is_active = TRUE WHERE pr.venue_id = v.id AND pr.is_active = TRUE), 0) AS min_price,
      ${distanceSelect}
    FROM venues v
    WHERE ${conditions.join(" AND ")}
    ORDER BY ${orderBy}
    LIMIT 50
  `;

  const res = await query<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    address_text: string;
    province: string;
    district: string;
    latitude: number;
    longitude: number;
    slot_step_minutes: number;
    min_booking_minutes: number;
    cancellation_policy: string;
    avg_rating: number;
    review_count: number;
    amenities_json: string[];
    images_json: { url: string; is_cover?: boolean }[];
    court_count: number;
    min_price: string;
    distance_km: number | null;
  }>(sql, params);

  return res.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    addressText: r.address_text,
    province: r.province,
    district: r.district,
    latitude: r.latitude,
    longitude: r.longitude,
    slotStepMinutes: (r.slot_step_minutes === 30 ? 30 : 60) as 30 | 60,
    minBookingMinutes: r.min_booking_minutes,
    cancellationPolicy: r.cancellation_policy,
    avgRating: r.avg_rating,
    reviewCount: r.review_count,
    amenities: Array.isArray(r.amenities_json) ? r.amenities_json : [],
    coverImage: r.images_json?.find((img) => img.is_cover)?.url ?? r.images_json?.[0]?.url ?? null,
    courtCount: r.court_count,
    minPricePerHourSatang: Number(r.min_price),
    distanceKm: r.distance_km !== null ? Number(r.distance_km.toFixed(1)) : null,
  }));
}

export interface AvailabilitySlotCell {
  startTime: string;
  endTime: string;
  status: "AVAILABLE" | "HOLD" | "BOOKED" | "BLOCKED" | "PAST";
  priceSatang: number;
  ruleName: string;
  reservationId?: string;
  reservationType?: string;
  walkinNote?: string | null;
}

export interface CourtAvailabilityRow {
  courtId: string;
  courtCode: string;
  displayName: string;
  surface: string;
  hasAircon: boolean;
  courtCategory: string;
  cells: AvailabilitySlotCell[];
}

export async function getVenueAvailabilityMatrix(venueId: string, dateStr: string) {
  const venueRes = await query<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    address_text: string;
    province: string;
    district: string;
    latitude: number;
    longitude: number;
    phone: string;
    amenities_json: string[];
    images_json: { url: string; is_cover?: boolean }[];
    avg_rating: number;
    review_count: number;
    slot_step_minutes: number;
    min_booking_minutes: number;
    cancellation_policy: string;
    gp_rate_bps: number;
  }>(
    `SELECT id, slug, name, description, address_text, province, district,
            latitude, longitude, phone, amenities_json, images_json,
            avg_rating::double precision AS avg_rating, review_count,
            slot_step_minutes, min_booking_minutes, cancellation_policy, gp_rate_bps
     FROM venues WHERE id = $1`,
    [venueId]
  );
  const venue = venueRes.rows[0];
  if (!venue) return null;

  const dayOfWeek = getDayOfWeekFromDateStr(dateStr);
  const hoursRes = await query<{ open_time: string; close_time: string; is_closed: boolean }>(
    `SELECT open_time::text, close_time::text, is_closed
     FROM venue_operating_hours
     WHERE venue_id = $1 AND day_of_week = $2`,
    [venueId, dayOfWeek]
  );
  const hours = hoursRes.rows[0] ?? { open_time: "08:00", close_time: "23:00", is_closed: false };

  const courtsRes = await query<{
    id: string;
    court_code: string;
    display_name: string;
    surface: string;
    has_aircon: boolean;
    court_category: string;
  }>(
    `SELECT id, court_code, display_name, surface, has_aircon, court_category
     FROM courts WHERE venue_id = $1 AND is_active = TRUE
     ORDER BY sort_order ASC, court_code ASC`,
    [venueId]
  );

  const rulesRes = await query<{
    id: string;
    court_category: string;
    rule_name: string;
    applies_to_holiday: boolean;
    days_of_week: number[];
    start_time: string;
    end_time: string;
    price_per_hour_satang: string;
    priority: number;
  }>(
    `SELECT id, court_category, rule_name, applies_to_holiday, days_of_week,
            start_time::text, end_time::text, price_per_hour_satang::text, priority
     FROM pricing_rules WHERE venue_id = $1 AND is_active = TRUE`,
    [venueId]
  );

  const holidayRes = await query<{ holiday_date: string }>(
    `SELECT holiday_date::text FROM public_holidays WHERE holiday_date = $1::date`,
    [dateStr]
  );
  const isHoliday = holidayRes.rows.length > 0;

  // Bangkok timezone (+07:00) day boundaries
  const dayStartIso = `${dateStr}T00:00:00+07:00`;
  const dayEndIso = `${dateStr}T23:59:59+07:00`;

  const reservationsRes = await query<{
    id: string;
    court_id: string;
    reservation_type: string;
    status: string;
    start_at: Date;
    end_at: Date;
    walkin_note: string | null;
  }>(
    `SELECT id, court_id, reservation_type, status,
            lower(time_range) AS start_at, upper(time_range) AS end_at,
            walkin_note
     FROM court_reservations
     WHERE venue_id = $1
       AND status IN ('HOLD', 'CONFIRMED', 'BLOCKED')
       AND time_range && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
    [venueId, dayStartIso, dayEndIso]
  );

  const step = venue.slot_step_minutes === 30 ? 30 : 60;
  const openMin = timeToMinutes(hours.open_time.slice(0, 5));
  const closeMin = timeToMinutes(hours.close_time.slice(0, 5));

  const timeHeaders: { startTime: string; endTime: string }[] = [];
  if (!hours.is_closed) {
    for (let m = openMin; m + step <= closeMin; m += step) {
      timeHeaders.push({ startTime: minutesToTime(m), endTime: minutesToTime(m + step) });
    }
  }

  const nowMs = Date.now();

  const rows: CourtAvailabilityRow[] = courtsRes.rows.map((court) => {
    const courtReservations = reservationsRes.rows.filter((r) => r.court_id === court.id);

    const cells: AvailabilitySlotCell[] = timeHeaders.map(({ startTime, endTime }) => {
      const cellStartMs = new Date(`${dateStr}T${startTime}:00+07:00`).getTime();
      const cellEndMs = new Date(`${dateStr}T${endTime}:00+07:00`).getTime();

      const overlapping = courtReservations.find((r) => {
        const rs = new Date(r.start_at).getTime();
        const re = new Date(r.end_at).getTime();
        return rs < cellEndMs && re > cellStartMs;
      });

      const cursorMin = timeToMinutes(startTime);
      const segEndMin = timeToMinutes(endTime);
      const bestRule = rulesRes.rows
        .filter((r) => {
          if (r.court_category !== court.court_category) return false;
          if (r.applies_to_holiday ? !isHoliday : !r.days_of_week.includes(dayOfWeek)) {
            return false;
          }
          return cursorMin >= timeToMinutes(r.start_time.slice(0, 5)) && segEndMin <= timeToMinutes(r.end_time.slice(0, 5));
        })
        .sort((a, b) => b.priority - a.priority)[0];

      const priceSatang = bestRule
        ? Math.round((Number(bestRule.price_per_hour_satang) * step) / 60)
        : 0;

      let status: AvailabilitySlotCell["status"] = "AVAILABLE";
      if (overlapping) {
        if (overlapping.status === "HOLD") status = "HOLD";
        else if (overlapping.reservation_type === "ONLINE_BOOKING") status = "BOOKED";
        else status = "BLOCKED";
      } else if (cellStartMs <= nowMs) {
        status = "PAST";
      }

      return {
        startTime,
        endTime,
        status,
        priceSatang,
        ruleName: bestRule?.rule_name ?? "อัตราปกติ",
        reservationId: overlapping?.id,
        reservationType: overlapping?.reservation_type,
        walkinNote: overlapping?.walkin_note,
      };
    });

    return {
      courtId: court.id,
      courtCode: court.court_code,
      displayName: court.display_name,
      surface: court.surface,
      hasAircon: court.has_aircon,
      courtCategory: court.court_category,
      cells,
    };
  });

  const openTime = hours.open_time.slice(0, 5);
  const closeTime = hours.close_time.slice(0, 5);
  const coverImage =
    venue.images_json?.find((img) => img.is_cover)?.url ??
    venue.images_json?.[0]?.url ??
    null;

  return {
    venue: {
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      description: venue.description,
      addressText: venue.address_text,
      province: venue.province,
      district: venue.district,
      latitude: venue.latitude,
      longitude: venue.longitude,
      phone: venue.phone,
      amenities: Array.isArray(venue.amenities_json) ? venue.amenities_json : [],
      coverImage,
      avgRating: Number(venue.avg_rating),
      reviewCount: venue.review_count,
      openTime,
      closeTime,
      slotStepMinutes: step,
      minBookingMinutes: venue.min_booking_minutes,
      cancellationPolicy: venue.cancellation_policy,
    },
    dateStr,
    isClosed: hours.is_closed,
    timeHeaders,
    courts: rows,
  };
}
