import os
import logging
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv()

logger = logging.getLogger("pmis_db")
logging.basicConfig(level=logging.INFO)

Base = declarative_base()

def get_database_engine():
    """
    Attempts to connect to NeonDB (PostgreSQL) if NEON_DATABASE_URL or DATABASE_URL
    is provided. Falls back gracefully to SQLite if not provided or connection fails.
    """
    raw_url = os.getenv("NEON_DATABASE_URL") or os.getenv("DATABASE_URL")
    engine = None
    db_type = "sqlite"
    connection_status = "Local SQLite Database"

    if raw_url and raw_url.strip():
        db_url = raw_url.strip()
        # SQLAlchemy requires postgresql:// instead of postgres://
        if db_url.startswith("postgres://"):
            db_url = db_url.replace("postgres://", "postgresql://", 1)

        # Ensure sslmode for NeonDB if not present
        if "neon.tech" in db_url and "sslmode=" not in db_url:
            separator = "&" if "?" in db_url else "?"
            db_url = f"{db_url}{separator}sslmode=require"

        try:
            logger.info("Attempting connection to NeonDB (PostgreSQL)...")
            pg_engine = create_engine(
                db_url,
                pool_pre_ping=True,
                pool_recycle=300,
                connect_args={"connect_timeout": 15}
            )
            # Test connection
            with pg_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            logger.info("Successfully connected to NeonDB (PostgreSQL)!")
            return pg_engine, "neondb", "Connected to NeonDB (PostgreSQL)"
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

    db_url = new_url.strip()
    if db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql://", 1)

    if "neon.tech" in db_url and "sslmode=" not in db_url:
        separator = "&" if "?" in db_url else "?"
        db_url = f"{db_url}{separator}sslmode=require"

    try:
        pg_engine = create_engine(
            db_url,
            pool_pre_ping=True,
            pool_recycle=300,
            connect_args={"connect_timeout": 6}
        )
        with pg_engine.connect() as conn:
            conn.execute(text("SELECT 1"))

        # Create tables on new engine
        Base.metadata.create_all(bind=pg_engine)
        ensure_schema_compatibility(pg_engine)

        engine = pg_engine
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        ACTIVE_DB_TYPE = "neondb"
        DB_STATUS_MESSAGE = "Connected to NeonDB (PostgreSQL)"

        # Save to .env (safely ignore if environment is read-only)
        try:
            env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".env"))
            with open(env_path, "w", encoding="utf-8") as f:
                f.write(f"NEON_DATABASE_URL={db_url}\n")
        except Exception as e_env:
            logger.info(f"Note: Could not write .env file: {e_env}")

        return True, "Successfully connected to NeonDB!"
    except Exception as e:
        return False, f"Could not connect to NeonDB: {str(e)}"

