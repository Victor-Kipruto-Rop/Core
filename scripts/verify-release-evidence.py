"""Validate a redacted Core release evidence bundle offline; never authorize deployment."""

import argparse
import hashlib
import json
import re
from pathlib import Path
from typing import cast
from urllib.parse import urlsplit

GATES = (
    "scope_and_candidate",
    "docker_fixtures_and_quality",
    "image_scans",
    "hosted_checks",
    "isolated_staging",
    "identity_workspace",
    "providers_and_optional_ai",
    "workflows_operations_load",
    "backup_restore_rollback",
    "legal_and_operating_approval",
    "exact_release_authorization",
)
IMAGES = ("api", "dashboard", "worker", "scheduler", "keycloak", "minio", "dagster-step-worker")
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
MAX_EVIDENCE = 16 * 1024 * 1024


def mapping(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValueError("Expected evidence object")
    return cast(dict[str, object], value)


def evidence_file(root: Path, entry: dict[str, object]) -> None:
    path_value, checksum = entry.get("file"), entry.get("sha256")
    if (
        not isinstance(path_value, str)
        or not isinstance(checksum, str)
        or not DIGEST.fullmatch(checksum)
    ):
        raise ValueError("Evidence needs a relative file and SHA-256")
    path = root / path_value
    if Path(path_value).is_absolute() or ".." in Path(path_value).parts:
        raise ValueError("Evidence files must be inside the bundle")
    # No symlinks or non-regular files in the evidence bundle.
    if any(
        parent.is_symlink()
        for parent in [path, *path.parents]
        if parent == root or root in parent.parents
    ):
        raise ValueError("Evidence symlink rejected")
    if (
        root not in path.resolve().parents
        or not path.is_file()
        or path.stat().st_size > MAX_EVIDENCE
    ):
        raise ValueError("Evidence file missing or exceeds size limit")
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError("Evidence file checksum mismatch")


def verify(directory: Path, commit: str, tree: str) -> None:
    if not SHA.fullmatch(commit) or not SHA.fullmatch(tree):
        raise ValueError("Expected exact full Git commit and tree")
    root = directory.resolve()
    manifest = root / "release-evidence.json"
    if not manifest.is_file() or manifest.is_symlink() or manifest.stat().st_size > MAX_EVIDENCE:
        raise ValueError("Missing release evidence manifest")
    data = mapping(json.loads(manifest.read_bytes()))
    if data.get("environment") != "production":
        raise ValueError("Production release bundle must identify its target environment")
    if data.get("commit") != commit or data.get("tree") != tree:
        raise ValueError("Manifest does not identify the reviewed source")
    gates = mapping(data.get("gates"))
    if set(gates) != set(GATES):
        raise ValueError("Missing or unknown release gate")
    for gate in GATES:
        entry = mapping(gates[gate])
        if (
            entry.get("status") != "passed"
            or entry.get("commit") != commit
            or entry.get("tree") != tree
        ):
            raise ValueError(f"Incomplete or stale gate: {gate}")
        evidence_file(root, entry)
    images = mapping(data.get("images"))
    if set(images) != set(IMAGES):
        raise ValueError(
            "Every custom image, including the distributed worker, must be accounted for"
        )
    for service in IMAGES:
        image = mapping(images[service])
        image_id = image.get("image_id")
        if (
            image.get("commit") != commit
            or image.get("tree") != tree
            or not isinstance(image_id, str)
            or not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id)
            or image.get("platform") not in {"linux/amd64", "linux/arm64"}
            or image.get("critical_scan_status") != "passed"
        ):
            raise ValueError(f"Missing/stale scan identity: {service}")
        evidence_file(root, image)
    dashboard = mapping(images["dashboard"])
    inputs = mapping(dashboard.get("public_build_inputs"))
    if set(inputs) != {
        "NEXT_PUBLIC_API_BASE_URL",
        "NEXT_PUBLIC_APP_ENV",
        "NEXT_PUBLIC_APP_URL",
        "NEXT_PUBLIC_KEYCLOAK_ISSUER",
    } or not all(isinstance(v, str) and v for v in inputs.values()):
        raise ValueError("Dashboard's exact public build inputs are missing")
    if inputs["NEXT_PUBLIC_APP_ENV"] != "production":
        raise ValueError("Dashboard image is not built for production")
    for name in ("NEXT_PUBLIC_API_BASE_URL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_KEYCLOAK_ISSUER"):
        value = cast(str, inputs[name])
        parsed = urlsplit(value)
        host = parsed.hostname or ""
        if (
            parsed.scheme != "https"
            or not host
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
            or host == "localhost"
            or host.endswith((".test", ".invalid", ".local"))
        ):
            raise ValueError("Dashboard production HTTPS origins are not configured")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--tree", required=True)
    args = parser.parse_args()
    try:
        verify(args.bundle, args.commit, args.tree)
    except (OSError, TypeError, ValueError) as exc:
        # Gate and schema errors are fixed, but never print an arbitrary captured path/value.
        parser.exit(1, f"BLOCKED: incomplete or invalid release evidence ({type(exc).__name__})\n")
    print(
        "PASS: bundle structure and file checksums only. "
        "Independent evidence and approval review required."
    )


if __name__ == "__main__":
    main()
