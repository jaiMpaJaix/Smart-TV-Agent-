/**
 * Central Maintenance Mode switch for AuraCast Web, Mobile Remote WebView,
 * download links (/tv, /hp), and backend APIs.
 *
 * Default is ON while major overhaul is in progress.
 * Set AURACAST_MAINTENANCE_MODE=false in Vercel env (or flip DEFAULT_MAINTENANCE_ON)
 * to reopen the application immediately.
 */
const DEFAULT_MAINTENANCE_ON = true;

export const MAINTENANCE_MESSAGE =
  "AuraCast sedang dalam pemeliharaan (Maintenance) untuk pembaruan besar dari versi Beta. Layanan akan segera dibuka kembali.";

export function isMaintenanceModeEnabled(): boolean {
  const override = process.env.AURACAST_MAINTENANCE_MODE?.trim().toLowerCase();
  if (override === "false" || override === "0" || override === "off") {
    return false;
  }
  if (override === "true" || override === "1" || override === "on") {
    return true;
  }
  return DEFAULT_MAINTENANCE_ON;
}
