import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const MOBILE_APK_LATEST_URL =
  "https://github.com/jaiMpaJaix/Smart-TV-Agent-/releases/latest/download/auracast-remote.apk";

export function GET() {
  return NextResponse.redirect(MOBILE_APK_LATEST_URL, {
    status: 302,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
