"""
Backfill 7 Steps and 18 Sub-steps for all 128 projects in pmis.db
"""
from backend.database import SessionLocal
from backend.models import Project
from backend.lifecycle_steps import calculate_substep_progress, LIFECYCLE_STEPS

def backfill_projects():
    db = SessionLocal()
    try:
        projects = db.query(Project).order_by(Project.sl_no.asc(), Project.id.asc()).all()
        print(f"Total projects to backfill: {len(projects)}")

        # Substep combinations for the 7 stages
        # Step A: Feasibility & Concept (20%) - 4 substeps A1-A4 (5% each)
        # Step B: DPR & Estimation (20%) - 3 substeps B1-B3 (~6.67% each)
        # Step C: Statutory Approvals (10%) - 2 substeps C1-C2 (5% each)
        # Step D: Technical & Admin Sanction (10%) - 2 substeps D1-D2 (5% each)
        # Step E: Tendering & Award (10%) - 2 substeps E1-E2 (5% each)
        # Step F: Civil Construction (20%) - 3 substeps F1-F3 (~6.67% each)
        # Step G: Commissioning (10%) - 2 substeps G1-G2 (5% each)

        stage_substeps = {
            "A": ["A1", "A2"],                                                  # 10.0%
            "B": ["A1", "A2", "A3", "A4", "B1", "B2"],                         # 33.3%
            "C": ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "C1"],             # 45.0%
            "D": ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "C1", "C2", "D1"], # 55.0%
            "E": ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "C1", "C2", "D1", "D2", "E1"], # 65.0%
            "F": ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "C1", "C2", "D1", "D2", "E1", "E2", "F1", "F2"], # 83.3%
            "G": [
                "A1", "A2", "A3", "A4",
                "B1", "B2", "B3",
                "C1", "C2",
                "D1", "D2",
                "E1", "E2",
                "F1", "F2", "F3",
                "G1", "G2"
            ] # 100.0%
        }

        # Desired distribution across 128 projects:
        # A: 18, B: 21, C: 14, D: 22, E: 12, F: 15, G: 26  -> Sum = 128
        target_distribution = []
        target_distribution.extend(["A"] * 18)
        target_distribution.extend(["B"] * 21)
        target_distribution.extend(["C"] * 14)
        target_distribution.extend(["D"] * 22)
        target_distribution.extend(["E"] * 12)
        target_distribution.extend(["F"] * 15)
        target_distribution.extend(["G"] * 26)

        # Sort projects so completed/approved come last (for Step G),
        # concept/design come first (for Step A), etc.
        def sort_key(p):
            st = p.current_status.lower()
            if "complete" in st or "approved" in st:
                return 7
            elif "progress" in st:
                return 6
            elif "approval" in st or "pending" in st:
                return 5
            elif "submit" in st:
                return 4
            elif "cost" in st or "estimation" in st:
                return 2
            elif "structural" in st:
                return 3
            elif "concept" in st or "design" in st:
                return 1
            return 4

        sorted_projects = sorted(projects, key=sort_key)

        for idx, p in enumerate(sorted_projects):
            stage_letter = target_distribution[idx] if idx < len(target_distribution) else "D"
            subs = stage_substeps[stage_letter]
            p.completed_substeps = ",".join(subs)
            p.progress_pct = calculate_substep_progress(subs)

        db.commit()
        print("Successfully backfilled all 128 projects with 7-step and 18-substep data!")
    finally:
        db.close()

if __name__ == "__main__":
    backfill_projects()

