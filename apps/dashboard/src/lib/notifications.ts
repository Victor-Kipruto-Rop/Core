import { toast } from "sonner";
import { ApiError, errorMessage } from "./api/errors";

export type NotifyOptions = {
  description?: string;
  id?: string | number;
  dedupeKey?: string;
  duration?: number;
  persistent?: boolean;
  action?: { label: string; onClick: () => void };
};

export type NotificationType =
  | "success"
  | "error"
  | "warning"
  | "info"
  | "loading";

const defaultDurations: Record<NotificationType, number> = {
  success: 4000,
  info: 5000,
  warning: 6000,
  error: 8000,
  loading: Number.POSITIVE_INFINITY,
};

const recent = new Map<string, { at: number; id: string | number }>();
const DEDUPE_WINDOW_MS = 1800;
const RECENT_ENTRY_TTL_MS = 30_000;
const MAX_RECENT_ENTRIES = 100;

function pruneRecent(now: number) {
  for (const [key, value] of recent) {
    if (now - value.at > RECENT_ENTRY_TTL_MS) recent.delete(key);
  }

  while (recent.size > MAX_RECENT_ENTRIES) {
    const oldest = recent.keys().next().value;
    if (oldest === undefined) break;
    recent.delete(oldest);
  }
}

function show(
  kind: NotificationType,
  message: string,
  options: NotifyOptions = {},
): string | number {
  const now = Date.now();
  pruneRecent(now);
  if (options.dedupeKey) {
    const prior = recent.get(options.dedupeKey);
    if (prior && now - prior.at < DEDUPE_WINDOW_MS) return prior.id;
  }

  const id = toast[kind](message, {
    id: options.id,
    description: options.description,
    duration: options.persistent
      ? Number.POSITIVE_INFINITY
      : (options.duration ?? defaultDurations[kind]),
    action: options.action,
  });
  if (options.dedupeKey) {
    recent.set(options.dedupeKey, { at: now, id });
  }
  return id;
}

export const notify = {
  success: (message: string, options?: NotifyOptions) =>
    show("success", message, options),
  error: (message: string, options?: NotifyOptions) =>
    show("error", message, options),
  warning: (message: string, options?: NotifyOptions) =>
    show("warning", message, options),
  info: (message: string, options?: NotifyOptions) =>
    show("info", message, options),
  loading: (message: string, options?: NotifyOptions) =>
    show("loading", message, { persistent: true, ...options }),
  promise: <T>(
    promise: Promise<T>,
    messages: { loading: string; success: string; error: string },
  ) => toast.promise(promise, messages),
  dismiss: (id?: string | number) => {
    if (id === undefined) recent.clear();
    else {
      for (const [key, value] of recent) {
        if (value.id === id) recent.delete(key);
      }
    }
    if (id === undefined) toast.dismiss();
    else toast.dismiss(id);
  },
  dismissAll: () => {
    recent.clear();
    toast.dismiss();
  },
  update: (
    id: string | number,
    message: string,
    kind: NotificationType = "info",
    options?: NotifyOptions,
  ) =>
    toast[kind](message, {
      id,
      description: options?.description,
      duration: options?.persistent
        ? Number.POSITIVE_INFINITY
        : (options?.duration ?? defaultDurations[kind]),
      action: options?.action,
    }),
  fromError: (error: unknown, options?: NotifyOptions) => {
    const correlation =
      error instanceof ApiError &&
      error.requestId &&
      /^[a-zA-Z0-9-]{1,64}$/.test(error.requestId)
        ? `Reference: ${error.requestId}`
        : undefined;
    return show("error", errorMessage(error), {
      description: correlation,
      ...options,
    });
  },
};
