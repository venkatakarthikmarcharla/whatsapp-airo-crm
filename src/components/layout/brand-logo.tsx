"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

// AIRO logo from /public/airo-logo.png. Falls back to the AIRO
// wordmark in text if the image file is missing, so the layout never
// shows a broken image.
export function BrandLogo({ className }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        className={cn("inline-flex items-center text-xl font-extrabold tracking-tight", className)}
        style={{ color: BRAND.colors.navy }}
      >
        {BRAND.shortName}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={BRAND.logo}
      alt={BRAND.name}
      className={cn("h-8 w-auto object-contain", className)}
      onError={() => setFailed(true)}
    />
  );
}
