import os
import unittest
from unittest.mock import patch

from backend import database


class DatabaseConfigTests(unittest.TestCase):
    def test_cloud_requires_neon_url(self):
        environment = {
            "NEON_DATABASE_URL": "",
            "DATABASE_URL": "",
            "FORCE_SQLITE": "",
        }
        with patch.object(database, "is_serverless", True), patch.dict(os.environ, environment):
            with self.assertRaisesRegex(RuntimeError, "NEON_DATABASE_URL"):
                database.get_database_engine()

    def test_cloud_uses_configured_neon_url(self):
        configured_url = "postgresql://db.example.invalid/database?sslmode=require"
        expected_engine = object()
        environment = {
            "NEON_DATABASE_URL": configured_url,
            "DATABASE_URL": "",
            "FORCE_SQLITE": "1",
        }
        with patch.object(database, "is_serverless", True), patch.dict(os.environ, environment):
            with patch.object(database, "try_create_postgres_engine", return_value=(expected_engine, "connected")) as connect:
                result = database.get_database_engine()

        self.assertEqual(result, (expected_engine, "neondb", "connected"))
        connect.assert_called_once_with(configured_url, timeout=12)

    def test_cloud_connection_failure_does_not_fall_back_to_sqlite(self):
        environment = {
            "NEON_DATABASE_URL": "postgresql://db.example.invalid/database",
            "DATABASE_URL": "",
            "FORCE_SQLITE": "1",
        }
        with patch.object(database, "is_serverless", True), patch.dict(os.environ, environment):
            with patch.object(database, "try_create_postgres_engine", side_effect=OSError):
                with self.assertRaisesRegex(RuntimeError, "Could not connect to NeonDB"):
                    database.get_database_engine()

    def test_local_development_uses_sqlite_without_neon_url(self):
        environment = {
            "NEON_DATABASE_URL": "",
            "DATABASE_URL": "",
            "FORCE_SQLITE": "",
        }
        with patch.object(database, "is_serverless", False), patch.dict(os.environ, environment):
            engine, db_type, message = database.get_database_engine()

        self.assertEqual(engine.dialect.name, "sqlite")
        self.assertEqual(db_type, "sqlite")
        self.assertIn("no NeonDB URL configured", message)


if __name__ == "__main__":
    unittest.main()
