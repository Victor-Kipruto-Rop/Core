from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from platform_auth import AuthenticationError, TokenValidator


@pytest.mark.asyncio
async def test_validator_reads_kid_from_jwt_header() -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(public_key, as_dict=True)
    public_jwk.update({"alg": "RS256", "kid": "test-key", "use": "sig"})

    validator = TokenValidator(
        "http://localhost:8080/realms/data-platform",
        "data-platform-api",
    )

    async def get_jwks() -> dict[str, list[dict[str, Any]]]:
        return {"keys": [public_jwk]}

    validator._get_jwks = get_jwks  # type: ignore[method-assign]
    token = jwt.encode(
        {
            "iss": "http://localhost:8080/realms/data-platform",
            "aud": "data-platform-api",
            "sub": "test-user",
            "iat": 1700000000,
            "exp": 4100000000,
            "email": "test@example.test",
            "email_verified": True,
            "name": "Test User",
            "typ": "Bearer",
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "test-key"},
    )

    claims = await validator.validate(token)

    assert claims.subject == "test-user"
    assert claims.audience == "data-platform-api"
    assert claims.issued_at == 1700000000
    validator.max_token_lifetime_seconds = 300
    with pytest.raises(AuthenticationError, match="lifetime exceeds policy"):
        await validator.validate(token)
