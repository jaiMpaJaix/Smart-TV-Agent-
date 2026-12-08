import { NextResponse } from "next/server";
import {
  isMaintenanceModeEnabled,
  MAINTENANCE_MESSAGE,
} from "@/lib/maintenance";

export const dynamic = "force-dynamic";

const GITHUB_REPO = "jaiMpaJaix/Smart-TV-Agent-";
const FALLBACK_VERSION = "2.1.0";

export interface AppVersionManifest {
  maintenance: boolean;
  latestVersion: string;
  tag: string;
  publishedAt: string | null;
  notes: string;
  tvApkUrl: string;
  mobileApkUrl: string;
}

function buildApkUrls(tag: string) {
  return {
    tvApkUrl: `https://github.com/${GITHUB_REPO}/releases/download/${tag}/auracast-tv-agent.apk`,
    mobileApkUrl: `https://github.com/${GITHUB_REPO}/releases/download/${tag}/auracast-remote.apk`,
  };
}

/**
 * Resolves the latest GitHub release tag via HTTP 302 Location header on /releases/latest.
 * Unlike api.github.com, the standard web redirect is not subject to the 60 req/hr IP limit.
 */
async function resolveLatestTagFromRedirect(): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://github.com/${GITHUB_REPO}/releases/latest`,
      {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "AuraCast-UpdateChecker/2.1",
        },
        cache: "no-store",
        signal: controller.signal,
      }
    );

    const location = res.headers.get("location") ?? "";
    const match = location.match(/\/releases\/tag\/(v?\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)/i);
    return match?.[1] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOptionalReleaseMeta(tag: string): Promise<{
  publishedAt: string | null;
  notes: string | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "AuraCast-UpdateChecker/2.1",
        },
        cache: "no-store",
        signal: controller.signal,
      }
    );
    if (!res.ok) return { publishedAt: null, notes: null };
    const data = (await res.json()) as {
      published_at?: string;
      body?: string;
    };
    const cleanedNotes =
      typeof data.body === "string" && data.body.trim().length > 0
        ? data.body
            .replace(/[#*_`]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 220)
        : null;
    return {
      publishedAt:
        typeof data.published_at === "string" ? data.published_at : null,
      notes: cleanedNotes,
    };
  } catch {
    return { publishedAt: null, notes: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const maintenance = isMaintenanceModeEnabled();
  const resolvedTag = await resolveLatestTagFromRedirect();
  const tag = resolvedTag ?? `v${FALLBACK_VERSION}`;
  const latestVersion = tag.replace(/^v/i, "");
  const meta = maintenance
    ? { publishedAt: null, notes: MAINTENANCE_MESSAGE }
    : await fetchOptionalReleaseMeta(tag);
  const urls = buildApkUrls(tag);

  const payload: AppVersionManifest = {
    maintenance,
    latestVersion,
    tag,
    publishedAt: meta.publishedAt,
    notes:
      meta.notes ??
      "Pembaruan AuraCast terbaru tersedia dengan perbaikan bug dan peningkatan kestabilan.",
    tvApkUrl: urls.tvApkUrl,
    mobileApkUrl: urls.mobileApkUrl,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": maintenance
        ? "no-store"
        : "public, s-maxage=120, stale-while-revalidate=300",
    },
  });
}
