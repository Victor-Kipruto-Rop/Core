import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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

describe("guided cloud source setup", () => {
  const s3: Connector = {
    ...connectors[2],
    id: "s3",
    key: "s3",
    name: "S3-compatible storage",
  };

  it("builds an AWS regional endpoint and saves only the workspace credential reference", async () => {
    const save = vi.fn();
    const storeCredential = vi.fn(async () => "credential-id");
    render(
      <SourceFormFields
        connectors={[s3]}
        onCreateCredential={storeCredential}
        onCancel={vi.fn()}
        onSubmit={save}
        pending={false}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Source name" }), {
      target: { value: "AWS test source" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Connector" }), {
      target: { value: "s3" },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "Storage provider" }),
      { target: { value: "aws" } },
    );
    fireEvent.change(screen.getByRole("textbox", { name: "AWS region" }), {
      target: { value: "eu-west-1" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Bucket name" }), {
      target: { value: "fixture-bucket" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create source" }));
    expect(
      await screen.findByText(
        "Attach a workspace credential for an external bucket.",
      ),
    ).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Add encrypted storage credential" }),
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Credential name" }), {
      target: { value: "Scoped AWS test" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Access key ID" }), {
      target: { value: "fixture-id" },
    });
    fireEvent.change(screen.getByLabelText("Secret access key"), {
      target: { value: "fixture-only" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save credential" }));
    await screen.findByRole("option", {
      name: "Newly saved workspace credential",
    });
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "Workspace credential" }),
      ).toHaveValue("credential-id"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create source" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.lastCall?.[0]).toMatchObject({
      credential_id: "credential-id",
    });
    expect(JSON.parse(save.mock.lastCall?.[0].configuration)).toEqual({
      bucket: "fixture-bucket",
      region: "eu-west-1",
      endpoint_url: "https://s3.eu-west-1.amazonaws.com",
    });
    expect(JSON.stringify(save.mock.lastCall?.[0])).not.toContain(
      "fixture-only",
    );
    expect(storeCredential).toHaveBeenCalledTimes(1);
  });

  it("submits an authorized Drive folder selection and explicitly enables file content", async () => {
    const save = vi.fn();
    render(
      <SourceFormFields
        connectors={connectors}
        credentials={[
          {
            id: "drive-1",
            name: "Reporting Drive",
            credential_type: "google-drive",
            status: "active",
          },
        ]}
        onCancel={vi.fn()}
        onSubmit={save}
        pending={false}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Source name" }), {
      target: { value: "Finance Drive" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Connector" }), {
      target: { value: "google-drive" },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "Workspace credential" }),
      { target: { value: "drive-1" } },
    );
    fireEvent.change(screen.getByRole("textbox", { name: /Folder ID/ }), {
      target: { value: "fixture-folder" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /MIME types/ }), {
      target: { value: "text/csv,application/pdf" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Include uploaded file contents/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create source" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(JSON.parse(save.mock.lastCall?.[0].configuration)).toEqual({
      folder_id: "fixture-folder",
      mime_types: ["text/csv", "application/pdf"],
      include_file_content: true,
    });
    expect(save.mock.lastCall?.[0].credential_id).toBe("drive-1");
  });
});
