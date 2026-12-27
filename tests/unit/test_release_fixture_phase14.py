"""Offline evidence for the dedicated PostgreSQL fixture naming contract."""

import subprocess
import sys
from pathlib import Path


def test_fixture_config_uses_distinct_local_phase14_database(tmp_path: Path) -> None:
    root = Path(__file__).resolve().parents[2]
    script = (root / "scripts/verify-release-fixtures.sh").read_text()
    generator = script.split("python3 - \"$envfile\" <<'PY'\n", 1)[1].split("\nPY\n", 1)[0]
    envfile = tmp_path / "fixture.env"
    subprocess.run([sys.executable, "-c", generator, str(envfile)], check=True)  # noqa: S603 -- checked-in fixture generator, not user input.
    config = dict(line.split("=", 1) for line in envfile.read_text().splitlines())
    assert config["DATABASE_URL"].endswith("/core_fixture")
    assert config["PHASE14_TEST_DATABASE_URL"] == (
        config["DATABASE_URL"].rsplit("/", 1)[0] + "/phase14_test"
    )
    assert "@127.0.0.1:" in config["PHASE14_TEST_DATABASE_URL"]
    assert (
        script.index("createdb -U core_fixture phase14_test")
        < script.index('export DATABASE_URL="$PHASE14_TEST_DATABASE_URL"')
        < script.index("uv run --locked pytest")
    )
