import sys
import os

# Ensure backend directory is in path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), 'backend')))

from fastapi.testclient import TestClient
from backend.app import app
from backend.database import get_db, SessionLocal
from backend.models import Project

def test_billing_pct_two_decimals():
    client = TestClient(app)
    
    # Check existing projects or pick the first project
    db = SessionLocal()
    try:
        project = db.query(Project).first()
        assert project is not None, "At least one project should exist"
        project_id = project.id
        original_dpr = project.dpr_cost
        original_pct = project.billing_pct
        original_cost = project.billing_cost
        
        print(f"Testing project {project_id}: '{project.project_name}'")
        
        # Test updating billing_pct with two decimal digits: 1.76
        dpr_test = 83896488.0
        pct_test = 1.76
        expected_cost = round(dpr_test * (pct_test / 100.0), 2)
        assert expected_cost == 1476578.19, f"Expected 1476578.19, got {expected_cost}"
        
        update_payload = {
            "dpr_cost": dpr_test,
            "billing_pct": pct_test
        }
        
        res = client.put(f"/api/projects/{project_id}", json=update_payload)
        assert res.status_code == 200, f"Update failed: {res.text}"
        data = res.json()
        
        print("Updated Project Data:")
        print(f"  dpr_cost: {data.get('dpr_cost')}")
        print(f"  billing_pct: {data.get('billing_pct')}")
        print(f"  billing_cost: {data.get('billing_cost')}")
        
        assert abs(float(data["billing_pct"]) - 1.76) < 1e-5, f"billing_pct should be 1.76, got {data['billing_pct']}"
        assert abs(float(data["billing_cost"]) - 1476578.19) < 1e-2, f"billing_cost should be 1476578.19, got {data['billing_cost']}"
        
        # Verify from direct database query
        db.refresh(project)
        assert abs(float(project.billing_pct) - 1.76) < 1e-5
        assert abs(float(project.billing_cost) - 1476578.19) < 1e-2
        
        # Verify control-tower / dashboard endpoints reflect it
        stats_res = client.get("/api/dashboard/stats")
        assert stats_res.status_code == 200
        stats = stats_res.json()
        print(f"Dashboard Stats Financials: {stats.get('financials')}")
        
        print("SUCCESS: 2-digit decimal percentage (1.76%) and billing cost precision verified!")
        
    finally:
        # Restore original values to prevent polluting live database
        try:
            p_restore = db.query(Project).filter(Project.id == project_id).first()
            if p_restore:
                p_restore.dpr_cost = original_dpr
                p_restore.billing_pct = original_pct
                p_restore.billing_cost = original_cost
                db.commit()
        except Exception:
            pass
        db.close()

if __name__ == "__main__":
    test_billing_pct_two_decimals()
