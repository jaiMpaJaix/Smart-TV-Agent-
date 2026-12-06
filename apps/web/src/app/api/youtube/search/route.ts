import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export interface YouTubeVideoResult {
  videoId: string;
  title: string;
  channel: string;
  duration: string | null;
  views: string | null;
  thumbnail: string;
  watchUrl: string;
}

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_RESULTS = 8;

type TextRun = { text?: string };
type ThumbnailItem = { url?: string };

interface RawVideoRenderer {
  videoId?: string;
  title?: { runs?: TextRun[]; simpleText?: string };
  ownerText?: { runs?: TextRun[] };
  longBylineText?: { runs?: TextRun[] };
  lengthText?: { simpleText?: string };
  shortViewCountText?: { simpleText?: string; runs?: TextRun[] };
  thumbnail?: { thumbnails?: ThumbnailItem[] };
}

function readRuns(field?: { runs?: TextRun[]; simpleText?: string }): string {
  if (!field) return "";
  if (typeof field.simpleText === "string" && field.simpleText.trim()) {
    return field.simpleText.trim();
  }
  if (Array.isArray(field.runs)) {
    return field.runs
      .map((r) => (typeof r.text === "string" ? r.text : ""))
      .join("")
      .trim();
  }
  return "";
}

function extractVideosFromTree(root: unknown): YouTubeVideoResult[] {
  const results: YouTubeVideoResult[] = [];
  const seenIds = new Set<string>();

  function walk(node: unknown, depth: number) {
    if (depth > 18 || results.length >= MAX_RESULTS || !node || typeof node !== "object") {
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1);
        if (results.length >= MAX_RESULTS) return;
      }
      return;
    }

    const record = node as Record<string, unknown>;
    if (record.videoRenderer && typeof record.videoRenderer === "object") {
      const vr = record.videoRenderer as RawVideoRenderer;
      const videoId = typeof vr.videoId === "string" ? vr.videoId.trim() : "";
      const title = readRuns(vr.title);
      if (
        videoId &&
        /^[A-Za-z0-9_-]{11}$/.test(videoId) &&
        title &&
        !seenIds.has(videoId)
      ) {
        seenIds.add(videoId);
        const channel =
          readRuns(vr.ownerText) || readRuns(vr.longBylineText) || "YouTube";
        const duration = vr.lengthText?.simpleText?.trim() || null;
        const views = readRuns(vr.shortViewCountText) || null;
        const rawThumb = vr.thumbnail?.thumbnails?.[0]?.url;
        const thumbnail =
          typeof rawThumb === "string" && rawThumb.startsWith("https://")
            ? rawThumb
            : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

        results.push({
          videoId,
          title,
          channel,
          duration,
          views,
          thumbnail,
          watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
        });
      }
      return;
    }

    for (const value of Object.values(record)) {
      if (value && typeof value === "object") {
        walk(value, depth + 1);
        if (results.length >= MAX_RESULTS) return;
      }
    }
  }

  walk(root, 0);
  return results;
}

async function searchViaInnertube(query: string): Promise<YouTubeVideoResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(
      "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": BROWSER_USER_AGENT,
          "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        body: JSON.stringify({
          context: {
            client: {
              hl: "id",
              gl: "ID",
              clientName: "WEB",
              clientVersion: "2.20250115.00.00",
            },
          },
          query,
        }),
        cache: "no-store",
        signal: controller.signal,
      }
    );

    if (!res.ok) return [];
    const data: unknown = await res.json();
    return extractVideosFromTree(data);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function searchViaHtmlFallback(query: string): Promise<YouTubeVideoResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=id&gl=ID`,
      {
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        cache: "no-store",
        signal: controller.signal,
      }
    );

    if (!res.ok) return [];
    const html = await res.text();
    const marker = "var ytInitialData = ";
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return [];

    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(";</script>", jsonStart);
    if (endIdx === -1) return [];

    const parsed: unknown = JSON.parse(html.slice(jsonStart, endIdx));
    return extractVideosFromTree(parsed);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Konfigurasi server belum lengkap." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Sesi login diperlukan untuk mencari video." },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();

  if (query.length < 2 || query.length > 120) {
    return NextResponse.json(
      { error: "Masukkan minimal 2 karakter kata kunci pencarian." },
      { status: 400 }
    );
  }

  let videos = await searchViaInnertube(query);
  if (videos.length === 0) {
    videos = await searchViaHtmlFallback(query);
  }

  return NextResponse.json(
    {
      query,
      videos,
    },
    { status: 200 }
  );
}
