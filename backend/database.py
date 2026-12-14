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
        logger.warning("psycopg2 connection attempt failed (%s); trying pg8000.", type(e_psycopg).__name__)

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
        logger.error("pg8000 connection failed (%s).", type(e_pg8000).__name__)
        raise e_pg8000

def get_database_engine():
    """
    Uses NeonDB in cloud deployments and SQLite only for local development or an
    explicitly forced local run.
    """
    if os.getenv("FORCE_SQLITE") and not is_serverless:
        sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
        sqlite_url = f"sqlite:///{sqlite_path}"
        engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})
        return engine, "sqlite", "Using local SQLite database (FORCE_SQLITE)"

    raw_url = (os.getenv("NEON_DATABASE_URL") or os.getenv("DATABASE_URL") or "").strip()
    if not raw_url:
        if is_serverless:
            raise RuntimeError("NEON_DATABASE_URL must be configured for cloud deployments.")

        sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
        sqlite_url = f"sqlite:///{sqlite_path}"
        engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})
        return engine, "sqlite", "Using local SQLite database (no NeonDB URL configured)"

    try:
        pg_engine, msg = try_create_postgres_engine(raw_url, timeout=12)
        return pg_engine, "neondb", msg
    except Exception as e:
        logger.error("NeonDB connection failed (%s).", type(e).__name__)
        if is_serverless:
            raise RuntimeError("Could not connect to NeonDB. Check NEON_DATABASE_URL and database availability.") from e

        logger.warning("Using local SQLite because NeonDB is unavailable.")
        sqlite_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "pmis.db"))
        sqlite_url = f"sqlite:///{sqlite_path}"
        engine = create_engine(sqlite_url, connect_args={"check_same_thread": False})
        return engine, "sqlite", "Using local SQLite database (NeonDB unavailable)"

def migrate_lifecycle_steps_type_wise(target_engine):
    """
    Makes Major Steps Type-Wise (every Project Type owns its own steps) on an existing database,
    without losing any data. Safe to run many times (idempotent):
      1. adds lifecycle_steps.project_type_id
      2. replaces the old GLOBAL unique index on step_code by a unique (project_type_id, step_code)
      3. gives every Project Type its own copy of the old shared steps and re-points that type's
         sub-steps to the copy, so each type keeps exactly what it was seeing before.
    """
    from sqlalchemy import inspect
    from sqlalchemy.orm import Session

    def _run(sql):
        try:
            with target_engine.begin() as conn:
                conn.execute(text(sql))
            return True
        except Exception as e:
            logger.info(f"Type-wise steps migration note ({sql[:60]}...): {e}")
            return False

    try:
        inspector = inspect(target_engine)
        if "lifecycle_steps" not in inspector.get_table_names():
            return

        # 1. project_type_id column
        cols = [c["name"].lower() for c in inspector.get_columns("lifecycle_steps")]
        if "project_type_id" not in cols:
            if not _run("ALTER TABLE lifecycle_steps ADD COLUMN project_type_id INTEGER REFERENCES project_types(id) ON DELETE CASCADE"):
                _run("ALTER TABLE lifecycle_steps ADD COLUMN project_type_id INTEGER")
            _run("CREATE INDEX IF NOT EXISTS ix_lifecycle_steps_project_type_id ON lifecycle_steps (project_type_id)")

        # 2. step_code is no longer globally unique
        inspector = inspect(target_engine)
        for uc in inspector.get_unique_constraints("lifecycle_steps"):
            if [c.lower() for c in (uc.get("column_names") or [])] == ["step_code"] and uc.get("name"):
                _run(f'ALTER TABLE lifecycle_steps DROP CONSTRAINT IF EXISTS "{uc["name"]}"')
        old_unique = [
            ix for ix in inspector.get_indexes("lifecycle_steps")
            if ix.get("unique") and [c.lower() for c in (ix.get("column_names") or [])] == ["step_code"]
        ]
        for ix in old_unique:
            if ix.get("name"):
                _run(f'DROP INDEX IF EXISTS "{ix["name"]}"')
        if old_unique:
            _run("CREATE INDEX IF NOT EXISTS ix_lifecycle_steps_step_code ON lifecycle_steps (step_code)")
        inspector = inspect(target_engine)
        if not any(ix.get("name") == "uq_lifecycle_steps_type_code" for ix in inspector.get_indexes("lifecycle_steps")):
            _run("CREATE UNIQUE INDEX IF NOT EXISTS uq_lifecycle_steps_type_code ON lifecycle_steps (project_type_id, step_code)")

        # 3. old shared steps (no project type) -> one copy per Project Type
        from backend.models import LifecycleStep, ProjectType, ProjectTypeLifecycleSubstep
        with Session(target_engine) as db:
            legacy = db.query(LifecycleStep).filter(LifecycleStep.project_type_id.is_(None)).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
            types = db.query(ProjectType).all()
            if not legacy or not types:
                return
            legacy_ids = {s.id for s in legacy}
            for pt in types:
                id_map = {}
                for old in legacy:
                    clone = LifecycleStep(
                        project_type_id=pt.id,
                        step_code=old.step_code,
                        step_no=old.step_no,
                        step_name=old.step_name,
                        weight=old.weight,
                        icon=old.icon,
                        display_order=old.display_order
                    )
                    db.add(clone)
                    db.flush()
                    id_map[old.id] = clone.id
                for ss in db.query(ProjectTypeLifecycleSubstep).filter(
                    ProjectTypeLifecycleSubstep.project_type_id == pt.id,
                    ProjectTypeLifecycleSubstep.step_id.in_(legacy_ids)
                ).all():
                    ss.step_id = id_map[ss.step_id]
            db.flush()
            db.expire_all()
            # nothing points to the old shared steps any more
            leftover = db.query(ProjectTypeLifecycleSubstep).filter(ProjectTypeLifecycleSubstep.step_id.in_(legacy_ids)).count()
            if leftover == 0:
                db.query(LifecycleStep).filter(LifecycleStep.id.in_(legacy_ids)).delete(synchronize_session=False)
            db.commit()
            logger.info(f"Type-wise steps migration: copied {len(legacy)} shared step(s) to {len(types)} project type(s).")
    except Exception as e:
        logger.warning(f"Type-wise steps migration note: {e}")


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
                if "custom_weights_json" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN custom_weights_json TEXT DEFAULT ''"))
                if "progress_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN progress_pct FLOAT DEFAULT 0.0"))
                if "projected_dpr_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN projected_dpr_cost FLOAT DEFAULT 0.0"))
                if "projected_billing_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN projected_billing_pct FLOAT DEFAULT 0.0"))
                if "projected_billing_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN projected_billing_cost FLOAT DEFAULT 0.0"))
                if "submitted_dpr_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN submitted_dpr_cost FLOAT DEFAULT 0.0"))
                if "submitted_billing_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN submitted_billing_pct FLOAT DEFAULT 0.0"))
                if "submitted_billing_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN submitted_billing_cost FLOAT DEFAULT 0.0"))
                if "approved_dpr_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN approved_dpr_cost FLOAT DEFAULT 0.0"))
                if "approved_billing_pct" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN approved_billing_pct FLOAT DEFAULT 0.0"))
                if "approved_billing_cost" not in cols:
                    conn.execute(text("ALTER TABLE projects ADD COLUMN approved_billing_cost FLOAT DEFAULT 0.0"))
                conn.commit()

        if "work_timeline_records" not in table_names or "project_documents" not in table_names:
            Base.metadata.create_all(bind=target_engine)
    except Exception as e:
        logger.warning(f"Schema compatibility update note: {e}")

    # Step Master is Type-Wise: add project_type_id to lifecycle_steps and move old shared steps per type
    migrate_lifecycle_steps_type_wise(target_engine)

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
    target_url = new_url.strip() if new_url else ""
    if not target_url:
        return False, "A NeonDB connection URL is required."

    try:
        pg_engine, msg = try_create_postgres_engine(target_url, timeout=10)

        # Create tables on new engine
        Base.metadata.create_all(bind=pg_engine)
        ensure_schema_compatibility(pg_engine)

        engine = pg_engine
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        ACTIVE_DB_TYPE = "neondb"
        DB_STATUS_MESSAGE = msg

        return True, "Successfully connected to NeonDB!"
    except Exception as e:
        return False, f"Could not connect to NeonDB ({type(e).__name__}). Check the URL and database availability."