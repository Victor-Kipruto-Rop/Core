import type { ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/branding/brand-logo";
import styles from "./onboarding.module.css";

export function OnboardingResourceShell({
  children,
  slug,
}: {
  children: ReactNode;
  slug: string;
}) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link
          className={styles.resourceBack}
          href={`/onboarding/${encodeURIComponent(slug)}`}
        >
          <BrandLogo aria-hidden="true" />
          <span>Back to setup</span>
        </Link>
        <span>Workspace setup</span>
      </header>
      {children}
    </div>
  );
}
