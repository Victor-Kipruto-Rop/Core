"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  api,
  type NotificationChannelCreate,
  type NotificationChannelType,
  type NotificationFrequency,
  type NotificationPreferenceUpdate,
} from "@/lib/api/client";
import { notify } from "@/lib/notifications";
import { Section } from "@/components/ui/page";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import "./notifications.css";

export function NotificationSettings({
  workspaceId,
  canManage,
}: {
  workspaceId: string;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [channelType, setChannelType] =
    useState<NotificationChannelType>("email");
  const [url, setUrl] = useState("");
  const [signingSecret, setSigningSecret] = useState("");
  const [eventType, setEventType] = useState("*");
  const [preferenceType, setPreferenceType] = useState<
    Exclude<NotificationChannelType, "email"> | "email"
  >("email");
  const [frequency, setFrequency] =
    useState<NotificationFrequency>("immediate");
  const [timezone, setTimezone] = useState("UTC");
  const preferencesQuery = useQuery({
    queryKey: ["notification-preferences", workspaceId],
    queryFn: ({ signal }) => api.notificationPreferences(workspaceId, signal),
    enabled: Boolean(workspaceId),
  });
  const channelsQuery = useQuery({
    queryKey: ["notification-channels", workspaceId],
    queryFn: ({ signal }) => api.notificationChannels(workspaceId, signal),
    enabled: Boolean(workspaceId && canManage),
  });
  const deliveriesQuery = useQuery({
    queryKey: ["notification-deliveries", workspaceId],
    queryFn: ({ signal }) => api.notificationDeliveries(workspaceId, signal),
    enabled: Boolean(workspaceId && canManage),
  });
  const refreshManagementData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["notification-channels", workspaceId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["notification-deliveries", workspaceId],
      }),
    ]);
  };
  const refreshPreferences = async () =>
    queryClient.invalidateQueries({
      queryKey: ["notification-preferences", workspaceId],
    });
  const createChannel = useMutation({
    mutationFn: (payload: NotificationChannelCreate) =>
      api.createNotificationChannel(workspaceId, payload),
    onSuccess: async () => {
      setName("");
      setUrl("");
      setSigningSecret("");
      await refreshManagementData();
      notify.success("Notification channel created.");
    },
    onError: () =>
      notify.error("Channel could not be created. Check its URL and settings."),
  });
  const testChannel = useMutation({
    mutationFn: (channelId: string) =>
      api.testNotificationChannel(workspaceId, channelId),
    onSuccess: async (result) => {
      await refreshManagementData();
      notify.success(
        result.accepted
          ? "Provider accepted the test notification."
          : "The provider did not accept the test notification.",
      );
    },
    onError: () => notify.error("Notification channel test was not accepted."),
  });
  const disableChannel = useMutation({
    mutationFn: (channelId: string) =>
      api.disableNotificationChannel(workspaceId, channelId),
    onSuccess: async () => {
      await refreshManagementData();
      notify.success("Channel disabled and its credential erased.");
    },
    onError: () => notify.error("Notification channel could not be disabled."),
  });
  const savePreference = useMutation({
    mutationFn: (payload: NotificationPreferenceUpdate) =>
      api.saveNotificationPreference(workspaceId, payload),
    onSuccess: async () => {
      await refreshPreferences();
      notify.success("Notification preference saved.");
    },
    onError: () => notify.error("Notification preference could not be saved."),
  });
  const removePreference = useMutation({
    mutationFn: ({ event, channel }: { event: string; channel: string }) =>
      api.removeNotificationPreference(workspaceId, event, channel),
    onSuccess: async () => {
      await refreshPreferences();
      notify.success("Notification preference removed.");
    },
    onError: () =>
      notify.error("Notification preference could not be removed."),
  });

  const submitChannel = (event: FormEvent) => {
    event.preventDefault();
    const payload: NotificationChannelCreate = {
      name: name.trim(),
      channel_type: channelType,
    };
    if (channelType !== "email") payload.url = url.trim();
    if (channelType === "webhook") payload.signing_secret = signingSecret;
    createChannel.mutate(payload);
  };
  const submitPreference = (event: FormEvent) => {
    event.preventDefault();
    savePreference.mutate({
      event_type: eventType.trim() || "*",
      channel_type: preferenceType,
      frequency,
      timezone: timezone.trim() || "UTC",
    });
  };

  return (
    <>
      <Section
        title="Notification preferences"
        description="Choose how workspace activity reaches you. In-app notifications remain available in the inbox."
      >
        <form
          className="notification-settings-form"
          onSubmit={submitPreference}
        >
          <label>
            Event type
            <input
              maxLength={100}
              onChange={(event) => setEventType(event.target.value)}
              value={eventType}
            />
            <small>Use * to apply this preference to all event types.</small>
          </label>
          <label>
            Channel
            <select
              onChange={(event) =>
                setPreferenceType(
                  event.target.value as
                    | Exclude<NotificationChannelType, "email">
                    | "email",
                )
              }
              value={preferenceType}
            >
              <option value="email">Email</option>
              <option value="slack">Slack</option>
              <option value="webhook">Webhook</option>
            </select>
          </label>
          <label>
            Frequency
            <select
              onChange={(event) =>
                setFrequency(event.target.value as NotificationFrequency)
              }
              value={frequency}
            >
              <option value="immediate">Immediately</option>
              <option value="daily">Daily, around 9:00</option>
              <option value="weekly">Weekly, Monday around 9:00</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
          <label>
            Time zone
            <input
              autoComplete="off"
              maxLength={64}
              onChange={(event) => setTimezone(event.target.value)}
              placeholder="UTC"
              value={timezone}
            />
            <small>Use an IANA zone, such as America/New_York.</small>
          </label>
          <button
            className="button button-primary"
            disabled={savePreference.isPending}
            type="submit"
          >
            Save preference
          </button>
        </form>
        {preferencesQuery.isPending ? (
          <LoadingState label="Loading notification preferences" />
        ) : preferencesQuery.isError ? (
          <ErrorState
            error={preferencesQuery.error}
            onRetry={() => void preferencesQuery.refetch()}
          />
        ) : preferencesQuery.data.length === 0 ? (
          <EmptyState
            title="No delivery preferences"
            description="External channels are opt-in. Add a preference to begin delivery."
          />
        ) : (
          <ul className="notification-settings-list">
            {preferencesQuery.data.map((preference) => (
              <li key={preference.id}>
                <span>
                  <strong>{preference.event_type}</strong>
                  <small>
                    {preference.channel_type} · {preference.frequency} ·{" "}
                    {preference.timezone}
                  </small>
                </span>
                <button
                  className="button button-secondary"
                  disabled={removePreference.isPending}
                  onClick={() =>
                    removePreference.mutate({
                      event: preference.event_type,
                      channel: preference.channel_type,
                    })
                  }
                  type="button"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {canManage && (
        <>
          <Section
            title="Delivery channels"
            description="Provider credentials are encrypted by the API and are never shown again."
          >
            <form
              className="notification-settings-form"
              onSubmit={submitChannel}
            >
              <label>
                Channel name
                <input
                  maxLength={120}
                  minLength={2}
                  onChange={(event) => setName(event.target.value)}
                  required
                  value={name}
                />
              </label>
              <label>
                Channel type
                <select
                  onChange={(event) =>
                    setChannelType(
                      event.target.value as NotificationChannelType,
                    )
                  }
                  value={channelType}
                >
                  <option value="email">Email</option>
                  <option value="slack">Slack</option>
                  <option value="webhook">Webhook</option>
                </select>
              </label>
              {channelType !== "email" && (
                <label>
                  {channelType === "slack"
                    ? "Slack webhook URL"
                    : "Webhook URL"}
                  <input
                    autoComplete="off"
                    maxLength={2048}
                    onChange={(event) => setUrl(event.target.value)}
                    required
                    type="url"
                    value={url}
                  />
                </label>
              )}
              {channelType === "webhook" && (
                <label>
                  Signing secret
                  <input
                    autoComplete="new-password"
                    minLength={16}
                    onChange={(event) => setSigningSecret(event.target.value)}
                    required
                    type="password"
                    value={signingSecret}
                  />
                </label>
              )}
              <button
                className="button button-primary"
                disabled={createChannel.isPending}
                type="submit"
              >
                Add channel
              </button>
            </form>
            {channelsQuery.isPending ? (
              <LoadingState label="Loading notification channels" />
            ) : channelsQuery.isError ? (
              <ErrorState
                error={channelsQuery.error}
                onRetry={() => void channelsQuery.refetch()}
              />
            ) : channelsQuery.data.length === 0 ? (
              <EmptyState
                title="No channels configured"
                description="Add an email, Slack, or signed webhook channel."
              />
            ) : (
              <ul className="notification-settings-list">
                {channelsQuery.data.map((channel) => (
                  <li key={channel.id}>
                    <span>
                      <strong>{channel.name}</strong>
                      <small>
                        {channel.channel_type} · {channel.availability}
                        {!channel.enabled && " · disabled"}
                      </small>
                      {channel.last_error && (
                        <small role="status">{channel.last_error}</small>
                      )}
                    </span>
                    {channel.enabled && (
                      <span className="notification-settings-actions">
                        <button
                          className="button button-secondary"
                          disabled={testChannel.isPending}
                          onClick={() => testChannel.mutate(channel.id)}
                          type="button"
                        >
                          Send test
                        </button>
                        <button
                          className="button button-secondary"
                          disabled={disableChannel.isPending}
                          onClick={() => disableChannel.mutate(channel.id)}
                          type="button"
                        >
                          Disable and erase credential
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section
            title="Recent delivery attempts"
            description="Accepted means the provider accepted the request; it does not confirm delivery to a person."
          >
            {deliveriesQuery.isPending ? (
              <LoadingState label="Loading delivery history" />
            ) : deliveriesQuery.isError ? (
              <ErrorState
                error={deliveriesQuery.error}
                onRetry={() => void deliveriesQuery.refetch()}
              />
            ) : deliveriesQuery.data.items.length === 0 ? (
              <EmptyState
                title="No delivery attempts"
                description="Attempts appear here after a channel is configured and a matching event occurs."
              />
            ) : (
              <ul className="notification-settings-list">
                {deliveriesQuery.data.items.map((item) => (
                  <li key={item.id}>
                    <span>
                      <strong>
                        {item.channel_type} · {item.status}
                      </strong>
                      <small>
                        {new Date(item.created_at).toLocaleString()} ·{" "}
                        {item.attempt_count} attempt
                        {item.attempt_count === 1 ? "" : "s"}
                      </small>
                      {item.last_error && (
                        <small role="status">{item.last_error}</small>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </>
  );
}
