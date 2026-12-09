"use client";

import { useTheme } from "next-themes";
import { Toaster } from "sonner";

export function GlobalToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      closeButton
      expand={false}
      richColors={false}
      visibleToasts={3}
      position="top-right"
      theme={resolvedTheme === "light" ? "light" : "dark"}
      toastOptions={{ className: "app-toast", duration: 4000 }}
    />
  );
}
