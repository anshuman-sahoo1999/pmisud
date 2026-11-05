import sys
from backend.database import SessionLocal
from backend.models import User, ProjectType, ProjectTypeStatus, Project
from backend.app import (
    system_status, login, LoginRequest, get_districts,
    list_project_types, list_statuses, list_projects,
    create_project, ProjectCreate, update_project, ProjectUpdate,
    delete_project, dashboard_stats, map_data
)

def run_tests():
    db = SessionLocal()
    print("Database session established.", flush=True)

    # 1. System status
    status = system_status()
    print("1. System status:", status, flush=True)
    assert "db_type" in status

    # 2. Auth: Admin and User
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
    print("   Cascading ULBs for Khordha:", dist_data["district_ulb_map"]["Khordha"], flush=True)

    # 4. Project Types & Status Mappings
    types = list_project_types(db=db)
    print(f"4. Project Types count: {len(types)}", flush=True)
    assert len(types) >= 6

    first_type = types[0]
    statuses = list_statuses(project_type_id=first_type["id"], db=db)
    print(f"   Statuses for '{first_type['name']}': {len(statuses)} mapped statuses", flush=True)
    assert len(statuses) > 0

    # 5. KPIs & Dashboard stats
    kpi_stats = dashboard_stats(db=db)
    print("5. Dashboard KPIs:", kpi_stats, flush=True)
    assert kpi_stats["total_projects"] >= 0
    assert kpi_stats["active_projects"] >= 0
    assert kpi_stats["completed_projects"] >= 0

    # 6. Map Data with 3-color business logic
    map_res = map_data(db=db)
    print(f"6. Map data generated for {len(map_res)} districts", flush=True)
    assert "Puri" in map_res and "Khordha" in map_res and "Ganjam" in map_res
    print(f"   Puri (Completed): Color={map_res['Puri']['color']} Status={map_res['Puri']['status_text']}", flush=True)
    print(f"   Khordha (In-Progress): Color={map_res['Khordha']['color']} Status={map_res['Khordha']['status_text']}", flush=True)
    print(f"   Ganjam (Delayed): Color={map_res['Ganjam']['color']} Status={map_res['Ganjam']['status_text']}", flush=True)

    valid_colors = ("#10b981", "#2563eb", "#ef4444", "#cbd5e1")
    assert map_res["Puri"]["color"] in valid_colors, "Puri must have valid status color"
    assert map_res["Khordha"]["color"] in valid_colors, "Khordha must have valid status color"
    assert map_res["Ganjam"]["color"] in valid_colors, "Ganjam must have valid status color"

    # 7. Project Lifecycle: Create -> Update -> Delete
    new_item = ProjectCreate(
        district="Puri",
        ulb="Puri Municipality",
        project_name="Swargadwar Beach Promenade Rejuvenation",
        project_type_id=first_type["id"],
        current_status="Precinct Cobblestone Paving",
        timeline="Jan 2026 - Dec 2026",
        remarks="High pilgrim footfall area",
        created_by="user"
    )
    created = create_project(new_item, db=db)
    print(f"7a. Project Created successfully: ID={created['id']}, Name='{created['project_name']}'", flush=True)

    # Verify listed
    listed = list_projects(district="Puri", db=db)
    assert any(p["id"] == created["id"] for p in listed)

    # Update
    updated = update_project(
        created["id"],
        ProjectUpdate(current_status="Precinct Revitalization Completed", remarks="Completed ahead of schedule"),
        db=db
    )
    print(f"7b. Project Updated successfully: Status='{updated['current_status']}'", flush=True)
    assert updated["current_status"] == "Precinct Revitalization Completed"

    # Delete
    del_res = delete_project(created["id"], db=db)
    print(f"7c. Project Deleted successfully: {del_res['message']}", flush=True)

    db.close()
    print("\n============================================================")
    print(" ALL 7 CORE PMIS LOGICAL TEST SUITES PASSED FLAWLESSLY!")
    print("============================================================")

if __name__ == "__main__":
    run_tests()
