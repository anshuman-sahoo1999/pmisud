import unittest
from backend.database import SessionLocal
from backend.models import Project, ProjectType
from backend.app import (
    create_project, update_project, ProjectCreate, ProjectUpdate, delete_project,
    add_project_financial, update_financial_record, delete_financial_record,
    FinancialRecordCreate, control_tower_data
)

class TestFinancialWorkflow(unittest.TestCase):
    def test_financial_monthly_workflow(self):
        db = SessionLocal()
        created_id = None
        try:
            pt = db.query(ProjectType).first()
            if not pt:
                pt = ProjectType(name="Test Type WF", description="Test")
                db.add(pt)
                db.commit()
                db.refresh(pt)

            # 1. Create a project with baseline DPR cost and 2% billing
            p_item = ProjectCreate(
                district="Cuttack",
                ulb="Cuttack MC",
                project_name="Workflow Test Project",
                project_type_id=pt.id,
                current_status="In-Progress",
                dpr_cost=50000000.0,
                billing_pct=2.0,
                completed_substeps='{"I1": "IN_PROGRESS"}'
            )
            created = create_project(p_item, db=db)
            created_id = created["id"]
            self.assertEqual(created["dpr_cost"], 50000000.0)

            # 2. Add first monthly financial submission: Oct 2026
            rec1_item = FinancialRecordCreate(
                month_year="2026-10",
                month_label="Oct 2026",
                billing_cost=500000.0,
                bill_claimed=400000.0,
                received_from_ulb=350000.0,
                remarks="First RA Bill"
            )
            rec1 = add_project_financial(created_id, rec1_item, db=db)
            self.assertEqual(rec1["billing_cost"], 500000.0)
            rec1_id = rec1["id"]

            # Verify project synced
            proj_db = db.query(Project).filter(Project.id == created_id).first()
            self.assertEqual(proj_db.billing_cost, 500000.0)
            self.assertEqual(proj_db.bill_claimed, 400000.0)
            self.assertEqual(proj_db.received_from_ulb, 350000.0)

            # 3. Add second monthly financial submission: Nov 2026
            rec2_item = FinancialRecordCreate(
                month_year="2026-11",
                month_label="Nov 2026",
                billing_cost=500000.0,
                bill_claimed=500000.0,
                received_from_ulb=500000.0,
                remarks="Second RA Bill"
            )
            rec2 = add_project_financial(created_id, rec2_item, db=db)
            rec2_id = rec2["id"]

            # Cumulative sum should be 1,000,000 billing, 900,000 claimed, 850,000 received
            db.refresh(proj_db)
            self.assertEqual(proj_db.billing_cost, 1000000.0)
            self.assertEqual(proj_db.bill_claimed, 900000.0)
            self.assertEqual(proj_db.received_from_ulb, 850000.0)

            # 4. Update the first record (Edit & Update)
            rec1_update = FinancialRecordCreate(
                month_year="2026-10",
                month_label="Oct 2026",
                billing_cost=600000.0,
                bill_claimed=550000.0,
                received_from_ulb=500000.0,
                remarks="Revised First RA Bill"
            )
            upd1 = update_financial_record(rec1_id, rec1_update, db=db)
            self.assertEqual(upd1["billing_cost"], 600000.0)
            self.assertEqual(upd1["bill_claimed"], 550000.0)

            db.refresh(proj_db)
            self.assertEqual(proj_db.billing_cost, 1100000.0)
            self.assertEqual(proj_db.bill_claimed, 1050000.0)
            self.assertEqual(proj_db.received_from_ulb, 1000000.0)

            # 5. Delete the second record (Delete action)
            del_res = delete_financial_record(rec2_id, db=db)
            self.assertTrue(del_res["success"])

            db.refresh(proj_db)
            self.assertEqual(proj_db.billing_cost, 600000.0)
            self.assertEqual(proj_db.bill_claimed, 550000.0)
            self.assertEqual(proj_db.received_from_ulb, 500000.0)

            # 6. Test Physical update does not overwrite financials
            p_upd = ProjectUpdate(
                remarks="Updated physical progress with sub-step clearances",
                completed_substeps='{"A1": "COMPLETED"}',
                progress_pct=1.5
            )
            res_upd = update_project(created_id, p_upd, db=db)
            self.assertEqual(res_upd["remarks"], "Updated physical progress with sub-step clearances")
            self.assertEqual(res_upd["billing_cost"], 600000.0)
            self.assertEqual(res_upd["bill_claimed"], 550000.0)
            self.assertEqual(res_upd["received_from_ulb"], 500000.0)

            print("\nFinancial & Physical Workflow Tests Passed Successfully!")

        finally:
            if created_id:
                try:
                    delete_project(created_id, db=db)
                except Exception:
                    pass
            db.close()

if __name__ == "__main__":
    unittest.main()

