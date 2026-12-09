"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { notify } from "@/lib/notifications";
import { workspaceItems, type DemoItem } from "./model";
import { useDemo } from "./store";

const steps = [
  "Connector",
  "Configuration",
  "Credential",
  "Test",
  "Schema",
  "Sync",
  "Review",
] as const;
const connectors = [
  "REST API",
  "GraphQL",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "CSV",
  "JSON",
  "Excel",
  "Parquet",
  "PDF",
  "Amazon S3",
  "Google Drive",
  "Webhook",
  "RSS",
  "MQTT",
  "Kafka",
];
const databaseTypes = new Set([
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "Kafka",
  "MQTT",
]);
const fileTypes = new Set(["CSV", "JSON", "Excel", "Parquet", "PDF"]);

export function DataSourceWizard({
  open,
  onClose,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (
    input: Pick<DemoItem, "section" | "name" | "description"> & {
      details?: string;
    },
  ) => void;
}) {
  const { state } = useDemo();
  const credentials = workspaceItems(state, "credentials");
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [connector, setConnector] = useState(connectors[0]);
  const [address, setAddress] = useState("");
  const [credential, setCredential] = useState("");
  const [mode, setMode] = useState("incremental");
  const [scenario, setScenario] = useState("success");
  const [testState, setTestState] = useState<
    "idle" | "running" | "success" | "failed"
  >("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const next = () => {
    if (step === 1 && (!name.trim() || !address.trim())) {
      notify.warning("Enter a name and connection address.");
      return;
    }
    if (
      step === 1 &&
      !fileTypes.has(connector) &&
      !address.includes("example.invalid")
    ) {
      notify.warning("Use an example.invalid address in demonstration mode.");
      return;
    }
    if (step === 3 && testState !== "success") {
      notify.warning("Run a successful demonstration test before continuing.");
      return;
    }
    setStep((current) => Math.min(steps.length - 1, current + 1));
  };
  const test = () => {
    setTestState("running");
    timer.current = setTimeout(() => {
      const outcome = scenario === "success" ? "success" : "failed";
      setTestState(outcome);
      if (outcome === "success")
        notify.success("Demonstration connection test passed.");
      else
        notify.error(
          "Demonstration connection test failed. Change the scenario and retry.",
        );
    }, 650);
  };
  const save = () => {
    onSave({
      section: "data-sources",
      name: name.trim(),
      description: `${connector} · ${mode} sync`,
      details: JSON.stringify({
        connector,
        address,
        credentialId: credential || null,
        mode,
        simulatedTest: "passed",
      }),
    });
    setStep(0);
    setName("");
    setAddress("");
    setCredential("");
    setTestState("idle");
    onClose();
  };
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="demo-dialog-overlay" />
        <Dialog.Content
          aria-describedby="demo-source-description"
          className="demo-wizard"
        >
          <div className="demo-wizard-head">
            <div>
              <Dialog.Title>New data source</Dialog.Title>
              <Dialog.Description id="demo-source-description">
                This wizard creates browser-only demonstration metadata.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close wizard"
              className="demo-dialog-close"
            >
              ×
            </Dialog.Close>
          </div>
          <ol className="demo-wizard-steps">
            {steps.map((label, index) => (
              <li
                aria-current={step === index ? "step" : undefined}
                className={step === index ? "demo-wizard-active" : ""}
                key={label}
              >
                {index + 1}. {label}
              </li>
            ))}
          </ol>
          <div className="demo-wizard-body">
            {step === 0 && (
              <div>
                <h3>Select a connector</h3>
                <label>
                  Connector type
                  <select
                    onChange={(event) => {
                      setConnector(event.target.value);
                      setTestState("idle");
                    }}
                    value={connector}
                  >
                    {connectors.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <p>
                  Connector capabilities are illustrative. No external
                  installation occurs.
                </p>
              </div>
            )}
            {step === 1 && (
              <div>
                <h3>Configure connection</h3>
                <label>
                  Source name
                  <input
                    autoFocus
                    maxLength={80}
                    onChange={(event) => setName(event.target.value)}
                    required
                    value={name}
                  />
                </label>
                <label>
                  {databaseTypes.has(connector)
                    ? "Host or broker address"
                    : fileTypes.has(connector)
                      ? "File or object path"
                      : "Endpoint URL"}
                  <input
                    maxLength={250}
                    onChange={(event) => {
                      setAddress(event.target.value);
                      setTestState("idle");
                    }}
                    placeholder={
                      databaseTypes.has(connector)
                        ? "example.invalid:5432"
                        : fileTypes.has(connector)
                          ? "sample.csv"
                          : "https://example.invalid/data"
                    }
                    required
                    value={address}
                  />
                </label>
              </div>
            )}
            {step === 2 && (
              <div>
                <h3>Select credential</h3>
                <label>
                  Demonstration credential
                  <select
                    onChange={(event) => setCredential(event.target.value)}
                    value={credential}
                  >
                    <option value="">No credential</option>
                    {credentials.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p>No password, token or secret is stored by this wizard.</p>
              </div>
            )}
            {step === 3 && (
              <div>
                <h3>Test connection</h3>
                <p>
                  Choose a deterministic scenario to inspect success and failure
                  feedback. No network request is made.
                </p>
                <label>
                  Scenario
                  <select
                    onChange={(event) => {
                      setScenario(event.target.value);
                      setTestState("idle");
                    }}
                    value={scenario}
                  >
                    <option value="success">Successful test</option>
                    <option value="failure">Failed test</option>
                  </select>
                </label>
                <button
                  disabled={testState === "running"}
                  onClick={test}
                  type="button"
                >
                  {testState === "running"
                    ? "Testing demonstration…"
                    : "Run demonstration test"}
                </button>
                {testState !== "idle" && (
                  <p role="status">Test status: {testState}</p>
                )}
              </div>
            )}
            {step === 4 && (
              <div>
                <h3>Discover schema</h3>
                <p>Illustrative fields inferred from the selected connector.</p>
                <table className="demo-table">
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>id</td>
                      <td>string</td>
                    </tr>
                    <tr>
                      <td>created_at</td>
                      <td>timestamp</td>
                    </tr>
                    <tr>
                      <td>value</td>
                      <td>number</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            {step === 5 && (
              <div>
                <h3>Synchronization</h3>
                <label>
                  Mode
                  <select
                    onChange={(event) => setMode(event.target.value)}
                    value={mode}
                  >
                    <option value="incremental">Incremental</option>
                    <option value="full_refresh">Full refresh</option>
                    <option value="streaming">Streaming</option>
                  </select>
                </label>
                <p>No synchronization job will run.</p>
              </div>
            )}
            {step === 6 && (
              <div>
                <h3>Review</h3>
                <dl className="demo-details">
                  <dt>Name</dt>
                  <dd>{name}</dd>
                  <dt>Connector</dt>
                  <dd>{connector}</dd>
                  <dt>Address</dt>
                  <dd>{address}</dd>
                  <dt>Credential</dt>
                  <dd>
                    {credentials.find((item) => item.id === credential)?.name ??
                      "None"}
                  </dd>
                  <dt>Sync</dt>
                  <dd>{mode}</dd>
                </dl>
              </div>
            )}
          </div>
          <div className="demo-wizard-actions">
            <button
              disabled={step === 0}
              onClick={() => setStep((current) => current - 1)}
              type="button"
            >
              Back
            </button>
            {step < steps.length - 1 ? (
              <button
                className="demo-primary-button"
                onClick={next}
                type="button"
              >
                Continue
              </button>
            ) : (
              <button
                className="demo-primary-button"
                onClick={save}
                type="button"
              >
                Create demonstration source
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
