"""Validation contracts for managed RAG playground resources."""

import re
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

_PROMPT_VARIABLE_PATTERN = re.compile(r"{{\s*([a-z][a-z0-9_]*)\s*}}")
_ALLOWED_PROMPT_VARIABLES = frozenset(
    {"question", "knowledge_base_names", "retrieval_strategy", "top_k"}
)


class PromptTemplateCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    template: str = Field(min_length=1, max_length=8192)

    @model_validator(mode="after")
    def validate_template(self) -> "PromptTemplateCreate":
        if not self.template.strip():
            raise ValueError("Prompt templates must not be blank")
        unknown = set(_PROMPT_VARIABLE_PATTERN.findall(self.template)) - _ALLOWED_PROMPT_VARIABLES
        if unknown:
            raise ValueError("Prompt template contains unsupported variables")
        return self


class PromptTemplateUpdate(PromptTemplateCreate):
    expected_revision: int = Field(ge=1)


class EvaluationCase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=4000)
    knowledge_base_ids: list[UUID] = Field(min_length=1, max_length=20)
    expected_document_ids: list[UUID] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def require_unique_ids(self) -> "EvaluationCase":
        if not self.query.strip():
            raise ValueError("query must not be blank")
        if len(set(self.knowledge_base_ids)) != len(self.knowledge_base_ids):
            raise ValueError("knowledge_base_ids must be unique")
        if len(set(self.expected_document_ids)) != len(self.expected_document_ids):
            raise ValueError("expected_document_ids must be unique")
        return self


class EvaluationSetCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    cases: list[EvaluationCase] = Field(min_length=1, max_length=50)


class EvaluationSetUpdate(EvaluationSetCreate):
    expected_revision: int = Field(ge=1)


class EvaluationRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strategy: Literal["semantic", "keyword", "hybrid"]
    top_k: int = Field(default=10, ge=1, le=50)
