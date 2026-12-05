import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/layout/AppHeader";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TV_DEVICE_PUBLIC_COLUMNS, type TvDevice } from "@/types/database";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Daftar TV",
  description:
    "Kelola dan hubungkan perangkat Google TV milik akun AuraCast Anda.",
};

interface DashboardPageProps {
  searchParams: Promise<{ pair?: string }>;
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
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

  const params = await searchParams;
  const initialPairCode =
    typeof params.pair === "string" ? params.pair.trim() : "";

  const { data, error } = await supabase
    .from("tv_devices")
    .select(TV_DEVICE_PUBLIC_COLUMNS)
    .order("created_at", { ascending: false });

  const initialDevices = (data ?? []) as TvDevice[];
  const initialError = error
    ? `Gagal mengambil perangkat dari database: ${error.message}`
    : null;

  return (
    <div className="min-h-dvh bg-[#07070a] text-[#f4f6fa]">
      <AppHeader userEmail={user.email ?? null} activePath="dashboard" />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10"
      >
        <DashboardClient
          initialDevices={initialDevices}
          initialError={initialError}
          initialPairCode={initialPairCode}
        />
      </main>
    </div>
  );
}
