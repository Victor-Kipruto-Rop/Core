import type { Connector } from "./api/client";

export function isConnectorExecutable(connector: Connector): boolean {
  return (
    connector.status.toLowerCase() === "implemented" &&
    (connector.capabilities.full_refresh === true ||
      connector.capabilities.webhooks === true)
  );
}

export function supportsConnectorSync(connector: Connector): boolean {
  return (
    isConnectorExecutable(connector) &&
    connector.capabilities.webhooks !== true &&
    (connector.capabilities.full_refresh === true ||
      connector.capabilities.incremental === true)
  );
}

export function connectorSyncModes(
  connector: Connector | undefined,
): ("full_refresh" | "incremental")[] {
  if (!connector || !supportsConnectorSync(connector)) return [];
  const modes: ("full_refresh" | "incremental")[] = [];
  if (connector.capabilities.full_refresh) modes.push("full_refresh");
  if (connector.capabilities.incremental) modes.push("incremental");
  return modes;
}
