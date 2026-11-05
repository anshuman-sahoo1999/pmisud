import logging
from sqlalchemy.orm import Session
from backend.models import User, ProjectType, ProjectTypeStatus, Project, ProjectFinancialRecord, LifecycleStep, ProjectTypeLifecycleSubstep

logger = logging.getLogger("pmis_seeder")

def seed_initial_data(db: Session, force_refresh: bool = False, seed_projects: bool = False):
    """
    Ensures default Admin & User login accounts exist so the application can be accessed.
    Strictly NO pre-seeded project types, steps, sub-steps, or projects.
    All masters, steps, sub-steps, weight percentages, and projects are 100% user-created.
    """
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
        logger.info("Default Admin and User accounts verified/seeded.")
    return


def clear_all_masters_and_projects(db: Session):
    """
    Cleans and clears all project types, statuses, steps, sub-steps, projects,
    and financial records from the database.
    Retains ONLY user login accounts so the database is in a pristine, zero-data state.
    """
    pfr = db.query(ProjectFinancialRecord).delete()
    prj = db.query(Project).delete()
    subs = db.query(ProjectTypeLifecycleSubstep).delete()
    stps = db.query(LifecycleStep).delete()
    stats = db.query(ProjectTypeStatus).delete()
    pts = db.query(ProjectType).delete()
    db.commit()
    logger.info(f"Cleaned database: deleted {pts} types, {stats} statuses, {stps} steps, {subs} substeps, {prj} projects, {pfr} financial records.")
    return {"project_types": pts, "steps": stps, "substeps": subs, "projects": prj}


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
