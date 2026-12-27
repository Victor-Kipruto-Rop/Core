"use client";

import { useState } from "react";
import {
  api,
  type WorkspaceAIConnection,
  type WorkspaceAIProvider,
} from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function WorkspaceAIStep({
  workspaceId,
  connection,
  onComplete,
  onSkip,
}: {
  workspaceId: string;
  connection: WorkspaceAIConnection | null;
  onComplete: (connection: WorkspaceAIConnection) => void;
  onSkip?: () => void;
}) {
  const [provider, setProvider] = useState<WorkspaceAIProvider>(
    connection?.provider ?? "anthropic",
  );
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>();
  const [model, setModel] = useState("");
  const [allowTest, setAllowTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clearModels = () => {
    setModels(undefined);
    setModel("");
    setAllowTest(false);
    setError("");
  };
  return (
    <section aria-labelledby="workspace-ai-title">
      <h2 id="workspace-ai-title">Connect an AI provider</h2>
      <p className="page-description">
        AI features are optional. Connect one provider and choose a default text
        model. Your provider bills its own eligible model usage. This does not
        pay for your Core subscription.
      </p>
      {connection && (
        <p role="status">
          Currently verified: <strong>{connection.model}</strong>
        </p>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !key) return;
          setBusy(true);
          setError("");
          try {
            if (!models) {
              const response = await api.discoverWorkspaceAIModels(
                workspaceId,
                {
                  provider,
                  api_key: key,
                },
              );
              setModels(response.data);
              if (!response.data.length) {
                setError(
                  "This key has no compatible text models. Try a different key.",
                );
              }
            } else if (model && allowTest) {
              const response = await api.connectWorkspaceAI(workspaceId, {
                provider,
                api_key: key,
                model,
                authorize_test_inference: true,
              });
              setKey("");
              clearModels();
              onComplete(response.data);
            }
          } catch (issue) {
            setError(errorMessage(issue));
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="workspace-setup-form" disabled={busy}>
          <label className="form-field" htmlFor="workspace-ai-provider">
            <span>Provider</span>
            <select
              id="workspace-ai-provider"
              value={provider}
              onChange={(event) => {
                const selected = event.target.value;
                if (
                  selected !== "anthropic" &&
                  selected !== "gemini" &&
                  selected !== "openai"
                )
                  return;
                setProvider(selected);
                setKey("");
                clearModels();
              }}
            >
              <option value="anthropic">Claude Console API</option>
              <option value="gemini">Gemini API (Google Cloud project)</option>
              <option value="openai">OpenAI Platform API</option>
            </select>
          </label>
          <label className="form-field" htmlFor="workspace-ai-key">
            <span>Provider API key</span>
            <input
              autoComplete="off"
              id="workspace-ai-key"
              onChange={(event) => {
                setKey(event.target.value);
                clearModels();
              }}
              required
              maxLength={1024}
              minLength={10}
              type="password"
              value={key}
            />
          </label>
          {!!models?.length && (
            <>
              <label className="form-field" htmlFor="workspace-ai-model">
                <span>Default text model</span>
                <select
                  id="workspace-ai-model"
                  required
                  value={model}
                  onChange={(event) => {
                    setModel(event.target.value);
                    setAllowTest(false);
                  }}
                >
                  <option value="">Choose a model</option>
                  {models.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="workspace-setup-actions">
                <input
                  checked={allowTest}
                  onChange={(event) => setAllowTest(event.target.checked)}
                  required
                  type="checkbox"
                />{" "}
                Authorize one short test request, which can use provider
                credits. No workspace data is sent in the test.
              </label>
            </>
          )}
          {error && (
            <p className="inline-alert error-alert" role="alert">
              {error}
            </p>
          )}
          <button
            className="button button-primary"
            disabled={!key || Boolean(models && (!model || !allowTest))}
            type="submit"
          >
            {busy
              ? "Checking provider…"
              : models
                ? "Verify and save model"
                : "Find available models"}
          </button>
        </fieldset>
      </form>
      {onSkip && (
        <button
          className="button button-secondary"
          type="button"
          disabled={busy}
          onClick={() => {
            setKey("");
            clearModels();
            onSkip();
          }}
        >
          Set up AI later
        </button>
      )}
      <p>
        ChatGPT plan usage and Claude linked billing are not connected in this
        setup.
      </p>
    </section>
  );
}
