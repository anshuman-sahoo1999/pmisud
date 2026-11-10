import unittest
from backend.database import SessionLocal
from backend.models import Project, ProjectType
from backend.app import dashboard_stats, create_project, update_project, ProjectCreate, ProjectUpdate, delete_project

class TestFinancialFix(unittest.TestCase):
    def test_financial_kpi_exact_amounts(self):
        db = SessionLocal()
        created_id = None
        try:
            pt = db.query(ProjectType).first()
            if not pt:
                pt = ProjectType(name="Heritage Test", description="Test")
                db.add(pt)
                db.commit()
                db.refresh(pt)

            # Test values matching user's exact input
            dpr = 83896488.0
            pct = 1.7
            claimed = 1476578.0
            recv = 1328920.0

            p_item = ProjectCreate(
                district="Puri",
                ulb="Puri Municipality",
                project_name="Test Financial Verification Project",
                project_type_id=pt.id,
                current_status="In-Progress",
                dpr_cost=dpr,
                billing_pct=pct,
                bill_claimed=claimed,
                received_from_ulb=recv
            )
            created = create_project(p_item, db=db)
            created_id = created["id"]

            expected_billing_cost = round(dpr * (pct / 100.0), 2)  # 1426240.30
            expected_balance = round(expected_billing_cost - claimed, 2)  # -50337.70

            self.assertEqual(created["dpr_cost"], dpr)
            self.assertEqual(created["billing_cost"], expected_billing_cost)
            self.assertEqual(created["bill_claimed"], claimed)
            self.assertEqual(created["received_from_ulb"], recv)
            self.assertEqual(created["balance"], expected_balance)

            # Check dashboard stats (direct keys)
            dash = dashboard_stats(db=db)
            self.assertGreaterEqual(dash["completed_dpr_cost"], dpr)
            self.assertGreaterEqual(dash["billing_cost"], expected_billing_cost)
            self.assertGreaterEqual(dash["bill_claimed"], claimed)
            self.assertGreaterEqual(dash["received_from_ulb"], recv)

            # Check control tower data (financial_kpis dictionary)
            from backend.app import control_tower_data
            ct = control_tower_data(db=db)
            fin = ct["financial_kpis"]

            self.assertGreaterEqual(fin["completed_dpr_cost"], dpr)
            self.assertGreaterEqual(fin["billing_cost"], expected_billing_cost)
            self.assertGreaterEqual(fin["bill_claimed"], claimed)
            self.assertGreaterEqual(fin["received_from_ulb"], recv)

            print("\n--- Financial Values Verification ---")
            print("DPR Cost:", fin["completed_dpr_cost"])
            print("Billing Cost:", fin["billing_cost"])
            print("Bill Claimed:", fin["bill_claimed"])
            print("Received from ULB:", fin["received_from_ulb"])
            print("Balance:", fin["balance"])

        finally:
            if created_id:
                try:
                    delete_project(created_id, db=db)
                except Exception:
                    pass
            db.close()

if __name__ == "__main__":
    unittest.main()
