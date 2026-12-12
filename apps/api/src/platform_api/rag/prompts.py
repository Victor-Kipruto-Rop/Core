"""Safe rendering for managed RAG instruction templates."""

import re
from collections.abc import Mapping

_VARIABLE_PATTERN = re.compile(r"{{\s*([a-z][a-z0-9_]*)\s*}}")


def render_prompt_template(template: str, values: Mapping[str, str]) -> str:
    def replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key not in values:
            raise ValueError(f"unsupported_prompt_variable:{key}")
        return values[key]

    return _VARIABLE_PATTERN.sub(replace, template).strip()
