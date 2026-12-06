import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/layout/AppHeader";
import { RemoteDeviceWorkspace } from "@/components/remote/RemoteDeviceWorkspace";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  TV_DEVICE_PUBLIC_COLUMNS,
  type QuickShortcut,
  type TvDevice,
} from "@/types/database";

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RemotePageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cast_url?: string }>;
}

export const metadata: Metadata = {
  title: "Remote TV",
  description:
    "Live View WebRTC, kontrol D-Pad, peluncur YouTube, dan pengaturan Google TV jarak jauh.",
};

export default async function RemoteDevicePage({
  params,
  searchParams,
}: RemotePageProps) {
  const { id } = await params;
  const query = await searchParams;
  const initialCastUrl =
    typeof query.cast_url === "string" && /^https?:\/\//i.test(query.cast_url.trim())
      ? query.cast_url.trim()
      : null;

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  if (!isSupabasePublicConfigured()) {
    redirect("/login?error=supabase_not_configured");
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    redirect("/login?error=supabase_not_configured");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  if (!user.email_confirmed_at) {
    redirect("/login?error=email_not_confirmed");
  }

  const [{ data: device }, { data: shortcuts }] = await Promise.all([
    supabase
      .from("tv_devices")
      .select(TV_DEVICE_PUBLIC_COLUMNS)
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("quick_shortcuts")
      .select("*")
      .eq("device_id", id)
      .order("sort_order", { ascending: true }),
  ]);

  if (!device) {
    notFound();
  }

  return (
    <div className="min-h-dvh bg-[#07070a] text-[#f4f6fa]">
      <AppHeader userEmail={user.email ?? null} activePath="remote" />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8"
      >
        <RemoteDeviceWorkspace
          initialDevice={device as TvDevice}
          initialShortcuts={(shortcuts ?? []) as QuickShortcut[]}
          initialCastUrl={initialCastUrl}
        />
      </main>
    </div>
  );
}
