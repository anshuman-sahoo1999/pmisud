import os
import ssl
import logging
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv()

logger = logging.getLogger("pmis_db")
logging.basicConfig(level=logging.INFO)

Base = declarative_base()

def try_create_postgres_engine(db_url: str, timeout: int = 15):
    """
    Attempts to connect using standard psycopg2 first.
    If psycopg2 is not installed or fails (e.g. on serverless Vercel Lambda without C libraries),
    automatically falls back to pure-Python pg8000 driver.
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
        pg_engine = create_engine(
            psycopg_url,
            pool_pre_ping=True,
            pool_recycle=300,
            connect_args={"connect_timeout": timeout}
        )
        with pg_engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        logger.info("Successfully connected to PostgreSQL via psycopg2!")
        return pg_engine, "Connected to NeonDB (PostgreSQL via psycopg2)"
    except Exception as e_psycopg:
        logger.warning(f"psycopg2 connection attempt: {e_psycopg}")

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
        pg_engine = create_engine(
            base_url,
            pool_pre_ping=True,
            pool_recycle=300,
            connect_args={"ssl_context": ctx, "timeout": timeout}
        )
        with pg_engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        logger.info("Successfully connected to PostgreSQL via pg8000!")
        return pg_engine, "Connected to NeonDB (PostgreSQL via pg8000)"
    except Exception as e_pg8000:
        logger.warning(f"pg8000 connection attempt: {e_pg8000}")
        raise e_pg8000

DEFAULT_NEON_URL = "postgresql://neondb_owner:npg_eJV7RAIG0FEr@ep-patient-queen-bes8mjsj-pooler.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require"

def get_database_engine():
    """
    Attempts to connect to NeonDB (PostgreSQL) if NEON_DATABASE_URL or DATABASE_URL
    is provided, or falls back to DEFAULT_NEON_URL so cloud deployments (like Vercel)
    always connect reliably to the shared NeonDB instance.
    Falls back gracefully to SQLite if offline or connection fails.
    """
    raw_url = os.getenv("NEON_DATABASE_URL") or os.getenv("DATABASE_URL") or DEFAULT_NEON_URL
    engine = None
    db_type = "sqlite"
    connection_status = "Local SQLite Database"

    if raw_url and raw_url.strip():
        try:
            pg_engine, msg = try_create_postgres_engine(raw_url.strip(), timeout=12)
            return pg_engine, "neondb", msg
        except Exception as e:
            logger.warning(f"Failed to connect to NeonDB ({e}). Falling back to local SQLite database.")
            connection_status = f"NeonDB Connection Failed ({type(e).__name__}); using local SQLite"

    # SQLite fallback
    sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
    # Handle read-only environments like Vercel serverless / AWS Lambda
    if os.environ.get("VERCEL") or not os.access(os.path.dirname(sqlite_path), os.W_OK):
        sqlite_path = "/tmp/pmis.db"
    sqlite_url = f"sqlite:///{sqlite_path}"
    engine = create_engine(
        sqlite_url,
        connect_args={"check_same_thread": False}
    )
    logger.info(f"Using local SQLite database at: {sqlite_path}")
    return engine, "sqlite", connection_status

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
                    conn.execute(text("ALTER TABLE projects ADD COLUMN completed_substeps VARCHAR(255) DEFAULT ''"))
                if "progress_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN progress_pct FLOAT DEFAULT 0.0"))
                conn.commit()
    except Exception as e:
        logger.warning(f"Schema compatibility update note: {e}")

# Initialize engine and SessionLocal
engine, ACTIVE_DB_TYPE, DB_STATUS_MESSAGE = get_database_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def get_db():
    """FastAPI dependency for DB session"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def reconnect_db(new_url: str):
    """Dynamically reconfigures the database engine with a new NeonDB URL"""
    global engine, SessionLocal, ACTIVE_DB_TYPE, DB_STATUS_MESSAGE
    if not new_url or not new_url.strip():
        # Revert to SQLite
        sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
        if os.environ.get("VERCEL") or not os.access(os.path.dirname(sqlite_path), os.W_OK):
            sqlite_path = "/tmp/pmis.db"
        sqlite_url = f"sqlite:///{sqlite_path}"
        engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        ACTIVE_DB_TYPE = "sqlite"
        DB_STATUS_MESSAGE = "Reverted to Local SQLite Database"
        return True, "Reverted to local SQLite database"

    try:
        pg_engine, msg = try_create_postgres_engine(new_url.strip(), timeout=8)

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
                f.write(f"NEON_DATABASE_URL={new_url.strip()}\n")
        except Exception as e_env:
            logger.info(f"Note: Could not write .env file: {e_env}")

        return True, "Successfully connected to NeonDB!"
    except Exception as e:
        return False, f"Could not connect to NeonDB: {str(e)}"
