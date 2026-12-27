import hashlib
import json
import runpy
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/verify-release-evidence.py"
module = runpy.run_path(str(SCRIPT))
verify = module["verify"]
GATES = module["GATES"]
IMAGES = module["IMAGES"]
COMMIT = "a" * 40
TREE = "b" * 40


def fixture(root: Path):
    # Synthetic shape fixture only, never real gate proof.
    artifact = root / "fixture.txt"
    artifact.write_text("test fixture, not operational evidence")
    record = {
        "commit": COMMIT,
        "tree": TREE,
        "file": artifact.name,
        "sha256": hashlib.sha256(artifact.read_bytes()).hexdigest(),
    }
    data = {
        "commit": COMMIT,
        "tree": TREE,
        "environment": "production",
        "gates": {gate: {**record, "status": "passed"} for gate in GATES},
        "images": {
            image: {
                **record,
                "image_id": "sha256:" + "c" * 64,
                "platform": "linux/amd64",
                "critical_scan_status": "passed",
            }
            for image in IMAGES
        },
    }
    data["images"]["dashboard"]["public_build_inputs"] = {
        "NEXT_PUBLIC_API_BASE_URL": "https://api.example.com",
        "NEXT_PUBLIC_APP_ENV": "production",
        "NEXT_PUBLIC_APP_URL": "https://dashboard.example.com",
        "NEXT_PUBLIC_KEYCLOAK_ISSUER": "https://id.example.com/realms/data-platform",
    }
    return data


def save(root: Path, data: dict) -> None:
    (root / "release-evidence.json").write_text(json.dumps(data))


def test_valid_bundle_structure(tmp_path: Path) -> None:
    save(tmp_path, fixture(tmp_path))
    verify(tmp_path, COMMIT, TREE)


@pytest.mark.parametrize(
    "defect",
    [
        "missing_gate",
        "blocked_gate",
        "stale_gate",
        "missing_image",
        "failed_scan",
        "missing_dashboard_input",
        "staging_dashboard",
        "staging_url",
        "staging_bundle",
        "tampered_file",
        "wrong_tree",
        "outside_path",
        "symlink",
    ],
)
def test_bundle_rejects_incomplete_or_wrong_evidence(tmp_path: Path, defect: str) -> None:
    data = fixture(tmp_path)
    gate = "hosted_checks"
    if defect == "missing_gate":
        del data["gates"][gate]
    elif defect == "blocked_gate":
        data["gates"][gate]["status"] = "blocked"
    elif defect == "stale_gate":
        data["gates"][gate]["commit"] = "d" * 40
    elif defect == "missing_image":
        del data["images"]["dagster-step-worker"]
    elif defect == "failed_scan":
        data["images"]["api"]["critical_scan_status"] = "failed"
    elif defect == "missing_dashboard_input":
        del data["images"]["dashboard"]["public_build_inputs"]["NEXT_PUBLIC_KEYCLOAK_ISSUER"]
    elif defect == "staging_dashboard":
        data["images"]["dashboard"]["public_build_inputs"]["NEXT_PUBLIC_APP_ENV"] = "staging"
    elif defect == "staging_url":
        data["images"]["dashboard"]["public_build_inputs"]["NEXT_PUBLIC_APP_URL"] = (
            "https://dashboard.core.test"
        )
    elif defect == "staging_bundle":
        data["environment"] = "staging"
    elif defect == "tampered_file":
        (tmp_path / "fixture.txt").write_text("changed")
    elif defect == "wrong_tree":
        data["tree"] = "e" * 40
    elif defect == "outside_path":
        data["gates"][gate]["file"] = "../fixture.txt"
    elif defect == "symlink":
        (tmp_path / "alias").symlink_to(tmp_path / "fixture.txt")
        data["gates"][gate]["file"] = "alias"
    save(tmp_path, data)
    with pytest.raises(ValueError):
        verify(tmp_path, COMMIT, TREE)
