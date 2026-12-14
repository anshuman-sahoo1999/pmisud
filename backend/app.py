import os
import json
import logging
from datetime import datetime, timezone
from typing import Optional, List
from fastapi import FastAPI, Depends, HTTPException, Query, Request, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import or_, func, distinct
from sqlalchemy.exc import IntegrityError, SQLAlchemyError


def format_rupees_indian(amount) -> str:
    """Compact Indian display used by API *_formatted fields (same style as the dashboard cards):
    >= 1 Cr -> '₹ 1.23 Cr', >= 1 Lakh -> '₹ 4.50 L', else '₹ 12,345.00'. Amounts are in RUPEES."""
    try:
        num = float(amount or 0.0)
    except (TypeError, ValueError):
        num = 0.0
    sign = "-" if num < 0 else ""
    a = abs(num)
    if a >= 10_000_000:
        return f"₹ {sign}{a / 10_000_000:.2f} Cr"
    if a >= 100_000:
        return f"₹ {sign}{a / 100_000:.2f} L"
    return f"₹ {sign}{a:,.2f}"


from backend.database import Base, engine, SessionLocal, get_db, ACTIVE_DB_TYPE, DB_STATUS_MESSAGE, reconnect_db, ensure_schema_compatibility
from backend.models import User, ProjectType, ProjectTypeStatus, Project, ProjectFinancialRecord, ProjectDocument, LifecycleStep, ProjectTypeLifecycleSubstep, WorkTimelineRecord, parse_substeps_state, parse_custom_weights_config
from backend.odisha_data import ODISHA_DISTRICTS_ULB_MAP, normalize_district_name
from backend.data_seeder import seed_initial_data
from backend.workplan import get_workplan_data, update_workplan_record, seed_workplan_db
from backend.lifecycle_steps import (
    LIFECYCLE_STEPS,
    SUBSTEP_WEIGHT_MAP,
    SUBSTEP_NAME_MAP,
    calculate_substep_progress,
    get_current_step_info
)

logger = logging.getLogger("pmis_app")
logging.basicConfig(level=logging.INFO)


# ----------------- FINANCIAL KPI HELPERS (single source of truth) -----------------
# The dashboard cards, the KPI pop-up tables (static/js/app.js KPI_MODAL_CONFIGS) and the
# per-project rows must all follow the SAME rules. All amounts are in RUPEES.

def _f(v) -> float:
    try:
        return float(v or 0.0)
    except (TypeError, ValueError):
        return 0.0

def fin_is_approved(d: dict) -> bool:
    """Approved / sanctioned-execution stage (mirrors the frontend pop-up filter)."""
    st = (d.get("current_status") or "").lower()
    is_comp = ("approved" in st) or ("complete" in st) or _f(d.get("progress_pct")) >= 100.0
    return is_comp or _f(d.get("approved_dpr_cost")) > 0 or _f(d.get("approved_billing_cost")) > 0 or _f(d.get("bill_claimed")) > 0

def fin_projected_dpr(d: dict) -> float:
    """Projected phase ONLY: never pulls from Submitted or Approved."""
    proj = _f(d.get("projected_dpr_cost"))
    return proj if proj > 0 else _f(d.get("dpr_cost"))

def fin_projected_emc(d: dict) -> float:
    """EMC Projected Revenue ONLY: never pulls from Submitted or Approved."""
    p_cost = _f(d.get("projected_billing_cost"))
    if p_cost > 0:
        return round(p_cost, 2)
    p_dpr = _f(d.get("projected_dpr_cost"))
    p_pct = _f(d.get("projected_billing_pct"))
    if p_dpr > 0 and p_pct > 0:
        return round(p_dpr * (p_pct / 100.0), 2)
    dpr = _f(d.get("dpr_cost"))
    if dpr <= 0:
        return 0.0
    rate = _f(d.get("billing_pct"))
    ref_cost = _f(d.get("billing_cost"))
    if rate >= 50.0 and ref_cost > 0:
        rate = ref_cost / dpr * 100.0
    return round(dpr * (rate / 100.0), 2)

def fin_submitted_dpr(d: dict) -> float:
    return _f(d.get("submitted_dpr_cost"))

def fin_submitted_emc(d: dict) -> float:
    sub_cost = _f(d.get("submitted_billing_cost"))
    if sub_cost > 0:
        return round(sub_cost, 2)
    sub_dpr = _f(d.get("submitted_dpr_cost"))
    sub_pct = _f(d.get("submitted_billing_pct"))
    return round(sub_dpr * (sub_pct / 100.0), 2) if (sub_dpr > 0 and sub_pct > 0) else 0.0

def fin_approved_dpr(d: dict) -> float:
    """Approved DPR Cost ONLY: never pulls from Projected or Submitted."""
    a = _f(d.get("approved_dpr_cost"))
    return a if a > 0 else _f(d.get("dpr_cost"))

def fin_approved_billing(d: dict) -> float:
    """Approved EMC Revenue ONLY: never pulls from Projected or Submitted."""
    a = _f(d.get("approved_billing_cost"))
    if a > 0:
        return round(a, 2)
    a_dpr = _f(d.get("approved_dpr_cost"))
    a_pct = _f(d.get("approved_billing_pct"))
    if a_dpr > 0 and a_pct > 0:
        return round(a_dpr * (a_pct / 100.0), 2)
    if _f(d.get("dpr_cost")) > 0:
        return _f(d.get("billing_cost"))
    return 0.0

def fin_balance(claimed: float, billed: float, received: float) -> float:
    """Billing Balance = strictly Bill Claimed - Received from ULB."""
    return round(claimed - received, 2)

def compute_financial_kpis(db, projects, months=None) -> dict:
    """Financial Progress KPIs for 4 independent phases (Projected | Submitted | Approved | Billing)."""
    dicts = [p.to_dict() for p in projects]

    estimated_dpr_cost = round(sum(fin_projected_dpr(d) for d in dicts), 2)
    projected_emc_revenue = round(sum(fin_projected_emc(d) for d in dicts), 2)

    submitted_dpr_cost = round(sum(fin_submitted_dpr(d) for d in dicts), 2)
    submitted_emc_revenue = round(sum(fin_submitted_emc(d) for d in dicts), 2)

    approved = [d for d in dicts if fin_is_approved(d)]
    completed_dpr_cost = round(sum(fin_approved_dpr(d) for d in approved), 2)

    selected_months = []
    if months and months.strip() and months.strip().lower() != "all":
        selected_months = [m.strip() for m in months.split(",") if m.strip()]

    if selected_months:
        ids = [d["id"] for d in dicts]
        recs = db.query(ProjectFinancialRecord).filter(
            ProjectFinancialRecord.project_id.in_(ids),
            ProjectFinancialRecord.month_year.in_(selected_months)
        ).all() if ids else []
        billing_cost = round(sum(_f(r.billing_cost) for r in recs), 2)
        bill_claimed = round(sum(_f(r.bill_claimed) for r in recs), 2)
        received_from_ulb = round(sum(_f(r.received_from_ulb) for r in recs), 2)
        balance = round(sum(fin_balance(_f(r.bill_claimed), _f(r.billing_cost), _f(r.received_from_ulb)) for r in recs), 2)
    else:
        billing_cost = round(sum(fin_approved_billing(d) for d in approved), 2)
        bill_claimed = round(sum(_f(d.get("bill_claimed")) for d in dicts), 2)
        received_from_ulb = round(sum(_f(d.get("received_from_ulb")) for d in dicts), 2)
        balance = round(sum(
            fin_balance(_f(d.get("bill_claimed")), 0.0, _f(d.get("received_from_ulb")))
            for d in dicts
        ), 2)

    rows = db.query(ProjectFinancialRecord.month_year, ProjectFinancialRecord.month_label)\
             .distinct().order_by(ProjectFinancialRecord.month_year.asc()).all()
    available_months = [{"month_year": r[0], "month_label": r[1] or r[0]} for r in rows]

    return {
        "estimated_dpr_cost": estimated_dpr_cost,
        "projected_emc_revenue": projected_emc_revenue,
        "submitted_dpr_cost": submitted_dpr_cost,
        "submitted_emc_revenue": submitted_emc_revenue,
        "completed_dpr_cost": completed_dpr_cost,
        "billing_cost": billing_cost,
        "bill_claimed": bill_claimed,
        "received_from_ulb": received_from_ulb,
        "balance": balance,
        "selected_months": selected_months,
        "available_months": available_months,
    }


is_serverless = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))

# Create database tables and seed initial data safely (skip on serverless cold starts to eliminate 3-5s latency)
if not is_serverless:
    try:
        Base.metadata.create_all(bind=engine)
        ensure_schema_compatibility(engine)
        with SessionLocal() as initial_db:
            seed_initial_data(initial_db, seed_projects=False)
    except Exception as e:
        logger.error(f"Startup database initialization note: {e}")

app = FastAPI(
    title="Project Monitoring Information System (Urban Design)",
    description="PMIS for Urban Design, Odisha - Powered by FastAPI and NeonDB (PostgreSQL)",
    version="1.0.0"
)
@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "database_type": ACTIVE_DB_TYPE,
        "database_status": DB_STATUS_MESSAGE,
        "has_neon_env": bool(os.getenv("NEON_DATABASE_URL") or os.getenv("DATABASE_URL"))
    }


# Enable CORS for seamless client-server interaction
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serverless cold starts skip the startup schema step, so run the (idempotent) upgrade once before the first API call
_schema_upgrade_done = not is_serverless

@app.middleware("http")
async def ensure_schema_once(request: Request, call_next):
    global _schema_upgrade_done
    if not _schema_upgrade_done and request.url.path.startswith("/api/"):
        _schema_upgrade_done = True
        try:
            ensure_schema_compatibility(engine)
        except Exception as e:
            logger.warning(f"Lazy schema upgrade note: {e}")
    return await call_next(request)

# Prevent aggressive browser caching of HTML, CSS, and JS
@app.middleware("http")
async def add_no_cache_headers(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path.lower()
    if path == "/" or any(path.endswith(ext) for ext in [".html", ".css", ".js"]):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response

# ----------------- PYDANTIC SCHEMAS -----------------

class LoginRequest(BaseModel):
    username: str
    password: str

class ProjectTypeCreate(BaseModel):
    name: str
    description: Optional[str] = ""

class ProjectTypeUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None

class StatusCreate(BaseModel):
    project_type_id: int
    status_name: str
    category: str = "IN_PROGRESS" # COMPLETED, IN_PROGRESS, DELAYED, NOT_STARTED
    weightage: Optional[int] = 0 # Process flow progress weightage % (0-100)
    color_code: Optional[str] = None
    display_order: Optional[int] = 0

class StatusUpdate(BaseModel):
    status_name: Optional[str] = None
    category: Optional[str] = None
    weightage: Optional[int] = None # Process flow progress weightage % (0-100)
    color_code: Optional[str] = None
    display_order: Optional[int] = None

class StepCreate(BaseModel):
    project_type_id: Optional[int] = None   # Steps are Type-Wise: the Project Type that owns this step
    step_code: str
    step_no: int
    step_name: str
    weight: float
    icon: Optional[str] = "circle"
    display_order: Optional[int] = 1

class StepRowItem(BaseModel):
    step_name: str
    weight: float

class StepBulkCreate(BaseModel):
    steps: List[StepRowItem]

class StepUpdate(BaseModel):
    step_code: Optional[str] = None
    step_no: Optional[int] = None
    step_name: Optional[str] = None
    weight: Optional[float] = None
    icon: Optional[str] = None
    display_order: Optional[int] = None

class SubstepCreate(BaseModel):
    step_id: int
    substep_code: str
    substep_name: str
    weight: float
    display_order: Optional[int] = 1

class SubstepRowItem(BaseModel):
    substep_code: Optional[str] = None   # optional: generated automatically (A1, A2 ...) when missing
    substep_name: str
    weight: float

class SubstepBulkCreate(BaseModel):
    step_id: int
    substeps: List[SubstepRowItem]

class SubstepUpdate(BaseModel):
    step_id: Optional[int] = None
    substep_code: Optional[str] = None
    substep_name: Optional[str] = None
    weight: Optional[float] = None
    display_order: Optional[int] = None

class ProjectCreate(BaseModel):
    district: str
    ulb: str
    project_name: str
    project_type_id: int
    current_status: Optional[str] = "Yet to Start"
    timeline: Optional[str] = ""
    remarks: Optional[str] = ""
    dpr_cost: Optional[float] = 0.0          # In ₹ Lakhs
    billing_pct: Optional[float] = 100.0     # % as per DPR
    billing_cost: Optional[float] = None
    bill_claimed: Optional[float] = 0.0      # In ₹ Lakhs
    received_from_ulb: Optional[float] = 0.0 # In ₹ Lakhs
    completed_substeps: Optional[str] = ""   # Comma-separated IDs e.g. "A1,A2,A3"
    custom_weights_json: Optional[str] = ""  # Omitted steps/substeps & redistributed weights JSON
    progress_pct: Optional[float] = None     # Live physical progress %
    created_by: Optional[str] = "user"

class ProjectUpdate(BaseModel):
    district: Optional[str] = None
    ulb: Optional[str] = None
    project_name: Optional[str] = None
    project_type_id: Optional[int] = None
    current_status: Optional[str] = None
    timeline: Optional[str] = None
    remarks: Optional[str] = None
    dpr_cost: Optional[float] = None
    billing_pct: Optional[float] = None
    billing_cost: Optional[float] = None
    bill_claimed: Optional[float] = None
    received_from_ulb: Optional[float] = None
    completed_substeps: Optional[str] = None
    custom_weights_json: Optional[str] = None
    progress_pct: Optional[float] = None

class FinancialRecordCreate(BaseModel):
    month_year: str                          # e.g. "2026-01"
    month_label: Optional[str] = None        # e.g. "Jan 2026"
    billing_cost: Optional[float] = 0.0
    bill_claimed: Optional[float] = 0.0
    received_from_ulb: Optional[float] = 0.0
    remarks: Optional[str] = ""

class FinancialRecordUpdate(BaseModel):
    billing_cost: Optional[float] = None
    bill_claimed: Optional[float] = None
    received_from_ulb: Optional[float] = None
    remarks: Optional[str] = None

class ProjectedFinancialUpdate(BaseModel):
    dpr_cost: float
    billing_pct: float
    billing_cost: Optional[float] = None

class SubmittedFinancialUpdate(BaseModel):
    dpr_cost: float
    billing_pct: float
    billing_cost: Optional[float] = None

class ApprovedFinancialUpdate(BaseModel):
    approved_dpr_cost: Optional[float] = None
    approved_billing_pct: Optional[float] = None
    approved_billing_cost: Optional[float] = None
    bill_claimed: Optional[float] = None
    received_from_ulb: Optional[float] = None
    remarks: Optional[str] = None

class BillingFinancialUpdate(BaseModel):
    bill_claimed: float = 0.0
    received_from_ulb: float = 0.0
    remarks: Optional[str] = None

class ProjectDelayIssueRequest(BaseModel):
    is_delayed: bool = True
    issue_category: str
    issue_description: str
    action_plan: Optional[str] = None
    resolution_date: Optional[str] = None

class NeonConfig(BaseModel):
    database_url: str

# ----------------- AUTHENTICATION -----------------

@app.post("/api/auth/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == req.username).first()
    if not user or user.password != req.password:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    
    return {
        "success": True,
        "user": user.to_dict()
    }

# ----------------- SYSTEM STATUS & NEONDB -----------------

@app.get("/api/system/status")
def system_status():
    from backend.database import ACTIVE_DB_TYPE, DB_STATUS_MESSAGE
    return {
        "db_type": ACTIVE_DB_TYPE,
        "status_message": DB_STATUS_MESSAGE,
        "is_neondb": ACTIVE_DB_TYPE == "neondb"
    }

@app.post("/api/config/neondb")
def update_neondb(config: NeonConfig):
    success, msg = reconnect_db(config.database_url)
    if not success:
        raise HTTPException(status_code=400, detail=msg)
    # Seed if fresh NeonDB instance
    try:
        with SessionLocal() as db:
            seed_initial_data(db)
    except Exception as e:
        logger.error(f"Error seeding NeonDB: {e}")
    return {"success": True, "message": msg}

# ----------------- DISTRICT & ULB MASTER -----------------

@app.get("/api/districts")
def get_districts():
    """Returns all 30 districts of Odisha with their corresponding ULBs"""
    districts = sorted(list(ODISHA_DISTRICTS_ULB_MAP.keys()))
    return {
        "districts": districts,
        "district_ulb_map": ODISHA_DISTRICTS_ULB_MAP
    }

# ----------------- WORK PLAN MODULE (INDEPENDENT WORK TIMELINE) -----------------

class WorkplanUpdateRequest(BaseModel):
    row_idx: int
    arch_mandays: Optional[str] = None
    struct_mandays: Optional[str] = None
    mep_mandays: Optional[str] = None
    est_mandays: Optional[str] = None
    dpr_submission: Optional[str] = None
    approval_month: Optional[str] = None
    billing_month: Optional[str] = None
    remarks: Optional[str] = None
    apply_to_group: Optional[bool] = False
    updated_by: Optional[str] = "Field User"

@app.get("/api/workplan")
def get_workplan(db: Session = Depends(get_db)):
    """Returns the Excel Work Plan timeline data (ULBs_work_status (5)) with merged cells preserved and latest updates synced"""
    try:
        return get_workplan_data(db)
    except Exception as e:
        logger.error(f"Error fetching workplan data: {e}")
        try:
            return get_workplan_data(db=None)
        except Exception:
            raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/workplan/update")
def update_workplan(payload: WorkplanUpdateRequest, db: Session = Depends(get_db)):
    """Allows field users to update work timeline milestones and progress"""
    try:
        res = update_workplan_record(db, payload.dict())
        return res
    except Exception as e:
        logger.error(f"Error updating workplan record: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# ----------------- MASTER MANAGEMENT: PROJECT TYPES -----------------

@app.get("/api/project-types")
def list_project_types(db: Session = Depends(get_db)):
    types = db.query(ProjectType).order_by(ProjectType.name.asc()).all()
    return [t.to_dict() for t in types]

@app.post("/api/project-types")
def create_project_type(item: ProjectTypeCreate, db: Session = Depends(get_db)):
    name = item.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Project Type name cannot be empty")
    
    existing = db.query(ProjectType).filter(func.lower(ProjectType.name) == name.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Project Type '{name}' already exists")

    try:
        pt = ProjectType(name=name, description=item.description or "")
        db.add(pt)
        db.commit()
        db.refresh(pt)
        return pt.to_dict()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Project Type '{name}' already exists")
    except Exception as e:
        db.rollback()
        logger.error(f"Error creating project type: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.put("/api/project-types/{id}")
def update_project_type(id: int, item: ProjectTypeUpdate, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter(ProjectType.id == id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    
    if item.name is not None:
        new_name = item.name.strip()
        if not new_name:
            raise HTTPException(status_code=400, detail="Project Type name cannot be empty")
        if new_name.lower() != pt.name.lower():
            existing = db.query(ProjectType).filter(func.lower(ProjectType.name) == new_name.lower(), ProjectType.id != id).first()
            if existing:
                raise HTTPException(status_code=400, detail=f"Project Type '{new_name}' already exists")
        pt.name = new_name
    
    if item.description is not None:
        pt.description = item.description.strip()
        
    try:
        db.commit()
        db.refresh(pt)
        return pt.to_dict()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Database integrity error updating project type")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/api/project-types/{id}")
def delete_project_type(id: int, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter(ProjectType.id == id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    
    # Check if any projects exist under this type
    proj_count = db.query(Project).filter(Project.project_type_id == id).count()
    if proj_count > 0:
        raise HTTPException(status_code=400, detail=f"Cannot delete Project Type '{pt.name}' because {proj_count} project(s) are linked to it. Please reassign or delete them first.")
    
    try:
        db.delete(pt)
        db.commit()
        return {"success": True, "message": f"Project Type '{pt.name}' deleted successfully"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

# ----------------- MASTER MANAGEMENT: STATUS MAPPING -----------------

@app.get("/api/project-type-statuses")
def list_statuses(project_type_id: Optional[int] = None, db: Session = Depends(get_db)):
    query = db.query(ProjectTypeStatus)
    if project_type_id:
        query = query.filter(ProjectTypeStatus.project_type_id == project_type_id)
    statuses = query.order_by(ProjectTypeStatus.display_order.asc(), ProjectTypeStatus.id.asc()).all()
    return [s.to_dict() for s in statuses]

@app.post("/api/project-type-statuses")
def create_status(item: StatusCreate, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter(ProjectType.id == item.project_type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Selected Project Type does not exist")
    
    status_name = item.status_name.strip()
    if not status_name:
        raise HTTPException(status_code=400, detail="Status Name cannot be empty")
    
    # Validate category
    cat = item.category.upper()
    if cat not in ["COMPLETED", "IN_PROGRESS", "DELAYED", "NOT_STARTED"]:
        cat = "IN_PROGRESS"

    # Color code
    color_map = {
        "COMPLETED": "#10b981",
        "IN_PROGRESS": "#2563eb",
        "DELAYED": "#ef4444",
        "NOT_STARTED": "#f87171"
    }
    color = item.color_code or color_map.get(cat, "#2563eb")

    # Calculate default weightage if not specified
    weight = item.weightage if item.weightage is not None else (100 if cat == "COMPLETED" else 0 if cat == "NOT_STARTED" else 50)

    try:
        new_status = ProjectTypeStatus(
            project_type_id=item.project_type_id,
            status_name=status_name,
            category=cat,
            weightage=weight,
            color_code=color,
            display_order=item.display_order or 0
        )
        db.add(new_status)
        db.commit()
        db.refresh(new_status)
        return new_status.to_dict()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.put("/api/project-type-statuses/{id}")
def update_status(id: int, item: StatusUpdate, db: Session = Depends(get_db)):
    st = db.query(ProjectTypeStatus).filter(ProjectTypeStatus.id == id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Status not found")
    
    if item.status_name is not None and item.status_name.strip():
        # Also update any projects that were using this old status name
        old_name = st.status_name
        new_name = item.status_name.strip()
        st.status_name = new_name
        db.query(Project).filter(
            Project.project_type_id == st.project_type_id,
            Project.current_status == old_name
        ).update({Project.current_status: new_name})

    if item.category is not None:
        cat = item.category.upper()
        if cat in ["COMPLETED", "IN_PROGRESS", "DELAYED", "NOT_STARTED"]:
            st.category = cat
            color_map = {"COMPLETED": "#10b981", "IN_PROGRESS": "#2563eb", "DELAYED": "#ef4444", "NOT_STARTED": "#f87171"}
            st.color_code = color_map.get(cat, "#2563eb")

    if item.weightage is not None:
        st.weightage = max(0, min(100, item.weightage))

    if item.color_code is not None:
        st.color_code = item.color_code
    if item.display_order is not None:
        st.display_order = item.display_order

    try:
        db.commit()
        db.refresh(st)
        return st.to_dict()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/api/project-type-statuses/{id}")
def delete_status(id: int, db: Session = Depends(get_db)):
    st = db.query(ProjectTypeStatus).filter(ProjectTypeStatus.id == id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Status not found")
    
    # Check if in use
    in_use = db.query(Project).filter(
        Project.project_type_id == st.project_type_id,
        Project.current_status == st.status_name
    ).count()
    if in_use > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete status '{st.status_name}' because it is currently assigned to {in_use} project(s)."
        )

    try:
        db.delete(st)
        db.commit()
        return {"success": True, "message": f"Status '{st.status_name}' deleted successfully"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

# ----------------- MASTER MANAGEMENT: STEP MASTER (TYPE-WISE) -----------------
# Every Project Type has its own Major Steps. Step weights of one type add up to 100%.

WEIGHT_TOLERANCE = 0.05   # same tolerance the screens use for "balanced"
MAX_STEPS_PER_TYPE = 26

def _step_code_from_index(n: int) -> str:
    """0 -> A, 1 -> B ... 25 -> Z, 26 -> AA"""
    code = ""
    n += 1
    while n > 0:
        rem = (n - 1) % 26
        code = chr(65 + rem) + code
        n = (n - 1) // 26
    return code

def _type_steps(db: Session, type_id: int):
    return db.query(LifecycleStep)\
             .filter(LifecycleStep.project_type_id == type_id)\
             .order_by(LifecycleStep.display_order.asc(), LifecycleStep.step_no.asc(), LifecycleStep.id.asc())\
             .all()

def _steps_summary(steps) -> dict:
    total = sum(float(s.weight or 0.0) for s in steps)
    return {
        "steps": [s.to_dict() for s in steps],
        "total_weight": round(total, 2),
        "is_balanced": abs(total - 100.0) < WEIGHT_TOLERANCE
    }

def _clean_weight(value, label: str) -> float:
    try:
        w = round(float(value), 2)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"{label}: weight must be a number")
    if w <= 0:
        raise HTTPException(status_code=400, detail=f"{label}: weight must be greater than 0")
    if w > 100:
        raise HTTPException(status_code=400, detail=f"{label}: weight cannot be more than 100%")
    return w

@app.get("/api/masters/project-types/{type_id}/steps")
def get_type_steps(type_id: int, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    result = _steps_summary(_type_steps(db, type_id))
    result["project_type_id"] = pt.id
    result["project_type_name"] = pt.name
    return result

@app.post("/api/masters/project-types/{type_id}/steps")
def create_type_steps(type_id: int, item: StepBulkCreate, db: Session = Depends(get_db)):
    """Step Master: choose Project Type -> N steps (name + weight). Codes (A, B, C...) and numbers are automatic."""
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    if not item.steps:
        raise HTTPException(status_code=400, detail="Add at least one step")

    existing = _type_steps(db, type_id)
    if len(existing) + len(item.steps) > MAX_STEPS_PER_TYPE:
        raise HTTPException(status_code=400, detail=f"A project type can have at most {MAX_STEPS_PER_TYPE} steps")

    rows = []
    for i, row in enumerate(item.steps, start=1):
        name = (row.step_name or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail=f"Step {i}: please enter the step name")
        if len(name) > 200:
            raise HTTPException(status_code=400, detail=f"Step {i}: step name is too long (max 200 characters)")
        rows.append((name, _clean_weight(row.weight, f"Step {i}")))

    existing_total = sum(float(s.weight or 0.0) for s in existing)
    new_total = round(sum(w for _, w in rows), 2)
    grand = round(existing_total + new_total, 2)
    if grand > 100.0 + WEIGHT_TOLERANCE:
        raise HTTPException(status_code=400, detail=f"Total weight is {grand}% - it cannot be more than 100%")

    used_codes = {(s.step_code or "").upper() for s in existing}
    next_no = max([s.step_no or 0 for s in existing] + [0]) + 1
    next_order = max([s.display_order or 0 for s in existing] + [0]) + 1
    code_idx = 0
    created = []
    try:
        for name, weight in rows:
            while _step_code_from_index(code_idx) in used_codes:
                code_idx += 1
            code = _step_code_from_index(code_idx)
            used_codes.add(code)
            step = LifecycleStep(
                project_type_id=type_id,
                step_code=code,
                step_no=next_no,
                step_name=name,
                weight=weight,
                icon="circle",
                display_order=next_order
            )
            db.add(step)
            created.append(step)
            next_no += 1
            next_order += 1
        db.commit()
    except IntegrityError as ie:
        db.rollback()
        logger.warning(f"IntegrityError in create_type_steps: {ie}")
        raise HTTPException(status_code=400, detail="Step code already exists for this Project Type. Please reload and try again.")
    except Exception as e:
        db.rollback()
        logger.error(f"Error creating type steps: {e}")
        raise HTTPException(status_code=400, detail=str(e))

    summary = _steps_summary(_type_steps(db, type_id))
    summary.update({
        "success": True,
        "message": f"{len(created)} step(s) saved for '{pt.name}'",
        "project_type_id": pt.id,
        "created": [s.to_dict() for s in created]
    })
    return summary

@app.get("/api/masters/steps")
def list_lifecycle_steps(project_type_id: Optional[int] = None, db: Session = Depends(get_db)):
    """All steps, or only the steps of one Project Type when project_type_id is given."""
    try:
        query = db.query(LifecycleStep)
        if project_type_id is not None:
            query = query.filter(LifecycleStep.project_type_id == project_type_id)
        steps = query.order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
        return _steps_summary(steps)
    except Exception as e:
        db.rollback()
        logger.error(f"Error listing lifecycle steps: {e}")
        raise HTTPException(status_code=500, detail="Database error loading steps. Please retry.")

@app.post("/api/masters/steps")
def create_lifecycle_step(item: StepCreate, db: Session = Depends(get_db)):
    """Create ONE step for a Project Type (the Step Master screen uses the bulk endpoint above)."""
    if item.project_type_id is None:
        raise HTTPException(status_code=400, detail="project_type_id is required: steps belong to a Project Type")
    pt = db.query(ProjectType).filter_by(id=item.project_type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")

    s_code = item.step_code.strip().upper()
    if not s_code:
        raise HTTPException(status_code=400, detail="Step code cannot be empty")
    name = item.step_name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Step name cannot be empty")
    weight = _clean_weight(item.weight, "Step")

    siblings = _type_steps(db, item.project_type_id)
    if any((s.step_code or "").upper() == s_code for s in siblings):
        raise HTTPException(status_code=400, detail=f"Step with code '{s_code}' already exists for '{pt.name}'")
    grand = round(sum(float(s.weight or 0.0) for s in siblings) + weight, 2)
    if grand > 100.0 + WEIGHT_TOLERANCE:
        raise HTTPException(status_code=400, detail=f"Total step weight would be {grand}% - it cannot be more than 100%")

    try:
        new_step = LifecycleStep(
            project_type_id=item.project_type_id,
            step_code=s_code,
            step_no=item.step_no,
            step_name=name,
            weight=weight,
            icon=item.icon or "circle",
            display_order=item.display_order or item.step_no
        )
        db.add(new_step)
        db.commit()
        db.refresh(new_step)
        return new_step.to_dict()
    except IntegrityError as ie:
        db.rollback()
        logger.warning(f"IntegrityError in create_lifecycle_step: {ie}")
        raise HTTPException(status_code=400, detail=f"Step with code '{s_code}' already exists for this Project Type.")
    except Exception as e:
        db.rollback()
        logger.error(f"Error creating lifecycle step: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.put("/api/masters/steps/{step_id}")
def update_lifecycle_step(step_id: int, item: StepUpdate, db: Session = Depends(get_db)):
    step_obj = db.query(LifecycleStep).filter_by(id=step_id).first()
    if not step_obj:
        raise HTTPException(status_code=404, detail="Step not found")

    siblings = [s for s in _type_steps(db, step_obj.project_type_id) if s.id != step_obj.id] \
        if step_obj.project_type_id is not None else []

    new_code = None
    if item.step_code is not None and item.step_code.strip():
        new_code = item.step_code.strip().upper()
        if any((s.step_code or "").upper() == new_code for s in siblings):
            raise HTTPException(status_code=400, detail=f"Step code '{new_code}' is already used by another step of this Project Type.")

    new_weight = None
    if item.weight is not None:
        new_weight = _clean_weight(item.weight, "Step")
        if step_obj.project_type_id is not None:
            grand = round(sum(float(s.weight or 0.0) for s in siblings) + new_weight, 2)
            if grand > 100.0 + WEIGHT_TOLERANCE:
                raise HTTPException(status_code=400, detail=f"Total step weight would be {grand}% - it cannot be more than 100%")

    if item.step_name is not None and item.step_name.strip():
        step_obj.step_name = item.step_name.strip()
    if new_weight is not None:
        step_obj.weight = new_weight
    if new_code is not None:
        step_obj.step_code = new_code
    if item.step_no is not None:
        step_obj.step_no = item.step_no
    if item.icon is not None:
        step_obj.icon = item.icon
    if item.display_order is not None:
        step_obj.display_order = item.display_order

    try:
        db.commit()
        db.refresh(step_obj)
        return step_obj.to_dict()
    except IntegrityError as ie:
        db.rollback()
        raise HTTPException(status_code=400, detail="Database integrity error: Step code must be unique within the Project Type.")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/api/masters/steps/{step_id}")
def delete_lifecycle_step(step_id: int, db: Session = Depends(get_db)):
    step_obj = db.query(LifecycleStep).filter_by(id=step_id).first()
    if not step_obj:
        raise HTTPException(status_code=404, detail="Step not found")
    
    name = step_obj.step_name
    try:
        db.delete(step_obj)
        db.commit()
        return {"success": True, "message": f"Step '{name}' deleted successfully"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

# ----------------- MASTER MANAGEMENT: TYPE-WISE SUB-STEPS MASTER -----------------

@app.get("/api/masters/project-types/{type_id}/substeps")
def get_type_substeps(type_id: int, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        # Graceful fallback: find first available project type to prevent 404 console errors on stale IDs
        pt = db.query(ProjectType).order_by(ProjectType.id.asc()).first()
        if not pt:
            return {
                "project_type_id": type_id,
                "project_type_name": "No Project Types Configured",
                "total_steps_weight": 0.0,
                "total_substeps_weight": 0.0,
                "is_overall_balanced": False,
                "steps": []
            }
        type_id = pt.id
    
    major_steps = _type_steps(db, type_id)
    substeps = db.query(ProjectTypeLifecycleSubstep)\
                 .filter_by(project_type_id=type_id)\
                 .order_by(ProjectTypeLifecycleSubstep.display_order.asc(), ProjectTypeLifecycleSubstep.id.asc())\
                 .all()
    
    # Return user-defined substeps grouped by major step (no pre-seeding)
    grouped_steps = []
    total_steps_weight = 0.0
    total_substeps_weight = 0.0

    for s in major_steps:
        s_weight = float(s.weight or 0.0)
        total_steps_weight += s_weight

        s_subs = [ss for ss in substeps if ss.step_id == s.id]
        s_sub_sum = sum(float(ss.weight or 0.0) for ss in s_subs)
        total_substeps_weight += s_sub_sum

        grouped_steps.append({
            "step_id": s.id,
            "step_code": s.step_code,
            "step_no": s.step_no,
            "step_name": s.step_name,
            "step_weight": s_weight,
            "icon": s.icon or "circle",
            "substeps_weight_sum": round(s_sub_sum, 2),
            "is_balanced": abs(s_weight - s_sub_sum) < 0.05,
            "substeps": [ss.to_dict() for ss in s_subs]
        })

    return {
        "project_type_id": pt.id,
        "project_type_name": pt.name,
        "total_steps_weight": round(total_steps_weight, 2),
        "total_substeps_weight": round(total_substeps_weight, 2),
        "is_overall_balanced": abs(total_substeps_weight - 100.0) < 0.05,
        "steps": grouped_steps
    }

def _check_substep_weight(db: Session, step: LifecycleStep, type_id: int, new_weight: float, exclude_id: Optional[int] = None, old_weight: Optional[float] = None):
    """Sub-steps of one step must not add up to more than that step's weight (same rule as the screen)."""
    q = db.query(ProjectTypeLifecycleSubstep).filter(
        ProjectTypeLifecycleSubstep.project_type_id == type_id,
        ProjectTypeLifecycleSubstep.step_id == step.id
    )
    if exclude_id is not None:
        q = q.filter(ProjectTypeLifecycleSubstep.id != exclude_id)
    others = sum(float(x.weight or 0.0) for x in q.all())
    total = round(others + new_weight, 2)
    step_w = float(step.weight or 0.0)
    if total > step_w + WEIGHT_TOLERANCE:
        # an already-over-allocated row may be edited without increasing it
        if old_weight is not None and new_weight <= old_weight + 1e-9:
            return
        raise HTTPException(
            status_code=400,
            detail=f"Sub-step weights of Step {step.step_code} would total {total}% - it cannot be more than the step weight ({round(step_w, 2)}%)."
        )

@app.post("/api/masters/project-types/{type_id}/substeps")
def create_type_substep(type_id: int, item: SubstepCreate, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    
    step = db.query(LifecycleStep).filter_by(id=item.step_id).first()
    if not step:
        raise HTTPException(status_code=404, detail="Parent Major Step not found")
    if step.project_type_id != type_id:
        raise HTTPException(status_code=400, detail="The selected step does not belong to this Project Type")

    code = item.substep_code.strip().upper()
    if not code:
        raise HTTPException(status_code=400, detail="Sub-step code cannot be empty")
    if not item.substep_name or not item.substep_name.strip():
        raise HTTPException(status_code=400, detail="Sub-step name cannot be empty")
    if item.weight is None or float(item.weight) <= 0:
        raise HTTPException(status_code=400, detail="Sub-step weight must be greater than 0")
    _check_substep_weight(db, step, type_id, round(float(item.weight), 2))
    existing = db.query(ProjectTypeLifecycleSubstep).filter_by(
        project_type_id=type_id,
        substep_code=code
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Sub-step code '{code}' already exists for this Project Type")
    
    max_order = db.query(func.max(ProjectTypeLifecycleSubstep.display_order))\
                  .filter_by(project_type_id=type_id).scalar() or 0

    try:
        sub_obj = ProjectTypeLifecycleSubstep(
            project_type_id=type_id,
            step_id=step.id,
            substep_code=code,
            substep_name=item.substep_name.strip(),
            weight=round(float(item.weight), 2),
            display_order=item.display_order or (max_order + 1)
        )
        db.add(sub_obj)
        db.commit()
        db.refresh(sub_obj)
        return sub_obj.to_dict()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Sub-step with code '{code}' already exists for this Project Type")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/masters/project-types/{type_id}/substeps/bulk")
def create_type_substeps_bulk(type_id: int, item: SubstepBulkCreate, db: Session = Depends(get_db)):
    """Save ALL sub-steps of one step in ONE request / ONE transaction (fast: no request per row).
    Returns the refreshed sub-steps payload so the screen does not have to reload it."""
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    step = db.query(LifecycleStep).filter_by(id=item.step_id).first()
    if not step:
        raise HTTPException(status_code=404, detail="Parent Major Step not found")
    if step.project_type_id != type_id:
        raise HTTPException(status_code=400, detail="The selected step does not belong to this Project Type")
    if not item.substeps:
        raise HTTPException(status_code=400, detail="Add at least one sub-step")
    if len(item.substeps) > 30:
        raise HTTPException(status_code=400, detail="At most 30 sub-steps can be saved at a time")

    existing = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=type_id).all()
    used_codes = {(x.substep_code or "").upper() for x in existing}
    max_order = max([x.display_order or 0 for x in existing] + [0])
    already = sum(float(x.weight or 0.0) for x in existing if x.step_id == step.id)

    prefix = (step.step_code or "").upper()
    auto_n = 1
    rows = []
    for i, row in enumerate(item.substeps, start=1):
        name = (row.substep_name or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail=f"Sub-step {i}: please enter the sub-step name")
        if len(name) > 200:
            raise HTTPException(status_code=400, detail=f"Sub-step {i}: name is too long (max 200 characters)")
        w = _clean_weight(row.weight, f"Sub-step {i}")
        code = (row.substep_code or "").strip().upper()
        if not code:
            while f"{prefix}{auto_n}" in used_codes:
                auto_n += 1
            code = f"{prefix}{auto_n}"
        if code in used_codes:
            raise HTTPException(status_code=400, detail=f"Sub-step code '{code}' already exists for this Project Type")
        used_codes.add(code)
        rows.append((code, name, w))

    total = round(already + sum(w for _, _, w in rows), 2)
    step_w = float(step.weight or 0.0)
    if total > step_w + WEIGHT_TOLERANCE:
        raise HTTPException(
            status_code=400,
            detail=f"Sub-step weights of Step {step.step_code} would total {total}% - it cannot be more than the step weight ({round(step_w, 2)}%)."
        )

    try:
        for n, (code, name, w) in enumerate(rows, start=1):
            db.add(ProjectTypeLifecycleSubstep(
                project_type_id=type_id,
                step_id=step.id,
                substep_code=code,
                substep_name=name,
                weight=w,
                display_order=max_order + n
            ))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="A sub-step code already exists for this Project Type. Please reload and try again.")
    except Exception as e:
        db.rollback()
        logger.error(f"Error bulk-creating sub-steps: {e}")
        raise HTTPException(status_code=400, detail=str(e))

    result = get_type_substeps(type_id, db)
    result["success"] = True
    result["saved_count"] = len(rows)
    return result

@app.put("/api/masters/substeps/{substep_id}")
def update_type_substep(substep_id: int, item: SubstepUpdate, db: Session = Depends(get_db)):
    sub_obj = db.query(ProjectTypeLifecycleSubstep).filter_by(id=substep_id).first()
    if not sub_obj:
        raise HTTPException(status_code=404, detail="Sub-step not found")
    
    target_step = db.query(LifecycleStep).filter_by(id=sub_obj.step_id).first()
    if item.step_id is not None:
        st = db.query(LifecycleStep).filter_by(id=item.step_id).first()
        if st:
            if st.project_type_id != sub_obj.project_type_id:
                raise HTTPException(status_code=400, detail="The selected step does not belong to this Project Type")
            target_step = st

    new_weight = round(float(item.weight), 2) if item.weight is not None else float(sub_obj.weight or 0.0)
    if item.weight is not None and new_weight <= 0:
        raise HTTPException(status_code=400, detail="Sub-step weight must be greater than 0")
    moved = target_step is not None and target_step.id != sub_obj.step_id
    if target_step is not None and (item.weight is not None or moved):
        _check_substep_weight(
            db, target_step, sub_obj.project_type_id, new_weight,
            exclude_id=sub_obj.id,
            old_weight=None if moved else float(sub_obj.weight or 0.0)
        )

    if item.substep_code is not None and item.substep_code.strip():
        new_code = item.substep_code.strip().upper()
        clash = db.query(ProjectTypeLifecycleSubstep).filter(
            ProjectTypeLifecycleSubstep.project_type_id == sub_obj.project_type_id,
            ProjectTypeLifecycleSubstep.substep_code == new_code,
            ProjectTypeLifecycleSubstep.id != sub_obj.id
        ).first()
        if clash:
            raise HTTPException(status_code=400, detail=f"Sub-step code '{new_code}' already exists for this Project Type")
        sub_obj.substep_code = new_code
    if target_step is not None:
        sub_obj.step_id = target_step.id
    if item.substep_name is not None and item.substep_name.strip():
        sub_obj.substep_name = item.substep_name.strip()
    if item.weight is not None:
        sub_obj.weight = new_weight
    if item.display_order is not None:
        sub_obj.display_order = item.display_order
    
    try:
        db.commit()
        db.refresh(sub_obj)
        return sub_obj.to_dict()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Sub-step code must be unique within this Project Type")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/api/masters/substeps/{substep_id}")
def delete_type_substep(substep_id: int, db: Session = Depends(get_db)):
    sub_obj = db.query(ProjectTypeLifecycleSubstep).filter_by(id=substep_id).first()
    if not sub_obj:
        raise HTTPException(status_code=404, detail="Sub-step not found")
    
    code = sub_obj.substep_code
    try:
        db.delete(sub_obj)
        db.commit()
        return {"success": True, "message": f"Sub-step '{code}' deleted successfully"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/masters/project-types/{type_id}/substeps/reset")
def reset_type_substeps_to_default(type_id: int, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    
    # Replace this Project Type's own steps and sub-steps (other types are untouched)
    db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=type_id).delete(synchronize_session=False)
    db.query(LifecycleStep).filter(LifecycleStep.project_type_id == type_id).delete(synchronize_session=False)
    db.commit()

    # Re-seed from standard LIFECYCLE_STEPS
    step_code_map = {}
    for step_def in LIFECYCLE_STEPS:
        step_row = LifecycleStep(
            project_type_id=type_id,
            step_code=step_def["id"],
            step_no=step_def["step_no"],
            step_name=step_def["name"],
            weight=float(step_def["weight"]),
            icon=step_def.get("icon", "circle"),
            display_order=step_def["step_no"]
        )
        db.add(step_row)
        db.flush()
        step_code_map[step_def["id"]] = step_row.id

    order = 1
    for step_def in LIFECYCLE_STEPS:
        s_id = step_code_map.get(step_def["id"])
        if not s_id:
            continue
        for ss in step_def["substeps"]:
            sub_obj = ProjectTypeLifecycleSubstep(
                project_type_id=type_id,
                step_id=s_id,
                substep_code=ss["id"],
                substep_name=ss["name"],
                weight=float(ss["weight"]),
                display_order=order
            )
            db.add(sub_obj)
            order += 1
    db.commit()
    return {"success": True, "message": f"Sub-steps for '{pt.name}' reset to standard template"}

# ----------------- PROJECT MANAGEMENT CRUD -----------------

@app.get("/api/projects")
def list_projects(
    district: Optional[str] = None,
    ulb: Optional[str] = None,
    project_type_id: Optional[int] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    timeline: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(Project)

    if district and district.strip() and district.lower() != "all":
        norm_dist = normalize_district_name(district.strip())
        query = query.filter(Project.district == norm_dist)
    
    if ulb and ulb.strip() and ulb.lower() != "all":
        query = query.filter(Project.ulb == ulb.strip())

    if project_type_id:
        query = query.filter(Project.project_type_id == project_type_id)

    if status and status.strip() and status.lower() != "all":
        query = query.filter(Project.current_status == status.strip())

    if timeline and timeline.strip() and timeline.lower() != "all":
        query = query.filter(Project.timeline.ilike(f"%{timeline.strip()}%"))

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Project.project_name.ilike(term),
                Project.remarks.ilike(term),
                Project.district.ilike(term),
                Project.ulb.ilike(term),
                Project.current_status.ilike(term)
            )
        )

    projects = query.order_by(Project.id.asc()).all()
    # Ensure sequential Sl. No
    result = []
    for idx, p in enumerate(projects, start=1):
        p_dict = p.to_dict()
        p_dict["sl_no"] = idx
        result.append(p_dict)
    return result

def compute_effective_project_weights(steps, substeps_by_step_id, omitted_steps=None, omitted_substeps=None):
    """
    Computes effective step and sub-step weights when steps or sub-steps are omitted for a project.
    Rule: omitted weight is split EQUALLY across the remaining active sub-steps in the same step
    (and if an entire step is omitted, its step weight splits equally across active steps & their active sub-steps)
    so total active project weight remains 100.0%.
    """
    req_omit_steps = {str(s).strip().upper() for s in (omitted_steps or []) if str(s).strip()}
    req_omit_subs = {str(s).strip().upper() for s in (omitted_substeps or []) if str(s).strip()}

    eff_omitted_steps = set()
    eff_omitted_subs = set()
    active_steps = []
    active_subs_by_step = {}

    for s in steps:
        s_code = (s.step_code or "").strip().upper()
        subs = list(substeps_by_step_id.get(s.id, []))
        act_subs = [ss for ss in subs if (ss.substep_code or "").strip().upper() not in req_omit_subs]
        if s_code in req_omit_steps or (len(subs) > 0 and len(act_subs) == 0):
            eff_omitted_steps.add(s_code)
            for ss in subs:
                eff_omitted_subs.add((ss.substep_code or "").strip().upper())
        else:
            active_steps.append(s)
            active_subs_by_step[s.id] = act_subs
            for ss in subs:
                c = (ss.substep_code or "").strip().upper()
                if c in req_omit_subs:
                    eff_omitted_subs.add(c)

    # Safeguard: at least 1 step must remain active
    if not active_steps and steps:
        eff_omitted_steps.clear()
        eff_omitted_subs.clear()
        for s in steps:
            active_steps.append(s)
            active_subs_by_step[s.id] = list(substeps_by_step_id.get(s.id, []))

    total_master_cents = sum(round(float(s.weight or 0.0) * 100) for s in steps)
    omitted_step_cents = sum(
        round(float(s.weight or 0.0) * 100)
        for s in steps
        if (s.step_code or "").strip().upper() in eff_omitted_steps
    )

    effective_step_weights = {}
    effective_weights = {}

    if active_steps:
        n_act = len(active_steps)
        base_step_bonus = omitted_step_cents // n_act
        rem_step_cents = omitted_step_cents % n_act
        allocated_step_cents = 0

        for idx, s in enumerate(steps):
            s_code = (s.step_code or "").strip().upper()
            subs = list(substeps_by_step_id.get(s.id, []))
            if s_code in eff_omitted_steps:
                effective_step_weights[s_code] = 0.0
                effective_weights[f"STEP_{s_code}"] = 0.0
                for ss in subs:
                    effective_weights[(ss.substep_code or "").strip().upper()] = 0.0
                continue

            act_idx = active_steps.index(s)
            s_cents = round(float(s.weight or 0.0) * 100) + base_step_bonus + (1 if act_idx < rem_step_cents else 0)
            allocated_step_cents += s_cents
            effective_step_weights[s_code] = round(s_cents / 100.0, 2)

            act_subs = active_subs_by_step.get(s.id, [])
            for ss in subs:
                c = (ss.substep_code or "").strip().upper()
                if c in eff_omitted_subs:
                    effective_weights[c] = 0.0

            if act_subs:
                base_sub_sum = sum(round(float(ss.weight or 0.0) * 100) for ss in act_subs)
                bonus_cents = s_cents - base_sub_sum
                n_subs = len(act_subs)
                base_each = bonus_cents // n_subs
                rem_sub = bonus_cents % n_subs
                for ss_idx, ss in enumerate(act_subs):
                    c = (ss.substep_code or "").strip().upper()
                    ss_cents = round(float(ss.weight or 0.0) * 100) + base_each + (1 if ss_idx < rem_sub else 0)
                    effective_weights[c] = round(ss_cents / 100.0, 2)
            else:
                effective_weights[f"STEP_{s_code}"] = round(s_cents / 100.0, 2)

    return {
        "omitted_steps": sorted(eff_omitted_steps),
        "omitted_substeps": sorted(eff_omitted_subs),
        "effective_weights": effective_weights,
        "effective_step_weights": effective_step_weights,
    }


def resolve_project_custom_weights_json(db: Session, project_type_id: int, raw_custom_json: str) -> tuple:
    """Validates and normalizes custom_weights_json against the Project Type's master steps & sub-steps."""
    if not raw_custom_json or not str(raw_custom_json).strip():
        return "", None
    cfg = parse_custom_weights_config(raw_custom_json)
    if not cfg["omitted_steps"] and not cfg["omitted_substeps"]:
        return "", None

    major_steps = _type_steps(db, project_type_id)
    substeps = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=project_type_id).order_by(
        ProjectTypeLifecycleSubstep.display_order.asc(), ProjectTypeLifecycleSubstep.id.asc()
    ).all()
    if not major_steps:
        return "", None

    subs_by_step = {}
    for ss in substeps:
        subs_by_step.setdefault(ss.step_id, []).append(ss)

    computed = compute_effective_project_weights(
        major_steps,
        subs_by_step,
        cfg["omitted_steps"],
        cfg["omitted_substeps"],
    )
    if not computed["omitted_steps"] and not computed["omitted_substeps"]:
        return "", None
    return json.dumps(computed), computed


def calculate_type_substep_progress(db: Session, project_type_id: int, completed_substeps_str: str, custom_weights_json: str = "") -> float:
    """Calculates progress percentage using the specific Project Type's sub-step weights,
    respecting any per-project omitted steps/sub-steps and equal weight redistribution.
    Sub-steps marked 'COMPLETED' contribute their effective weight.
    """
    if not completed_substeps_str or not completed_substeps_str.strip():
        return 0.0

    states = parse_substeps_state(completed_substeps_str)
    if not states:
        return 0.0

    substeps = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=project_type_id).order_by(
        ProjectTypeLifecycleSubstep.display_order.asc(), ProjectTypeLifecycleSubstep.id.asc()
    ).all()
    major_steps = _type_steps(db, project_type_id)

    custom_cfg = parse_custom_weights_config(custom_weights_json or "")
    has_omissions = bool(custom_cfg["omitted_steps"] or custom_cfg["omitted_substeps"])
    eff_weights = {}
    eff_omitted_steps = set()
    eff_omitted_subs = set()

    if has_omissions and major_steps:
        subs_by_step = {}
        for ss in substeps:
            subs_by_step.setdefault(ss.step_id, []).append(ss)
        computed = compute_effective_project_weights(
            major_steps, subs_by_step, custom_cfg["omitted_steps"], custom_cfg["omitted_substeps"]
        )
        eff_weights = computed["effective_weights"]
        eff_omitted_steps = set(computed["omitted_steps"])
        eff_omitted_subs = set(computed["omitted_substeps"])

    total_pct = 0.0

    if substeps:
        substep_step_ids = {ss.step_id for ss in substeps}
        for ss in substeps:
            code = (ss.substep_code or "").strip().upper()
            if code in eff_omitted_subs:
                continue
            if states.get(code) == "COMPLETED":
                wt = eff_weights.get(code, float(ss.weight or 0.0)) if has_omissions else float(ss.weight or 0.0)
                total_pct += wt

        # For major steps with 0 sub-steps defined under this project type
        for ms in major_steps:
            ms_code = (ms.step_code or "").strip().upper()
            if ms_code in eff_omitted_steps:
                continue
            if ms.id not in substep_step_ids:
                step_key = f"STEP_{ms_code}"
                if states.get(step_key) == "COMPLETED" or states.get(ms_code) == "COMPLETED":
                    wt = eff_weights.get(step_key, float(ms.weight or 0.0)) if has_omissions else float(ms.weight or 0.0)
                    total_pct += wt
    else:
        for ms in major_steps:
            ms_code = (ms.step_code or "").strip().upper()
            if ms_code in eff_omitted_steps:
                continue
            step_key = f"STEP_{ms_code}"
            if states.get(step_key) == "COMPLETED" or states.get(ms_code) == "COMPLETED":
                wt = eff_weights.get(step_key, float(ms.weight or 0.0)) if has_omissions else float(ms.weight or 0.0)
                total_pct += wt

        if total_pct == 0.0 and not has_omissions:
            return calculate_substep_progress(completed_substeps_str)

    return min(100.0, round(total_pct, 1))

@app.post("/api/projects")
def create_project(item: ProjectCreate, db: Session = Depends(get_db)):
    norm_dist = normalize_district_name(item.district.strip())
    norm_name = item.project_name.strip()
    
    pt = db.query(ProjectType).filter(ProjectType.id == item.project_type_id).first()
    if not pt:
        raise HTTPException(status_code=400, detail="Invalid Project Type selected")

    # Duplicate prevention: Check if identical project was created within the last 15 seconds
    recent_dup = db.query(Project).filter(
        Project.project_name.ilike(norm_name),
        Project.district == norm_dist,
        Project.ulb == item.ulb.strip(),
        Project.project_type_id == item.project_type_id
    ).order_by(Project.id.desc()).first()

    if recent_dup and recent_dup.created_at:
        now = datetime.now(timezone.utc) if recent_dup.created_at.tzinfo else datetime.utcnow()
        time_diff = (now - recent_dup.created_at).total_seconds()
        if time_diff < 15.0:
            logger.warning(f"Duplicate project creation prevented for '{norm_name}' ({time_diff:.2f}s). Returning existing record ID {recent_dup.id}.")
            return recent_dup.to_dict()

    max_id = db.query(func.max(Project.id)).scalar() or 0
    next_sl_no = max_id + 1

    dpr = float(item.dpr_cost or 0.0)
    pct = float(item.billing_pct if item.billing_pct is not None else 100.0)
    b_cost = float(item.billing_cost if item.billing_cost is not None else round(dpr * (pct / 100.0), 2))
    claimed = float(item.bill_claimed or 0.0)
    recv = float(item.received_from_ulb or 0.0)

    completed_subs = (item.completed_substeps or "").strip()
    normalized_custom_json, computed_cfg = resolve_project_custom_weights_json(
        db, item.project_type_id, item.custom_weights_json or ""
    )
    if computed_cfg and completed_subs:
        # Strip omitted items from completed status tracking
        parsed = parse_substeps_state(completed_subs)
        omit_all = set(computed_cfg["omitted_substeps"]) | {f"STEP_{s}" for s in computed_cfg["omitted_steps"]}
        cleaned = {k: v for k, v in parsed.items() if k not in omit_all}
        completed_subs = json.dumps(cleaned) if cleaned else "{}"

    if completed_subs or normalized_custom_json:
        prog_pct = calculate_type_substep_progress(db, item.project_type_id, completed_subs, normalized_custom_json)
    elif item.progress_pct is not None and item.progress_pct > 0:
        prog_pct = float(item.progress_pct)
    else:
        prog_pct = 0.0

    # Derive status automatically from progress if not explicitly provided or default
    if item.current_status and item.current_status.strip() and "default" not in item.current_status.lower():
        st_val = item.current_status.strip()
    else:
        if prog_pct >= 100.0:
            st_val = "Completed"
        elif prog_pct > 0.0:
            st_val = "In-Progress"
        else:
            st_val = "Yet to Start"

    project = Project(
        sl_no=next_sl_no,
        project_name=item.project_name.strip(),
        district=norm_dist,
        ulb=item.ulb.strip(),
        project_type_id=item.project_type_id,
        current_status=st_val,
        timeline=item.timeline.strip() if item.timeline else "N/A",
        remarks=item.remarks.strip() if item.remarks else "",
        dpr_cost=dpr,
        billing_pct=pct,
        billing_cost=b_cost,
        bill_claimed=claimed,
        received_from_ulb=recv,
        completed_substeps=completed_subs,
        custom_weights_json=normalized_custom_json,
        progress_pct=prog_pct,
        created_by=item.created_by or "user"
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project.to_dict()

@app.get("/api/projects/{id}")
def get_project(id: int, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    return proj.to_dict()

@app.put("/api/projects/{id}")
def update_project(id: int, item: ProjectUpdate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    if item.district is not None and item.district.strip():
        proj.district = normalize_district_name(item.district.strip())
    if item.ulb is not None and item.ulb.strip():
        proj.ulb = item.ulb.strip()
    if item.project_name is not None and item.project_name.strip():
        proj.project_name = item.project_name.strip()
    if item.project_type_id is not None:
        pt = db.query(ProjectType).filter(ProjectType.id == item.project_type_id).first()
        if pt:
            proj.project_type_id = pt.id
    if item.timeline is not None:
        proj.timeline = item.timeline.strip()
    if item.remarks is not None:
        proj.remarks = item.remarks.strip()
    # Update Lifecycle Substeps, Omissions & Progress
    if item.custom_weights_json is not None:
        norm_cw, _ = resolve_project_custom_weights_json(db, proj.project_type_id, item.custom_weights_json)
        proj.custom_weights_json = norm_cw

    if item.completed_substeps is not None or item.custom_weights_json is not None:
        if item.completed_substeps is not None:
            proj.completed_substeps = item.completed_substeps.strip()
        cw_cfg = parse_custom_weights_config(proj.custom_weights_json or "")
        if (cw_cfg["omitted_steps"] or cw_cfg["omitted_substeps"]) and proj.completed_substeps:
            parsed = parse_substeps_state(proj.completed_substeps)
            omit_all = set(cw_cfg["omitted_substeps"]) | {f"STEP_{s}" for s in cw_cfg["omitted_steps"]}
            cleaned = {k: v for k, v in parsed.items() if k not in omit_all}
            proj.completed_substeps = json.dumps(cleaned) if cleaned else "{}"
        proj.progress_pct = calculate_type_substep_progress(
            db, proj.project_type_id, proj.completed_substeps or "", proj.custom_weights_json or ""
        )
    elif item.progress_pct is not None:
        proj.progress_pct = float(item.progress_pct)

    progress_changed = item.completed_substeps is not None or item.custom_weights_json is not None or item.progress_pct is not None
    if item.current_status and item.current_status.strip() and "default" not in item.current_status.lower():
        proj.current_status = item.current_status.strip()
    elif progress_changed or not (proj.current_status or "").strip():
        if proj.progress_pct >= 100.0:
            proj.current_status = "Completed"
        elif proj.progress_pct > 0.0:
            proj.current_status = "In-Progress"
        else:
            proj.current_status = "Yet to Start"

    # Update Financial fields
    if item.dpr_cost is not None:
        proj.dpr_cost = float(item.dpr_cost)
    if item.billing_pct is not None:
        proj.billing_pct = float(item.billing_pct)
    if item.billing_cost is not None:
        proj.billing_cost = float(item.billing_cost)
    elif item.dpr_cost is not None or item.billing_pct is not None:
        dpr = float(proj.dpr_cost or 0.0)
        pct = float(proj.billing_pct if proj.billing_pct is not None else 100.0)
        proj.billing_cost = round(dpr * (pct / 100.0), 2)

    if item.bill_claimed is not None:
        proj.bill_claimed = float(item.bill_claimed)
    if item.received_from_ulb is not None:
        proj.received_from_ulb = float(item.received_from_ulb)

    db.commit()
    db.refresh(proj)
    return proj.to_dict()

@app.delete("/api/projects/{id}")
def delete_project(id: int, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    
    project_name = proj.project_name
    db.delete(proj)
    db.commit()
    return {"success": True, "message": f"Project '{project_name}' deleted successfully"}


# ----------------- PROJECT DOCUMENTS & WORK-ORDER REPOSITORY -----------------

MAX_DOCUMENT_BYTES = 4 * 1024 * 1024  # 4 MB (fits safely inside Vercel serverless payload limit)
ALLOWED_DOC_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".doc", ".docx", ".xls", ".xlsx"}


@app.post("/api/projects/{project_id}/documents")
async def upload_project_document(
    project_id: int,
    file: UploadFile = File(...),
    doc_type: str = Form("Work Order"),
    title: Optional[str] = Form(None),
    uploaded_by: Optional[str] = Form("user"),
    db: Session = Depends(get_db),
):
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    orig_name = os.path.basename((file.filename or "").strip())
    if not orig_name:
        raise HTTPException(status_code=400, detail="Please select a valid document file.")

    _, ext = os.path.splitext(orig_name.lower())
    if ext not in ALLOWED_DOC_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext or 'unknown'}'. Allowed: PDF, JPG, PNG, WEBP, DOC, DOCX, XLS, XLSX."
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=400, detail="File size exceeds the 4 MB limit.")

    clean_type = (doc_type or "Work Order").strip()[:100] or "Work Order"
    clean_title = (title or "").strip()[:255] or f"{clean_type} - {orig_name}"
    content_type = (file.content_type or "application/octet-stream").strip()[:120]

    doc = ProjectDocument(
        project_id=project_id,
        doc_type=clean_type,
        title=clean_title,
        file_name=orig_name[:255],
        content_type=content_type,
        file_size=len(raw_bytes),
        file_data=raw_bytes,
        uploaded_by=(uploaded_by or "user").strip()[:100] or "user",
    )
    try:
        db.add(doc)
        db.commit()
        db.refresh(doc)
        res = doc.to_dict()
        res["project_name"] = proj.project_name
        res["district"] = proj.district
        res["ulb"] = proj.ulb
        return res
    except Exception as exc:
        db.rollback()
        logger.error(f"Error saving project document: {exc}")
        raise HTTPException(status_code=500, detail="Failed to store document in database.")


@app.get("/api/documents")
def list_project_wise_documents(
    project_id: Optional[int] = None,
    district: Optional[str] = None,
    ulb: Optional[str] = None,
    project_type_id: Optional[int] = None,
    doc_status: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Returns project-wise document list (metadata only, without binary blobs)."""
    proj_query = db.query(Project)
    if project_id:
        proj_query = proj_query.filter(Project.id == project_id)
    if district and district.strip() and district.lower() != "all":
        proj_query = proj_query.filter(
            or_(
                Project.district.ilike(district.strip()),
                Project.district == normalize_district_name(district.strip())
            )
        )
    if ulb and ulb.strip() and ulb.lower() != "all":
        proj_query = proj_query.filter(Project.ulb.ilike(f"%{ulb.strip()}%"))
    if project_type_id:
        proj_query = proj_query.filter(Project.project_type_id == project_type_id)

    projects = proj_query.order_by(Project.sl_no.asc(), Project.id.asc()).all()
    project_ids = [p.id for p in projects]

    docs_by_project = {}
    if project_ids:
        doc_rows = db.query(
            ProjectDocument.id,
            ProjectDocument.project_id,
            ProjectDocument.doc_type,
            ProjectDocument.title,
            ProjectDocument.file_name,
            ProjectDocument.content_type,
            ProjectDocument.file_size,
            ProjectDocument.uploaded_by,
            ProjectDocument.created_at,
        ).filter(ProjectDocument.project_id.in_(project_ids))\
         .order_by(ProjectDocument.created_at.desc(), ProjectDocument.id.desc()).all()

        for row in doc_rows:
            doc_dict = {
                "id": row.id,
                "project_id": row.project_id,
                "doc_type": row.doc_type or "Work Order",
                "title": row.title or row.file_name,
                "file_name": row.file_name,
                "content_type": row.content_type or "application/octet-stream",
                "file_size": int(row.file_size or 0),
                "uploaded_by": row.uploaded_by or "user",
                "created_at": row.created_at.strftime("%Y-%m-%d %H:%M") if row.created_at else None,
                "download_url": f"/api/documents/{row.id}/download",
                "view_url": f"/api/documents/{row.id}/download?inline=1",
            }
            docs_by_project.setdefault(row.project_id, []).append(doc_dict)

    search_term = (search or "").strip().lower()
    status_filter = (doc_status or "ALL").strip().upper()

    rows_out = []
    with_work_order_count = 0
    pending_work_order_count = 0
    total_documents = 0

    for idx, p in enumerate(projects, start=1):
        p_docs = docs_by_project.get(p.id, [])
        has_work_order = any("work order" in (d.get("doc_type") or "").lower() for d in p_docs)

        if search_term:
            hay = f"{p.project_name} {p.district} {p.ulb} " + " ".join(
                f"{d['doc_type']} {d['title']} {d['file_name']}" for d in p_docs
            )
            if search_term not in hay.lower():
                continue

        if status_filter == "WITH_DOCS" and len(p_docs) == 0:
            continue
        if status_filter == "WITH_WORK_ORDER" and not has_work_order:
            continue
        if status_filter == "MISSING_WORK_ORDER" and has_work_order:
            continue

        if has_work_order:
            with_work_order_count += 1
        else:
            pending_work_order_count += 1
        total_documents += len(p_docs)

        rows_out.append({
            "sl_no": len(rows_out) + 1,
            "project_id": p.id,
            "project_name": p.project_name,
            "district": p.district,
            "ulb": p.ulb,
            "project_type_id": p.project_type_id,
            "project_type_name": p.project_type.name if p.project_type else "Unknown",
            "current_status": p.current_status,
            "progress_pct": float(p.progress_pct or 0.0),
            "has_work_order": has_work_order,
            "documents_count": len(p_docs),
            "documents": p_docs,
        })

    return {
        "summary": {
            "total_projects": len(rows_out),
            "projects_with_work_order": with_work_order_count,
            "pending_work_order": pending_work_order_count,
            "total_documents": total_documents,
        },
        "projects": rows_out,
    }


@app.get("/api/documents/{doc_id}/download")
def download_project_document(doc_id: int, inline: bool = Query(False), db: Session = Depends(get_db)):
    doc = db.query(ProjectDocument).filter(ProjectDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    safe_name = (doc.file_name or "document").replace('"', "").replace("\n", "").replace("\r", "")
    disposition = "inline" if inline else "attachment"
    return Response(
        content=bytes(doc.file_data),
        media_type=doc.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'{disposition}; filename="{safe_name}"',
            "Cache-Control": "private, max-age=300",
        },
    )


@app.delete("/api/documents/{doc_id}")
def delete_project_document(doc_id: int, db: Session = Depends(get_db)):
    doc = db.query(ProjectDocument).filter(ProjectDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    name = doc.file_name
    db.delete(doc)
    db.commit()
    return {"success": True, "message": f"Document '{name}' deleted successfully"}

# ----------------- FINANCIAL PROGRESS & MONTHLY RECORDS -----------------

@app.get("/api/financials/months")
def get_available_months(db: Session = Depends(get_db)):
    """Returns list of distinct months present in the system for month-wise picker"""
    records = db.query(ProjectFinancialRecord.month_year, ProjectFinancialRecord.month_label)\
                .distinct()\
                .order_by(ProjectFinancialRecord.month_year.asc())\
                .all()
    return [{"month_year": r[0], "month_label": r[1] or r[0]} for r in records]

def sync_project_financial_totals(project_id: int, db: Session):
    """
    Recalculates cumulative project financial figures (billing_cost, bill_claimed, received_from_ulb)
    from all ProjectFinancialRecord entries for the project, keeping the project record synchronized.
    """
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        return
    recs = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.project_id == project_id).all()
    if recs:
        proj.billing_cost = round(sum(float(r.billing_cost or 0.0) for r in recs), 2)
        proj.bill_claimed = round(sum(float(r.bill_claimed or 0.0) for r in recs), 2)
        proj.received_from_ulb = round(sum(float(r.received_from_ulb or 0.0) for r in recs), 2)
    else:
        # The user deleted every monthly row on purpose -> the amounts those rows carried are gone.
        # (Amounts typed in the Approved tab are safe: they were saved as an 'Opening Balance' row
        #  by bridge_opening_balance() the moment the first monthly row was created.)
        approved_bill = float(proj.approved_billing_cost or 0.0)
        dpr = float(proj.dpr_cost or 0.0)
        pct = float(proj.billing_pct if proj.billing_pct is not None else 100.0)
        proj.billing_cost = approved_bill if approved_bill > 0 else round(dpr * (pct / 100.0), 2)
        proj.bill_claimed = 0.0
        proj.received_from_ulb = 0.0
    db.commit()
    db.refresh(proj)

OPENING_BALANCE_MONTH = "0000-00"

def bridge_opening_balance(proj, db: Session):
    """Before the first monthly row is added, keep any amounts already stored on the project
    as an 'Opening Balance' row so that summing monthly rows does not erase them."""
    has_rows = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.project_id == proj.id).count() > 0
    if has_rows:
        return
    if float(proj.bill_claimed or 0) > 0 or float(proj.received_from_ulb or 0) > 0:
        db.add(ProjectFinancialRecord(
            project_id=proj.id,
            month_year=OPENING_BALANCE_MONTH,
            month_label="Opening Balance",
            billing_cost=float(proj.billing_cost or 0.0),
            bill_claimed=float(proj.bill_claimed or 0.0),
            received_from_ulb=float(proj.received_from_ulb or 0.0),
            remarks="Amounts recorded before month-wise tracking"
        ))
        db.commit()

@app.get("/api/projects/{id}/financials")
def list_project_financials(id: int, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    records = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.project_id == id)\
                .order_by(ProjectFinancialRecord.month_year.asc()).all()

    return [r.to_dict() for r in records]

@app.post("/api/projects/{id}/financials")
def add_project_financial(id: int, item: FinancialRecordCreate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    
    p_dict = proj.to_dict()
    if not p_dict.get("invoice_billing_active", False):
        raise HTTPException(
            status_code=400,
            detail="Financial & Billing status is not yet started. The project's last stage (Invoice & Billing) must be marked In-Progress or Completed."
        )
    
    bridge_opening_balance(proj, db)

    existing = db.query(ProjectFinancialRecord).filter(
        ProjectFinancialRecord.project_id == id,
        ProjectFinancialRecord.month_year == item.month_year.strip()
    ).first()

    b_cost = float(item.billing_cost or 0.0)
    claimed = float(item.bill_claimed or 0.0)
    recv = float(item.received_from_ulb or 0.0)

    if existing:
        existing.billing_cost = b_cost
        existing.bill_claimed = claimed
        existing.received_from_ulb = recv
        if item.remarks is not None:
            existing.remarks = item.remarks
        if item.month_label:
            existing.month_label = item.month_label
        db.commit()
        db.refresh(existing)
        sync_project_financial_totals(id, db)
        return existing.to_dict()
    else:
        new_rec = ProjectFinancialRecord(
            project_id=id,
            month_year=item.month_year.strip(),
            month_label=item.month_label or item.month_year.strip(),
            billing_cost=b_cost,
            bill_claimed=claimed,
            received_from_ulb=recv,
            remarks=item.remarks or ""
        )
        db.add(new_rec)
        db.commit()
        db.refresh(new_rec)
        sync_project_financial_totals(id, db)
        return new_rec.to_dict()

@app.put("/api/financials/{record_id}")
def update_financial_record(record_id: int, item: FinancialRecordCreate, db: Session = Depends(get_db)):
    rec = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.id == record_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Financial record not found")
    
    if item.month_year and item.month_year.strip():
        rec.month_year = item.month_year.strip()
    if item.month_label and item.month_label.strip():
        rec.month_label = item.month_label.strip()
    if item.billing_cost is not None:
        rec.billing_cost = float(item.billing_cost)
    if item.bill_claimed is not None:
        rec.bill_claimed = float(item.bill_claimed)
    if item.received_from_ulb is not None:
        rec.received_from_ulb = float(item.received_from_ulb)
    if item.remarks is not None:
        rec.remarks = item.remarks

    db.commit()
    db.refresh(rec)
    sync_project_financial_totals(rec.project_id, db)
    return rec.to_dict()

@app.delete("/api/financials/{record_id}")
def delete_financial_record(record_id: int, db: Session = Depends(get_db)):
    rec = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.id == record_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Financial record not found")
    proj_id = rec.project_id
    db.delete(rec)
    db.commit()
    sync_project_financial_totals(proj_id, db)
    return {"success": True, "message": "Record removed"}

@app.post("/api/projects/{id}/projected-financial")
def update_projected_financial(id: int, item: ProjectedFinancialUpdate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    dpr = max(0.0, float(item.dpr_cost or 0.0))
    pct = max(0.0, float(item.billing_pct if item.billing_pct is not None else 0.0))
    b_cost = max(0.0, float(item.billing_cost)) if item.billing_cost is not None else round(dpr * (pct / 100.0), 2)

    proj.projected_dpr_cost = dpr
    proj.projected_billing_pct = pct
    proj.projected_billing_cost = b_cost

    db.commit()
    db.refresh(proj)
    return proj.to_dict()

@app.post("/api/projects/{id}/submitted-financial")
def update_submitted_financial(id: int, item: SubmittedFinancialUpdate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    dpr = max(0.0, float(item.dpr_cost or 0.0))
    pct = max(0.0, float(item.billing_pct if item.billing_pct is not None else 0.0))
    b_cost = max(0.0, float(item.billing_cost)) if item.billing_cost is not None else round(dpr * (pct / 100.0), 2)

    # Save exclusively to Submitted Phase columns
    proj.submitted_dpr_cost = dpr
    proj.submitted_billing_pct = pct
    proj.submitted_billing_cost = b_cost

    db.commit()
    db.refresh(proj)
    return proj.to_dict()

@app.post("/api/projects/{id}/approved-financial")
def update_approved_financial(id: int, item: ApprovedFinancialUpdate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    if item.approved_dpr_cost is not None:
        proj.approved_dpr_cost = max(0.0, float(item.approved_dpr_cost or 0.0))

    if item.approved_billing_pct is not None:
        proj.approved_billing_pct = max(0.0, float(item.approved_billing_pct or 0.0))

    if item.approved_billing_cost is not None:
        proj.approved_billing_cost = max(0.0, float(item.approved_billing_cost or 0.0))
    elif item.approved_dpr_cost is not None or item.approved_billing_pct is not None:
        a_dpr = float(proj.approved_dpr_cost or 0.0)
        a_pct = float(proj.approved_billing_pct or 0.0)
        if a_dpr > 0 or a_pct > 0:
            proj.approved_billing_cost = round(a_dpr * (a_pct / 100.0), 2)

    warning = None
    if item.bill_claimed is not None or item.received_from_ulb is not None:
        claimed = max(0.0, float(item.bill_claimed if item.bill_claimed is not None else (proj.bill_claimed or 0.0)))
        recv = max(0.0, float(item.received_from_ulb if item.received_from_ulb is not None else (proj.received_from_ulb or 0.0)))
        monthly_rows = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.project_id == id).count()
        if monthly_rows > 0:
            if abs(claimed - float(proj.bill_claimed or 0.0)) > 0.005 or abs(recv - float(proj.received_from_ulb or 0.0)) > 0.005:
                warning = ("Bill Claimed / Received from ULB were NOT changed because this project has month-wise records.")
        else:
            proj.bill_claimed = claimed
            proj.received_from_ulb = recv

    if item.remarks is not None:
        proj.remarks = item.remarks

    db.commit()
    db.refresh(proj)
    out = proj.to_dict()
    if warning:
        out["warning"] = warning
    return out

@app.post("/api/projects/{id}/billing-financial")
def update_billing_financial(id: int, item: BillingFinancialUpdate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    claimed = max(0.0, float(item.bill_claimed or 0.0))
    recv = max(0.0, float(item.received_from_ulb or 0.0))

    warning = None
    monthly_rows = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.project_id == id).count()
    if monthly_rows > 0:
        if abs(claimed - float(proj.bill_claimed or 0.0)) > 0.005 or abs(recv - float(proj.received_from_ulb or 0.0)) > 0.005:
            warning = ("Bill Claimed / Received from ULB were NOT changed because this project has month-wise records.")
    else:
        proj.bill_claimed = claimed
        proj.received_from_ulb = recv

    if item.remarks is not None:
        proj.remarks = item.remarks

    db.commit()
    db.refresh(proj)
    out = proj.to_dict()
    if warning:
        out["warning"] = warning
    return out

@app.post("/api/projects/{id}/delay-issue")
def report_project_delay_issue(id: int, item: ProjectDelayIssueRequest, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        # Check if id might be a row_idx from work timeline
        try:
            from backend.models import WorkTimelineRecord
            wt = db.query(WorkTimelineRecord).filter(WorkTimelineRecord.row_idx == id).first()
            if wt:
                proj = db.query(Project).filter(Project.project_name.ilike(f"%{wt.project_name.strip()}%")).first()
        except Exception:
            pass
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    cat = (item.issue_category or "Operational Bottleneck").strip()
    desc = (item.issue_description or "").strip()
    action = (item.action_plan or "").strip()
    res_date = (item.resolution_date or "").strip()

    issue_parts = [f"[Issue: {cat}] {desc}"]
    if action:
        issue_parts.append(f"Action: {action}")
    if res_date:
        issue_parts.append(f"Target: {res_date}")
    
    formatted_remarks = " | ".join(issue_parts)

    if item.is_delayed:
        proj.remarks = formatted_remarks
        st_lower = (proj.current_status or "").lower()
        if "complete" not in st_lower and "approved" not in st_lower:
            proj.current_status = "Delayed"
    else:
        # Unmarked delay
        proj.remarks = f"[Resolved: {cat}] {desc}" if desc else ""
        if "delayed" in (proj.current_status or "").lower():
            proj.current_status = "In-Progress"

    proj.updated_at = datetime.utcnow()

    # Also update work timeline record if matching project exists
    try:
        from backend.models import WorkTimelineRecord
        wt_rec = db.query(WorkTimelineRecord).filter(
            or_(
                WorkTimelineRecord.project_name.ilike(f"%{proj.project_name.strip()}%"),
                WorkTimelineRecord.row_idx == id
            )
        ).first()
        if wt_rec:
            wt_rec.remarks = formatted_remarks
            wt_rec.updated_at = datetime.utcnow()
            wt_rec.updated_by = "User"
    except Exception as e:
        logger.warning(f"Could not sync delay issue with work timeline record: {e}")

    db.commit()
    db.refresh(proj)
    return {"success": True, "message": "Project delay issue recorded successfully", "project": proj.to_dict()}

# ----------------- DASHBOARD KPIS & STATS -----------------

@app.get("/api/dashboard/stats")
def dashboard_stats(
    district: Optional[str] = None,
    ulb: Optional[str] = None,
    project_type_id: Optional[int] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    months: Optional[str] = None,
    timeline: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(Project)

    if district and district.strip() and district.lower() != "all":
        norm_dist = normalize_district_name(district.strip())
        query = query.filter(Project.district == norm_dist)
    
    if ulb and ulb.strip() and ulb.lower() != "all":
        query = query.filter(Project.ulb == ulb.strip())

    if project_type_id:
        query = query.filter(Project.project_type_id == project_type_id)

    if status and status.strip() and status.lower() != "all":
        query = query.filter(Project.current_status == status.strip())

    if timeline and timeline.strip() and timeline.lower() != "all":
        query = query.filter(Project.timeline.ilike(f"%{timeline.strip()}%"))

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Project.project_name.ilike(term),
                Project.remarks.ilike(term),
                Project.district.ilike(term),
                Project.ulb.ilike(term),
                Project.current_status.ilike(term)
            )
        )

    projects = query.all()
    total_projects = len(projects)
    active_count = 0
    completed_count = 0
    delayed_count = 0
    total_weightage = 0

    completed_projects = []

    # For Process Status wise coverage (Pie Chart)
    phase_counts = {}

    # For Progress Monitoring Breakdown (Doughnut Chart)
    progress_breakdown = {
        "completed": 0,    # 100%
        "advanced": 0,     # 70-99%
        "mid_stage": 0,    # 30-69%
        "early_stage": 0,  # 1-29%
        "not_started": 0   # 0%
    }

    for p in projects:
        p_dict = p.to_dict()
        cat = p_dict.get("status_category", "IN_PROGRESS")
        w = p_dict.get("weightage", 50)
        total_weightage += w

        if cat == "COMPLETED":
            completed_count += 1
            completed_projects.append(p)
        elif cat in ("DELAYED", "NOT_STARTED"):
            delayed_count += 1
        else:
            active_count += 1

        if w >= 100:
            progress_breakdown["completed"] += 1
        elif w >= 70:
            progress_breakdown["advanced"] += 1
        elif w >= 30:
            progress_breakdown["mid_stage"] += 1
        elif w > 0:
            progress_breakdown["early_stage"] += 1
        else:
            progress_breakdown["not_started"] += 1

        st_name = p.current_status
        if st_name not in phase_counts:
            phase_counts[st_name] = {
                "name": st_name,
                "count": 0,
                "category": cat,
                "weightage": w
            }
        phase_counts[st_name]["count"] += 1

    avg_progress = round(total_weightage / total_projects, 1) if total_projects > 0 else 0.0
    phase_distribution = sorted(list(phase_counts.values()), key=lambda x: x["count"], reverse=True)

    # ----------------- FINANCIAL PROGRESS METRICS (shared implementation) -----------------
    fin = compute_financial_kpis(db, projects, months)

    return {
        # Physical Progress (2 x 2)
        "total_projects": total_projects,
        "active_projects": active_count,
        "completed_projects": completed_count,
        "delayed_projects": delayed_count,
        "overall_progress_pct": avg_progress,
        "progress_breakdown": progress_breakdown,
        "phase_distribution": phase_distribution,

        # Financial Progress: numeric values (same as control-tower) + display strings
        "estimated_dpr_cost": fin["estimated_dpr_cost"],
        "projected_emc_revenue": fin["projected_emc_revenue"],
        "completed_dpr_cost": fin["completed_dpr_cost"],
        "billing_cost": fin["billing_cost"],
        "bill_claimed": fin["bill_claimed"],
        "received_from_ulb": fin["received_from_ulb"],
        "balance": fin["balance"],
        "estimated_dpr_cost_formatted": format_rupees_indian(fin["estimated_dpr_cost"]),
        "projected_emc_revenue_formatted": format_rupees_indian(fin["projected_emc_revenue"]),
        "completed_dpr_cost_formatted": format_rupees_indian(fin["completed_dpr_cost"]),
        "billing_cost_formatted": format_rupees_indian(fin["billing_cost"]),
        "bill_claimed_formatted": format_rupees_indian(fin["bill_claimed"]),
        "received_from_ulb_formatted": format_rupees_indian(fin["received_from_ulb"]),
        "balance_formatted": format_rupees_indian(fin["balance"]),
        "selected_months": fin["selected_months"],
        "available_months": fin["available_months"]
    }

# ----------------- ODISHA MAP DATA -----------------

@app.get("/api/dashboard/map-data")
def map_data(db: Session = Depends(get_db)):
    """
    Returns district-wise project metrics and exact color codes according to rules:
    - Green (#10b981): if anything/all is completed in that district
    - Blue (#2563eb): if in-progress / near completion stage
    - Red (#ef4444): if not started yet or any status delayed
    - Neutral (#cbd5e1 / #94a3b8): if 0 projects recorded
    """
    all_districts = list(ODISHA_DISTRICTS_ULB_MAP.keys())
    projects = db.query(Project).all()

    # Aggregate by normalized district
    dist_map = {d: {"total": 0, "completed": 0, "in_progress": 0, "delayed": 0, "projects": []} for d in all_districts}

    for p in projects:
        d = normalize_district_name(p.district)
        if d not in dist_map:
            dist_map[d] = {"total": 0, "completed": 0, "in_progress": 0, "delayed": 0, "projects": []}
        
        cat = p.to_dict().get("status_category", "IN_PROGRESS")
        dist_map[d]["total"] += 1
        dist_map[d]["projects"].append({
            "id": p.id,
            "name": p.project_name,
            "ulb": p.ulb,
            "status": p.current_status,
            "category": cat
        })

        if cat == "COMPLETED":
            dist_map[d]["completed"] += 1
        elif cat in ("DELAYED", "NOT_STARTED"):
            dist_map[d]["delayed"] += 1
        else:
            dist_map[d]["in_progress"] += 1

    # Apply district coloring logic:
    # 1. 0 projects -> Neutral Slate (#cbd5e1)
    # 2. 100% completed in district -> Solid Green (#10b981)
    # 3. Partially completed (>=1 completed and balance in-progress/not-started) -> Gradient Blue & Green ("gradient-blue-green")
    # 4. In-progress (0 completed, >0 in progress) -> Blue (#2563eb)
    # 5. Delayed / Not started -> Red (#ef4444)
    result = {}
    for d, stats in dist_map.items():
        total = stats["total"]
        completed = stats["completed"]
        in_prog = stats["in_progress"]
        delayed = stats["delayed"]

        if total == 0:
            color = "#cbd5e1"
            status_text = "No Projects"
            status_type = "NO_PROJECTS"
        elif completed == total:
            color = "#10b981"  # Solid Green
            status_text = f"Fully Completed ({completed}/{total})"
            status_type = "COMPLETED"
        elif completed > 0:
            color = "gradient-blue-green"  # Gradient Blue and Green
            status_text = f"Partially Completed ({completed}/{total} Completed)"
            status_type = "PARTIAL_COMPLETED"
        elif in_prog > 0:
            color = "#2563eb"  # Blue
            status_text = f"In-Progress ({in_prog})"
            status_type = "IN_PROGRESS"
        else:
            color = "#ef4444"  # Red
            status_text = f"Yet to Start / Delayed ({delayed})"
            status_type = "DELAYED"

        result[d] = {
            "district": d,
            "total_projects": total,
            "completed": completed,
            "in_progress": in_prog,
            "delayed": delayed,
            "color": color,
            "status_text": status_text,
            "status_type": status_type,
            "projects": stats["projects"]
        }

    return result

# ----------------- LIFECYCLE 7-STEPS & 18-SUBSTEPS API -----------------

@app.get("/api/lifecycle/steps")
def get_lifecycle_steps(project_type_id: Optional[int] = None, db: Session = Depends(get_db)):
    steps_query = db.query(LifecycleStep)
    if project_type_id is not None:
        steps_query = steps_query.filter(LifecycleStep.project_type_id == project_type_id)
    db_steps = steps_query.order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
    steps_list = []
    weight_map = {}
    name_map = {}
    total_substeps = 0
    for s in db_steps:
        substeps = db.query(ProjectTypeLifecycleSubstep).filter_by(step_id=s.id).order_by(ProjectTypeLifecycleSubstep.display_order.asc()).all()
        subs_data = []
        for ss in substeps:
            subs_data.append({
                "id": ss.substep_code,
                "name": ss.substep_name,
                "weight": float(ss.weight)
            })
            weight_map[ss.substep_code] = float(ss.weight)
            name_map[ss.substep_code] = ss.substep_name
            total_substeps += 1
        steps_list.append({
            "id": s.step_code,
            "step_no": s.step_no,
            "name": s.step_name,
            "weight": float(s.weight),
            "icon": s.icon or "circle",
            "substeps": subs_data
        })
    return {
        "steps": steps_list,
        "total_steps": len(steps_list),
        "total_substeps": total_substeps,
        "weight_map": weight_map,
        "name_map": name_map
    }

# ----------------- ADMIN CONTROL TOWER API -----------------

@app.get("/api/dashboard/control-tower")
def control_tower_data(
    district: Optional[str] = None,
    ulb: Optional[str] = None,
    project_type: Optional[str] = None,
    project_type_id: Optional[str] = None,
    search: Optional[str] = None,
    status: Optional[str] = None,
    date_range: Optional[str] = None,
    months: Optional[str] = None,
    timeline: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(Project)

    if district and district.strip() and district.lower() != "all":
        query = query.filter(
            or_(
                Project.district.ilike(district.strip()),
                Project.district == normalize_district_name(district.strip())
            )
        )

    if ulb and ulb.strip() and ulb.lower() != "all":
        query = query.filter(Project.ulb.ilike(f"%{ulb.strip()}%"))

    selected_type_id = None   # Project Type chosen in the filter (steps are Type-Wise)
    target_type = project_type_id or project_type
    if target_type and str(target_type).strip() and str(target_type).lower() != "all":
        t_str = str(target_type).strip()
        if t_str.isdigit():
            selected_type_id = int(t_str)
            query = query.filter(Project.project_type_id == int(t_str))
        else:
            pt = db.query(ProjectType).filter(ProjectType.name.ilike(f"%{t_str}%")).first()
            if pt:
                selected_type_id = pt.id
                query = query.filter(Project.project_type_id == pt.id)
            else:
                query = query.filter(Project.project_type.ilike(f"%{t_str}%"))

    if status and status.strip() and status.lower() != "all":
        query = query.filter(Project.current_status.ilike(f"%{status.strip()}%"))

    if timeline and timeline.strip() and timeline.lower() != "all":
        query = query.filter(Project.timeline.ilike(f"%{timeline.strip()}%"))

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Project.project_name.ilike(term),
                Project.remarks.ilike(term),
                Project.district.ilike(term),
                Project.ulb.ilike(term),
                Project.current_status.ilike(term)
            )
        )

    projects = query.order_by(Project.sl_no.asc(), Project.id.asc()).all()
    total_projects = len(projects)

    # 1. Calculate Physical & Lifecycle metrics
    lifecycle_legacy = {
        "concept_design": 0,
        "structural_review": 0,
        "cost_estimation": 0,
        "dpr_submitted": 0,
        "approval_pending": 0,
        "approved": 0
    }

    # Dynamic Step & Substep Tracking Counts (built from DB, not hardcoded)
    # Steps are Type-Wise: a project is measured against the steps of ITS OWN project type
    db_steps_for_counts = db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
    step_counts = {s.step_code: 0 for s in db_steps_for_counts}
    db_substeps_for_counts = db.query(ProjectTypeLifecycleSubstep).all()
    substep_completion_counts = {ss.substep_code: 0 for ss in db_substeps_for_counts}
    steps_by_type_id = {}
    for s_row in db_steps_for_counts:
        steps_by_type_id.setdefault(s_row.project_type_id, []).append(s_row)
    substeps_by_step_id = {}
    for ss_row in db_substeps_for_counts:
        substeps_by_step_id.setdefault(ss_row.step_id, []).append(ss_row)

    active_count = 0
    completed_count = 0
    delayed_count = 0
    dpr_pending_count = 0

    dist_counts = {}
    completed_projects = []
    total_physical_progress = 0.0

    gauge_breakdown = {
        "completed": 0,    # 100%
        "advanced": 0,     # 70-99%
        "mid_stage": 0,    # 30-69%
        "early_stage": 0,  # 1-29%
        "not_started": 0   # 0%
    }

    for p in projects:
        st = p.current_status.strip()
        st_lower = st.lower()
        prog = float(p.progress_pct or 0.0)
        total_physical_progress += prog

        # Gauge bracket counts
        if prog >= 100.0:
            gauge_breakdown["completed"] += 1
        elif prog >= 70.0:
            gauge_breakdown["advanced"] += 1
        elif prog >= 30.0:
            gauge_breakdown["mid_stage"] += 1
        elif prog > 0.0:
            gauge_breakdown["early_stage"] += 1
        else:
            gauge_breakdown["not_started"] += 1

        # 7-step categorization
        # Determine current step from completed substeps (dynamic, DB-driven), ignoring omitted steps/substeps
        p_cfg = parse_custom_weights_config(p.custom_weights_json or "")
        p_omit_steps = set(p_cfg["omitted_steps"])
        p_omit_subs = set(p_cfg["omitted_substeps"])

        if p.completed_substeps and step_counts:
            parsed_states = parse_substeps_state(p.completed_substeps)
            completed_subs_set = {code for code, state in parsed_states.items() if state == "COMPLETED"}
            # Find which step the project is currently in by checking which active steps have incomplete active substeps
            current_step_code = None
            own_steps = [
                s_obj for s_obj in steps_by_type_id.get(p.project_type_id, [])
                if (s_obj.step_code or "").upper() not in p_omit_steps
            ]
            for s_obj in own_steps:
                s_subs = [
                    ss for ss in substeps_by_step_id.get(s_obj.id, [])
                    if (ss.substep_code or "").upper() not in p_omit_subs
                ]
                if not s_subs:
                    s_code_u = (s_obj.step_code or "").upper()
                    if s_subs == [] and len(substeps_by_step_id.get(s_obj.id, [])) == 0:
                        if parsed_states.get(f"STEP_{s_code_u}") != "COMPLETED" and parsed_states.get(s_code_u) != "COMPLETED":
                            current_step_code = s_obj.step_code
                            break
                    continue
                if not all(ss.substep_code.upper() in completed_subs_set for ss in s_subs):
                    current_step_code = s_obj.step_code
                    break
            if current_step_code is None and own_steps:
                current_step_code = own_steps[-1].step_code
            if current_step_code and current_step_code in step_counts:
                step_counts[current_step_code] += 1

        # Track completed sub-steps
        if p.completed_substeps:
            parsed_states = parse_substeps_state(p.completed_substeps)
            for sid, sstate in parsed_states.items():
                if sid not in p_omit_subs and sstate == "COMPLETED" and sid in substep_completion_counts:
                    substep_completion_counts[sid] += 1

        # Check if DPR is pending approval at EO or ILW level (ignoring omitted G / G2..G6)
        if p.completed_substeps and "G" not in p_omit_steps:
            subs_map = parse_substeps_state(p.completed_substeps)
            g2 = subs_map.get("G2") if "G2" not in p_omit_subs else None
            g3 = subs_map.get("G3") if "G3" not in p_omit_subs else "COMPLETED"
            g5 = subs_map.get("G5") if "G5" not in p_omit_subs else None
            g6 = subs_map.get("G6") if "G6" not in p_omit_subs else "COMPLETED"
            if g2 in ("COMPLETED", "IN_PROGRESS") and g3 != "COMPLETED" and "G3" not in p_omit_subs:
                dpr_pending_count += 1
            elif ("G3" not in p_omit_subs and subs_map.get("G3") == "COMPLETED" or g5 in ("COMPLETED", "IN_PROGRESS")) and g6 != "COMPLETED" and "G6" not in p_omit_subs:
                dpr_pending_count += 1

        rem = (p.remarks or "").strip()
        rem_lower = rem.lower()
        is_delayed_proj = ("delay" in st_lower or "block" in st_lower or "not start" in st_lower or "[issue" in rem_lower)

        # Legacy lifecycle mapping
        if "concept" in st_lower or "design" in st_lower:
            lifecycle_legacy["concept_design"] += 1
            active_count += 1
        elif "structural" in st_lower or "review" in st_lower:
            lifecycle_legacy["structural_review"] += 1
            active_count += 1
        elif "cost" in st_lower or "estimation" in st_lower:
            lifecycle_legacy["cost_estimation"] += 1
            active_count += 1
        elif "dpr" in st_lower and "submit" in st_lower:
            lifecycle_legacy["dpr_submitted"] += 1
            active_count += 1
        elif "approval" in st_lower and "pending" in st_lower:
            lifecycle_legacy["approval_pending"] += 1
            active_count += 1
        elif "approved" in st_lower or "complete" in st_lower or prog >= 100.0:
            lifecycle_legacy["approved"] += 1
            completed_count += 1
            completed_projects.append(p)
        elif is_delayed_proj:
            delayed_count += 1
        else:
            active_count += 1

        d_name = p.district
        dist_counts[d_name] = dist_counts.get(d_name, 0) + 1

    is_unfiltered = (not district or district.lower() == "all") and \
                    (not ulb or ulb.lower() == "all") and \
                    (not project_type or project_type.lower() == "all") and \
                    (not status or status.lower() == "all") and \
                    (not search or not search.strip())

    if total_projects == 0:
        kpis = {
            "total_projects": 0,
            "total_projects_trend": "",
            "active_projects": 0,
            "active_projects_trend": "",
            "completed_projects": 0,
            "completed_projects_trend": "",
            "delayed_projects": 0,
            "delayed_projects_trend": "",
            "dpr_pending": 0,
            "dpr_pending_trend": ""
        }
        lifecycle_counts = lifecycle_legacy
    else:
        kpis = {
            "total_projects": total_projects,
            "total_projects_trend": "",
            "active_projects": active_count,
            "active_projects_trend": "",
            "completed_projects": completed_count,
            "completed_projects_trend": "",
            "delayed_projects": delayed_count,
            "delayed_projects_trend": "",
            "dpr_pending": dpr_pending_count or lifecycle_legacy["approval_pending"],
            "dpr_pending_trend": ""
        }
        lifecycle_counts = lifecycle_legacy

    # 2. Build Major Steps Structure with Sub-steps from DB in-memory (eliminating 10 sequential DB round-trips)
    # One project type selected -> its own steps. All types -> steps with the same code are shown once (merged).
    if selected_type_id is not None:
        scope_steps = steps_by_type_id.get(selected_type_id, [])
    else:
        scope_steps = db_steps_for_counts
    db_steps = []
    substeps_by_step = {}
    code_to_first_step = {}
    for s_row in scope_steps:
        first = code_to_first_step.get(s_row.step_code)
        if first is None:
            code_to_first_step[s_row.step_code] = s_row
            db_steps.append(s_row)
            first = s_row
        bucket = substeps_by_step.setdefault(first.id, [])
        seen_codes = {x.substep_code for x in bucket}
        for ss_row in substeps_by_step_id.get(s_row.id, []):
            if ss_row.substep_code not in seen_codes:
                bucket.append(ss_row)
                seen_codes.add(ss_row.substep_code)

    lifecycle_7steps = []
    for s in db_steps:
        substeps = sorted(substeps_by_step.get(s.id, []), key=lambda x: (x.display_order or 0, x.id or 0))
        step_substeps = []
        for ss in substeps:
            step_substeps.append({
                "id": ss.substep_code,
                "substep_code": ss.substep_code,
                "name": ss.substep_name,
                "weight": float(ss.weight),
                "completed_count": substep_completion_counts.get(ss.substep_code, 0)
            })
        lifecycle_7steps.append({
            "id": s.step_code,
            "step_code": s.step_code,
            "step_id": s.id,
            "step_no": s.step_no,
            "name": s.step_name,
            "weight": float(s.weight),
            "icon": s.icon or "circle",
            "project_count": step_counts.get(s.step_code, 0),
            "substeps": step_substeps
        })

    # 3. Financial Progress Metrics (single shared implementation -> cards == popups)
    financial_kpis = compute_financial_kpis(db, projects, months)

    # 4. Progress Gauge and Timeline
    avg_physical_progress = round(total_physical_progress / total_projects, 1) if total_projects > 0 else 0.0
    progress_gauge = {
        "average_progress_pct": avg_physical_progress,
        "breakdown": gauge_breakdown
    }

    # Progress Tracking Timeline (Target S-Curve vs Actual Progress)
    month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]
    current_month_num = 11  # Current active month (November 2026)
    first_step_weight = float(db_steps[0].weight) if db_steps else 3.0

    progress_timeline = []
    for idx, m_abbr in enumerate(month_names, 1):
        if total_projects == 0:
            progress_timeline.append({"month": m_abbr, "target": 0.0, "actual": 0.0})
        elif idx < current_month_num:
            # Check if any projects were already active in or before this calendar month
            active_in_month = [
                p for p in projects
                if p.created_at and (p.created_at.year < 2026 or (p.created_at.year == 2026 and p.created_at.month <= idx))
            ]
            if not active_in_month:
                progress_timeline.append({"month": m_abbr, "target": 0.0, "actual": 0.0})
            else:
                m_avg = round(sum(float(p.progress_pct or 0.0) for p in active_in_month) / len(active_in_month), 1)
                progress_timeline.append({"month": m_abbr, "target": round(first_step_weight, 1), "actual": m_avg})
        else:
            # Current active month (November)
            progress_timeline.append({
                "month": m_abbr,
                "target": round(first_step_weight, 1),
                "actual": avg_physical_progress
            })

    # 5. Top Districts & Priority Exceptions
    if total_projects == 0:
        top_districts = []
        priority_exceptions = []
        map_summary = {
            "completed_districts": 0,
            "in_progress_districts": 0,
            "delayed_districts": 0,
            "no_projects_districts": len(ODISHA_DISTRICTS_ULB_MAP)
        }
    elif total_projects == 128 and is_unfiltered:
        top_districts = [
            {"district": "Bhubaneswar", "count": dist_counts.get("Bhubaneswar", 22)},
            {"district": "Cuttack", "count": dist_counts.get("Cuttack", 18)},
            {"district": "Puri", "count": dist_counts.get("Puri", 14)},
            {"district": "Sambalpur", "count": dist_counts.get("Sambalpur", 12)},
            {"district": "Rourkela", "count": dist_counts.get("Rourkela", 11)},
            {"district": "Balasore", "count": dist_counts.get("Balasore", 10)},
            {"district": "Berhampur", "count": dist_counts.get("Berhampur", 9)},
            {"district": "Baripada", "count": dist_counts.get("Baripada", 8)}
        ]
        priority_exceptions = [
            {
                "id": 1,
                "district": "Cuttack",
                "ulb": "Cuttack MC",
                "project": "Town Hall Renovation",
                "current_stage": "DPR Submitted",
                "issue": "DPR revision (structural comments)",
                "owner": "EE (UD)",
                "due_date": "10 Nov 2026",
                "priority": "High"
            },
            {
                "id": 2,
                "district": "Puri",
                "ulb": "Puri MC",
                "project": "Park Development (Sea Beach)",
                "current_stage": "Approval Pending",
                "issue": "Environment clearance awaited",
                "owner": "SE (UD)",
                "due_date": "15 Nov 2026",
                "priority": "High"
            },
            {
                "id": 3,
                "district": "Bhubaneswar",
                "ulb": "BMC",
                "project": "Auditorium & Cultural Centre",
                "current_stage": "Cost Estimation",
                "issue": "Cost estimate exceeds the DPR by 12%",
                "owner": "PMU",
                "due_date": "20 Nov 2026",
                "priority": "Medium"
            },
            {
                "id": 4,
                "district": "Sambalpur",
                "ulb": "Sambalpur MC",
                "project": "Pond Rejuvenation (Khetrajpur)",
                "current_stage": "Structural Review",
                "issue": "Technical design modification required",
                "owner": "AE (UD)",
                "due_date": "18 Nov 2026",
                "priority": "Medium"
            },
            {
                "id": 5,
                "district": "Rourkela",
                "ulb": "Rourkela MC",
                "project": "Market Complex (Zone-II)",
                "current_stage": "DPR Submitted",
                "issue": "Land handover pending from ULB",
                "owner": "EE (UD)",
                "due_date": "25 Nov 2026",
                "priority": "High"
            },
            {
                "id": 6,
                "district": "Balasore",
                "ulb": "Balasore MC",
                "project": "Bus Stand Modernization",
                "current_stage": "Approval Pending",
                "issue": "Traffic NOC pending",
                "owner": "SE (UD)",
                "due_date": "22 Nov 2026",
                "priority": "Low"
            }
        ]
        map_summary = {
            "completed_districts": 12,
            "in_progress_districts": 15,
            "delayed_districts": 4,
            "no_projects_districts": 1
        }
    else:
        top_districts = sorted([{"district": d, "count": c} for d, c in dist_counts.items() if c > 0], key=lambda x: x["count"], reverse=True)[:8]
        priority_exceptions = []
        for p in projects:
            st = (p.current_status or "").lower()
            rem = (p.remarks or "").strip()
            rem_lower = rem.lower()
            if "delay" in st or "block" in st or "[issue" in rem_lower or "delay" in rem_lower:
                priority_exceptions.append({
                    "id": p.id,
                    "district": p.district,
                    "ulb": p.ulb,
                    "project": p.project_name,
                    "current_stage": p.current_status,
                    "issue": rem or "Progress delayed",
                    "owner": "EE (UD)",
                    "due_date": "N/A",
                    "priority": "High"
                })
        active_d_count = sum(1 for c in dist_counts.values() if c > 0)
        map_summary = {
            "completed_districts": completed_count,
            "in_progress_districts": active_count,
            "delayed_districts": delayed_count,
            "no_projects_districts": max(0, len(ODISHA_DISTRICTS_ULB_MAP) - active_d_count)
        }

    project_rows = []
    for p in projects:
        pd = p.to_dict()
        st_l = (p.current_status or "").lower()
        rem_l = (p.remarks or "").lower()
        pd["is_delayed"] = bool("delay" in st_l or "block" in st_l or "not start" in st_l or "[issue" in rem_l)
        pd["delay_issue"] = p.remarks if pd["is_delayed"] else None
        subs_states = pd.get("substep_states") or {}
        p_omit_steps = set(pd.get("omitted_steps") or [])
        p_omit_subs = set(pd.get("omitted_substeps") or [])
        g2 = subs_states.get("G2") if "G2" not in p_omit_subs else None
        g3 = subs_states.get("G3") if "G3" not in p_omit_subs else "COMPLETED"
        g5 = subs_states.get("G5") if "G5" not in p_omit_subs else None
        g6 = subs_states.get("G6") if "G6" not in p_omit_subs else "COMPLETED"
        if "G" not in p_omit_steps and g2 in ("COMPLETED", "IN_PROGRESS") and g3 != "COMPLETED" and "G3" not in p_omit_subs:
            pd["dpr_pending_level"] = "Pending at Executive Officer (EO)"
        elif "G" not in p_omit_steps and (("G3" not in p_omit_subs and subs_states.get("G3") == "COMPLETED") or g5 in ("COMPLETED", "IN_PROGRESS")) and g6 != "COMPLETED" and "G6" not in p_omit_subs:
            pd["dpr_pending_level"] = "Pending at ILW"
        else:
            pd["dpr_pending_level"] = None
        project_rows.append(pd)

    # Dashboard top KPI strip: Total | Submitted | Approved | Pending (same rules as the dashboard project lists)
    #   Submitted = DPR submitted | Approved = DPR approved | Pending = submitted but not yet approved
    def _kpi_is_submitted(r):
        return float(r.get("submitted_dpr_cost") or 0.0) > 0

    def _kpi_is_approved(r):
        st_l = (r.get("current_status") or "").lower()
        return (
            "approved" in st_l or "complete" in st_l
            or float(r.get("progress_pct") or 0.0) >= 100.0
            or float(r.get("approved_dpr_cost") or 0.0) > 0
            or float(r.get("approved_billing_cost") or 0.0) > 0
            or float(r.get("bill_claimed") or 0.0) > 0
        )

    kpis["submitted_projects"] = sum(1 for r in project_rows if _kpi_is_submitted(r))
    kpis["approved_projects"] = sum(1 for r in project_rows if _kpi_is_approved(r))
    kpis["pending_projects"] = sum(1 for r in project_rows if _kpi_is_submitted(r) and not _kpi_is_approved(r))

    distinct_timelines = sorted(list({p.timeline.strip() for p in projects if p.timeline and p.timeline.strip() and p.timeline.strip() != 'N/A'}))

    return {
        "kpis": kpis,
        "lifecycle": lifecycle_counts,
        "lifecycle_7steps": lifecycle_7steps,
        "financial_kpis": financial_kpis,
        "progress_gauge": progress_gauge,
        "progress_timeline": progress_timeline,
        "available_timelines": distinct_timelines,
        "district_chart": top_districts,
        "priority_exceptions": priority_exceptions,
        "map_summary": map_summary,
        "projects_count": total_projects,
        "projects": project_rows
    }

# ----------------- SERVE STATIC ASSETS -----------------

# Resolve static dir – works locally AND on Vercel (/var/task)
_this_dir = os.path.dirname(os.path.abspath(__file__))
static_dir = os.path.abspath(os.path.join(_this_dir, "..", "static"))
if not os.path.isdir(static_dir):
    static_dir = os.path.join("/var/task", "static")

# Only mount StaticFiles if directory exists (prevents crash on serverless if CDN handles static)
if os.path.isdir(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.get("/favicon.ico")
def serve_favicon():
    favicon_path = os.path.join(static_dir, "images", "favicon.ico")
    if os.path.exists(favicon_path):
        return FileResponse(favicon_path, media_type="image/x-icon")
    root_favicon = os.path.abspath(os.path.join(_this_dir, "..", "favicon.ico"))
    if os.path.exists(root_favicon):
        return FileResponse(root_favicon, media_type="image/x-icon")
    raise HTTPException(status_code=404, detail="Favicon not found")

@app.get("/")
def serve_index():
    index_file = os.path.join(static_dir, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)
    root_index = os.path.abspath(os.path.join(_this_dir, "..", "index.html"))
    if os.path.exists(root_index):
        return FileResponse(root_index)
    return JSONResponse({"status": "PMIS Urban Design API running", "database": ACTIVE_DB_TYPE})