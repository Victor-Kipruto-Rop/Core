from pydantic import BaseModel, ConfigDict


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Pagination(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class ResponseMeta(BaseModel):
    request_id: str


class ResourceResponse(ORMModel):
    data: object
    meta: ResponseMeta


class PaginatedResponse(ORMModel):
    data: list[object]
    pagination: Pagination
    meta: ResponseMeta
