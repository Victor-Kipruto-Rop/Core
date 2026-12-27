import runpy
from pathlib import Path

import pytest
from cryptography.fernet import Fernet, InvalidToken

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/rehearse-local-recovery.py"
functions = runpy.run_path(str(SCRIPT))
seal = functions["seal"]
unseal = functions["unseal"]
digest = functions["digest"]


def test_encrypted_artifact_recovers_exact_bytes(tmp_path: Path) -> None:
    cipher = Fernet(Fernet.generate_key())
    plaintext = b"independent synthetic backup bytes"
    artifact = tmp_path / "backup.encrypted"
    expected = seal(cipher, plaintext, artifact)
    assert expected == digest(artifact.read_bytes())
    assert artifact.read_bytes() != plaintext
    assert unseal(cipher, artifact, expected) == plaintext
    with pytest.raises(FileExistsError):
        seal(cipher, plaintext, artifact)


def test_checksum_and_encryption_fail_closed(tmp_path: Path) -> None:
    cipher = Fernet(Fernet.generate_key())
    artifact = tmp_path / "backup.encrypted"
    expected = seal(cipher, b"fixture", artifact)
    with pytest.raises(RuntimeError, match="checksum"):
        unseal(cipher, artifact, "0" * 64)
    with pytest.raises(InvalidToken):
        unseal(Fernet(Fernet.generate_key()), artifact, expected)
    damaged = bytearray(artifact.read_bytes())
    damaged[len(damaged) // 2] ^= 1
    artifact.write_bytes(damaged)
    with pytest.raises(RuntimeError, match="checksum"):
        unseal(cipher, artifact, expected)
    with pytest.raises(InvalidToken):
        unseal(cipher, artifact, digest(bytes(damaged)))
