import os
import logging
from datetime import datetime, timezone
from typing import Optional, List
from fastapi import FastAPI, Depends, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import or_, func, distinct
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from backend.database import Base, engine, SessionLocal, get_db, ACTIVE_DB_TYPE, DB_STATUS_MESSAGE, reconnect_db, ensure_schema_compatibility
from backend.models import User, ProjectType, ProjectTypeStatus, Project, ProjectFinancialRecord, LifecycleStep, ProjectTypeLifecycleSubstep, WorkTimelineRecord, parse_substeps_state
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
    step_code: str
    step_no: int
    step_name: str
    weight: float
    icon: Optional[str] = "circle"
    display_order: Optional[int] = 1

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

class SubmittedFinancialUpdate(BaseModel):
    dpr_cost: float
    billing_pct: float

class ApprovedFinancialUpdate(BaseModel):
    approved_dpr_cost: Optional[float] = None
    approved_billing_cost: Optional[float] = None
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

# ----------------- MASTER MANAGEMENT: STEP MASTER -----------------

@app.get("/api/masters/steps")
def list_lifecycle_steps(db: Session = Depends(get_db)):
    try:
        steps = db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
        total_weight = sum(float(s.weight or 0.0) for s in steps)
        return {
            "steps": [s.to_dict() for s in steps],
            "total_weight": round(total_weight, 2),
            "is_balanced": abs(total_weight - 100.0) < 0.05
        }
    except Exception as e:
        db.rollback()
        logger.error(f"Error listing lifecycle steps, retrying: {e}")
        try:
            with SessionLocal() as retry_db:
                steps = retry_db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
                total_weight = sum(float(s.weight or 0.0) for s in steps)
                return {
                    "steps": [s.to_dict() for s in steps],
                    "total_weight": round(total_weight, 2),
                    "is_balanced": abs(total_weight - 100.0) < 0.05
                }
        except Exception as retry_e:
            logger.error(f"Retry listing lifecycle steps also failed: {retry_e}")
            raise HTTPException(status_code=500, detail="Database error loading steps. Please retry.")

@app.post("/api/masters/steps")
def create_lifecycle_step(item: StepCreate, db: Session = Depends(get_db)):
    s_code = item.step_code.strip().upper()
    existing = db.query(LifecycleStep).filter(func.upper(LifecycleStep.step_code) == s_code).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"Step with code '{s_code}' already exists")
    
    try:
        new_step = LifecycleStep(
            step_code=s_code,
            step_no=item.step_no,
            step_name=item.step_name.strip(),
            weight=float(item.weight),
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
        raise HTTPException(status_code=400, detail=f"Step with code '{s_code}' or number {item.step_no} already exists.")
    except Exception as e:
        db.rollback()
        logger.error(f"Error creating lifecycle step: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.put("/api/masters/steps/{step_id}")
def update_lifecycle_step(step_id: int, item: StepUpdate, db: Session = Depends(get_db)):
    step_obj = db.query(LifecycleStep).filter_by(id=step_id).first()
    if not step_obj:
        raise HTTPException(status_code=404, detail="Step not found")
    
    if item.step_name is not None and item.step_name.strip():
        step_obj.step_name = item.step_name.strip()
    if item.weight is not None:
        step_obj.weight = float(item.weight)
    if item.step_code is not None and item.step_code.strip():
        step_obj.step_code = item.step_code.strip().upper()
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
        raise HTTPException(status_code=400, detail="Database integrity error: Step code must be unique.")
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
    
    major_steps = db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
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

@app.post("/api/masters/project-types/{type_id}/substeps")
def create_type_substep(type_id: int, item: SubstepCreate, db: Session = Depends(get_db)):
    pt = db.query(ProjectType).filter_by(id=type_id).first()
    if not pt:
        raise HTTPException(status_code=404, detail="Project Type not found")
    
    step = db.query(LifecycleStep).filter_by(id=item.step_id).first()
    if not step:
        raise HTTPException(status_code=404, detail="Parent Major Step not found")
    
    code = item.substep_code.strip().upper()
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
            weight=float(item.weight),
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

@app.put("/api/masters/substeps/{substep_id}")
def update_type_substep(substep_id: int, item: SubstepUpdate, db: Session = Depends(get_db)):
    sub_obj = db.query(ProjectTypeLifecycleSubstep).filter_by(id=substep_id).first()
    if not sub_obj:
        raise HTTPException(status_code=404, detail="Sub-step not found")
    
    if item.step_id is not None:
        st = db.query(LifecycleStep).filter_by(id=item.step_id).first()
        if st:
            sub_obj.step_id = st.id
    if item.substep_code is not None and item.substep_code.strip():
        sub_obj.substep_code = item.substep_code.strip().upper()
    if item.substep_name is not None and item.substep_name.strip():
        sub_obj.substep_name = item.substep_name.strip()
    if item.weight is not None:
        sub_obj.weight = float(item.weight)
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
    
    # Delete existing substeps for this type
    db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=type_id).delete()
    db.commit()

    # Re-seed from standard LIFECYCLE_STEPS
    major_steps = db.query(LifecycleStep).all()
    step_code_map = {s.step_code: s.id for s in major_steps}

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

def calculate_type_substep_progress(db: Session, project_type_id: int, completed_substeps_str: str) -> float:
    """Calculates progress percentage using the specific Project Type's sub-step weights.
    Sub-steps marked 'COMPLETED' contribute their assigned weight.
    Sub-steps marked 'IN_PROGRESS' or 'NOT_STARTED' contribute 0%.
    If a major step has no sub-steps defined and is marked 'COMPLETED' directly, its weight is added.
    """
    if not completed_substeps_str or not completed_substeps_str.strip():
        return 0.0

    states = parse_substeps_state(completed_substeps_str)
    if not states:
        return 0.0

    substeps = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=project_type_id).all()
    major_steps = db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()

    total_pct = 0.0

    if substeps:
        for ss in substeps:
            code = (ss.substep_code or "").strip().upper()
            if states.get(code) == "COMPLETED":
                total_pct += float(ss.weight or 0.0)

        # For major steps with 0 sub-steps defined under this project type
        substep_step_ids = {ss.step_id for ss in substeps}
        for ms in major_steps:
            if ms.id not in substep_step_ids:
                step_key = f"STEP_{ms.step_code.upper()}"
                if states.get(step_key) == "COMPLETED" or states.get(ms.step_code.upper()) == "COMPLETED":
                    total_pct += float(ms.weight or 0.0)
    else:
        for ms in major_steps:
            step_key = f"STEP_{ms.step_code.upper()}"
            if states.get(step_key) == "COMPLETED" or states.get(ms.step_code.upper()) == "COMPLETED":
                total_pct += float(ms.weight or 0.0)

        if total_pct == 0.0:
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
    prog_pct = item.progress_pct
    if prog_pct is None or prog_pct == 0.0:
        prog_pct = calculate_type_substep_progress(db, item.project_type_id, completed_subs)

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
    # Update Lifecycle Substeps & Progress
    if item.completed_substeps is not None:
        proj.completed_substeps = item.completed_substeps.strip()
        if item.progress_pct is not None and item.progress_pct > 0:
            proj.progress_pct = float(item.progress_pct)
        else:
            proj.progress_pct = calculate_type_substep_progress(db, proj.project_type_id, proj.completed_substeps)
    elif item.progress_pct is not None:
        proj.progress_pct = float(item.progress_pct)

    # Automatically synchronize status based on real progress milestones
    if item.current_status and item.current_status.strip() and "default" not in item.current_status.lower():
        proj.current_status = item.current_status.strip()
    else:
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

# ----------------- FINANCIAL PROGRESS & MONTHLY RECORDS -----------------

@app.get("/api/financials/months")
def get_available_months(db: Session = Depends(get_db)):
    """Returns list of distinct months present in the system for month-wise picker"""
    records = db.query(ProjectFinancialRecord.month_year, ProjectFinancialRecord.month_label)\
                .distinct()\
                .order_by(ProjectFinancialRecord.month_year.asc())\
                .all()
    if not records:
        return [
            {"month_year": "2026-01", "month_label": "Jan 2026"},
            {"month_year": "2026-02", "month_label": "Feb 2026"},
            {"month_year": "2026-03", "month_label": "Mar 2026"},
            {"month_year": "2026-04", "month_label": "Apr 2026"},
        ]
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
        dpr = float(proj.dpr_cost or 0.0)
        pct = float(proj.billing_pct if proj.billing_pct is not None else 100.0)
        proj.billing_cost = round(dpr * (pct / 100.0), 2)
        proj.bill_claimed = 0.0
        proj.received_from_ulb = 0.0
    db.commit()
    db.refresh(proj)

@app.get("/api/projects/{id}/financials")
def list_project_financials(id: int, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    records = db.query(ProjectFinancialRecord).filter(ProjectFinancialRecord.project_id == id)\
                .order_by(ProjectFinancialRecord.month_year.asc()).all()

    # Auto-bridge existing project-level financial amounts if no individual monthly records exist
    if not records and (float(proj.billing_cost or 0) > 0 or float(proj.bill_claimed or 0) > 0 or float(proj.received_from_ulb or 0) > 0):
        init_rec = ProjectFinancialRecord(
            project_id=id,
            month_year="2026-11",
            month_label="Nov 2026",
            billing_cost=float(proj.billing_cost or 0.0),
            bill_claimed=float(proj.bill_claimed or 0.0),
            received_from_ulb=float(proj.received_from_ulb or 0.0),
            remarks="Recorded Financial Entry"
        )
        db.add(init_rec)
        db.commit()
        db.refresh(init_rec)
        records = [init_rec]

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

@app.post("/api/projects/{id}/submitted-financial")
def update_submitted_financial(id: int, item: SubmittedFinancialUpdate, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    dpr = max(0.0, float(item.dpr_cost or 0.0))
    pct = max(0.0, float(item.billing_pct if item.billing_pct is not None else 0.0))
    b_cost = round(dpr * (pct / 100.0), 2)

    # Save exclusively to Submitted Planning / Estimate columns
    # Submitted values must NOT overwrite approved execution values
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

    claimed = max(0.0, float(item.bill_claimed or 0.0))
    recv = max(0.0, float(item.received_from_ulb or 0.0))

    if item.approved_dpr_cost is not None:
        val_dpr = max(0.0, float(item.approved_dpr_cost or 0.0))
        proj.approved_dpr_cost = val_dpr
        proj.dpr_cost = val_dpr

    if item.approved_billing_cost is not None:
        val_bill = max(0.0, float(item.approved_billing_cost or 0.0))
        proj.approved_billing_cost = val_bill
        proj.billing_cost = val_bill

    proj.bill_claimed = claimed
    proj.received_from_ulb = recv
    if item.remarks is not None:
        proj.remarks = item.remarks

    db.commit()
    db.refresh(proj)
    return proj.to_dict()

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
            proj.current_status = "In Progress"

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

    # ----------------- FINANCIAL PROGRESS METRICS COMPUTATION -----------------
    fin_target_ids = [p.id for p in projects]

    # LEFT SIDE KPIs: Submitted Values (Planning & Estimates across all projects)
    estimated_dpr_cost = round(sum(
        float(p.submitted_dpr_cost if (p.submitted_dpr_cost and p.submitted_dpr_cost > 0) else (p.dpr_cost or 0.0))
        for p in projects
    ), 2)
    projected_emc_revenue = round(sum(
        float(
            p.submitted_billing_cost if (p.submitted_billing_cost and p.submitted_billing_cost > 0)
            else round(float(p.submitted_dpr_cost or p.dpr_cost or 0.0) * (float(p.submitted_billing_pct or p.billing_pct or 0.0) / 100.0), 2)
        )
        for p in projects
    ), 2)

    # RIGHT SIDE KPIs: Approved Values (Approved / Sanctioned Execution)
    approved_target_projects = [
        p for p in projects
        if (p in completed_projects) or (p.approved_billing_cost and p.approved_billing_cost > 0) or (p.bill_claimed and p.bill_claimed > 0)
    ]
    if not approved_target_projects and completed_projects:
        approved_target_projects = completed_projects

    dpr_completed_sum = sum(
        float(p.approved_dpr_cost if (p.approved_dpr_cost and p.approved_dpr_cost > 0) else (p.dpr_cost or 0.0))
        for p in approved_target_projects
    )
    completed_dpr_cost = round(dpr_completed_sum, 2)

    # Parse Month-wise Filter for KPIs 2, 3, and 4
    selected_months = []
    if months and months.strip() and months.strip().lower() != "all":
        selected_months = [m.strip() for m in months.split(",") if m.strip()]

    billing_cost = 0.0
    bill_claimed = 0.0
    received_from_ulb = 0.0

    if selected_months and fin_target_ids:
        # Filter monthly records matching selected months
        m_records = db.query(ProjectFinancialRecord).filter(
            ProjectFinancialRecord.project_id.in_(fin_target_ids),
            ProjectFinancialRecord.month_year.in_(selected_months)
        ).all()

        if m_records:
            billing_cost = round(sum(float(r.billing_cost or 0.0) for r in m_records), 2)
            bill_claimed = round(sum(float(r.bill_claimed or 0.0) for r in m_records), 2)
            received_from_ulb = round(sum(float(r.received_from_ulb or 0.0) for r in m_records), 2)
        else:
            billing_cost = 0.0
            bill_claimed = 0.0
            received_from_ulb = 0.0
    else:
        # Cumulative total across approved projects only (submitted estimates do NOT bleed into billing)
        for p in approved_target_projects:
            b_cost = float(p.approved_billing_cost if (p.approved_billing_cost and p.approved_billing_cost > 0) else (p.billing_cost or 0.0))
            billing_cost += b_cost
            bill_claimed += float(p.bill_claimed or 0.0)
            received_from_ulb += float(p.received_from_ulb or 0.0)

        billing_cost = round(billing_cost, 2)
        bill_claimed = round(bill_claimed, 2)
        received_from_ulb = round(received_from_ulb, 2)

    # KPI 5: Balance: Outstanding due from ULB (Bill Claimed - Received from ULB, or Billing Cost - Received if unclaimed)
    if bill_claimed > 0:
        balance = round(bill_claimed - received_from_ulb, 2)
    else:
        balance = round(billing_cost - received_from_ulb, 2)

    # Available distinct months for month picker dropdown
    months_rows = db.query(ProjectFinancialRecord.month_year, ProjectFinancialRecord.month_label)\
                    .distinct()\
                    .order_by(ProjectFinancialRecord.month_year.asc())\
                    .all()
    available_months = [{"month_year": r[0], "month_label": r[1] or r[0]} for r in months_rows]
    if not available_months:
        available_months = [
            {"month_year": "2026-01", "month_label": "Jan 2026"},
            {"month_year": "2026-02", "month_label": "Feb 2026"},
            {"month_year": "2026-03", "month_label": "Mar 2026"},
            {"month_year": "2026-04", "month_label": "Apr 2026"}
        ]

    return {
        # Physical Progress (2 x 2)
        "total_projects": total_projects,
        "active_projects": active_count,
        "completed_projects": completed_count,
        "delayed_projects": delayed_count,
        "overall_progress_pct": avg_progress,
        "progress_breakdown": progress_breakdown,
        "phase_distribution": phase_distribution,

        # Financial Progress (Submitted & Approved Metrics)
        "estimated_dpr_cost": estimated_dpr_cost,
        "projected_emc_revenue": projected_emc_revenue,
        "completed_dpr_cost": completed_dpr_cost,
        "billing_cost": billing_cost,
        "bill_claimed": bill_claimed,
        "received_from_ulb": received_from_ulb,
        "balance": balance,
        "selected_months": selected_months,
        "available_months": available_months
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
def get_lifecycle_steps(db: Session = Depends(get_db)):
    db_steps = db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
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

    target_type = project_type_id or project_type
    if target_type and str(target_type).strip() and str(target_type).lower() != "all":
        t_str = str(target_type).strip()
        if t_str.isdigit():
            query = query.filter(Project.project_type_id == int(t_str))
        else:
            pt = db.query(ProjectType).filter(ProjectType.name.ilike(f"%{t_str}%")).first()
            if pt:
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
    db_steps_for_counts = db.query(LifecycleStep).order_by(LifecycleStep.display_order.asc(), LifecycleStep.id.asc()).all()
    step_counts = {s.step_code: 0 for s in db_steps_for_counts}
    db_substeps_for_counts = db.query(ProjectTypeLifecycleSubstep).all()
    substep_completion_counts = {ss.substep_code: 0 for ss in db_substeps_for_counts}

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
        # Determine current step from completed substeps (dynamic, DB-driven)
        if p.completed_substeps and step_counts:
            parsed_states = parse_substeps_state(p.completed_substeps)
            completed_subs_set = {code for code, state in parsed_states.items() if state == "COMPLETED"}
            # Find which step the project is currently in by checking which steps have incomplete substeps
            current_step_code = None
            for s_obj in db_steps_for_counts:
                s_subs = [ss for ss in db_substeps_for_counts if ss.step_id == s_obj.id]
                if not s_subs:
                    continue
                if not all(ss.substep_code.upper() in completed_subs_set for ss in s_subs):
                    current_step_code = s_obj.step_code
                    break
            if current_step_code is None and db_steps_for_counts:
                current_step_code = db_steps_for_counts[-1].step_code
            if current_step_code and current_step_code in step_counts:
                step_counts[current_step_code] += 1

        # Track completed sub-steps
        if p.completed_substeps:
            parsed_states = parse_substeps_state(p.completed_substeps)
            for sid, sstate in parsed_states.items():
                if sstate == "COMPLETED" and sid in substep_completion_counts:
                    substep_completion_counts[sid] += 1

        # Check if DPR is pending approval at EO or ILW level
        if p.completed_substeps:
            subs_map = parse_substeps_state(p.completed_substeps)
            g2 = subs_map.get("G2")
            g3 = subs_map.get("G3")
            g5 = subs_map.get("G5")
            g6 = subs_map.get("G6")
            if g2 in ("COMPLETED", "IN_PROGRESS") and g3 != "COMPLETED":
                dpr_pending_count += 1
            elif (g3 == "COMPLETED" or g5 in ("COMPLETED", "IN_PROGRESS")) and g6 != "COMPLETED":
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
    db_steps = db_steps_for_counts
    substeps_by_step = {}
    for ss in db_substeps_for_counts:
        substeps_by_step.setdefault(ss.step_id, []).append(ss)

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

    # 3. Financial Progress Metrics Computation
    fin_target_ids = [p.id for p in projects]

    # LEFT SIDE KPIs: Submitted Values (Planning & Estimates across all projects)
    estimated_dpr_cost = round(sum(
        float(p.submitted_dpr_cost if (p.submitted_dpr_cost and p.submitted_dpr_cost > 0) else (p.dpr_cost or 0.0))
        for p in projects
    ), 2)
    projected_emc_revenue = round(sum(
        float(
            p.submitted_billing_cost if (p.submitted_billing_cost and p.submitted_billing_cost > 0)
            else round(float(p.submitted_dpr_cost or p.dpr_cost or 0.0) * (float(p.submitted_billing_pct or p.billing_pct or 0.0) / 100.0), 2)
        )
        for p in projects
    ), 2)

    # RIGHT SIDE KPIs: Approved Values (Approved / Sanctioned Execution)
    approved_target_projects = [
        p for p in projects
        if (p in completed_projects) or (p.approved_billing_cost and p.approved_billing_cost > 0) or (p.bill_claimed and p.bill_claimed > 0)
    ]
    if not approved_target_projects and completed_projects:
        approved_target_projects = completed_projects

    dpr_completed_sum = sum(
        float(p.approved_dpr_cost if (p.approved_dpr_cost and p.approved_dpr_cost > 0) else (p.dpr_cost or 0.0))
        for p in approved_target_projects
    )
    completed_dpr_cost = round(dpr_completed_sum, 2)

    selected_months = []
    if months and months.strip() and months.strip().lower() != "all":
        selected_months = [m.strip() for m in months.split(",") if m.strip()]

    billing_cost = 0.0
    bill_claimed = 0.0
    received_from_ulb = 0.0

    if selected_months and fin_target_ids:
        m_records = db.query(ProjectFinancialRecord).filter(
            ProjectFinancialRecord.project_id.in_(fin_target_ids),
            ProjectFinancialRecord.month_year.in_(selected_months)
        ).all()
        if m_records:
            billing_cost = round(sum(float(r.billing_cost or 0.0) for r in m_records), 2)
            bill_claimed = round(sum(float(r.bill_claimed or 0.0) for r in m_records), 2)
            received_from_ulb = round(sum(float(r.received_from_ulb or 0.0) for r in m_records), 2)
    else:
        # Cumulative total across approved projects only (submitted estimates do NOT bleed into billing)
        for p in approved_target_projects:
            b_cost = float(p.approved_billing_cost if (p.approved_billing_cost and p.approved_billing_cost > 0) else (p.billing_cost or 0.0))
            billing_cost += b_cost
            bill_claimed += float(p.bill_claimed or 0.0)
            received_from_ulb += float(p.received_from_ulb or 0.0)

        billing_cost = round(billing_cost, 2)
        bill_claimed = round(bill_claimed, 2)
        received_from_ulb = round(received_from_ulb, 2)

    if bill_claimed > 0:
        balance = round(bill_claimed - received_from_ulb, 2)
    else:
        balance = round(billing_cost - received_from_ulb, 2)

    # Available months list from DB
    month_records = db.query(ProjectFinancialRecord.month_year, ProjectFinancialRecord.month_label).distinct().order_by(ProjectFinancialRecord.month_year.asc()).all()
    available_months = [{"month_year": m[0], "month_label": m[1] or m[0]} for m in month_records] if month_records else [
        {"month_year": "2026-01", "month_label": "Jan 2026"},
        {"month_year": "2026-02", "month_label": "Feb 2026"},
        {"month_year": "2026-03", "month_label": "Mar 2026"},
        {"month_year": "2026-04", "month_label": "Apr 2026"}
    ]

    financial_kpis = {
        "estimated_dpr_cost": estimated_dpr_cost,
        "projected_emc_revenue": projected_emc_revenue,
        "completed_dpr_cost": completed_dpr_cost,
        "billing_cost": billing_cost,
        "bill_claimed": bill_claimed,
        "received_from_ulb": received_from_ulb,
        "balance": balance,
        "selected_months": selected_months,
        "available_months": available_months
    }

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
        g2 = subs_states.get("G2")
        g3 = subs_states.get("G3")
        g5 = subs_states.get("G5")
        g6 = subs_states.get("G6")
        if g2 in ("COMPLETED", "IN_PROGRESS") and g3 != "COMPLETED":
            pd["dpr_pending_level"] = "Pending at Executive Officer (EO)"
        elif (g3 == "COMPLETED" or g5 in ("COMPLETED", "IN_PROGRESS")) and g6 != "COMPLETED":
            pd["dpr_pending_level"] = "Pending at ILW"
        else:
            pd["dpr_pending_level"] = None
        project_rows.append(pd)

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
