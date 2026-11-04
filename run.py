"""
PMIS - Urban Design Launcher
Starts FastAPI web server with Uvicorn
"""

import os
import sys
import uvicorn

if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))

    print("\n" + "=" * 65)
    print(" PROJECT MONITORING INFORMATION SYSTEM (URBAN DESIGN)")
    print(" Housing & Urban Development Department, Govt. of Odisha")
    print("=" * 65)
    print(f" * Server starting at: http://{host}:{port}")
    print(f" * Admin Credentials:  admin / admin123")
    print(f" * User Credentials:   user  / user123")
    print("=" * 65 + "\n")

    uvicorn.run("backend.app:app", host=host, port=port, reload=True)

