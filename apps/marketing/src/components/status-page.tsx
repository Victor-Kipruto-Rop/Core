"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { CoreWordmark } from "@/components/core-mark";

export function StatusPage({
  code,
  status,
  title,
  description,
  children,
}: {
  code: string;
  status: string;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="maintenance-page">
      <header className="maintenance-header">
        <CoreWordmark />
        <span className="maintenance-label">Public site status</span>
      </header>
      <main className="maintenance-main" id="main-content">
        <aside
          aria-label={`${code} ${status}`}
          className="maintenance-panel"
        >
          <div className="maintenance-panel-head">
            <span>Website availability</span>
            <span className="maintenance-code">{code}</span>
          </div>
          <div className="maintenance-panel-body">
            <div className="maintenance-state">
              <span aria-hidden="true" className="maintenance-state-dot" />
              <span>{status}</span>
            </div>
            <h1>{title}</h1>
            <p>{description}</p>
            {children}
          </div>
          <Image
            alt=""
            aria-hidden="true"
            className="maintenance-watermark"
            height={180}
            src="/branding/core-icon.svg"
            width={180}
          />
          <div className="maintenance-panel-foot">
            <span>THE UNIFIED DATA PLATFORM</span>
            <span>CORE / 01</span>
          </div>
        </aside>
      </main>
      <footer className="maintenance-footer">
        <span>The Unified Data Platform</span>
        <span>Thanks for your patience.</span>
      </footer>
    </div>
  );
}
