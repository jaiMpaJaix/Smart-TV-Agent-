"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { GlassButton } from "@/components/glass/GlassButton";

interface CopyCodeBlockProps {
  label: string;
  code: string;
}

export function CopyCodeBlock({ label, code }: CopyCodeBlockProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-[#242836] bg-[#0c0d12] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#a8b0c2]">{label}</span>
        <GlassButton
          variant="secondary"
          onClick={() => void handleCopy()}
          aria-label={`Salin ${label}`}
          className="px-3 text-xs"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-[#34d399]" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{copied ? "Disalin" : "Salin"}</span>
        </GlassButton>
      </div>
      <pre className="overflow-x-auto rounded-lg border border-[#242836] bg-[#07070a] p-3 font-mono text-xs text-[#f4f6fa]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
