"use client";

import { useState } from "react";
import { Cloud, KeyRound } from "lucide-react";
import "./storage-source-fields.css";

export type StorageConnector = "s3" | "google-drive";
export type CredentialDraft = {
  name: string;
  credential_type: StorageConnector;
  plaintext_value: string;
};

function configFrom(value: string): Record<string, unknown> {
  try {
    const result: unknown = JSON.parse(value);
    return result && typeof result === "object" && !Array.isArray(result)
      ? (result as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const awsHost = /^https:\/\/s3\.([a-z0-9-]+)\.amazonaws\.com$/;
const r2Host = /^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/;

export function isStorageConnector(
  value: string | undefined,
): value is StorageConnector {
  return value === "s3" || value === "google-drive";
}

export function validateStorageConfiguration(
  provider: StorageConnector,
  values: { configuration: string; credential_id?: string },
): string | undefined {
  const config = configFrom(values.configuration);
  if (provider === "google-drive") {
    if (!values.credential_id) return "Attach a Google Drive OAuth credential.";
    return undefined;
  }
  if (typeof config.bucket !== "string" || config.bucket.trim().length < 3)
    return "Enter the bucket name (at least 3 characters).";
  if (typeof config.endpoint_url !== "string" || !config.endpoint_url)
    return values.credential_id
      ? undefined
      : "Attach a workspace credential for this bucket.";
  try {
    const endpoint = new URL(config.endpoint_url);
    if (
      endpoint.protocol !== "https:" ||
      !endpoint.hostname ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    ) {
      return "Use an HTTPS endpoint without credentials, query parameters, or a fragment.";
    }
  } catch {
    return "Enter a valid HTTPS storage endpoint.";
  }
  if (!values.credential_id)
    return "Attach a workspace credential for an external bucket.";
  return undefined;
}

export function StorageSourceFields({
  connector,
  value,
  onChange,
  error,
}: {
  connector: StorageConnector;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const config = configFrom(value);
  const initialEndpoint =
    typeof config.endpoint_url === "string" ? config.endpoint_url : "";
  const [preset, setPreset] = useState(() =>
    !initialEndpoint
      ? "workspace"
      : awsHost.test(initialEndpoint)
        ? "aws"
        : r2Host.test(initialEndpoint)
          ? "r2"
          : "compatible",
  );
  const [r2Account, setR2Account] = useState(
    () => initialEndpoint.match(/https:\/\/([a-f0-9]{32})\.r2\./)?.[1] ?? "",
  );
  const [customEndpoint, setCustomEndpoint] = useState(initialEndpoint);
  const [typedRegion, setTypedRegion] = useState(
    typeof config.region === "string" ? config.region : "",
  );
  const text = (key: string) =>
    typeof config[key] === "string" ? config[key] : "";
  const update = (patch: Record<string, unknown>) =>
    onChange(JSON.stringify({ ...config, ...patch }));
  function providerConfig(
    next: string,
    region: string,
    account: string,
    endpoint: string,
  ) {
    if (next === "workspace")
      return { region: region || undefined, endpoint_url: undefined };
    if (next === "aws") {
      const value = region.trim();
      return {
        region: value || undefined,
        endpoint_url: /^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/.test(value)
          ? `https://s3.${value}.amazonaws.com`
          : "incomplete",
      };
    }
    if (next === "r2")
      return {
        region: "auto",
        endpoint_url: /^[a-f0-9]{32}$/i.test(account)
          ? `https://${account.toLowerCase()}.r2.cloudflarestorage.com`
          : "incomplete",
      };
    return {
      region: region.trim() || undefined,
      endpoint_url: endpoint.trim() || "incomplete",
    };
  }

  return (
    <fieldset className="storage-source-panel">
      <legend>
        <Cloud aria-hidden="true" size={16} />{" "}
        {connector === "s3" ? "Object storage" : "Google Drive"}
      </legend>
      {connector === "google-drive" ? (
        <>
          <p>
            Use a Google OAuth credential with permission to read the files you
            want to ingest. Core reads visible files, not your entire Google
            account.
          </p>
          <label className="form-field">
            <span>Folder ID (optional)</span>
            <input
              value={text("folder_id")}
              onChange={(event) =>
                update({ folder_id: event.target.value.trim() || undefined })
              }
              placeholder="Direct children of this folder"
              maxLength={1024}
            />
          </label>
          <label className="form-field">
            <span>MIME types (optional, comma-separated)</span>
            <input
              value={
                Array.isArray(config.mime_types)
                  ? config.mime_types.join(",")
                  : ""
              }
              onChange={(event) =>
                update({
                  mime_types: event.target.value
                    .split(",")
                    .map((item) => item.trim()),
                })
              }
              placeholder="text/csv, application/pdf"
            />
          </label>
          <label className="storage-source-checkbox">
            <input
              type="checkbox"
              checked={config.include_file_content === true}
              onChange={(event) =>
                update({ include_file_content: event.target.checked })
              }
            />
            Include uploaded file contents (up to 16 MiB each)
          </label>
          <p>
            Google Docs, Sheets, Slides and other Google-native items retain
            metadata only. Folder filters are not recursive.
          </p>
        </>
      ) : (
        <>
          <p>
            Read an existing bucket with a scoped credential. Core does not
            create buckets or write files to the source.
          </p>
          <label className="form-field">
            <span>Storage provider</span>
            <select
              value={preset}
              onChange={(event) => {
                const next = event.target.value;
                setPreset(next);
                update(
                  providerConfig(next, typedRegion, r2Account, customEndpoint),
                );
              }}
            >
              <option value="workspace">
                Server-configured storage, including MinIO
              </option>
              <option value="aws">AWS S3 (standard regions)</option>
              <option value="r2">Cloudflare R2</option>
              <option value="compatible">
                Other HTTPS S3-compatible storage
              </option>
            </select>
          </label>
          <div className="storage-source-grid">
            <label className="form-field">
              <span>Bucket name</span>
              <input
                value={text("bucket")}
                onChange={(event) =>
                  update({ bucket: event.target.value.trim() })
                }
                placeholder="analytics-input"
                maxLength={255}
              />
            </label>
            <label className="form-field">
              <span>Object prefix (optional)</span>
              <input
                value={text("prefix")}
                onChange={(event) => update({ prefix: event.target.value })}
                placeholder="daily/orders/"
                maxLength={1024}
              />
            </label>
            {preset !== "r2" && (
              <label className="form-field">
                <span>
                  {preset === "aws" ? "AWS region" : "Region (optional)"}
                </span>
                <input
                  value={typedRegion}
                  onChange={(event) => {
                    setTypedRegion(event.target.value);
                    update(
                      providerConfig(
                        preset,
                        event.target.value,
                        r2Account,
                        customEndpoint,
                      ),
                    );
                  }}
                  placeholder="eu-west-1"
                  maxLength={64}
                />
              </label>
            )}
            {preset === "r2" && (
              <label className="form-field">
                <span>Cloudflare account ID</span>
                <input
                  value={r2Account}
                  onChange={(event) => {
                    setR2Account(event.target.value);
                    update(
                      providerConfig(
                        preset,
                        typedRegion,
                        event.target.value,
                        customEndpoint,
                      ),
                    );
                  }}
                  placeholder="32 hexadecimal characters"
                  maxLength={32}
                />
              </label>
            )}
            {preset === "compatible" && (
              <label className="form-field">
                <span>HTTPS endpoint</span>
                <input
                  value={customEndpoint}
                  onChange={(event) => {
                    setCustomEndpoint(event.target.value);
                    update(
                      providerConfig(
                        preset,
                        typedRegion,
                        r2Account,
                        event.target.value,
                      ),
                    );
                  }}
                  placeholder="https://objects.example.com"
                  maxLength={2048}
                />
              </label>
            )}
          </div>
          <p>
            Use read and list permissions for the chosen bucket or prefix.
            External endpoints must accept Core’s S3-compatible requests.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

export function StorageCredentialCreator({
  connector,
  onCreate,
  onSelect,
}: {
  connector: StorageConnector;
  onCreate: (draft: CredentialDraft) => Promise<string>;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [name, setName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [secret, setSecret] = useState("");
  const [token, setToken] = useState("");
  const google = connector === "google-drive";
  function reset() {
    setName("");
    setIdentifier("");
    setSecret("");
    setToken("");
    setError(false);
  }
  return (
    <div className="storage-credential">
      {!open ? (
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setOpen(true)}
        >
          <KeyRound aria-hidden="true" size={15} /> Add encrypted storage
          credential
        </button>
      ) : (
        <fieldset className="storage-source-panel">
          <legend>
            <KeyRound aria-hidden="true" size={15} /> New workspace credential
          </legend>
          <p>
            Save an existing provider credential. Core sends it directly to its
            encrypted workspace store and never shows it afterward.
          </p>
          <div className="storage-source-grid">
            <label className="form-field">
              <span>Credential name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={255}
              />
            </label>
            <label className="form-field">
              <span>{google ? "OAuth client ID" : "Access key ID"}</span>
              <input
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                autoComplete="off"
                maxLength={512}
              />
            </label>
            <label className="form-field">
              <span>
                {google ? "OAuth client secret" : "Secret access key"}
              </span>
              <input
                type="password"
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
                autoComplete="new-password"
                maxLength={2048}
              />
            </label>
            <label className="form-field">
              <span>
                {google ? "OAuth refresh token" : "Session token (optional)"}
              </span>
              <input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="new-password"
                maxLength={5000}
              />
            </label>
          </div>
          {error && (
            <p role="alert">
              Core could not save the credential. Check your workspace
              permissions and try again.
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                reset();
                setOpen(false);
              }}
              disabled={busy}
            >
              Cancel credential
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={
                busy ||
                name.trim().length < 2 ||
                !identifier.trim() ||
                !secret.trim() ||
                (google && !token.trim())
              }
              onClick={async () => {
                setBusy(true);
                setError(false);
                try {
                  const id = await onCreate({
                    name: name.trim(),
                    credential_type: connector,
                    plaintext_value: JSON.stringify(
                      google
                        ? {
                            client_id: identifier.trim(),
                            client_secret: secret,
                            refresh_token: token,
                          }
                        : {
                            access_key_id: identifier.trim(),
                            secret_access_key: secret,
                            ...(token ? { session_token: token } : {}),
                          },
                    ),
                  });
                  onSelect(id);
                  reset();
                  setOpen(false);
                } catch {
                  setError(true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Saving…" : "Save credential"}
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
