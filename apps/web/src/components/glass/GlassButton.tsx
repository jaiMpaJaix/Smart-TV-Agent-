import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#38bdf8] text-[#04131c] font-semibold border border-[#38bdf8] hover:bg-[#5ccbff] active:bg-[#22acec] disabled:opacity-50",
  secondary:
    "bg-[#191b24] text-[#f4f6fa] font-medium border border-[#636b80] hover:bg-[#222533] hover:border-[#838ca3] active:bg-[#14161e] disabled:opacity-50",
  ghost:
    "bg-transparent text-[#a8b0c2] font-medium border border-transparent hover:bg-[#191b24] hover:text-[#f4f6fa] active:bg-[#111218] disabled:opacity-50",
  danger:
    "bg-[#261018] text-[#fda4af] font-medium border border-[#c93b5a] hover:bg-[#381421] hover:border-[#fb7185] active:bg-[#1f0c13] disabled:opacity-50",
};

export function GlassButton({
  variant = "secondary",
  fullWidth = false,
  className = "",
  type = "button",
  children,
  ...rest
}: GlassButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm leading-5 transition-colors duration-150 ${
        fullWidth ? "w-full" : ""
      } ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}
