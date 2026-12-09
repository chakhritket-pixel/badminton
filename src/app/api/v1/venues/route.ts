import { NextRequest, NextResponse } from "next/server";
import { searchActiveVenues } from "@/modules/venue/venue.service";
import { handleApiError } from "@/shared/http";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const lat = sp.get("lat") ? Number(sp.get("lat")) : undefined;
    const lng = sp.get("lng") ? Number(sp.get("lng")) : undefined;

    const venues = await searchActiveVenues({
      q: sp.get("q") ?? undefined,
      province: sp.get("province") ?? undefined,
      airconOnly: sp.get("aircon") === "true",
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
    });

    return NextResponse.json({ venues });
  } catch (err) {
    return handleApiError(err);
  }
}
