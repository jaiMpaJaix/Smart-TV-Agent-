export type PreferredResolution = "480p" | "720p";
export type PairingSessionStatus = "PENDING" | "CLAIMED" | "EXPIRED";
export type ShortcutCategory = "youtube" | "playlist" | "app";

/** Client-safe projection of public.tv_devices (excludes device_secret_hash). */
export type TvDevice = {
  id: string;
  owner_id: string;
  name: string;
  device_model: string | null;
  auto_skip_enabled: boolean;
  preferred_resolution: PreferredResolution;
  is_screen_permission_granted: boolean;
  last_seen_at: string | null;
  created_at: string;
};

/** Server-only full row including device_secret_hash. */
export type TvDeviceRow = TvDevice & {
  device_secret_hash: string;
};

/** Server-only row for public.pairing_sessions. */
export type PairingSessionRow = {
  id: string;
  pairing_code: string;
  device_model: string | null;
  poll_token_hash: string;
  claimed_by_user_id: string | null;
  paired_device_id: string | null;
  handoff_secret_ciphertext: string | null;
  delivered_at: string | null;
  status: PairingSessionStatus;
  expires_at: string;
  created_at: string;
};

export type QuickShortcut = {
  id: string;
  device_id: string;
  owner_id: string;
  title: string;
  target_url: string;
  category: ShortcutCategory;
  sort_order: number;
  created_at: string;
};

export const TV_DEVICE_PUBLIC_COLUMNS =
  "id, owner_id, name, device_model, auto_skip_enabled, preferred_resolution, is_screen_permission_granted, last_seen_at, created_at" as const;

export type Database = {
  public: {
    Tables: {
      tv_devices: {
        Row: TvDeviceRow;
        Insert: {
          id?: string;
          owner_id: string;
          name?: string;
          device_model?: string | null;
          device_secret_hash: string;
          auto_skip_enabled?: boolean;
          preferred_resolution?: PreferredResolution;
          is_screen_permission_granted?: boolean;
          last_seen_at?: string | null;
          created_at?: string;
        };
        Update: {
          name?: string;
          device_model?: string | null;
          device_secret_hash?: string;
          auto_skip_enabled?: boolean;
          preferred_resolution?: PreferredResolution;
          is_screen_permission_granted?: boolean;
          last_seen_at?: string | null;
        };
        Relationships: [];
      };
      pairing_sessions: {
        Row: PairingSessionRow;
        Insert: {
          id?: string;
          pairing_code: string;
          device_model?: string | null;
          poll_token_hash: string;
          claimed_by_user_id?: string | null;
          paired_device_id?: string | null;
          handoff_secret_ciphertext?: string | null;
          delivered_at?: string | null;
          status?: PairingSessionStatus;
          expires_at?: string;
          created_at?: string;
        };
        Update: {
          claimed_by_user_id?: string | null;
          paired_device_id?: string | null;
          handoff_secret_ciphertext?: string | null;
          delivered_at?: string | null;
          status?: PairingSessionStatus;
        };
        Relationships: [];
      };
      quick_shortcuts: {
        Row: QuickShortcut;
        Insert: {
          id?: string;
          device_id: string;
          owner_id: string;
          title: string;
          target_url: string;
          category?: ShortcutCategory;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          title?: string;
          target_url?: string;
          category?: ShortcutCategory;
          sort_order?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
