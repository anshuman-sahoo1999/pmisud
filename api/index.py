"""
Vercel serverless entry-point for PMIS Urban Design.
Vercel looks for the ASGI `app` object exported from this file.
"""
import sys
import os

# Ensure the root directory and api directory are on the python path
root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if root_dir not in sys.path:
    sys.path.insert(0, root_dir)

from backend.app import app  # noqa: F401
