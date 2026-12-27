from dataclasses import dataclass
from time import time
from typing import Any, cast
from urllib.parse import urlsplit

import httpx
import jwt

from .exceptions import AuthenticationError


@dataclass(frozen=True)
class AccessTokenClaims:
    subject: str
    issuer: str
    issued_at: int
    audience: str
    email: str | None
    email_verified: bool
    name: str | None
    scopes: tuple[str, ...]


class TokenValidator:
    def __init__(
        self,
        issuer: str,
        audience: str,
        clock_skew_seconds: int = 30,
        cache_ttl_seconds: int = 300,
        server_issuer: str | None = None,
        max_token_lifetime_seconds: int | None = None,
    ) -> None:
        self.issuer = issuer.rstrip("/")
        self.server_issuer = (server_issuer or issuer).rstrip("/")
        self.audience = audience
        self.clock_skew_seconds = clock_skew_seconds
        self.cache_ttl_seconds = cache_ttl_seconds
        self.max_token_lifetime_seconds = max_token_lifetime_seconds
        self._jwks: dict[str, Any] | None = None
        self._expires_at = 0.0

    async def _get_jwks(self) -> dict[str, Any]:
        now = time()
        if self._jwks is not None and now < self._expires_at:
            return self._jwks
        async with httpx.AsyncClient(timeout=3.0) as client:
            discovery = await client.get(f"{self.server_issuer}/.well-known/openid-configuration")
            discovery.raise_for_status()
            jwks_uri = discovery.json()["jwks_uri"]
            if not isinstance(jwks_uri, str):
                raise AuthenticationError("Untrusted JWKS URI")
            parsed_jwks = urlsplit(jwks_uri)
            parsed_server = urlsplit(self.server_issuer)
            public_path = parsed_jwks.path
            if parsed_jwks.hostname not in {
                "localhost",
                "127.0.0.1",
                parsed_server.hostname,
                "keycloak",
            }:
                raise AuthenticationError("Untrusted JWKS URI")
            rewritten_jwks_uri = (
                f"{parsed_server.scheme}://{parsed_server.netloc}{public_path}"
                if parsed_jwks.hostname in {"localhost", "127.0.0.1"}
                else (
                    f"{parsed_server.scheme}://{parsed_server.netloc}{public_path}"
                    if jwks_uri.startswith(f"http://{parsed_jwks.hostname}")
                    or jwks_uri.startswith(f"https://{parsed_jwks.hostname}")
                    else jwks_uri
                )
            )
            response = await client.get(rewritten_jwks_uri)
            response.raise_for_status()
            payload = response.json()
        if not isinstance(payload, dict) or "keys" not in payload:
            raise AuthenticationError("Invalid JWKS response")
        self._jwks = payload
        self._expires_at = now + self.cache_ttl_seconds
        return cast(dict[str, Any], payload)

    async def validate(self, token: str) -> AccessTokenClaims:
        if not token or token.count(".") != 2:
            raise AuthenticationError("Malformed access token")
        try:
            jwks = await self._get_jwks()
            kid = jwt.get_unverified_header(token).get("kid")
            if not isinstance(kid, str):
                raise AuthenticationError("Access token key identifier is missing")
            key = next((item for item in jwks["keys"] if item.get("kid") == kid), None)
            if key is None:
                self._jwks = None
                jwks = await self._get_jwks()
                key = next((item for item in jwks["keys"] if item.get("kid") == kid), None)
            if key is None:
                raise AuthenticationError("Unknown signing key")
            public_key = jwt.PyJWK(key).key
            claims = jwt.decode(
                token,
                public_key,
                algorithms=["RS256"],
                audience=self.audience,
                issuer=self.issuer,
                leeway=self.clock_skew_seconds,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
            )
        except jwt.PyJWTError as exc:
            raise AuthenticationError("Invalid access token") from exc
        if claims.get("typ") not in (None, "Bearer"):
            raise AuthenticationError("Unexpected token type")
        if (
            self.max_token_lifetime_seconds is not None
            and int(claims["exp"]) - int(claims["iat"]) > self.max_token_lifetime_seconds
        ):
            raise AuthenticationError("Access token lifetime exceeds policy")
        scopes = claims.get("scope")
        scope_tuple = tuple(scopes.split()) if isinstance(scopes, str) else ()
        return AccessTokenClaims(
            subject=str(claims["sub"]),
            issuer=str(claims["iss"]),
            issued_at=int(claims["iat"]),
            audience=str(claims["aud"]),
            email=claims.get("email") if isinstance(claims.get("email"), str) else None,
            email_verified=bool(claims.get("email_verified", False)),
            name=claims.get("name") if isinstance(claims.get("name"), str) else None,
            scopes=scope_tuple,
        )
