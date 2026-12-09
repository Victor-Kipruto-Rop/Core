import { describe, expect, it } from "vitest";
import {
  connectorSyncModes,
  isConnectorExecutable,
  supportsConnectorSync,
} from "./connectors";
import type { Connector } from "./api/client";

function connector(
  status: string,
  capabilities: Connector["capabilities"],
): Connector {
  return {
    id: "connector-id",
    key: "test",
    name: "Test connector",
    description: null,
    category: "api",
    version: "1",
    configuration_schema: {},
    capabilities,
    status,
  };
}

describe("connector execution capabilities", () => {
  it("allows implemented full-refresh connectors but not planned entries", () => {
    const implemented = connector("implemented", { full_refresh: true });
    const planned = connector("planned", { full_refresh: true });

    expect(isConnectorExecutable(implemented)).toBe(true);
    expect(isConnectorExecutable(planned)).toBe(false);
    expect(connectorSyncModes(implemented)).toEqual(["full_refresh"]);
  });

  it("keeps inbound webhooks executable without offering pull-sync controls", () => {
    const webhook = connector("implemented", {
      full_refresh: false,
      incremental: true,
      webhooks: true,
    });

    expect(isConnectorExecutable(webhook)).toBe(true);
    expect(supportsConnectorSync(webhook)).toBe(false);
    expect(connectorSyncModes(webhook)).toEqual([]);
  });

  it("offers incremental sync only when the backend advertises it", () => {
    const incremental = connector("implemented", {
      full_refresh: true,
      incremental: true,
    });

    expect(connectorSyncModes(incremental)).toEqual([
      "full_refresh",
      "incremental",
    ]);
  });
});
