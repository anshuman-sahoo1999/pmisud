"""
PMIS Urban Design - Type-Wise Masters & Lifecycle Verification Tests
Comprehensive test suite verifying:
1. Project Type Master: Create, Edit/Update, Delete
2. Step Master: Create, Edit/Update, Delete, Live Weight Balance
3. Type-Wise Sub-steps Master: Grouping, Create, Edit/Update, Delete, Reset to Standard Template
4. Dynamic Project Progress Calculation against custom Sub-steps
5. Control Tower Financial Metrics Retention
"""
from backend.database import SessionLocal, engine, Base
from backend.models import (
    User, ProjectType, ProjectTypeStatus, Project, ProjectFinancialRecord,
    LifecycleStep, ProjectTypeLifecycleSubstep
)
from backend.data_seeder import seed_initial_data
from backend.app import (
    list_project_types,
    create_project_type,
    update_project_type,
    delete_project_type,
    list_lifecycle_steps,
    create_lifecycle_step,
    update_lifecycle_step,
    delete_lifecycle_step,
    get_type_substeps,
    create_type_substep,
    update_type_substep,
    delete_type_substep,
    reset_type_substeps_to_default,
    create_project,
    update_project,
    delete_project,
    control_tower_data,
    ProjectTypeCreate,
    ProjectTypeUpdate,
    StepCreate,
    StepUpdate,
    SubstepCreate,
    SubstepUpdate,
    ProjectCreate,
    ProjectUpdate
)

print("Starting Full Masters & Lifecycle Verification Tests...")

Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    seed_initial_data(db)

# -------------------------------------------------------------
# 1. Test Project Type Master: Create, Update, Delete
# -------------------------------------------------------------
with SessionLocal() as db:
    # 1a. Create new project type
    pt_create = ProjectTypeCreate(
        name="Smart Mobility & EV Corridors",
        description="Public EV charging hubs, dedicated cycle tracks and e-bus bays"
    )
    new_pt = create_project_type(pt_create, db)
    pt_id = new_pt["id"]
    assert new_pt["name"] == "Smart Mobility & EV Corridors"
    print(f"1a. Project Type Created: ID={pt_id}, Name='{new_pt['name']}' PASSED")

    # Verify auto-seeded sub-steps and statuses for the new type
    subs = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=pt_id).all()
    assert len(subs) >= 18, f"Expected at least 18 auto-seeded sub-steps, found {len(subs)}"
    statuses = db.query(ProjectTypeStatus).filter_by(project_type_id=pt_id).all()
    assert len(statuses) >= 5, f"Expected 5 auto-seeded statuses, found {len(statuses)}"
    print(f"1b. Auto-seeded {len(subs)} sub-steps and {len(statuses)} statuses for new Project Type PASSED")

    # 1c. Edit / Update Project Type Name and Description
    pt_update = ProjectTypeUpdate(
        name="Integrated Smart Mobility & Green Corridors",
        description="Updated sustainable transport infrastructure"
    )
    updated_pt = update_project_type(pt_id, pt_update, db)
    assert updated_pt["name"] == "Integrated Smart Mobility & Green Corridors"
    assert updated_pt["description"] == "Updated sustainable transport infrastructure"
    print(f"1c. Project Type Updated: Name='{updated_pt['name']}' PASSED")

    # 1d. Delete Project Type
    del_res = delete_project_type(pt_id, db)
    assert del_res["success"] is True
    assert db.query(ProjectType).filter_by(id=pt_id).first() is None
    print(f"1d. Project Type Deleted successfully PASSED")


# -------------------------------------------------------------
# 2. Test Step Master: Create, Update, Delete, Weight Balancing
# -------------------------------------------------------------
with SessionLocal() as db:
    steps_res = list_lifecycle_steps(db)
    steps = steps_res["steps"]
    total_wt = steps_res["total_weight"]
    is_bal = steps_res["is_balanced"]
    assert len(steps) >= 7, f"Expected at least 7 steps, got {len(steps)}"
    assert round(total_wt, 1) == 100.0, f"Expected 100.0% weight, got {total_wt}"
    assert is_bal is True, "Steps total weight should be balanced"
    print(f"2a. Step Master List: {len(steps)} steps, Total Weight={total_wt}%, Balanced={is_bal} PASSED")

    # 2b. Create custom Major Step
    step_create = StepCreate(
        step_code="TEST_H",
        step_no=8,
        step_name="Post-Commissioning Asset Handover & Auditing",
        weight=5.0,
        display_order=8,
        icon="check"
    )
    new_step = create_lifecycle_step(step_create, db)
    step_id = new_step["id"]
    assert new_step["step_code"] == "TEST_H"
    assert new_step["step_name"] == "Post-Commissioning Asset Handover & Auditing"
    print(f"2b. Major Step Created: ID={step_id}, Code='{new_step['step_code']}' PASSED")

    # 2c. Update custom Major Step
    step_update = StepUpdate(
        step_name="Operational Handover, ULB Auditing & O&M Transfer",
        weight=6.0
    )
    updated_step = update_lifecycle_step(step_id, step_update, db)
    assert updated_step["step_name"] == "Operational Handover, ULB Auditing & O&M Transfer"
    assert updated_step["weight"] == 6.0
    print(f"2c. Major Step Updated: Name='{updated_step['step_name']}', Weight={updated_step['weight']}% PASSED")

    # 2d. Delete custom Major Step
    del_step_res = delete_lifecycle_step(step_id, db)
    assert del_step_res["success"] is True
    assert db.query(LifecycleStep).filter_by(id=step_id).first() is None
    print(f"2d. Major Step Deleted successfully PASSED")


# -------------------------------------------------------------
# 3. Test Type-Wise Sub-steps Master: Grouping, CRUD, Reset
# -------------------------------------------------------------
with SessionLocal() as db:
    pt = db.query(ProjectType).first()
    assert pt is not None
    type_id = pt.id
    type_name = pt.name

    # 3a. Grouping structure
    type_subs = get_type_substeps(type_id, db)
    assert type_subs["project_type_id"] == type_id
    assert len(type_subs["steps"]) >= 7
    assert type_subs["is_overall_balanced"] is True
    total_subs = sum(len(s["substeps"]) for s in type_subs["steps"])
    assert total_subs >= 18
    print(f"3a. Type-Wise Sub-steps Grouping for '{type_name}': {len(type_subs['steps'])} Steps, {total_subs} Sub-steps PASSED")

    # 3b. Create Sub-step
    first_step = db.query(LifecycleStep).filter_by(step_code="A").first()
    assert first_step is not None
    new_sub = create_type_substep(
        type_id,
        SubstepCreate(
            step_id=first_step.id,
            substep_code="A_TEST",
            substep_name="Drone Topography Ground Truth Survey",
            weight=2.5,
            display_order=99
        ),
        db
    )
    assert new_sub["substep_code"] == "A_TEST"
    sub_id = new_sub["id"]
    print(f"3b. Sub-step Created: Code='{new_sub['substep_code']}', Weight={new_sub['weight']}% PASSED")

    # 3c. Update Sub-step
    updated_sub = update_type_substep(
        sub_id,
        SubstepUpdate(
            substep_name="Updated Drone LiDAR & Contour Survey",
            weight=3.0
        ),
        db
    )
    assert updated_sub["weight"] == 3.0
    assert updated_sub["substep_name"] == "Updated Drone LiDAR & Contour Survey"
    print(f"3c. Sub-step Updated: Name='{updated_sub['substep_name']}', Weight={updated_sub['weight']}% PASSED")

    # 3d. Delete Sub-step
    del_sub_res = delete_type_substep(sub_id, db)
    assert del_sub_res["success"] is True
    assert db.query(ProjectTypeLifecycleSubstep).filter_by(id=sub_id).first() is None
    print(f"3d. Sub-step Deleted successfully PASSED")

    # 3e. Reset to standard template
    reset_res = reset_type_substeps_to_default(type_id, db)
    assert reset_res["success"] is True
    subs_after_reset = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=type_id).all()
    assert len(subs_after_reset) == 18
    print(f"3e. Reset to Standard Template: {len(subs_after_reset)} Sub-steps restored PASSED")


# -------------------------------------------------------------
# 4. Test Dynamic Progress Calculation on Project Create & Update
# -------------------------------------------------------------
with SessionLocal() as db:
    # Create project with 4 sub-steps of Step A (A1,A2,A3,A4 = 20.0%)
    p_create = ProjectCreate(
        district="Puri",
        ulb="Puri MC",
        project_name="Swargadwar Beach Promenade & Heritage Plaza",
        project_type_id=type_id,
        current_status="Approved",
        timeline="Nov 2026 - Dec 2027",
        remarks="Coastal public space rejuvenation",
        dpr_cost=3000.0,
        billing_pct=80.0,
        bill_claimed=600.0,
        received_from_ulb=500.0,
        completed_substeps="A1,A2,A3,A4"
    )
    created_proj = create_project(p_create, db)
    p_id = created_proj["id"]
    assert created_proj["progress_pct"] == 20.0, f"Expected 20.0%, got {created_proj['progress_pct']}"
    assert created_proj["billing_cost"] == 2400.0
    assert created_proj["balance"] == 1800.0
    print(f"4a. Project created with Substeps='A1,A2,A3,A4' -> Calculated Progress={created_proj['progress_pct']}% PASSED")

    # Update project with Step B sub-steps (B1,B2,B3 = 20.0% -> Total 40.0%)
    p_update = ProjectUpdate(
        completed_substeps="A1,A2,A3,A4,B1,B2,B3"
    )
    updated_proj = update_project(p_id, p_update, db)
    assert updated_proj["progress_pct"] == 40.0, f"Expected 40.0%, got {updated_proj['progress_pct']}"
    print(f"4b. Project updated with Substeps A+B -> Calculated Progress={updated_proj['progress_pct']}% PASSED")

    # Clean up test project
    delete_project(p_id, db)
    print("4c. Cleaned up test project successfully PASSED")


# -------------------------------------------------------------
# 5. Test Control Tower Financial Metrics Retention
# -------------------------------------------------------------
with SessionLocal() as db:
    ct_data = control_tower_data(
        district=None,
        ulb=None,
        project_type=None,
        search=None,
        status=None,
        months=None,
        db=db
    )
    fin = ct_data["financial_kpis"]
    assert fin["completed_dpr_cost"] >= 0
    assert fin["billing_cost"] >= 0
    assert fin["balance"] >= 0
    print(f"5. Financial Progress Metrics Verified: DPR=Rs. {fin['completed_dpr_cost']}L, Billing=Rs. {fin['billing_cost']}L, Balance=Rs. {fin['balance']}L PASSED")

print("\n========================================================")
print(" ALL MASTERS CRUD (ADD/EDIT/UPDATE/DELETE) SUITES VERIFIED 100%!")
print("========================================================\n")
