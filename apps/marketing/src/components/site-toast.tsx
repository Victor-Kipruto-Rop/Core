"use client";

import { useEffect, useState } from "react";

type Toast = { message: string; kind: "success" | "error" };
const EVENT = "core:site-toast";

export function showSiteToast(message: string, kind: Toast["kind"]): void {
  window.dispatchEvent(new CustomEvent<Toast>(EVENT, { detail: { message, kind } }));
}

export function SiteToastHost() {
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => {
    const listener = (event: Event) => setToast((event as CustomEvent<Toast>).detail);
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  if (!toast) return null;
  return <div aria-live={toast.kind === "error" ? "assertive" : "polite"} className={`site-toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>{toast.message}</div>;
}
