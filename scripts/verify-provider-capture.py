"""Verify captured synthetic provider-ingestion bytes offline; never contact a provider."""

import argparse
import base64
import binascii
import hashlib
import json
import re
from pathlib import Path
from typing import cast
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests/fixtures/provider_acceptance"
CSV_NAMES = ("core-alpha.csv", "core-beta.csv")
SHEET_NAME = "core-native-sheet"
MAX_CAPTURE_BYTES = 1_048_576


def read_limited(path: Path) -> bytes:
    if not path.is_file() or path.is_symlink() or path.stat().st_size > MAX_CAPTURE_BYTES:
        raise ValueError("Capture is missing, not a regular file, or exceeds fixture limit")
    return path.read_bytes()


def json_mapping(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValueError("Expected JSON object")
    # JSON object keys are strings; values remain untrusted until validated.
    return cast(dict[str, object], value)


def json_list(value: object) -> list[object]:
    if not isinstance(value, list):
        raise ValueError("Expected JSON array")
    return cast(list[object], value)


def verify(provider: str, capture_dir: Path, prefix: str | None) -> int:
    if provider not in {"drive", "aws", "r2"}:
        raise ValueError("Unknown provider fixture")
    if provider == "drive":
        if prefix is not None:
            raise ValueError("Drive uses a dedicated folder, not an S3 prefix")
    elif not prefix or not re.fullmatch(r"core-phase04-test/[a-z0-9-]+/", prefix):
        raise ValueError("S3 fixture needs a unique dedicated test prefix")
    expected = {
        (name if prefix is None else prefix + name): (FIXTURES / name).read_bytes()
        for name in CSV_NAMES
    }
    manifest = json_mapping(json.loads(read_limited(capture_dir / "manifest-list.json")))
    rows = json_list(manifest.get("data"))
    if not 1 <= len(rows) <= 3:
        raise ValueError("Expected only the new synthetic source's manifests")
    seen: set[str] = set()
    manifest_ids: set[str] = set()
    native_seen = False
    for raw_row in rows:
        row = json_mapping(raw_row)
        identifier = str(UUID(str(row.get("id"))))
        if identifier in manifest_ids:
            raise ValueError("Duplicate manifest")
        manifest_ids.add(identifier)
        raw = read_limited(capture_dir / (identifier + ".json"))
        if (
            row.get("byte_size") != len(raw)
            or row.get("checksum_sha256") != hashlib.sha256(raw).hexdigest()
        ):
            raise ValueError("Raw object byte size or manifest checksum mismatch")
        content = json_list(json.loads(raw))
        if len(content) != row.get("record_count") or not content:
            raise ValueError("Raw object record count mismatch")
        for raw_record in content:
            record = json_mapping(raw_record)
            name = record.get("name" if provider == "drive" else "key")
            if provider == "drive" and name == SHEET_NAME:
                if (
                    native_seen
                    or record.get("mimeType") != "application/vnd.google-apps.spreadsheet"
                    or record.get("content_state") != "metadata_only"
                    or "content_base64" in record
                ):
                    raise ValueError("Native Sheet control did not remain metadata-only")
                native_seen = True
                continue
            if not isinstance(name, str) or name not in expected or name in seen:
                raise ValueError("Unexpected, duplicate, or out-of-scope object")
            if provider == "drive" and record.get("content_state") != "downloaded":
                raise ValueError("Drive CSV was not downloaded")
            encoded = record.get("content_base64")
            if not isinstance(encoded, str):
                raise ValueError("Missing captured content")
            body = base64.b64decode(encoded, validate=True)
            if body != expected[name]:
                raise ValueError("Captured CSV bytes differ from the independent fixture")
            seen.add(name)
    if seen != set(expected) or (provider == "drive" and not native_seen):
        raise ValueError("Missing expected CSV or metadata-only Sheet")
    return len(seen) + int(native_seen)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=("drive", "aws", "r2"), required=True)
    parser.add_argument("--capture-dir", type=Path, required=True)
    parser.add_argument("--prefix")
    args = parser.parse_args()
    try:
        count = verify(args.provider, args.capture_dir, args.prefix)
    except (ValueError, TypeError, OSError, binascii.Error):
        # Capture contents and identifiers may be sensitive. Print only a fixed label.
        parser.exit(1, "FAIL: synthetic provider capture does not match expected evidence\n")
    print(
        f"PASS: {count} expected synthetic records, exact CSV bytes and raw manifest checksums. "
        "Offline content check only; provider provenance and authorization are separate."
    )


if __name__ == "__main__":
    main()
