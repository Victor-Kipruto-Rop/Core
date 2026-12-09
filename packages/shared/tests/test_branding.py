from platform_shared import BRAND


def test_official_brand_manifest_values_are_loaded() -> None:
    assert BRAND.name == "Core"
    assert BRAND.descriptor == "The Unified Data Platform"
    assert BRAND.motto == "From data to intelligence."
    assert BRAND.technical_identifier == "core"
    assert BRAND.geometry.outer_path == "M50 8 L87 29 V71 L50 92 L13 71 V29 Z"
