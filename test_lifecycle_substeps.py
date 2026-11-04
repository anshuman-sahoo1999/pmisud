"""
Verification of:
1. 7 Major Steps & 18 Sub-steps Schema & Math (100% Total)
2. Control Tower Financial Progress Metrics & Month Filter
3. Dynamic Sub-step Checkmarking and Progress % Calculation
4. Project Creation and Update with Sub-steps
"""
from backend.database import SessionLocal
from backend.models import ProjectType
from backend.lifecycle_steps import (
    LIFECYCLE_STEPS,
    calculate_substep_progress,
    get_current_step_info
)
from backend.app import (
    get_lifecycle_steps,
    control_tower_data,
    create_project,
    update_project,
    get_project,
    delete_project,
    ProjectCreate,
    ProjectUpdate
)

print("Starting Comprehensive 7-Step, 18-Substep & Financial Progress Test...")

# 1. Test Schema & Math
assert len(LIFECYCLE_STEPS) == 7, f"Expected 7 steps, got {len(LIFECYCLE_STEPS)}"
total_substeps = sum(len(s["substeps"]) for s in LIFECYCLE_STEPS)
assert total_substeps == 18, f"Expected 18 sub-steps, got {total_substeps}"

total_step_weight = round(sum(s["weight"] for s in LIFECYCLE_STEPS), 1)
assert total_step_weight == 100.0, f"Expected 100.0% total step weight, got {total_step_weight}%"

total_substep_weight = round(sum(sum(ss["weight"] for ss in s["substeps"]) for s in LIFECYCLE_STEPS), 1)
assert total_substep_weight == 100.0, f"Expected 100.0% total substep weight, got {total_substep_weight}%"

print("1. Schema & Math verification: 7 Steps, 18 Sub-steps, exactly 100.0% weightage PASSED")

# 2. Test Step A Calculation (Example given by user: all 4 sub-steps of Step A completed = 20% progress)
step_a_subs = ["A1", "A2", "A3", "A4"]
prog_a = calculate_substep_progress(step_a_subs)
print(f"2. Step A (A1..A4) completed progress: {prog_a}% (Expected 20.0%)")
assert prog_a == 20.0, f"Expected 20.0%, got {prog_a}%"

with SessionLocal() as db:
    # 3. Test Control Tower API Response
    ct_data = control_tower_data(db=db)
    assert "financial_kpis" in ct_data, "financial_kpis missing from control tower"
    assert "lifecycle_7steps" in ct_data, "lifecycle_7steps missing from control tower"
    assert "progress_gauge" in ct_data, "progress_gauge missing from control tower"
    assert "progress_timeline" in ct_data, "progress_timeline missing from control tower"

    fin = ct_data["financial_kpis"]
    print(f"3. Control Tower Financial: DPR Cost={fin['completed_dpr_cost']}, Billing={fin['billing_cost']}, Claimed={fin['bill_claimed']}, Recv={fin['received_from_ulb']}, Balance={fin['balance']}")
    assert fin["completed_dpr_cost"] >= 0
    assert fin["balance"] == round(fin["billing_cost"] - fin["bill_claimed"], 2)

    steps_7 = ct_data["lifecycle_7steps"]
    assert len(steps_7) == 7, "Must contain all 7 steps"
    total_assigned_projects = sum(s["project_count"] for s in steps_7)
    print(f"   7-Step Project Distribution: {[s['id'] + ': ' + str(s['project_count']) for s in steps_7]}")
    assert total_assigned_projects == 0, f"Initial projects count across 7 steps must be 0, got {total_assigned_projects}"

    gauge = ct_data["progress_gauge"]
    print(f"   Physical Progress Gauge: Avg Progress={gauge['average_progress_pct']}%, Breakdown={gauge['breakdown']}")
    assert gauge["average_progress_pct"] >= 0

    # 4. Month-Wise Filtering on Control Tower
    ct_jan = control_tower_data(months="2026-01", db=db)
    fin_jan = ct_jan["financial_kpis"]
    print(f"4. Month Filtered (Jan 2026): Billing={fin_jan['billing_cost']}, Claimed={fin_jan['bill_claimed']}, Recv={fin_jan['received_from_ulb']}, Balance={fin_jan['balance']}")
    assert fin_jan["selected_months"] == ["2026-01"]
    assert fin_jan["balance"] == round(fin_jan["billing_cost"] - fin_jan["bill_claimed"], 2)

    # 5. Create Project with Initial Completed Sub-steps (Step A completed: A1-A4 -> 20%)
    first_pt = db.query(ProjectType).first()
    assert first_pt is not None, "At least one project type must exist in db"
    p_create = ProjectCreate(
        district="Bhubaneswar",
        ulb="BMC",
        project_name="Ekamra Kshetra Heritage Gateway & Precinct Plaza",
        project_type_id=first_pt.id,
        current_status="In Progress",
        timeline="Nov 2026 - Dec 2027",
        remarks="Initiating topographical survey and draft master plans",
        dpr_cost=2500.0,
        billing_pct=80.0,
        completed_substeps="A1,A2,A3,A4"
    )
    new_p = create_project(p_create, db=db)
    print(f"5. Created Project ID {new_p['id']}: Name='{new_p['project_name']}', Substeps='{new_p['completed_substeps']}', Progress={new_p['progress_pct']}%")
    assert new_p["progress_pct"] == 20.0, f"Expected 20.0% progress, got {new_p['progress_pct']}%"
    assert new_p["completed_substeps"] == "A1,A2,A3,A4"

    # 6. Update Project with Additional Sub-steps (Completing Step B: B1, B2, B3 -> +20% = 40%)
    p_update = ProjectUpdate(
        completed_substeps="A1,A2,A3,A4,B1,B2,B3",
        current_status="Structural Review"
    )
    upd_p = update_project(new_p["id"], p_update, db=db)
    print(f"6. Updated Project ID {upd_p['id']}: Substeps='{upd_p['completed_substeps']}', Progress={upd_p['progress_pct']}%")
    assert upd_p["progress_pct"] == 40.0, f"Expected 40.0% progress, got {upd_p['progress_pct']}%"

    # Clean up test project
    delete_project(new_p["id"], db=db)
    print(f"   Cleaned up test project ID {new_p['id']}")

print("\n========================================================")
print(" ALL 7-STEP, 18-SUBSTEP & FINANCIAL SUITES VERIFIED 100%!")
print("========================================================")

