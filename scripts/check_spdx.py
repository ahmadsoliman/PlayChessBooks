#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Fail if a source file has no SPDX license header in its first 3 lines."""

import subprocess
import sys

EXTS = (".py", ".ts", ".tsx", ".css")
SKIP = ("frontend/src/vite-env.d.ts",)


def main() -> int:
    files = subprocess.run(["git", "ls-files"], capture_output=True, text=True, check=True)
    missing = []
    for path in files.stdout.splitlines():
        if not path.endswith(EXTS) or path in SKIP:
            continue
        with open(path, encoding="utf-8") as f:
            head = "".join(f.readline() for _ in range(3))
        if "SPDX-License-Identifier: GPL-3.0-or-later" not in head:
            missing.append(path)
    for p in missing:
        print(f"missing SPDX header: {p}")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
