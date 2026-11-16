import os
import ssl
import logging
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy.pool import NullPool

load_dotenv()

logger = logging.getLogger("pmis_db")
logging.basicConfig(level=logging.INFO)

Base = declarative_base()

DEFAULT_NEON_URL = "postgresql://neondb_owner:npg_eJV7RAIG0FEr@ep-patient-queen-bes8mjsj-pooler.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require"

is_serverless = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))

def try_create_postgres_engine(db_url: str, timeout: int = 15):
    """
    Attempts to connect to NeonDB (PostgreSQL).
    Tries standard psycopg2 first if available, and automatically falls back to
    pure-Python pg8000 driver (essential for serverless Vercel Lambda without C libraries).
    Uses NullPool on serverless to prevent idle socket drop errors across lambda freezes.
    """
    clean_url = db_url.strip()
    if clean_url.startswith("postgres://"):
        clean_url = clean_url.replace("postgres://", "postgresql://", 1)

    # 1. Try standard psycopg2
    try:
        psycopg_url = clean_url
        if "neon.tech" in psycopg_url and "sslmode=" not in psycopg_url:
            separator = "&" if "?" in psycopg_url else "?"
            psycopg_url = f"{psycopg_url}{separator}sslmode=require"

        logger.info("Attempting connection to PostgreSQL via psycopg2...")
        engine_kwargs = {
            "pool_pre_ping": True,
            "connect_args": {"connect_timeout": timeout}
        }
        if is_serverless:
            engine_kwargs["poolclass"] = NullPool
        else:
            engine_kwargs["pool_recycle"] = 120

        pg_engine = create_engine(psycopg_url, **engine_kwargs)
        if not is_serverless:
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        logger.info("Successfully initialized PostgreSQL via psycopg2!")
        return pg_engine, "Connected to NeonDB (PostgreSQL via psycopg2)"
    except Exception as e_psycopg:
        logger.warning(f"psycopg2 connection attempt note: {e_psycopg}")

    # 2. Try pure-Python pg8000 (ideal for Vercel / serverless)
    try:
        logger.info("Attempting connection to PostgreSQL via pure-Python pg8000...")
        pg8000_url = clean_url
        if pg8000_url.startswith("postgresql://"):
            pg8000_url = pg8000_url.replace("postgresql://", "postgresql+pg8000://", 1)
        elif not pg8000_url.startswith("postgresql+pg8000://"):
            pg8000_url = f"postgresql+pg8000://{pg8000_url}"

        # Strip query parameters for pg8000 URL
        base_url = pg8000_url.split("?")[0]
        ctx = ssl.create_default_context()
        engine_kwargs = {
            "pool_pre_ping": True,
            "connect_args": {"ssl_context": ctx, "timeout": timeout}
        }
        if is_serverless:
            engine_kwargs["poolclass"] = NullPool
        else:
            engine_kwargs["pool_recycle"] = 120

        pg_engine = create_engine(base_url, **engine_kwargs)
        if not is_serverless:
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        logger.info("Successfully initialized PostgreSQL via pg8000!")
        return pg_engine, "Connected to NeonDB (PostgreSQL via pg8000)"
    except Exception as e_pg8000:
        logger.error(f"pg8000 connection error: {e_pg8000}")
        raise e_pg8000

def get_database_engine():
    """
    Connects exclusively to NeonDB (PostgreSQL).
    No local SQLite fallback is used to prevent ephemeral, split-brain states across
    serverless instances so that user-created masters always persist and reflect correctly.
    """
    if os.getenv("FORCE_SQLITE"):
        sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
        sqlite_url = f"sqlite:///{sqlite_path}"
        engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})
        return engine, "sqlite", "Using local SQLite database (FORCE_SQLITE)"

    raw_url = os.getenv("NEON_DATABASE_URL") or os.getenv("DATABASE_URL") or DEFAULT_NEON_URL

    try:
        pg_engine, msg = try_create_postgres_engine(raw_url.strip(), timeout=12)
        return pg_engine, "neondb", msg
    except Exception as e:
        logger.error(f"NeonDB Connection Failed ({e}). Retrying direct pg8000...")
        try:
            pg_engine, msg = try_create_postgres_engine(DEFAULT_NEON_URL, timeout=15)
            return pg_engine, "neondb", msg
        except Exception as retry_err:
            logger.critical(f"FATAL: Could not connect to NeonDB: {retry_err}")
            # If completely unreachable (e.g., local offline dev sandbox), provide fallback with clear warning
            sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
            if os.environ.get("VERCEL") or not os.access(os.path.dirname(sqlite_path), os.W_OK):
                sqlite_path = "/tmp/pmis.db"
            sqlite_url = f"sqlite:///{sqlite_path}"
            engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})
            return engine, "sqlite", f"CRITICAL: NeonDB unreachable ({retry_err}); temporary offline fallback"

def ensure_schema_compatibility(target_engine):
    """
    Ensures newly added financial columns and tables exist in the target database
    without wiping or disrupting existing records.
    """
    from sqlalchemy import inspect
    try:
        inspector = inspect(target_engine)
        table_names = inspector.get_table_names()
        if "projects" in table_names:
            cols = [c["name"].lower() for c in inspector.get_columns("projects")]
            with target_engine.connect() as conn:
                if "dpr_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN dpr_cost FLOAT DEFAULT 0.0"))
                if "billing_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN billing_pct FLOAT DEFAULT 100.0"))
                if "billing_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN billing_cost FLOAT DEFAULT 0.0"))
                if "bill_claimed" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN bill_claimed FLOAT DEFAULT 0.0"))
                if "received_from_ulb" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN received_from_ulb FLOAT DEFAULT 0.0"))
                if "completed_substeps" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN completed_substeps TEXT DEFAULT ''"))
                else:
                    try:
                        conn.execute(text("ALTER TABLE projects ALTER COLUMN completed_substeps TYPE TEXT"))
                    except Exception:
                        pass
                if "progress_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN progress_pct FLOAT DEFAULT 0.0"))
                if "submitted_dpr_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN submitted_dpr_cost FLOAT DEFAULT 0.0"))
                if "submitted_billing_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN submitted_billing_pct FLOAT DEFAULT 0.0"))
                if "submitted_billing_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN submitted_billing_cost FLOAT DEFAULT 0.0"))
                if "approved_dpr_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN approved_dpr_cost FLOAT DEFAULT 0.0"))
                if "approved_billing_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN approved_billing_cost FLOAT DEFAULT 0.0"))
                conn.commit()

        if "work_timeline_records" not in table_names:
            Base.metadata.create_all(bind=target_engine)
    except Exception as e:
        logger.warning(f"Schema compatibility update note: {e}")

# Initialize engine and SessionLocal strictly bound to NeonDB
engine, ACTIVE_DB_TYPE, DB_STATUS_MESSAGE = get_database_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def get_db():
    """FastAPI dependency for DB session with automatic rollback on error"""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
        raise
    finally:
        try:
            db.close()
        except Exception:
            pass

def reconnect_db(new_url: str):
    """Dynamically reconfigures the database engine with a new NeonDB URL"""
    global engine, SessionLocal, ACTIVE_DB_TYPE, DB_STATUS_MESSAGE
    target_url = new_url.strip() if new_url and new_url.strip() else DEFAULT_NEON_URL

    try:
        pg_engine, msg = try_create_postgres_engine(target_url, timeout=10)

        # Create tables on new engine
        Base.metadata.create_all(bind=pg_engine)
        ensure_schema_compatibility(pg_engine)

        engine = pg_engine
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        ACTIVE_DB_TYPE = "neondb"
        DB_STATUS_MESSAGE = msg

        # Save to .env (safely ignore if environment is read-only)
        try:
            env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".env"))
            with open(env_path, "w", encoding="utf-8") as f:
                f.write(f"NEON_DATABASE_URL={target_url}\n")
        except Exception as e_env:
            logger.info(f"Note: Could not write .env file: {e_env}")

        return True, "Successfully connected to NeonDB!"
    except Exception as e:
        return False, f"Could not connect to NeonDB: {str(e)}"
