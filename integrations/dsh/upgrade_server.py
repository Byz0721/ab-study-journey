"""Update the owned StudyJourney MCP entry while preserving surrounding profile YAML."""
from __future__ import annotations

import json
import sys

import yaml


def upgrade(text: str, config: dict) -> str:
    rows = yaml.compose(text)
    if not isinstance(rows, yaml.SequenceNode):
        return text

    def field(mapping, name):
        if isinstance(mapping, yaml.MappingNode):
            return next((value for key, value in mapping.value if key.value == name), None)
        return None

    for row in rows.value:
        entry_id = field(row, "id")
        if not entry_id or entry_id.value != "mcp-manager":
            continue
        server = field(field(field(row, "config"), "servers"), "ab_study_journey")
        if not isinstance(server, yaml.MappingNode) or server.flow_style or not server.value:
            continue
        body = yaml.safe_load(yaml.serialize(server))
        if body.get("transport") != "stdio" or not body.get("args"):
            continue
        old_script = str(body["args"][0]).replace("\\", "/").lower()
        if not old_script.endswith("/ab-study-journey/server/server.py"):
            continue
        body.update(command=config["python"], args=[config["server"]], cwd=config["cwd"])
        body["env"] = {**body.get("env", {}), **config["env"]}
        start = server.value[0][0].start_mark.index
        indent = server.value[0][0].start_mark.column
        finish = server.value[-1][1].end_mark.index
        output = yaml.safe_dump(body, allow_unicode=True, sort_keys=False).rstrip()
        output = ("\n" + " " * indent).join(output.splitlines())
        return text[:start] + output + text[finish:]
    return text


if __name__ == "__main__":
    payload = json.load(sys.stdin)
    sys.stdout.write(upgrade(payload["text"], payload["config"]))
