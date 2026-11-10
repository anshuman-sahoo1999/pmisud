import unittest
from backend.workplan import get_workplan_data
from backend.app import get_workplan

class TestWorkPlan(unittest.TestCase):
    def test_workplan_structure(self):
        data = get_workplan_data()
        self.assertEqual(data.get("status"), "success")
        self.assertEqual(data.get("sheet_name"), "ULBs_work_status (5)")
        self.assertEqual(len(data.get("records", [])), 64)
        self.assertEqual(len(data.get("ulbs", [])), 17)
        self.assertEqual(len(data.get("districts", [])), 10)
        
        totals = data.get("totals", {})
        self.assertEqual(totals.get("arch"), 103)
        self.assertEqual(totals.get("struct"), 101)
        self.assertEqual(totals.get("mep"), 177)
        self.assertEqual(totals.get("est"), 220)

    def test_workplan_records_content(self):
        data = get_workplan_data()
        records = data["records"]
        
        # Test first record (Bhadrak Town Hall)
        r0 = records[0]
        self.assertEqual(r0["ulb_sl"], 1)
        self.assertEqual(r0["district"], "Bhadrak")
        self.assertEqual(r0["ulb"], "Bhadrak")
        self.assertEqual(r0["project_name"], "Town Hall")
        self.assertEqual(r0["dpr_submission"], "Done")
        
        # Test Keonjhar (Row 7 - record index 2)
        r_keonjhar = records[2]
        self.assertEqual(r_keonjhar["district"], "Kendujhar")
        self.assertEqual(r_keonjhar["ulb"], "Keonjhar")
        self.assertTrue(r_keonjhar["arch_merge"]["is_merged"])
        self.assertTrue(r_keonjhar["arch_merge"]["is_top_left"])
        self.assertEqual(r_keonjhar["arch_merge"]["rowspan"], 5)
        
        # Test Belpahar
        belpahar_records = [r for r in records if r["ulb"] == "Belpahar"]
        self.assertEqual(len(belpahar_records), 6)
        for br in belpahar_records:
            self.assertEqual(br["district"], "Jharsuguda")

    def test_app_endpoint(self):
        res = get_workplan()
        self.assertEqual(res.get("status"), "success")
        self.assertEqual(len(res.get("records", [])), 64)

    def test_workplan_update(self):
        from backend.database import SessionLocal
        from backend.workplan import update_workplan_record
        
        db = SessionLocal()
        try:
            # Update Bhadrak Town Hall (row_idx=4)
            update_payload = {
                "row_idx": 4,
                "billing_month": "JAN",
                "remarks": "Updated by Field Officer",
                "updated_by": "Test User"
            }
            res = update_workplan_record(db, update_payload)
            self.assertEqual(res["status"], "success")
            
            # Verify via get_workplan_data
            data = get_workplan_data(db)
            rec = next((r for r in data["records"] if r["row_idx"] == 4), None)
            self.assertIsNotNone(rec)
            self.assertEqual(rec["billing_month"], "JAN")
            self.assertEqual(rec["remarks"], "Updated by Field Officer")
            
            # Reset back to Done
            update_workplan_record(db, {
                "row_idx": 4,
                "billing_month": "Done",
                "remarks": ""
            })
        finally:
            db.close()

if __name__ == "__main__":
    unittest.main()
