import unittest
from fastapi import HTTPException
from backend.database import SessionLocal
from backend.models import Project, ProjectType
from backend.app import (
    create_project, update_project, ProjectCreate, ProjectUpdate, delete_project,
    add_project_financial, FinancialRecordCreate
)

class TestInvoiceBillingGate(unittest.TestCase):
    def test_invoice_billing_gate_rule(self):
        db = SessionLocal()
        created_id = None
        try:
            pt = db.query(ProjectType).first()
            if not pt:
                pt = ProjectType(name="Test Gate PT", description="Test")
                db.add(pt)
                db.commit()
                db.refresh(pt)

            # 1. Project at Step 1 (Early phase, I1/I2 NOT started)
            p_item = ProjectCreate(
                district="Bhadrak",
                ulb="Bhadrak Municipality",
                project_name="Gating Rule Verification Project",
                project_type_id=pt.id,
                current_status="In-Progress",
                dpr_cost=25000000.0,
                billing_pct=2.0,
                completed_substeps='{"A1": "COMPLETED", "A2": "IN_PROGRESS"}'
            )
            created = create_project(p_item, db=db)
            created_id = created["id"]

            proj_db = db.query(Project).filter(Project.id == created_id).first()
            p_dict = proj_db.to_dict()
            self.assertFalse(p_dict["invoice_billing_active"], "Invoice & Billing should NOT be active initially")

            # 2. Verify adding financial record is rejected with 400
            fin_item = FinancialRecordCreate(
                month_year="2026-11",
                month_label="Nov 2026",
                billing_cost=250000.0,
                bill_claimed=200000.0,
                received_from_ulb=180000.0
            )

            with self.assertRaises(HTTPException) as cm:
                add_project_financial(created_id, fin_item, db=db)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("Financial & Billing status is not yet started", cm.exception.detail)

            # 3. Mark last stage (I1: Submission of Invoice) as IN_PROGRESS
            p_upd = ProjectUpdate(
                completed_substeps='{"A1": "COMPLETED", "I1": "IN_PROGRESS"}'
            )
            upd_proj = update_project(created_id, p_upd, db=db)
            db.refresh(proj_db)
            self.assertTrue(proj_db.to_dict()["invoice_billing_active"], "Invoice & Billing should be active when I1 is IN_PROGRESS")

            # 4. Now adding financial record must succeed!
            rec = add_project_financial(created_id, fin_item, db=db)
            self.assertEqual(rec["billing_cost"], 250000.0)
            self.assertEqual(rec["bill_claimed"], 200000.0)

            print("\nInvoice & Billing Gating Rule Verified Successfully!")

        finally:
            if created_id:
                try:
                    delete_project(created_id, db=db)
                except Exception:
                    pass
            db.close()

if __name__ == "__main__":
    unittest.main()

