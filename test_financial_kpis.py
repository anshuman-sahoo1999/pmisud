import sys
from backend.database import SessionLocal, ensure_schema_compatibility, engine
from backend.models import Project, ProjectFinancialRecord
from backend.app import dashboard_stats, create_project, update_project, add_project_financial, list_project_financials, delete_financial_record, delete_project
from backend.app import ProjectCreate, ProjectUpdate, FinancialRecordCreate

print("Starting Financial & Physical KPIs Verification Test...")

with SessionLocal() as db:
    # 1. Base Stats without Month Filter (Zero State Verification)
    stats_all = dashboard_stats(db=db)
    print("--- 1. Base Dashboard Stats (Clean Zero State) ---")
    print(f"Total Projects: {stats_all['total_projects']}")
    print(f"Active Projects: {stats_all['active_projects']}")
    print(f"Completed Projects: {stats_all['completed_projects']}")
    print(f"Delayed Projects: {stats_all['delayed_projects']}")
    
    dpr_x = stats_all['completed_dpr_cost']
    b_cost = stats_all['billing_cost']
    b_claim = stats_all['bill_claimed']
    recv_ulb = stats_all['received_from_ulb']
    bal = stats_all['balance']

    print(f"1. Completed Project DPR Cost (X): {dpr_x} Lakhs")
    print(f"2. Billing Cost: {b_cost} Lakhs")
    print(f"3. Bill Claimed: {b_claim} Lakhs")
    print(f"4. Received from ULB: {recv_ulb} Lakhs")
    print(f"5. Balance (Billing - Claimed): {bal} Lakhs")

    assert stats_all['total_projects'] == 0, "Database should start with 0 projects"
    assert dpr_x == 0, "Completed DPR cost should be 0 when no projects"
    assert round(b_cost - b_claim, 2) == round(bal, 2), "Balance calculation mismatch"

    # 2. Create Project with Financial Details
    print("\n--- 2. Create Project with Financial Details ---")
    first_pt = db.query(ProjectType).first()
    new_p_item = ProjectCreate(
        district="Puri",
        ulb="Puri Municipality",
        project_name="Gundicha Temple Outer Periphery Heritage Plaza",
        project_type_id=first_pt.id,
        current_status="Approved",
        completed_substeps="A1,A2,A3,A4,B1,B2",
        timeline="Jan 2026 - Dec 2026",
        remarks="Special pilgrim urban design corridor",
        dpr_cost=1500.0, # 1500 Lakhs
        billing_pct=80.0,
        bill_claimed=850.0,
        received_from_ulb=750.0
    )
    created = create_project(new_p_item, db=db)
    new_id = created['id']
    print(f"Created Project ID {new_id}: DPR={created['dpr_cost']}L, Billing Cost={created['billing_cost']}L, Balance={created['balance']}L")
    assert created['dpr_cost'] == 1500.0
    assert created['billing_cost'] == 1200.0 # 1500 * 80%
    assert created['balance'] == 350.0 # 1200 - 850

    # 3. Add Monthly Financial Records to Project
    print("\n--- 3. Add Monthly Financial Records ---")
    rec_item_jan = FinancialRecordCreate(
        month_year="2026-01",
        month_label="Jan 2026",
        billing_cost=100.0,
        bill_claimed=80.0,
        received_from_ulb=70.0,
        remarks="January billing cycle"
    )
    rec_created_jan = add_project_financial(new_id, rec_item_jan, db=db)
    assert rec_created_jan['month_year'] == "2026-01"

    rec_item_feb = FinancialRecordCreate(
        month_year="2026-02",
        month_label="Feb 2026",
        billing_cost=150.0,
        bill_claimed=120.0,
        received_from_ulb=100.0,
        remarks="February billing cycle"
    )
    rec_created_feb = add_project_financial(new_id, rec_item_feb, db=db)
    assert rec_created_feb['month_year'] == "2026-02"

    records_list = list_project_financials(new_id, db=db)
    assert len(records_list) == 2

    # Verify single-month filter
    stats_jan = dashboard_stats(months="2026-01", db=db)
    assert stats_jan['billing_cost'] == 100.0
    assert stats_jan['bill_claimed'] == 80.0
    assert stats_jan['balance'] == 20.0

    # Verify multi-month filter
    stats_multi = dashboard_stats(months="2026-01,2026-02", db=db)
    assert stats_multi['billing_cost'] == 250.0
    assert stats_multi['bill_claimed'] == 200.0
    assert stats_multi['balance'] == 50.0

    # 4. Clean up Test Project
    del_res = delete_project(new_id, db=db)
    print(f"Deleted test project: {del_res['message']}")

    # Final check: database returned to 0
    stats_final = dashboard_stats(db=db)
    assert stats_final['total_projects'] == 0, "Database must return to 0 projects after test cleanup"

print("\n========================================================")
print(" ALL FINANCIAL & PHYSICAL KPI SUITES VERIFIED 100%!")
print("========================================================")
