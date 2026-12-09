from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import urlsplit

from platform_shared import get_settings

from .base import ConnectorError


async def validate_remote_url(url: str, *, allow_private: bool = False) -> str:
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ConnectorError("UNSAFE_URL", "Only absolute HTTP(S) source URLs are allowed.")
    if parsed.username or parsed.password or parsed.fragment:
        raise ConnectorError("UNSAFE_URL", "Source URLs cannot contain credentials or fragments.")
    host = parsed.hostname.rstrip(".").lower()
    allowed_hosts = {value.lower().rstrip(".") for value in get_settings().connector_allowed_hosts}
    private_network_allowed = allow_private or host in allowed_hosts
    if host in {"localhost", "localhost.localdomain"} and not private_network_allowed:
        raise ConnectorError("UNSAFE_URL", "Local and private network targets are blocked.")
    try:
        records = await asyncio.to_thread(
            socket.getaddrinfo, host, parsed.port or (443 if parsed.scheme == "https" else 80)
        )
    except OSError as exc:
        raise ConnectorError(
            "DNS_FAILURE", "The source host could not be resolved.", retryable=True
        ) from exc
    if not records:
        raise ConnectorError(
            "DNS_FAILURE", "The source host could not be resolved.", retryable=True
        )
    for record in records:
        address_text = str(record[4][0]).split("%", maxsplit=1)[0]
        address = ipaddress.ip_address(address_text)
        if not private_network_allowed and (
            address.is_private
            or address.is_loopback
            or address.is_link_local
            or address.is_reserved
            or address.is_multicast
            or address.is_unspecified
        ):
            raise ConnectorError("UNSAFE_URL", "Local and private network targets are blocked.")
    return url


async def validate_remote_host(host: str) -> None:
    settings = get_settings()
    allowed_hosts = {value.lower() for value in settings.connector_allowed_hosts}
    safe_host = f"[{host}]" if ":" in host else host
    await validate_remote_url(
        f"http://{safe_host}",
        allow_private=settings.app_env == "testing" or host.lower() in allowed_hosts,
    )
