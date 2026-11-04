"""
PMIS Urban Design - Project Lifecycle Definition
7 Major Steps & 18 Sub-steps format carrying 100% project weightage
"""

LIFECYCLE_STEPS = [
    {
        "id": "A",
        "step_no": 1,
        "name": "Feasibility & Concept Design",
        "weight": 20.0,
        "icon": "pen-tool",
        "substeps": [
            {"id": "A1", "name": "Topographical & Drone Site Survey", "weight": 5.0},
            {"id": "A2", "name": "Citizen & Stakeholder Consultation", "weight": 5.0},
            {"id": "A3", "name": "Draft Concept Master Plan", "weight": 5.0},
            {"id": "A4", "name": "Preliminary Architectural Schema", "weight": 5.0}
        ]
    },
    {
        "id": "B",
        "step_no": 2,
        "name": "DPR & Detailed Cost Estimation",
        "weight": 20.0,
        "icon": "file-text",
        "substeps": [
            {"id": "B1", "name": "Geotechnical & Soil Investigation", "weight": 6.67},
            {"id": "B2", "name": "Structural & MEP Working Drawings", "weight": 6.67},
            {"id": "B3", "name": "Comprehensive BOQ & Rate Analysis", "weight": 6.66}
        ]
    },
    {
        "id": "C",
        "step_no": 3,
        "name": "Statutory Approvals & Clearances",
        "weight": 10.0,
        "icon": "shield-check",
        "substeps": [
            {"id": "C1", "name": "ULB Council Resolution & Land Handover", "weight": 5.0},
            {"id": "C2", "name": "Environmental (OSPCB) & Traffic NOC", "weight": 5.0}
        ]
    },
    {
        "id": "D",
        "step_no": 4,
        "name": "Technical & Administrative Sanction",
        "weight": 10.0,
        "icon": "check-circle",
        "substeps": [
            {"id": "D1", "name": "Chief Engineer Technical Sanction (TS)", "weight": 5.0},
            {"id": "D2", "name": "HUDD Administrative Sanction (AS)", "weight": 5.0}
        ]
    },
    {
        "id": "E",
        "step_no": 5,
        "name": "Tendering & Contractor Award",
        "weight": 10.0,
        "icon": "briefcase",
        "substeps": [
            {"id": "E1", "name": "e-Procurement Floating & Pre-Bid Meeting", "weight": 5.0},
            {"id": "E2", "name": "Bid Evaluation & Work Order Issue", "weight": 5.0}
        ]
    },
    {
        "id": "F",
        "step_no": 6,
        "name": "Civil Construction & Site Execution",
        "weight": 20.0,
        "icon": "tool",
        "substeps": [
            {"id": "F1", "name": "Sub-structure & Foundation Works", "weight": 6.67},
            {"id": "F2", "name": "Super-structure & Hardscaping", "weight": 6.67},
            {"id": "F3", "name": "MEP Utilities & Urban Lighting", "weight": 6.66}
        ]
    },
    {
        "id": "G",
        "step_no": 7,
        "name": "Quality Audit & Commissioning",
        "weight": 10.0,
        "icon": "award",
        "substeps": [
            {"id": "G1", "name": "Third-Party Quality Audit & As-Built Docs", "weight": 5.0},
            {"id": "G2", "name": "Public Commissioning & Handover to ULB", "weight": 5.0}
        ]
    }
]

# Quick lookup map for substep weights
SUBSTEP_WEIGHT_MAP = {}
SUBSTEP_NAME_MAP = {}
for step in LIFECYCLE_STEPS:
    for ss in step["substeps"]:
        SUBSTEP_WEIGHT_MAP[ss["id"]] = ss["weight"]
        SUBSTEP_NAME_MAP[ss["id"]] = f"{ss['id']}: {ss['name']}"

def calculate_substep_progress(completed_ids):
    """
    Given a list or comma-separated string of completed sub-step IDs,
    calculates the total project progress % (0.0 to 100.0)
    """
    if not completed_ids:
        return 0.0
    if isinstance(completed_ids, str):
        completed_ids = [s.strip() for s in completed_ids.split(",") if s.strip()]
    
    total = sum(SUBSTEP_WEIGHT_MAP.get(sid, 0.0) for sid in completed_ids)
    return min(100.0, round(total, 1))

def get_current_step_info(completed_ids):
    """
    Determines current major step and latest sub-step based on completed IDs
    """
    if not completed_ids:
        return {
            "current_step_id": "A",
            "current_step_name": LIFECYCLE_STEPS[0]["name"],
            "progress_pct": 0.0,
            "status_text": "A1: Topographical & Drone Site Survey"
        }
    if isinstance(completed_ids, str):
        completed_ids = [s.strip() for s in completed_ids.split(",") if s.strip()]

    prog = calculate_substep_progress(completed_ids)
    if prog >= 100.0:
        return {
            "current_step_id": "G",
            "current_step_name": LIFECYCLE_STEPS[-1]["name"],
            "progress_pct": 100.0,
            "status_text": "Completed & Handed Over"
        }

    # Find the first incomplete sub-step
    for step in LIFECYCLE_STEPS:
        for ss in step["substeps"]:
            if ss["id"] not in completed_ids:
                return {
                    "current_step_id": step["id"],
                    "current_step_name": step["name"],
                    "progress_pct": prog,
                    "status_text": f"{ss['id']}: {ss['name']}"
                }

    return {
        "current_step_id": "G",
        "current_step_name": LIFECYCLE_STEPS[-1]["name"],
        "progress_pct": prog,
        "status_text": "Commissioning & Handover"
    }
