# SPDX-License-Identifier: GPL-3.0-or-later
"""Write the Lesson JSON Schema to docs/lesson.schema.json (TS types are generated from it)."""

import json
import sys
from pathlib import Path

from app.models.lesson import SchemaBundle

OUT = Path(__file__).resolve().parents[2] / "docs" / "lesson.schema.json"


def main() -> None:
    schema = SchemaBundle.model_json_schema(mode="serialization", by_alias=True)
    schema["title"] = "PlayChessBooks"
    # Property titles make json-schema-to-typescript emit one alias type per field.
    for model in [schema, *schema.get("$defs", {}).values()]:
        for prop in model.get("properties", {}).values():
            prop.pop("title", None)
    text = json.dumps(schema, indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit(f"{OUT} is out of date. Run: uv run python -m scripts.export_schema")
        return
    OUT.write_text(text)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
