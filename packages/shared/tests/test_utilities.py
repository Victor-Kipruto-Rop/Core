from platform_shared import HealthCheckResult, new_uuid, utc_now


def test_uuid_is_valid() -> None:
    assert str(new_uuid())


def test_utc_timestamp_is_timezone_aware() -> None:
    assert utc_now().utcoffset() is not None


def test_health_result_status() -> None:
    assert HealthCheckResult("redis", "healthy").healthy
    assert not HealthCheckResult("redis", "unhealthy", "offline").healthy
