# SPDX-License-Identifier: GPL-3.0-or-later
"""Most API tests run without accounts; tests/test_auth.py turns them on."""

import os

os.environ.setdefault("AUTH_REQUIRED", "false")
