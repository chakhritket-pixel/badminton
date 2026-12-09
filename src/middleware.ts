import { NextResponse } from "next/server";

export function middleware() {
  if (process.env.COURTBOOK_PREVIEW !== "1") return NextResponse.next();

  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
