from datetime import datetime
import json
from sqlalchemy import Column, Integer, String, Text, DateTime, Float, ForeignKey, Index, LargeBinary
from sqlalchemy.orm import relationship
from backend.database import Base

def parse_substeps_state(raw_str: str) -> dict:
    """
    Parses sub-step status string.
    Supports:
      1. JSON string: '{"A1": "COMPLETED", "A2": "IN_PROGRESS"}'
      2. Legacy comma-separated codes: 'A1,A2' (all mapped to 'COMPLETED')
    Returns: {CODE: STATUS} with uppercase status e.g. 'COMPLETED', 'IN_PROGRESS', 'NOT_STARTED'
    """
    if not raw_str or not raw_str.strip():
        return {}
    s = raw_str.strip()
    if s.startswith("{") and s.endswith("}"):
        try:
            parsed = json.loads(s)
            if isinstance(parsed, dict):
                return {str(k).strip().upper(): str(v).strip().upper() for k, v in parsed.items()}
        except Exception:
            pass
    # Legacy comma-separated fallback
    return {c.strip().upper(): "COMPLETED" for c in s.split(",") if c and c.strip()}


def parse_custom_weights_config(raw_str: str) -> dict:
    """
    Parses per-project step/sub-step omission & redistributed weight config JSON.
    Returns dict with keys: omitted_steps (list), omitted_substeps (list),
    effective_weights (dict code->float), effective_step_weights (dict step_code->float).
    """
    default = {
        "omitted_steps": [],
        "omitted_substeps": [],
        "effective_weights": {},
        "effective_step_weights": {},
    }
    if not raw_str or not str(raw_str).strip():
        return default
    try:
        parsed = json.loads(str(raw_str).strip())
        if isinstance(parsed, dict):
            return {
                "omitted_steps": [str(x).strip().upper() for x in (parsed.get("omitted_steps") or []) if str(x).strip()],
                "omitted_substeps": [str(x).strip().upper() for x in (parsed.get("omitted_substeps") or []) if str(x).strip()],
                "effective_weights": {
                    str(k).strip().upper(): float(v)
                    for k, v in (parsed.get("effective_weights") or {}).items()
                    if str(k).strip()
                },
                "effective_step_weights": {
                    str(k).strip().upper(): float(v)
                    for k, v in (parsed.get("effective_step_weights") or {}).items()
                    if str(k).strip()
                },
            }
    except Exception:
        pass
    return default

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, index=True, nullable=False)
    password = Column(String(100), nullable=False)
    role = Column(String(20), nullable=False)  # 'admin' or 'user'
    full_name = Column(String(100), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "username": self.username,
            "role": self.role,
            "full_name": self.full_name,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }

class ProjectType(Base):
    __tablename__ = "project_types"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    description = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    statuses = relationship("ProjectTypeStatus", back_populates="project_type", cascade="all, delete-orphan", lazy="selectin")
    projects = relationship("Project", back_populates="project_type")
    lifecycle_substeps = relationship("ProjectTypeLifecycleSubstep", back_populates="project_type", cascade="all, delete-orphan", lazy="selectin")
    lifecycle_steps = relationship("LifecycleStep", back_populates="project_type", cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description or "",
            "statuses_count": len(self.statuses) if self.statuses else 0,
            "substeps_count": len(self.lifecycle_substeps) if self.lifecycle_substeps else 0,
            "projects_count": len(self.projects) if self.projects else 0,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }

class ProjectTypeStatus(Base):
    __tablename__ = "project_type_statuses"

    id = Column(Integer, primary_key=True, index=True)
    project_type_id = Column(Integer, ForeignKey("project_types.id", ondelete="CASCADE"), nullable=False)
    status_name = Column(String(100), nullable=False)
    category = Column(String(30), nullable=False, default="IN_PROGRESS")  # COMPLETED, IN_PROGRESS, DELAYED, NOT_STARTED
    weightage = Column(Integer, default=0) # Progress weightage % (0-100)
    color_code = Column(String(20), nullable=True, default="#2563eb") # Hex color or badge type
    display_order = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

    project_type = relationship("ProjectType", back_populates="statuses")

    def to_dict(self):
        return {
            "id": self.id,
            "project_type_id": self.project_type_id,
            "project_type_name": self.project_type.name if self.project_type else None,
            "status_name": self.status_name,
            "category": self.category,
            "weightage": self.weightage if self.weightage is not None else (100 if self.category == "COMPLETED" else 0 if self.category == "NOT_STARTED" else 50),
            "color_code": self.color_code or ("#10b981" if self.category == "COMPLETED" else "#ef4444" if self.category in ("DELAYED", "NOT_STARTED") else "#2563eb"),
            "display_order": self.display_order,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }

class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    sl_no = Column(Integer, nullable=True)
    project_name = Column(String(200), nullable=False, index=True)
    district = Column(String(100), nullable=False, index=True)
    ulb = Column(String(150), nullable=False, index=True)
    project_type_id = Column(Integer, ForeignKey("project_types.id"), nullable=False)
    current_status = Column(String(100), nullable=False)
    timeline = Column(String(100), nullable=True)
    remarks = Column(Text, nullable=True)
    created_by = Column(String(50), default="user")

    # Financial Progress Fields (4 independent phases)
    dpr_cost = Column(Float, default=0.0)             # Legacy baseline DPR Cost
    billing_pct = Column(Float, default=100.0)        # Legacy baseline billing %
    billing_cost = Column(Float, default=0.0)         # Legacy baseline Billing Cost
    bill_claimed = Column(Float, default=0.0)         # Billing Phase: Bill Claimed
    received_from_ulb = Column(Float, default=0.0)    # Billing Phase: Received from ULB

    # Phase 1: Projected Financial Estimates (Independent)
    projected_dpr_cost = Column(Float, default=0.0)
    projected_billing_pct = Column(Float, default=0.0)
    projected_billing_cost = Column(Float, default=0.0)

    # Phase 2: Submitted Financial Estimates (Independent)
    submitted_dpr_cost = Column(Float, default=0.0)
    submitted_billing_pct = Column(Float, default=0.0)
    submitted_billing_cost = Column(Float, default=0.0)

    # Phase 3: Approved Financial Execution (Independent)
    approved_dpr_cost = Column(Float, default=0.0)
    approved_billing_pct = Column(Float, default=0.0)
    approved_billing_cost = Column(Float, default=0.0)

    # 7-Step & Sub-step Lifecycle Tracking with 3-state statuses (YET_TO_START, IN_PROGRESS, COMPLETED)
    completed_substeps = Column(Text, default="")        # JSON string e.g. {"A1": "COMPLETED", "A2": "IN_PROGRESS"}
    custom_weights_json = Column(Text, default="")       # JSON string storing omitted steps/substeps & redistributed weights
    progress_pct = Column(Float, default=0.0)            # 0.0% to 100.0% calculated from completed sub-steps

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    project_type = relationship("ProjectType", back_populates="projects", lazy="joined")
    financial_records = relationship("ProjectFinancialRecord", back_populates="project", cascade="all, delete-orphan", order_by="ProjectFinancialRecord.month_year.asc()", lazy="selectin")
    documents = relationship("ProjectDocument", back_populates="project", cascade="all, delete-orphan")

    def to_dict(self):
        # Determine status category and progress weightage from project type status mapping if available
        category = "IN_PROGRESS"
        weightage = 50
        if self.project_type and self.project_type.statuses:
            for st in self.project_type.statuses:
                if st.status_name.strip().lower() == self.current_status.strip().lower():
                    category = st.category
                    weightage = st.weightage if st.weightage is not None else (100 if category == "COMPLETED" else 0 if category == "NOT_STARTED" else 50)
                    break
        else:
            lower_st = self.current_status.strip().lower()
            if "complete" in lower_st or "finished" in lower_st or "inaugurated" in lower_st:
                category = "COMPLETED"
                weightage = 100
            elif "delay" in lower_st or "halt" in lower_st or "pending" in lower_st:
                category = "DELAYED"
                weightage = 25
            elif "not start" in lower_st:
                category = "NOT_STARTED"
                weightage = 0
            else:
                category = "IN_PROGRESS"
                weightage = 50

        dpr = float(self.dpr_cost or 0.0)
        b_pct = float(self.billing_pct if self.billing_pct is not None else 100.0)
        # Avoid legacy milestone default of 80% overriding actual fee weightage
        if b_pct == 80.0:
            if self.submitted_billing_pct and 0 < float(self.submitted_billing_pct) < 50:
                b_pct = round(float(self.submitted_billing_pct), 2)
            elif (self.approved_billing_cost and self.approved_billing_cost > 0) and ((self.approved_dpr_cost and self.approved_dpr_cost > 0) or dpr > 0):
                ref_dpr = float(self.approved_dpr_cost if (self.approved_dpr_cost and self.approved_dpr_cost > 0) else dpr)
                b_pct = round((float(self.approved_billing_cost) / ref_dpr) * 100.0, 2)
            elif (self.billing_cost and self.billing_cost > 0) and dpr > 0:
                b_pct = round((float(self.billing_cost) / dpr) * 100.0, 2)

        # Calculated billing cost if not explicitly saved
        b_cost = float(self.billing_cost if (self.billing_cost is not None and self.billing_cost > 0) else round(dpr * (b_pct / 100.0), 2))
        claimed = float(self.bill_claimed or 0.0)
        received = float(self.received_from_ulb or 0.0)
        # Billing Balance = strictly Bill Claimed - Received from ULB (no cross-phase fallback)
        balance = round(claimed - received, 2)

        raw_subs = self.completed_substeps or ""
        substep_states = parse_substeps_state(raw_subs)
        custom_cfg = parse_custom_weights_config(self.custom_weights_json or "")

        # Check if last stage (Invoice & Billing / Step I / I1 & I2) is marked IN_PROGRESS or COMPLETED
        invoice_billing_active = False
        if float(self.progress_pct if self.progress_pct is not None else (weightage if weightage is not None else 0.0)) >= 100.0:
            invoice_billing_active = True
        elif category == "COMPLETED":
            invoice_billing_active = True
        else:
            for k, v in substep_states.items():
                uk = k.upper().strip()
                uv = (v or "").upper().strip()
                if (uk.startswith("I") or "INVOICE" in uk or "BILLING" in uk) and uv in ("IN_PROGRESS", "COMPLETED"):
                    invoice_billing_active = True
                    break

        return {
            "id": self.id,
            "sl_no": self.sl_no or self.id,
            "project_name": self.project_name,
            "district": self.district,
            "ulb": self.ulb,
            "project_type_id": self.project_type_id,
            "project_type_name": self.project_type.name if self.project_type else "Unknown",
            "current_status": self.current_status,
            "status_category": category,
            "weightage": weightage,
            "progress_pct": float(self.progress_pct if self.progress_pct is not None else (weightage if weightage is not None else 0.0)),
            "completed_substeps": raw_subs,
            "substep_states": substep_states,
            "custom_weights_json": self.custom_weights_json or "",
            "omitted_steps": custom_cfg["omitted_steps"],
            "omitted_substeps": custom_cfg["omitted_substeps"],
            "effective_weights": custom_cfg["effective_weights"],
            "effective_step_weights": custom_cfg["effective_step_weights"],
            "invoice_billing_active": invoice_billing_active,
            "timeline": self.timeline or "N/A",
            "remarks": self.remarks or "",
            "dpr_cost": dpr,
            "billing_pct": b_pct,
            "billing_cost": b_cost,
            "projected_dpr_cost": float(self.projected_dpr_cost or 0.0),
            "projected_billing_pct": float(self.projected_billing_pct or 0.0),
            "projected_billing_cost": float(self.projected_billing_cost or 0.0),
            "submitted_dpr_cost": float(self.submitted_dpr_cost or 0.0),
            "submitted_billing_pct": float(self.submitted_billing_pct or 0.0),
            "submitted_billing_cost": float(self.submitted_billing_cost or 0.0),
            "approved_dpr_cost": float(self.approved_dpr_cost or 0.0),
            "approved_billing_pct": float(self.approved_billing_pct or 0.0),
            "approved_billing_cost": float(self.approved_billing_cost or 0.0),
            "bill_claimed": claimed,
            "received_from_ulb": received,
            "balance": balance,
            "monthly_records_count": len(self.financial_records) if self.financial_records else 0,
            "created_by": self.created_by or "user",
            "created_at": self.created_at.strftime("%Y-%m-%d %H:%M") if self.created_at else None,
            "updated_at": self.updated_at.strftime("%Y-%m-%d %H:%M") if self.updated_at else None
        }

class ProjectFinancialRecord(Base):
    __tablename__ = "project_financial_records"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    month_year = Column(String(7), nullable=False, index=True) # e.g. "2026-01"
    month_label = Column(String(20), nullable=True)            # e.g. "Jan 2026"
    billing_cost = Column(Float, default=0.0)
    bill_claimed = Column(Float, default=0.0)
    received_from_ulb = Column(Float, default=0.0)
    remarks = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    project = relationship("Project", back_populates="financial_records")

    def to_dict(self):
        b_cost = float(self.billing_cost or 0.0)
        claimed = float(self.bill_claimed or 0.0)
        return {
            "id": self.id,
            "project_id": self.project_id,
            "project_name": self.project.project_name if self.project else "",
            "month_year": self.month_year,
            "month_label": self.month_label or self.month_year,
            "billing_cost": b_cost,
            "bill_claimed": claimed,
            "received_from_ulb": float(self.received_from_ulb or 0.0),
            "balance": round(claimed - float(self.received_from_ulb or 0.0), 2) if claimed > 0 else round(b_cost - float(self.received_from_ulb or 0.0), 2),
            "remarks": self.remarks or ""
        }


class ProjectDocument(Base):
    __tablename__ = "project_documents"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    doc_type = Column(String(100), nullable=False, default="Work Order")
    title = Column(String(255), nullable=False)
    file_name = Column(String(255), nullable=False)
    content_type = Column(String(120), nullable=False, default="application/octet-stream")
    file_size = Column(Integer, nullable=False, default=0)
    file_data = Column(LargeBinary, nullable=False)
    uploaded_by = Column(String(100), nullable=True, default="user")
    created_at = Column(DateTime, default=datetime.utcnow)

    project = relationship("Project", back_populates="documents")

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "doc_type": self.doc_type or "Work Order",
            "title": self.title or self.file_name,
            "file_name": self.file_name,
            "content_type": self.content_type or "application/octet-stream",
            "file_size": int(self.file_size or 0),
            "uploaded_by": self.uploaded_by or "user",
            "created_at": self.created_at.strftime("%Y-%m-%d %H:%M") if self.created_at else None,
            "download_url": f"/api/documents/{self.id}/download",
            "view_url": f"/api/documents/{self.id}/download?inline=1",
        }

class LifecycleStep(Base):
    __tablename__ = "lifecycle_steps"
    # Steps are Type-Wise: every Project Type owns its own steps, so a step code ("A", "B"...) is
    # unique only inside one Project Type (not globally).
    __table_args__ = (
        Index("uq_lifecycle_steps_type_code", "project_type_id", "step_code", unique=True),
    )

    id = Column(Integer, primary_key=True, index=True)
    project_type_id = Column(Integer, ForeignKey("project_types.id", ondelete="CASCADE"), nullable=True, index=True)
    step_code = Column(String(10), nullable=False, index=True)               # "A", "B", "C"...
    step_no = Column(Integer, nullable=False)                                # 1, 2, 3...
    step_name = Column(String(200), nullable=False)                          # "Feasibility & Concept Design"
    weight = Column(Float, nullable=False, default=10.0)                     # Step weightage % (e.g. 20.0)
    icon = Column(String(50), default="circle")                              # "pen-tool", "file-text", etc.
    display_order = Column(Integer, default=1)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    project_type = relationship("ProjectType", back_populates="lifecycle_steps")
    substeps = relationship("ProjectTypeLifecycleSubstep", back_populates="step", cascade="all, delete-orphan", order_by="ProjectTypeLifecycleSubstep.display_order.asc()")

    def to_dict(self):
        return {
            "id": self.id,
            "project_type_id": self.project_type_id,
            "step_code": self.step_code,
            "step_no": self.step_no,
            "step_name": self.step_name,
            "weight": float(self.weight),
            "icon": self.icon or "circle",
            "display_order": self.display_order,
            "substeps_count": len(self.substeps) if self.substeps else 0,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }

class ProjectTypeLifecycleSubstep(Base):
    __tablename__ = "project_type_lifecycle_substeps"

    id = Column(Integer, primary_key=True, index=True)
    project_type_id = Column(Integer, ForeignKey("project_types.id", ondelete="CASCADE"), nullable=False, index=True)
    step_id = Column(Integer, ForeignKey("lifecycle_steps.id", ondelete="CASCADE"), nullable=False, index=True)
    substep_code = Column(String(20), nullable=False, index=True)            # "A1", "A2", "B1"...
    substep_name = Column(String(250), nullable=False)                       # "Topographical & Drone Site Survey"
    weight = Column(Float, nullable=False, default=5.0)                      # Substep weight % towards project total (e.g. 5.0)
    display_order = Column(Integer, default=1)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    project_type = relationship("ProjectType", back_populates="lifecycle_substeps")
    step = relationship("LifecycleStep", back_populates="substeps")

    def to_dict(self):
        return {
            "id": self.id,
            "project_type_id": self.project_type_id,
            "project_type_name": self.project_type.name if self.project_type else None,
            "step_id": self.step_id,
            "step_code": self.step.step_code if self.step else None,
            "step_no": self.step.step_no if self.step else None,
            "step_name": self.step.step_name if self.step else None,
            "substep_code": self.substep_code,
            "substep_name": self.substep_name,
            "weight": float(self.weight),
            "display_order": self.display_order,
            "created_at": self.created_at.isoformat() if self.created_at else None
        }

class WorkTimelineRecord(Base):
    __tablename__ = "work_timeline_records"

    id = Column(Integer, primary_key=True, index=True)
    row_idx = Column(Integer, unique=True, index=True, nullable=False)
    ulb_sl = Column(Integer, nullable=True)
    district = Column(String(100), nullable=False)
    ulb = Column(String(100), nullable=False)
    proj_sl = Column(String(50), nullable=True)
    project_name = Column(String(255), nullable=False)
    arch_mandays = Column(String(100), nullable=True)
    struct_mandays = Column(String(100), nullable=True)
    mep_mandays = Column(String(100), nullable=True)
    est_mandays = Column(String(100), nullable=True)
    dpr_submission = Column(String(100), nullable=True)
    approval_month = Column(String(100), nullable=True)
    billing_month = Column(String(100), nullable=True)
    remarks = Column(Text, nullable=True)
    updated_by = Column(String(100), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "row_idx": self.row_idx,
            "ulb_sl": self.ulb_sl,
            "district": self.district,
            "ulb": self.ulb,
            "proj_sl": self.proj_sl,
            "project_name": self.project_name,
            "arch_mandays": self.arch_mandays,
            "struct_mandays": self.struct_mandays,
            "mep_mandays": self.mep_mandays,
            "est_mandays": self.est_mandays,
            "dpr_submission": self.dpr_submission,
            "approval_month": self.approval_month,
            "billing_month": self.billing_month,
            "remarks": self.remarks or "",
            "updated_by": self.updated_by or "",
            "updated_at": self.updated_at.isoformat() if self.updated_at else None
        }