import sys
from backend.database import SessionLocal, ACTIVE_DB_TYPE
from backend.models import User, ProjectType, ProjectTypeStatus, Project, LifecycleStep, ProjectTypeLifecycleSubstep
from backend.app import (
    system_status, login, LoginRequest, get_districts,
    list_project_types, create_project_type, ProjectTypeCreate, update_project_type, ProjectTypeUpdate, delete_project_type,
    list_lifecycle_steps, create_lifecycle_step, StepCreate, update_lifecycle_step, StepUpdate, delete_lifecycle_step,
    get_type_substeps, create_type_substep, SubstepCreate, update_type_substep, SubstepUpdate, delete_type_substep,
    list_statuses, create_status, StatusCreate, delete_status,
    list_projects, create_project, ProjectCreate, update_project, ProjectUpdate, delete_project,
    dashboard_stats, map_data
)

def run_tests():
    db = SessionLocal()
    print("Database session established. Active DB:", ACTIVE_DB_TYPE, flush=True)

    # 1. System status
    status = system_status()
    print("1. System status:", status, flush=True)
    assert "db_type" in status

    # 2. Auth: Admin and User (Only 2 pre-existing accounts)
    admin_res = login(LoginRequest(username="admin", password="admin123"), db=db)
    print("2a. Admin Login OK:", admin_res["user"]["full_name"], "Role:", admin_res["user"]["role"], flush=True)
    assert admin_res["user"]["role"] == "admin"

    user_res = login(LoginRequest(username="user", password="user123"), db=db)
    print("2b. User Login OK:", user_res["user"]["full_name"], "Role:", user_res["user"]["role"], flush=True)
    assert user_res["user"]["role"] == "user"

    # 3. Districts and ULB hierarchy
    dist_data = get_districts()
    assert len(dist_data["districts"]) == 30
    print(f"3. Districts count: {len(dist_data['districts'])} (Sample: {dist_data['districts'][:4]})", flush=True)
    assert "Khordha" in dist_data["district_ulb_map"]
    assert "Bhubaneswar Municipal Corporation (BMC)" in dist_data["district_ulb_map"]["Khordha"]

    # 4. Step Master: User creates Major Step
    step_item = StepCreate(
        step_code="T1",
        step_no=1,
        step_name="Site Assessment & Feasibility",
        weight=20.0,
        display_order=1
    )
    created_step = create_lifecycle_step(step_item, db=db)
    print(f"4a. Step Created: ID={created_step['id']}, Code='{created_step['step_code']}', Name='{created_step['step_name']}'", flush=True)

    steps_res = list_lifecycle_steps(db=db)
    assert any(s["id"] == created_step["id"] for s in steps_res["steps"])
    print(f"4b. Steps count: {len(steps_res['steps'])}, Total Weight: {steps_res['total_weight']}%", flush=True)

    # 5. Project Type Master: User creates Project Type
    pt_item = ProjectTypeCreate(
        name="Smart Waterfront Development",
        description="Riverfront walkways, ghats, public parks"
    )
    created_pt = create_project_type(pt_item, db=db)
    print(f"5a. Project Type Created: ID={created_pt['id']}, Name='{created_pt['name']}'", flush=True)

    # Verify listed in Project Types table
    types_list = list_project_types(db=db)
    assert any(t["id"] == created_pt["id"] for t in types_list)
    print(f"5b. Project Types count: {len(types_list)}", flush=True)

    # Update Project Type
    updated_pt = update_project_type(created_pt["id"], ProjectTypeUpdate(description="Updated Waterfront Promenade"), db=db)
    assert updated_pt["description"] == "Updated Waterfront Promenade"
    print(f"5c. Project Type Updated: '{updated_pt['name']}'", flush=True)

    # 6. Type-Wise Sub-steps Master: User creates sub-step under Major Step
    sub_item = SubstepCreate(
        step_id=created_step["id"],
        substep_code="T1.1",
        substep_name="Drone Topography & Contour Mapping",
        weight=10.0,
        display_order=1
    )
    created_sub = create_type_substep(created_pt["id"], sub_item, db=db)
    print(f"6a. Sub-step Created: ID={created_sub['id']}, Code='{created_sub['substep_code']}'", flush=True)

    type_sub_data = get_type_substeps(created_pt["id"], db=db)
    assert len(type_sub_data["steps"]) >= 1
    print(f"6b. Sub-steps grouped under Step '{type_sub_data['steps'][0]['step_name']}': {len(type_sub_data['steps'][0]['substeps'])}", flush=True)

    # 7. Status Mapping: User creates mapped status
    status_item = StatusCreate(
        project_type_id=created_pt["id"],
        status_name="Topography Mapping Completed",
        category="IN_PROGRESS",
        weightage=15,
        display_order=1
    )
    created_status = create_status(status_item, db=db)
    print(f"7a. Status Mapped: ID={created_status['id']}, Status='{created_status['status_name']}'", flush=True)

    statuses = list_statuses(project_type_id=created_pt["id"], db=db)
    assert any(s["id"] == created_status["id"] for s in statuses)

    # 8. Project Lifecycle: Create -> Update -> Delete under user-created Project Type
    new_proj = ProjectCreate(
        district="Puri",
        ulb="Puri Municipality",
        project_name="Swargadwar Beach Promenade Rejuvenation",
        project_type_id=created_pt["id"],
        current_status="Topography Mapping Completed",
        timeline="Jan 2026 - Dec 2026",
        remarks="Pilgrim walkway enhancement",
        dpr_cost=150.0,
        billing_pct=100.0,
        completed_substeps="T1.1",
        created_by="user"
    )
    created_p = create_project(new_proj, db=db)
    print(f"8a. Project Created successfully: ID={created_p['id']}, Name='{created_p['project_name']}', Progress={created_p['progress_pct']}%", flush=True)
    assert created_p["progress_pct"] == 10.0

    listed_projects = list_projects(district="Puri", db=db)
    assert any(p["id"] == created_p["id"] for p in listed_projects)

    # Update project
    updated_p = update_project(
        created_p["id"],
        ProjectUpdate(remarks="Completed initial survey ahead of schedule"),
        db=db
    )
    assert updated_p["remarks"] == "Completed initial survey ahead of schedule"
    print(f"8b. Project Updated successfully", flush=True)

    # 9. KPIs & Dashboard stats reflecting user data
    kpi_stats = dashboard_stats(db=db)
    print("9. Dashboard KPIs:", {k: kpi_stats[k] for k in ["total_projects", "active_projects", "completed_projects"]}, flush=True)
    assert kpi_stats["total_projects"] >= 1

    # Clean up test project
    del_p = delete_project(created_p["id"], db=db)
    print(f"10a. Cleaned test Project: {del_p['message']}", flush=True)

    # Clean up test status, substep, step, project type
    delete_status(created_status["id"], db=db)
    delete_type_substep(created_sub["id"], db=db)
    delete_lifecycle_step(created_step["id"], db=db)
    delete_project_type(created_pt["id"], db=db)
    print(f"10b. Cleaned test Masters. NeonDB restored to pristine 0 state.", flush=True)

    db.close()
    print("\n============================================================")
    print(" ALL PMIS MASTER & USER-CREATED WORKFLOW TESTS PASSED!")
    print("============================================================\n")

if __name__ == "__main__":
    run_tests()
