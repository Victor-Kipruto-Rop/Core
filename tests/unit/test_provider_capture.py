import base64
import hashlib
import json
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

import pytest

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests/fixtures/provider_acceptance"
SCRIPT = ROOT / "scripts/verify-provider-capture.py"
PREFIX = "core-phase04-test/fixture-1/"


def make_capture(directory: Path, provider: str, defect: str = "") -> None:
    content: list[dict[str, str]] = []
    for name in ("core-alpha.csv", "core-beta.csv"):
        body = (FIXTURES / name).read_bytes()
        item = {"content_base64": base64.b64encode(body).decode()}
        if provider == "drive":
            item.update(name=name, content_state="downloaded")
        else:
            item.update(key=PREFIX + name)
        content.append(item)
    if provider == "drive":
        content.append(
            {
                "name": "core-native-sheet",
                "mimeType": "application/vnd.google-apps.spreadsheet",
                "content_state": "metadata_only",
            }
        )
    if defect == "missing":
        content.pop(0)
    elif defect == "wrong-content":
        content[0]["content_base64"] = base64.b64encode(b"incorrect").decode()
    elif defect == "foreign":
        content[0]["name" if provider == "drive" else "key"] = "outside.csv"
    elif defect == "duplicate":
        content.append(content[0])
    elif defect == "sheet-download":
        content[-1]["content_base64"] = "Zml4dHVyZQ=="
    identifier = str(uuid4())
    raw = json.dumps(content).encode()
    (directory / (identifier + ".json")).write_bytes(raw)
    manifest = {
        "data": [
            {
                "id": identifier,
                "byte_size": len(raw),
                "checksum_sha256": hashlib.sha256(raw).hexdigest(),
                "record_count": len(content),
            }
        ]
    }
    if defect == "checksum":
        manifest["data"][0]["checksum_sha256"] = "0" * 64
    elif defect == "row-count":
        manifest["data"][0]["record_count"] = 999
    (directory / "manifest-list.json").write_text(json.dumps(manifest))


def run(directory: Path, provider: str, prefix: str = PREFIX) -> subprocess.CompletedProcess[str]:
    args = [
        sys.executable,
        str(SCRIPT),
        "--provider",
        provider,
        "--capture-dir",
        str(directory),
    ]
    if provider != "drive":
        args += ["--prefix", prefix]
    return subprocess.run(  # noqa: S603 - fixed local interpreter and script, no shell
        args, capture_output=True, text=True, check=False
    )


@pytest.mark.parametrize("provider", ["drive", "aws", "r2"])
def test_exact_fixture_content(tmp_path: Path, provider: str) -> None:
    make_capture(tmp_path, provider)
    result = run(tmp_path, provider)
    assert result.returncode == 0
    assert "Offline content check only" in result.stdout


@pytest.mark.parametrize(
    ("provider", "defect"),
    [
        ("drive", "missing"),
        ("drive", "sheet-download"),
        ("aws", "foreign"),
        ("r2", "wrong-content"),
        ("r2", "duplicate"),
        ("aws", "checksum"),
        ("aws", "row-count"),
    ],
)
def test_invalid_fixture_content(tmp_path: Path, provider: str, defect: str) -> None:
    make_capture(tmp_path, provider, defect)
    result = run(tmp_path, provider)
    assert result.returncode != 0
    assert "PASS:" not in result.stdout


def test_unscoped_prefix_rejected(tmp_path: Path) -> None:
    make_capture(tmp_path, "aws")
    assert run(tmp_path, "aws", "production/").returncode != 0
