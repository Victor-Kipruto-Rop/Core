import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Connector } from "@/lib/api/client";
import { SourceFormFields } from "./data-sources-page";

afterEach(cleanup);

const connectors: Connector[] = [
  {
    id: "rest",
    key: "rest",
    name: "REST API",
    description: null,
    category: "api",
    version: "1",
    configuration_schema: {},
    capabilities: {
      test: true,
      discover: true,
      preview: true,
      full_refresh: true,
      incremental: false,
    },
    status: "implemented",
  },
  {
    id: "webhooks",
    key: "webhooks",
    name: "Webhooks",
    description: null,
    category: "streaming",
    version: "1",
    configuration_schema: {},
    capabilities: {
      test: false,
      discover: false,
      preview: false,
      full_refresh: false,
      incremental: true,
      webhooks: true,
    },
    status: "implemented",
  },
  {
    id: "google-drive",
    key: "google-drive",
    name: "Google Drive",
    description: "Google OAuth and Drive file ingestion.",
    category: "cloud_storage",
    version: "1",
    configuration_schema: {},
    capabilities: {
      test: true,
      discover: true,
      preview: true,
      full_refresh: true,
      incremental: false,
      pagination: true,
      webhooks: false,
      files: true,
    },
    status: "implemented",
  },
];

describe("SourceFormFields", () => {
  it("keeps source creation capability-aware and executable for shipped entries", () => {
    render(
      <SourceFormFields
        connectors={connectors}
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
        pending={false}
      />,
    );

    expect(
      screen.getByRole("option", { name: "Google Drive · implemented" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Create source" }),
    ).toBeDisabled();

    fireEvent.change(screen.getByRole("combobox", { name: /Connector/ }), {
      target: { value: "rest" },
    });

    expect(screen.getByRole("button", { name: "Create source" })).toBeEnabled();
    expect(
      screen.getByRole("combobox", { name: /Synchronization mode/ }),
    ).toHaveValue("full_refresh");
  });

  it("does not offer pull-sync modes for inbound webhook connectors", () => {
    render(
      <SourceFormFields
        connectors={connectors}
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
        pending={false}
      />,
    );

    fireEvent.change(screen.getByRole("combobox", { name: /Connector/ }), {
      target: { value: "webhooks" },
    });

    expect(
      screen.getByRole("combobox", { name: /Synchronization mode/ }),
    ).toHaveValue("full_refresh");
    expect(screen.getByText(/signed webhook endpoint/)).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "incremental" }),
    ).not.toBeInTheDocument();
  });

  it("uses the saved sync preference when the connector supports it and offers credentials", () => {
    const incrementalConnector: Connector = {
      ...connectors[0]!,
      capabilities: {
        ...connectors[0]!.capabilities,
        incremental: true,
      },
    };
    render(
      <SourceFormFields
        connectors={[incrementalConnector]}
        credentials={[
          {
            id: "credential-1",
            name: "Warehouse token",
            credential_type: "api_key",
            status: "active",
          },
        ]}
        defaultSyncMode="incremental"
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
        pending={false}
        requireConnectionTest
      />,
    );

    fireEvent.change(screen.getByRole("combobox", { name: /Connector/ }), {
      target: { value: "rest" },
    });

    expect(
      screen.getByRole("combobox", { name: /Synchronization mode/ }),
    ).toHaveValue("incremental");
    const credential = screen.getByRole("combobox", {
      name: /Workspace credential/,
    });
    expect(
      screen.getByRole("option", { name: "Warehouse token · api_key" }),
    ).toBeInTheDocument();
    fireEvent.change(credential, { target: { value: "credential-1" } });
    expect(credential).toHaveDisplayValue("Warehouse token · api_key");
  });

  it("excludes connectors without a usable connection test from setup", () => {
    render(
      <SourceFormFields
        connectors={connectors}
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
        pending={false}
        requireConnectionTest
      />,
    );

    expect(
      screen.getByRole("option", {
        name: /Webhooks.*connection test unavailable/,
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole("option", { name: "Google Drive · implemented" }),
    ).toBeEnabled();
  });
});
