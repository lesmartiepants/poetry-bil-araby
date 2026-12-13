#!/usr/bin/env python3
"""Report impossible tashkeel patterns in candidate JSONL."""

import argparse
import json
from pathlib import Path

from tashkeel_common import lint_line


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    args = parser.parse_args()
    count = 0
    with args.input.open(encoding="utf-8") as candidates:
        for entry in candidates:
            if not entry.strip():
                continue
            row = json.loads(entry)
            for number, line in enumerate(row["lines"], 1):
                for position, rule in lint_line(line):
                    print(
                        json.dumps(
                            {
                                "id": row["id"],
                                "line": number,
                                "position": position,
                                "rule": rule,
                            }
                        )
                    )
                    count += 1
    print(f"{count} findings")
    return bool(count)


if __name__ == "__main__":
    raise SystemExit(main())
