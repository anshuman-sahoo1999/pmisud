import unittest
from backend.database import SessionLocal
from backend.models import Project, ProjectType, ProjectFinancialRecord
from backend.app import (
    list_project_financials, update_financial_record, delete_financial_record,
    create_project, delete_project, ProjectCreate, FinancialRecordCreate
)

class TestAutoBridgeAndCreate(unittest.TestCase):
    def test_auto_bridge_and_delete_flow(self):
        db = SessionLocal()
        created_id = None
        try:
            pt = db.query(ProjectType).first()
            if not pt:
                pt = ProjectType(name="Bridge PT", description="Test")
                db.add(pt)
                db.commit()
                db.refresh(pt)

            # 1. Simulate a legacy project with direct financial amounts on project model
            dpr = 83896488.0
            pct = 1.7
            b_cost = 1426240.30
            claimed = 1476578.0
            recv = 1328920.0

            p_item = ProjectCreate(
                district="Bhadrak",
                ulb="Bhadrak Municipality",
                project_name="Bridge Test Town Hall",
                project_type_id=pt.id,
                current_status="Completed",
                dpr_cost=dpr,
                billing_pct=pct,
                billing_cost=b_cost,
                bill_claimed=claimed,
                received_from_ulb=recv,
                completed_substeps='{"I1": "COMPLETED", "I2": "COMPLETED"}'
            )
            created = create_project(p_item, db=db)
            created_id = created["id"]

            # Confirm 0 records in ProjectFinancialRecord initially
            recs_before = db.query(ProjectFinancialRecord).filter_by(project_id=created_id).all()
            self.assertEqual(len(recs_before), 0)

            # 2. Call list_project_financials - should auto-bridge into an editable/deletable row!
            recs_after = list_project_financials(created_id, db=db)
            self.assertEqual(len(recs_after), 1)
            row = recs_after[0]
            self.assertEqual(row["billing_cost"], b_cost)
            self.assertEqual(row["bill_claimed"], claimed)
            self.assertEqual(row["received_from_ulb"], recv)
            self.assertEqual(row["balance"], round(b_cost - claimed, 2))
            rec_id = row["id"]

            # 3. Test Editing this bridged row
            upd_item = FinancialRecordCreate(
                month_year="2026-11",
                month_label="Nov 2026",
                billing_cost=1500000.0,
                bill_claimed=1500000.0,
                received_from_ulb=1500000.0,
                remarks="Updated Entry"
            )
            upd_res = update_financial_record(rec_id, upd_item, db=db)
            self.assertEqual(upd_res["billing_cost"], 1500000.0)

            # 4. Test Deleting this bridged row - should reset project financials
            del_res = delete_financial_record(rec_id, db=db)
            self.assertTrue(del_res["success"])

            proj_db = db.query(Project).filter_by(id=created_id).first()
            self.assertEqual(proj_db.billing_cost, 0.0)
            self.assertEqual(proj_db.bill_claimed, 0.0)
            self.assertEqual(proj_db.received_from_ulb, 0.0)
            self.assertEqual(proj_db.dpr_cost, 0.0)

            print("\nAuto-Bridge and Edit/Delete Flow Passed Successfully!")

        finally:
            if created_id:
                try:
                    delete_project(created_id, db=db)
                except Exception:
                    pass
            db.close()

    def test_create_project_without_financials(self):
        db = SessionLocal()
        created_id = None
        try:
            pt = db.query(ProjectType).first()
            p_item = ProjectCreate(
                district="Khordha",
                ulb="Bhubaneswar MC",
                project_name="Clean Creation Project",
                project_type_id=pt.id,
                current_status="Yet to Start"
            )
            created = create_project(p_item, db=db)
            created_id = created["id"]
            self.assertEqual(created["dpr_cost"], 0.0)
            self.assertEqual(created["billing_cost"], 0.0)
            self.assertEqual(created["bill_claimed"], 0.0)
            print("Project Creation Without Financials Passed Successfully!")
        finally:
            if created_id:
                try:
                    delete_project(created_id, db=db)
                except Exception:
                    pass
            db.close()

if __name__ == "__main__":
    unittest.main()
