import type { HTMLAttributes } from "react";

export type SurfaceVariant = "solid" | "muted" | "overlay";

interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * "solid" (default): matte surface for cards and panels (no blur/floating shadow).
   * "muted": recessed surface for secondary callouts.
   * "overlay": restrained backdrop-blur + shadow reserved for 1-2 floating overlays.
   */
  variant?: SurfaceVariant;
}

const VARIANT_CLASSES: Record<SurfaceVariant, string> = {
  solid: "bg-[#111218] border border-[#242836]",
  muted: "bg-[#0c0d12] border border-[#242836]",
  overlay:
    "bg-[#111218]/88 backdrop-blur-md border border-[#3a4052] shadow-[0_12px_36px_rgba(0,0,0,0.55)]",
};

export function GlassCard({
  variant = "solid",
  className = "",
  children,
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={`rounded-2xl ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
