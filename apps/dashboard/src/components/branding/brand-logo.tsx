import React, { type SVGProps } from "react";
import { BRAND } from "@/lib/branding/brand-config";

type BrandLogoProps = SVGProps<SVGSVGElement> & { size?: number };

export function BrandLogo({ size = 32, ...props }: BrandLogoProps) {
  return (
    <svg
      aria-label={props["aria-label"] ?? BRAND.name}
      fill="none"
      height={size}
      role="img"
      viewBox={BRAND.geometry.view_box}
      width={size}
      {...props}
    >
      <path
        d={BRAND.geometry.outer_path}
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth={BRAND.geometry.stroke_width}
      />
      <path d={BRAND.geometry.inner_path} fill="currentColor" />
    </svg>
  );
}

export function BrandWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span aria-label={BRAND.name} className="brand-identity" role="img">
      <BrandLogo aria-hidden="true" size={32} />
      {!compact && <span aria-hidden="true">{BRAND.name}</span>}
    </span>
  );
}

export function BrandDescriptor({ className }: { className?: string }) {
  return <span className={className}>{BRAND.descriptor}</span>;
}

export function BrandMotto({ className }: { className?: string }) {
  return <span className={className}>{BRAND.motto}</span>;
}
