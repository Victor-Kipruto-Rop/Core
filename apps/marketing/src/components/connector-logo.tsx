import Image from "next/image";
import {
  siApacheparquet,
  siGraphql,
  siMongodb,
  siMysql,
  siPostgresql,
  siRss,
} from "simple-icons";
import { FileJson, Webhook } from "lucide-react";
import type { LucideIcon } from "lucide-react";

type ConnectorLogoAsset =
  | { color: string; Icon: LucideIcon; kind: "lucide-icon" }
  | { kind: "image"; src: string }
  | { kind: "simple-icon"; hex: string; path: string }
  | { kind: "wordmark"; color: string; label: string };

const connectorLogoAssets: Record<string, ConnectorLogoAsset> = {
  PostgreSQL: {
    kind: "simple-icon",
    hex: siPostgresql.hex,
    path: siPostgresql.path,
  },
  MySQL: { kind: "simple-icon", hex: siMysql.hex, path: siMysql.path },
  MongoDB: { kind: "simple-icon", hex: siMongodb.hex, path: siMongodb.path },
  "REST API": {
    kind: "wordmark",
    color: "#52525b",
    label: "API",
  },
  GraphQL: { kind: "simple-icon", hex: siGraphql.hex, path: siGraphql.path },
  CSV: { kind: "wordmark", color: "#356a4b", label: "CSV" },
  JSON: { kind: "lucide-icon", Icon: FileJson, color: "#8a5a00" },
  Excel: {
    kind: "wordmark",
    color: "#217346",
    label: "XLS",
  },
  Parquet: {
    kind: "simple-icon",
    hex: siApacheparquet.hex,
    path: siApacheparquet.path,
  },
  PDF: { kind: "wordmark", color: "#b30b00", label: "PDF" },
  "S3-compatible storage": {
    kind: "wordmark",
    color: "#52525b",
    label: "S3",
  },
  RSS: { kind: "simple-icon", hex: siRss.hex, path: siRss.path },
  "Inbound webhooks": { kind: "lucide-icon", Icon: Webhook, color: "#52525b" },
  "Google Drive": {
    kind: "image",
    src: "/connectors/google-drive.png",
  },
};

export function ConnectorLogo({ name }: { name: string }) {
  const asset = connectorLogoAssets[name];
  if (!asset) {
    throw new Error(`Missing logo asset for connector "${name}".`);
  }

  return (
    <span aria-hidden="true" className="connector-logo">
      {asset.kind === "image" ? (
        <Image
          alt=""
          className="connector-logo-image"
          height={28}
          src={asset.src}
          width={28}
        />
      ) : asset.kind === "lucide-icon" ? (
        <asset.Icon
          aria-hidden="true"
          size={24}
          strokeWidth={1.7}
          style={{ color: asset.color }}
        />
      ) : asset.kind === "simple-icon" ? (
        <svg
          aria-hidden="true"
          fill="currentColor"
          style={{ color: `#${asset.hex}` }}
          viewBox="0 0 24 24"
        >
          <path d={asset.path} />
        </svg>
      ) : (
        <span
          className="connector-logo-wordmark"
          style={{ color: asset.color }}
        >
          {asset.label}
        </span>
      )}
    </span>
  );
}
