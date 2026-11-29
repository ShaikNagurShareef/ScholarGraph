"""Vercel serverless entrypoint."""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "src"))

from scholargraph.api import app  # noqa: E402

__all__ = ["app"]
