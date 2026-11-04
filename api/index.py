"""
Vercel serverless entry-point.
Vercel looks for the ASGI `app` object exported from api/index.py
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from backend.app import app  # noqa: F401
