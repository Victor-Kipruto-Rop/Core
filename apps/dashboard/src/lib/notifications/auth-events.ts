import { notify, type NotificationType } from "../notifications";

export type AuthNotificationActionId = "restart-sign-in";

export type AuthNotification = {
  id: string;
  eventCode: AuthEventCode;
  type: NotificationType;
  title: string;
  description?: string;
  duration?: number;
  dismissible: boolean;
  dedupeKey: string;
  action?: {
    label: string;
    actionId: AuthNotificationActionId;
  };
  presentation: "toast" | "page";
};

export type AuthNotificationContext = Readonly<{
  eventId?: string;
  operationId?: string;
}>;

type EventDefinition = Omit<AuthNotification, "id" | "eventCode" | "dedupeKey">;

const restartSignInAction = {
  label: "Sign in again",
  actionId: "restart-sign-in",
} as const;

const eventRegistry = {
  AUTH_LOGIN_COMPLETED: {
    type: "success",
    title: "Signed in successfully",
    description: "You’re securely signed in to Core.",
    duration: 4000,
    dismissible: true,
    presentation: "toast",
  },
  AUTH_CALLBACK_FAILED: {
    type: "error",
    title: "We couldn’t complete your sign-in",
    description: "Please start a fresh sign-in to continue.",
    dismissible: false,
    presentation: "page",
  },
  AUTH_SESSION_EXPIRED: {
    type: "warning",
    title: "Your sign-in session has expired",
    description: "Sign in again to securely access your Core workspace.",
    dismissible: false,
    presentation: "page",
  },
  AUTH_RESTART_REQUIRED: {
    type: "warning",
    title: "Restart your sign-in",
    description:
      "We couldn’t restore your sign-in session. Please start again.",
    dismissible: false,
    presentation: "page",
  },
  AUTH_SERVICE_UNAVAILABLE: {
    type: "error",
    title: "Authentication temporarily unavailable",
    description: "Please try again shortly.",
    dismissible: false,
    presentation: "page",
  },
  AUTH_LOGOUT_FAILED: {
    type: "error",
    title: "Unable to sign out",
    description: "Please try again. Your current session may still be active.",
    duration: 8000,
    dismissible: true,
    action: restartSignInAction,
    presentation: "toast",
  },
  WORKSPACE_CREATED: {
    type: "success",
    title: "Workspace created",
    description: "Your workspace was created.",
    duration: 4000,
    dismissible: true,
    presentation: "toast",
  },
  WORKSPACE_INVITATION_CREATED: {
    type: "success",
    title: "Workspace invitation created",
    description: "The invitation is ready to use.",
    duration: 4000,
    dismissible: true,
    presentation: "toast",
  },
  WORKSPACE_INVITATION_EMAIL_FAILED: {
    type: "warning",
    title: "Invitation created, email not sent",
    description: "The invitation was created, but email delivery failed.",
    duration: 6000,
    dismissible: true,
    presentation: "toast",
  },
  WORKSPACE_INVITATION_REVOKED: {
    type: "success",
    title: "Invitation revoked",
    description: "The invitation can no longer be used.",
    duration: 4000,
    dismissible: true,
    presentation: "toast",
  },
  WORKSPACE_INVITATION_FAILED: {
    type: "error",
    title: "Invitation could not be created",
    duration: 8000,
    dismissible: true,
    presentation: "toast",
  },
  WORKSPACE_INVITATION_REVOKE_FAILED: {
    type: "error",
    title: "Invitation could not be revoked",
    duration: 8000,
    dismissible: true,
    presentation: "toast",
  },
} as const satisfies Record<string, EventDefinition>;

export type AuthEventCode = keyof typeof eventRegistry;

const actionHandlers: Record<AuthNotificationActionId, () => void> = {
  "restart-sign-in": () => {
    if (typeof window !== "undefined") {
      window.location.assign("/api/auth/login?prompt=login");
    }
  },
};

const identifierPattern = /^[A-Za-z0-9._-]{1,80}$/;

function safeIdentifier(value: string | undefined) {
  return value && identifierPattern.test(value) ? value : undefined;
}

export function resolveAuthNotification(
  eventCode: AuthEventCode,
  context: AuthNotificationContext = {},
): AuthNotification {
  const definition = eventRegistry[eventCode];
  const operationId = safeIdentifier(context.operationId);
  const eventId = safeIdentifier(context.eventId);
  const scope = operationId ?? eventId ?? "shared";
  const dedupeKey = `auth:${eventCode}:${scope}`;

  return {
    ...definition,
    id: dedupeKey,
    eventCode,
    dedupeKey,
  };
}

export const authNotify = {
  emit(
    eventCode: AuthEventCode,
    context: AuthNotificationContext = {},
  ): string | number | null {
    const notification = resolveAuthNotification(eventCode, context);
    if (notification.presentation !== "toast") return null;

    const options = {
      id: notification.id,
      dedupeKey: notification.dedupeKey,
      duration: notification.duration,
      persistent: !notification.dismissible,
      action: notification.action
        ? {
            label: notification.action.label,
            onClick: actionHandlers[notification.action.actionId],
          }
        : undefined,
    };

    return notify[notification.type](
      notification.title,
      notification.description
        ? { ...options, description: notification.description }
        : options,
    );
  },
};
