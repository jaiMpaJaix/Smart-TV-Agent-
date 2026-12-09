import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { authenticateTvDeviceRequest } from "@/lib/tv/auth";
import type { IceServerConfig } from "@/types/protocol";

const DEFAULT_STUN_SERVERS: IceServerConfig[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
];

const PLACEHOLDER_TOKENS = [
  "YOUR_KEY_ID",
  "your-turn-api-token",
];

function getTurnConfig(): { url: string; token: string } | null {
  const url = process.env.TURN_API_URL?.trim();
  const token = process.env.TURN_API_TOKEN?.trim();

  if (!url || !token) return null;
  if (
    PLACEHOLDER_TOKENS.some(
      (marker) => url.includes(marker) || token.includes(marker)
    )
  ) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
  } catch {
    return null;
  }

  return { url, token };
}

function normalizeIceServers(raw: unknown): IceServerConfig[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw &&
      typeof raw === "object" &&
      "iceServers" in raw
    ? Array.isArray((raw as { iceServers: unknown }).iceServers)
      ? ((raw as { iceServers: unknown[] }).iceServers)
      : [(raw as { iceServers: unknown }).iceServers]
    : [];

  const result: IceServerConfig[] = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    const urls = candidate.urls;

    const validUrls =
      typeof urls === "string" ||
      (Array.isArray(urls) && urls.every((u) => typeof u === "string"));

    if (!validUrls) continue;

    const server: IceServerConfig = { urls: urls as string | string[] };
    if (typeof candidate.username === "string") {
      server.username = candidate.username;
    }
    if (typeof candidate.credential === "string") {
      server.credential = candidate.credential;
    }
    result.push(server);
  }

  return result;
}

async function fetchTurnServers(
  url: string,
  token: string
): Promise<IceServerConfig[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const isCloudflare = url.includes("cloudflare.com");

    const response = isCloudflare
      ? await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 3600 }),
          signal: controller.signal,
          cache: "no-store",
        })
      : await fetch(
          url.includes("apiKey=")
            ? url
            : `${url}${url.includes("?") ? "&" : "?"}apiKey=${encodeURIComponent(
                token
              )}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
            cache: "no-store",
          }
        );

    if (!response.ok) {
      return [];
    }

    const payload: unknown = await response.json();
    return normalizeIceServers(payload);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

function getStaticTurnServers(): IceServerConfig[] {
  const rawUrls = process.env.TURN_URLS?.trim();
  const username = process.env.TURN_USERNAME?.trim();
  const credential = process.env.TURN_CREDENTIAL?.trim();
  if (!rawUrls) return [];

  const urls = rawUrls
    .split(",")
    .map((u) => u.trim())
    .filter((u) => u.startsWith("turn:") || u.startsWith("turns:"));
  if (urls.length === 0) return [];

  const entry: IceServerConfig = { urls: urls.length === 1 ? (urls[0] ?? urls) : urls };
  if (username) entry.username = username;
  if (credential) entry.credential = credential;
  return [entry];
}

export async function GET(request: Request) {
  // Accept EITHER authenticated Web user (Supabase session) OR paired TV Agent token
  let authorized = false;

  if (request.headers.get("x-device-id")) {
    const tvAuth = await authenticateTvDeviceRequest(request);
    authorized = tvAuth.ok;
  } else {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      authorized = Boolean(user);
    }
  }

  if (!authorized) {
    return NextResponse.json(
      { error: "Autentikasi diperlukan untuk mengambil konfigurasi ICE server." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const turnConfig = getTurnConfig();
  let turnServers: IceServerConfig[] = getStaticTurnServers();

  if (turnConfig) {
    const dynamicTurn = await fetchTurnServers(turnConfig.url, turnConfig.token);
    turnServers = [...turnServers, ...dynamicTurn];
  }

  const iceServers: IceServerConfig[] = [
    ...DEFAULT_STUN_SERVERS,
    ...turnServers,
  ];

  return NextResponse.json(
    {
      iceServers,
      turnEnabled: turnServers.length > 0,
      ttlSeconds: 3600,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
