import logging
from sqlalchemy.orm import Session
from backend.models import User, ProjectType, ProjectTypeStatus, Project, ProjectFinancialRecord, LifecycleStep, ProjectTypeLifecycleSubstep
from backend.odisha_data import ODISHA_DISTRICTS_ULB_MAP, normalize_district_name
from backend.lifecycle_steps import calculate_substep_progress, LIFECYCLE_STEPS

logger = logging.getLogger("pmis_seeder")

def seed_initial_data(db: Session, force_refresh: bool = False, seed_projects: bool = False):
    """
    Ensures default Admin & User login accounts, default project types,
    status mappings, and lifecycle major steps exist.
    Projects remain at 0 by default (seed_projects=False) for clean testing.
    """
    # 1. Seed Users if empty
    if db.query(User).count() == 0 or force_refresh:
        if force_refresh:
            db.query(User).delete()
        admin_user = User(
            username="admin",
            password="admin123",
            role="admin",
            full_name="Chief Urban Planner (Admin)"
        )
        field_user = User(
            username="user",
            password="user123",
            role="user",
            full_name="Urban Project Officer (Field)"
        )
        db.add_all([admin_user, field_user])
        db.commit()
        logger.info("Default Admin and User accounts seeded.")

    # 2. Seed Major Steps if empty
    if db.query(LifecycleStep).count() == 0 or force_refresh:
        seed_lifecycle_masters(db)

    # 3. Seed Master Project Types & Statuses if empty
    if db.query(ProjectType).count() == 0:
        seed_demo_project_types(db, force_refresh=force_refresh, seed_projects=seed_projects)
    return


def clear_all_masters_and_projects(db: Session):
    """
    Cleans and clears all categories, project types, steps, sub-steps, projects,
    and financial records from the database.
    Retains only user login accounts.
    """
    db.query(ProjectFinancialRecord).delete()
    db.query(Project).delete()
    db.query(ProjectTypeLifecycleSubstep).delete()
    db.query(LifecycleStep).delete()
    db.query(ProjectTypeStatus).delete()
    db.query(ProjectType).delete()
    db.commit()
    logger.info("All categories, project types, steps, sub-steps, and projects cleared successfully.")


def seed_demo_project_types(db: Session, force_refresh: bool = False, seed_projects: bool = False):
    expected_types = [
        ("Riverfront / Open Space", "Riverfront promenades, ghats stabilization, waterfront parks, ecology buffers"),
        ("Civic Infrastructure", "Town halls, civic community centers, multi-use sports facilities, municipal hubs"),
        ("Parks & Recreation", "Urban public parks, sensory gardens, recreational plazas, children activity parks"),
        ("Waterbody / Urban Ecology", "Urban pond rejuvenation, lakefront bio-remediation, aeration and bund walls"),
        ("Commercial / Market", "Municipal market complexes, vending zones, multi-level utility shopping hubs"),
        ("Transport / Mobility", "Smart arterial corridors, bus stand modernization, NMT cycle tracks, pedestrian walkways"),
        ("Public Spaces", "Urban public plazas, open air amphitheatres (OAT), cultural gathering squares"),
        ("Heritage & Cultural Precincts", "Conservation of temple peripheries, vernacular façade upgrades, craft villages"),
        ("Structural", "Urban civic infrastructure, multi-level amenities, pedestrian bridges, civic pavilions"),
        ("Pond / Water Bodies", "Urban pond rejuvenation, lakefront restoration, bund stabilization, bio-remediation"),
        ("Solid Waste & Sanitation Facilities", "Micro-Composting Centers (MCC), Material Recovery Facilities (MRF)")
    ]

    type_map = {}
    for name, desc in expected_types:
        pt = db.query(ProjectType).filter_by(name=name).first()
        if not pt:
            pt = ProjectType(name=name, description=desc)
            db.add(pt)
            db.flush()
        type_map[name] = pt
    db.commit()

    # 3. Seed Status Mappings
    lifecycle_statuses = [
        ("Concept / Design", "IN_PROGRESS", "#8b5cf6", 1, 10),
        ("Structural Review", "IN_PROGRESS", "#3b82f6", 2, 30),
        ("Cost Estimation", "IN_PROGRESS", "#6366f1", 3, 20),
        ("DPR Submitted", "IN_PROGRESS", "#0284c7", 4, 40),
        ("Approval Pending", "IN_PROGRESS", "#f59e0b", 5, 50),
        ("Approved", "COMPLETED", "#10b981", 6, 100),
        ("In Progress", "IN_PROGRESS", "#2563eb", 7, 60),
        ("Completed", "COMPLETED", "#10b981", 8, 100),
        ("Delayed / Blocked", "DELAYED", "#ef4444", 9, 25),
        ("Not Started", "NOT_STARTED", "#94a3b8", 10, 0)
    ]

    for pt in type_map.values():
        existing_status_names = [s.status_name for s in pt.statuses]
        for s_name, cat, col, order, wt in lifecycle_statuses:
            if s_name not in existing_status_names:
                st = ProjectTypeStatus(
                    project_type_id=pt.id,
                    status_name=s_name,
                    category=cat,
                    weightage=wt,
                    color_code=col,
                    display_order=order
                )
                db.add(st)
    db.commit()

    # 4. Seed Lifecycle Major Steps and Type-Wise Sub-steps
    seed_lifecycle_masters(db)

    # If seed_projects is False, skip seeding projects so database remains at 0 for user testing
    if not seed_projects:
        logger.info(f"Project seeding skipped (seed_projects=False). Current projects in DB: {db.query(Project).count()}")
        return

    # Check project count
    current_proj_count = db.query(Project).count()
    if current_proj_count >= 128 and not force_refresh:
        logger.info(f"Database already contains {current_proj_count} projects.")
        return

    # Delete existing projects if refreshing or insufficient
    if current_proj_count < 128 or force_refresh:
        logger.info(f"Seeding full 128 projects for Admin Control Tower...")
        db.query(ProjectFinancialRecord).delete()
        db.query(Project).delete()
        db.commit()

        # The 8 Anchor Projects exactly from the image
        primary_projects = [
            {
                "sl_no": 1,
                "project_name": "Riverfront Development (Kuakhai)",
                "district": "Bhubaneswar",
                "ulb": "BMC",
                "type_name": "Riverfront / Open Space",
                "current_status": "Approved",
                "timeline": "Jul 2026 - Mar 2028",
                "remarks": "DPR approved. Tender process to be initiated.",
                "dpr_cost": 4200.0,
                "billing_pct": 80.0,
                "claimed": 0.0,
                "recv": 0.0
            },
            {
                "sl_no": 2,
                "project_name": "Town Hall Renovation",
                "district": "Cuttack",
                "ulb": "Cuttack MC",
                "type_name": "Civic Infrastructure",
                "current_status": "DPR Submitted",
                "timeline": "May 2026 - Dec 2027",
                "remarks": "Revised DPR submitted on 28 Oct 2026. Under review.",
                "dpr_cost": 1650.0,
                "billing_pct": 80.0,
                "claimed": 450.0,
                "recv": 400.0
            },
            {
                "sl_no": 3,
                "project_name": "Park Development (Sea Beach)",
                "district": "Puri",
                "ulb": "Puri MC",
                "type_name": "Parks & Recreation",
                "current_status": "Approval Pending",
                "timeline": "Jun 2026 - Feb 2027",
                "remarks": "Environmental clearance awaited from OSPCB.",
                "dpr_cost": 980.0,
                "billing_pct": 85.0,
                "claimed": 280.0,
                "recv": 220.0
            },
            {
                "sl_no": 4,
                "project_name": "Pond Rejuvenation (Khetrajpur)",
                "district": "Sambalpur",
                "ulb": "Sambalpur MC",
                "type_name": "Waterbody / Urban Ecology",
                "current_status": "Structural Review",
                "timeline": "Apr 2026 - Dec 2026",
                "remarks": "Design modification as per review comments.",
                "dpr_cost": 720.0,
                "billing_pct": 80.0,
                "claimed": 160.0,
                "recv": 140.0
            },
            {
                "sl_no": 5,
                "project_name": "Market Complex (Zone-II)",
                "district": "Rourkela",
                "ulb": "Rourkela MC",
                "type_name": "Commercial / Market",
                "current_status": "DPR Submitted",
                "timeline": "Jul 2026 - Apr 2028",
                "remarks": "Land handover from ULB expected by 15 Nov 2026.",
                "dpr_cost": 2100.0,
                "billing_pct": 80.0,
                "claimed": 350.0,
                "recv": 300.0
            },
            {
                "sl_no": 6,
                "project_name": "Bus Stand Modernization",
                "district": "Balasore",
                "ulb": "Balasore MC",
                "type_name": "Transport / Mobility",
                "current_status": "Approval Pending",
                "timeline": "May 2026 - Jan 2027",
                "remarks": "Traffic NOC pending from district administration.",
                "dpr_cost": 1250.0,
                "billing_pct": 75.0,
                "claimed": 310.0,
                "recv": 260.0
            },
            {
                "sl_no": 7,
                "project_name": "Urban Public Plaza & OAT",
                "district": "Berhampur",
                "ulb": "Berhampur MC",
                "type_name": "Public Spaces",
                "current_status": "In Progress",
                "timeline": "Jun 2026 - Mar 2027",
                "remarks": "Civil works at 35% completion.",
                "dpr_cost": 890.0,
                "billing_pct": 80.0,
                "claimed": 420.0,
                "recv": 380.0
            },
            {
                "sl_no": 8,
                "project_name": "Integrated Urban Park",
                "district": "Baripada",
                "ulb": "Baripada MC",
                "type_name": "Parks & Recreation",
                "current_status": "Completed",
                "timeline": "Jan 2026 - Oct 2026",
                "remarks": "Project completed. Final report submitted.",
                "dpr_cost": 640.0,
                "billing_pct": 80.0,
                "claimed": 512.0,
                "recv": 512.0
            }
        ]

        # Additional Priority Exception Projects
        priority_exception_additional = [
            {
                "project_name": "Auditorium & Cultural Centre",
                "district": "Bhubaneswar",
                "ulb": "BMC",
                "type_name": "Civic Infrastructure",
                "current_status": "Cost Estimation",
                "timeline": "Aug 2026 - Dec 2027",
                "remarks": "Cost estimate exceeds the DPR by 12%. Under review by PMU.",
                "dpr_cost": 2800.0,
                "billing_pct": 80.0,
                "claimed": 200.0,
                "recv": 180.0
            }
        ]

        # Targets:
        # Districts: Bhubaneswar: 22, Cuttack: 18, Puri: 14, Sambalpur: 12, Rourkela: 11, Balasore: 10, Berhampur: 9, Baripada: 8
        # Other districts (12 districts): 24 projects (2 each)
        # Lifecycle: Concept/Design: 18, Structural Review: 14, Cost Estimation: 21, DPR Submitted: 27, Approval Pending: 22, Approved: 26 (Total 128)

        # Track quotas
        district_quotas = {
            "Bhubaneswar": 22,
            "Cuttack": 18,
            "Puri": 14,
            "Sambalpur": 12,
            "Rourkela": 11,
            "Balasore": 10,
            "Berhampur": 9,
            "Baripada": 8
        }
        
        other_districts = [
            "Angul", "Bargarh", "Bhadrak", "Balangir", "Dhenkanal", "Jajpur",
            "Jharsuguda", "Kalahandi", "Kendrapara", "Koraput", "Rayagada", "Jagatsinghpur"
        ]
        for od in other_districts:
            district_quotas[od] = 2

        lifecycle_quotas = {
            "Concept / Design": 18,
            "Structural Review": 14,
            "Cost Estimation": 21,
            "DPR Submitted": 27,
            "Approval Pending": 22,
            "Approved": 26
        }

        # Deduct already placed primary projects
        all_seeded_projects = []
        for p in primary_projects:
            dist = p["district"]
            st = p["current_status"]
            # Map "Completed" or "In Progress" to lifecycle category for quota
            l_key = st if st in lifecycle_quotas else ("Approved" if st == "Completed" else "DPR Submitted")
            lifecycle_quotas[l_key] -= 1
            district_quotas[dist] -= 1
            all_seeded_projects.append(p)

        for p in priority_exception_additional:
            dist = p["district"]
            st = p["current_status"]
            lifecycle_quotas[st] -= 1
            district_quotas[dist] -= 1
            all_seeded_projects.append(p)

        # Realistic project templates
        templates = [
            ("Lakefront Promenade & Eco Walkway", "Waterbody / Urban Ecology", "Civil lake desilting and pathway paving."),
            ("Smart Multi-Level Automated Parking", "Civic Infrastructure", "Structural RCC framework in progress."),
            ("Heritage Streetscape & Facade Renewal", "Heritage & Cultural Precincts", "Conservation stone masonry and period lampposts."),
            ("Urban Biodiversity Park & Children Zone", "Parks & Recreation", "Native trees plantation and jogging trails."),
            ("Integrated Vegetable & Fish Market", "Commercial / Market", "Pre-engineered structural roof erection."),
            ("Non-Motorized Transport Corridor", "Transport / Mobility", "Tactile paved tracks and cycle docking bays."),
            ("Riverview Deck & Public Amphitheatre", "Public Spaces", "Riverside stepped revetment and seating."),
            ("Decentralized Material Recovery Facility", "Solid Waste & Sanitation Facilities", "Installation of dry waste shredders."),
            ("Historic Temple Pond Revitalization", "Waterbody / Urban Ecology", "Bio-remediation floating wetlands deployed."),
            ("Sports Complex & Indoor Badminton Arena", "Civic Infrastructure", "Indoor wooden court installation."),
            ("Linear Canal Waterfront Walkway", "Riverfront / Open Space", "Embankment pitching and LED bollard lights."),
            ("Cultural Exhibition Plaza & Crafts Mart", "Public Spaces", "Artisans display kiosks and paver blocks.")
        ]

        t_idx = 0
        # Distribute remaining quotas
        available_lifecycles = []
        for l_name, cnt in lifecycle_quotas.items():
            available_lifecycles.extend([l_name] * cnt)

        l_idx = 0
        for dist, req_cnt in district_quotas.items():
            ulb_name = f"{dist} Municipality"
            if dist == "Bhubaneswar": ulb_name = "BMC"
            elif dist == "Cuttack": ulb_name = "Cuttack MC"
            elif dist == "Puri": ulb_name = "Puri MC"
            elif dist == "Sambalpur": ulb_name = "Sambalpur MC"
            elif dist == "Rourkela": ulb_name = "Rourkela MC"
            elif dist == "Balasore": ulb_name = "Balasore MC"
            elif dist == "Berhampur": ulb_name = "Berhampur MC"
            elif dist == "Baripada": ulb_name = "Baripada MC"

            for i in range(req_cnt):
                tmpl_title, tmpl_type, tmpl_rem = templates[t_idx % len(templates)]
                t_idx += 1
                curr_st = available_lifecycles[l_idx] if l_idx < len(available_lifecycles) else "In Progress"
                l_idx += 1

                p_entry = {
                    "project_name": f"{dist} {tmpl_title} (Phase {((i % 3) + 1)})",
                    "district": dist,
                    "ulb": ulb_name,
                    "type_name": tmpl_type,
                    "current_status": curr_st,
                    "timeline": "Jul 2026 - Mar 2028" if "Submitted" in curr_st or "Review" in curr_st else "Jan 2026 - Dec 2027",
                    "remarks": tmpl_rem,
                    "dpr_cost": round(450.0 + (i * 125.0) + (t_idx * 30.0), 2),
                    "billing_pct": 80.0,
                    "claimed": round(150.0 + (i * 40.0), 2),
                    "recv": round(120.0 + (i * 35.0), 2)
                }
                all_seeded_projects.append(p_entry)

        # Distribution of the 7 stages across 128 projects
        stage_substeps_map = {
            "A": "A1,A2",
            "B": "A1,A2,A3,A4,B1,B2",
            "C": "A1,A2,A3,A4,B1,B2,B3,C1",
            "D": "A1,A2,A3,A4,B1,B2,B3,C1,C2,D1",
            "E": "A1,A2,A3,A4,B1,B2,B3,C1,C2,D1,D2,E1",
            "F": "A1,A2,A3,A4,B1,B2,B3,C1,C2,D1,D2,E1,E2,F1,F2",
            "G": "A1,A2,A3,A4,B1,B2,B3,C1,C2,D1,D2,E1,E2,F1,F2,F3,G1,G2"
        }
        seeder_stages = ["A"] * 18 + ["B"] * 21 + ["C"] * 14 + ["D"] * 22 + ["E"] * 12 + ["F"] * 15 + ["G"] * 26

        # Save all 128 projects
        for idx, p_dict in enumerate(all_seeded_projects, start=1):
            pt = type_map.get(p_dict["type_name"]) or type_map["Civic Infrastructure"]
            dpr = float(p_dict.get("dpr_cost", 800.0))
            pct = float(p_dict.get("billing_pct", 80.0))
            b_cost = round(dpr * (pct / 100.0), 2)
            claimed = float(p_dict.get("claimed", 250.0))
            recv = float(p_dict.get("recv", 200.0))

            s_key = seeder_stages[idx - 1] if idx - 1 < len(seeder_stages) else "D"
            c_subs = stage_substeps_map.get(s_key, "A1,A2")
            p_pct = calculate_substep_progress(c_subs)

            proj = Project(
                sl_no=idx,
                project_name=p_dict["project_name"],
                district=p_dict["district"],
                ulb=p_dict["ulb"],
                project_type_id=pt.id,
                current_status=p_dict["current_status"],
                timeline=p_dict.get("timeline", "2026 - 2027"),
                remarks=p_dict.get("remarks", ""),
                dpr_cost=dpr,
                billing_pct=pct,
                billing_cost=b_cost,
                bill_claimed=claimed,
                received_from_ulb=recv,
                completed_substeps=c_subs,
                progress_pct=p_pct,
                created_by="admin"
            )
            db.add(proj)
        db.commit()

        # Seed initial financial monthly records
        months_meta = [
            ("2026-01", "Jan 2026", 0.28, 0.25, 0.22),
            ("2026-02", "Feb 2026", 0.32, 0.30, 0.28),
            ("2026-03", "Mar 2026", 0.25, 0.25, 0.26),
            ("2026-04", "Apr 2026", 0.15, 0.20, 0.24)
        ]

        saved_projects = db.query(Project).all()
        for proj in saved_projects[:20]: # Sample monthly entries
            b_cost = proj.billing_cost or 500.0
            b_claim = proj.bill_claimed or 200.0
            r_recv = proj.received_from_ulb or 150.0

            for m_year, m_label, r_cost, r_claim, r_recv_ratio in months_meta:
                rec = ProjectFinancialRecord(
                    project_id=proj.id,
                    month_year=m_year,
                    month_label=m_label,
                    billing_cost=round(b_cost * r_cost, 2),
                    bill_claimed=round(b_claim * r_claim, 2),
                    received_from_ulb=round(r_recv * r_recv_ratio, 2),
                    remarks=f"Billing cycle entry for {m_label}"
                )
                db.add(rec)
        db.commit()
        logger.info(f"Seeded {len(saved_projects)} PMIS projects successfully.")

def seed_lifecycle_masters(db: Session):
    """
    Seeds the 7 Major Steps into lifecycle_steps and ensures every ProjectType
    has its default grouped sub-steps in project_type_lifecycle_substeps.
    """
    step_id_map = {}
    for step_def in LIFECYCLE_STEPS:
        s_code = step_def["id"]
        step_obj = db.query(LifecycleStep).filter_by(step_code=s_code).first()
        if not step_obj:
            step_obj = LifecycleStep(
                step_code=s_code,
                step_no=step_def["step_no"],
                step_name=step_def["name"],
                weight=float(step_def["weight"]),
                icon=step_def.get("icon", "circle"),
                display_order=step_def["step_no"]
            )
            db.add(step_obj)
            db.flush()
        else:
            step_obj.step_no = step_def["step_no"]
            step_obj.display_order = step_def["step_no"]
            db.flush()
        step_id_map[s_code] = step_obj.id
    db.commit()

    # Seed sub-steps for all project types if missing
    project_types = db.query(ProjectType).all()
    pt_ids = [pt.id for pt in project_types]
    
    substeps_to_add = []
    for pt_id in pt_ids:
        existing_sub_count = db.query(ProjectTypeLifecycleSubstep).filter_by(project_type_id=pt_id).count()
        if existing_sub_count == 0:
            order = 1
            for step_def in LIFECYCLE_STEPS:
                parent_step_id = step_id_map.get(step_def["id"])
                if not parent_step_id:
                    continue
                for ss in step_def["substeps"]:
                    sub_obj = ProjectTypeLifecycleSubstep(
                        project_type_id=pt_id,
                        step_id=parent_step_id,
                        substep_code=ss["id"],
                        substep_name=ss["name"],
                        weight=float(ss["weight"]),
                        display_order=order
                    )
                    substeps_to_add.append(sub_obj)
                    order += 1
    if substeps_to_add:
        db.add_all(substeps_to_add)
        db.commit()
    logger.info("Lifecycle Major Steps and Type-Wise Sub-steps verified/seeded.")


def reset_database_projects_to_zero(db: Session):
    """
    Clears all project and project financial records from the database.
    Retains user accounts and master configurations.
    """
    pfr_count = db.query(ProjectFinancialRecord).delete()
    proj_count = db.query(Project).delete()
    db.commit()
    logger.info(f"Reset complete: deleted {proj_count} projects and {pfr_count} financial records. Project count is 0.")
    return proj_count, pfr_count

