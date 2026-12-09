from importlib.resources import files

from pydantic import BaseModel, ConfigDict


class BrandGeometry(BaseModel):
    model_config = ConfigDict(frozen=True)

    view_box: str
    outer_path: str
    inner_path: str
    stroke_width: int


class BrandManifest(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: str
    descriptor: str
    motto: str
    description: str
    marketing_message: str
    technical_identifier: str
    geometry: BrandGeometry
    assets: dict[str, str]


BRAND = BrandManifest.model_validate_json(
    files("platform_shared").joinpath("brand.json").read_bytes()
)
