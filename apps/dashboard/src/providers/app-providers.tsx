"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { useRouter } from "next/navigation";
import { SESSION_EXPIRED_EVENT } from "@/lib/api/client";
import { authNotify } from "@/lib/notifications/auth-events";

let authFlashConsumption: Promise<void> | undefined;

function consumeAuthNotificationFlash(eventId: string) {
  if (authFlashConsumption) return authFlashConsumption;

  authFlashConsumption = fetch("/api/auth/notifications/consume", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventId }),
  })
    .then(async (response) => {
      if (!response.ok) {
        console.warn("Authentication notification flash was not consumed.");
        return;
      }

      const body: unknown = await response.json();
      if (
        typeof body !== "object" ||
        body === null ||
        !("notification" in body) ||
        typeof body.notification !== "object" ||
        body.notification === null ||
        !("eventCode" in body.notification) ||
        body.notification.eventCode !== "AUTH_LOGIN_COMPLETED" ||
        !("eventId" in body.notification) ||
        typeof body.notification.eventId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          body.notification.eventId,
        )
      ) {
        return;
      }

      authNotify.emit("AUTH_LOGIN_COMPLETED", {
        eventId: body.notification.eventId,
      });
    })
    .catch(() => {
      console.warn("Authentication notification flash could not be fetched.");
    });

  return authFlashConsumption;
}

function AuthNotificationFlashConsumer() {
  useEffect(() => {
    const url = new URL(window.location.href);
    const eventId = url.searchParams.get("authNotification");
    if (
      !eventId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        eventId,
      )
    ) {
      return;
    }
    url.searchParams.delete("authNotification");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    void consumeAuthNotificationFlash(eventId);
  }, []);

  return null;
}

function SessionExpiryBoundary({ queryClient }: { queryClient: QueryClient }) {
  const router = useRouter();

  useEffect(() => {
    let handling = false;
    const handleSessionExpired = () => {
      if (handling) return;
      handling = true;
      queryClient.clear();
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      router.replace(
        `/auth/error?reason=expired_session&returnTo=${encodeURIComponent(returnTo)}`,
      );
    };

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [queryClient, router]);

  return null;
}

function ThemePreferenceSync() {
  const { theme, setTheme } = useTheme();
  const [synchronized, setSynchronized] = useState(false);

  useEffect(() => {
    if (!synchronized) {
      const savedTheme = document.cookie.match(
        /(?:^|; )core-theme=(dark|light|system)(?:;|$)/,
      )?.[1];
      if (savedTheme) setTheme(savedTheme);
      setSynchronized(true);
      return;
    }

    if (theme !== "dark" && theme !== "light" && theme !== "system") return;
    document.cookie = `core-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  }, [setTheme, synchronized, theme]);

  return null;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: true,
            retry: (count, error) => {
              const status =
                typeof error === "object" && error !== null && "status" in error
                  ? Number(error.status)
                  : 0;
              return count < 1 && ![401, 403, 404, 422].includes(status);
            },
          },
          mutations: { retry: 0 },
        },
      }),
  );

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      storageKey="core-auth-theme"
    >
      <ThemePreferenceSync />
      <AuthNotificationFlashConsumer />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={350}>
          <SessionExpiryBoundary queryClient={queryClient} />
          {children}
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
