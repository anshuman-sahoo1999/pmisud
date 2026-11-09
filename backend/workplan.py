import os
import json
import shutil
import logging
from typing import Dict, Any, List

logger = logging.getLogger("pmis_workplan")

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
EXCEL_PATH = os.path.join(_THIS_DIR, "..", "ULbs _work_Project Time Line_Detail (1).xlsx")
JSON_CACHE_PATH = os.path.join(_THIS_DIR, "workplan_data.json")

# Map ULB string to District based on Odisha administrative divisions
def get_district_for_ulb(ulb_name: str) -> str:
    from backend.odisha_data import ODISHA_DISTRICTS_ULB_MAP
    clean = ulb_name.strip().lower()
    for dist, ulbs in ODISHA_DISTRICTS_ULB_MAP.items():
        for u in ulbs:
            u_clean = u.lower()
            if clean in u_clean or u_clean in clean:
                return dist
    if "kuchinda" in clean:
        return "Sambalpur"
    if "dhamangar" in clean or "dhamnagar" in clean or "chandbali" in clean:
        return "Bhadrak"
    if "narsinghpur" in clean or "badamba" in clean:
        return "Cuttack"
    if "daspalla" in clean:
        return "Nayagarh"
    if "anandapur" in clean or "barbil" in clean or "joda" in clean or "keonjhar" in clean:
        return "Kendujhar"
    return "Other"

def parse_workplan_excel() -> Dict[str, Any]:
    """Parse the visible Work Plan timeline sheet (ULBs_work_status (5)) from Excel."""
    import openpyxl

    resolved_excel_path = os.path.abspath(EXCEL_PATH)
    if not os.path.exists(resolved_excel_path):
        # Fallback to current working directory
        resolved_excel_path = os.path.join(os.getcwd(), "ULbs _work_Project Time Line_Detail (1).xlsx")

    if not os.path.exists(resolved_excel_path):
        logger.warning(f"Excel file not found at {resolved_excel_path}, checking JSON cache...")
        if os.path.exists(JSON_CACHE_PATH):
            with open(JSON_CACHE_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        return {"status": "error", "message": "Excel file and cache not found", "records": []}

    # Copy to a temporary file to avoid file lock in case user has Excel open
    temp_path = os.path.join(_THIS_DIR, "temp_workplan_read.xlsx")
    try:
        shutil.copy2(resolved_excel_path, temp_path)
        wb = openpyxl.load_workbook(temp_path, data_only=True)
    except Exception as e:
        logger.error(f"Error loading Excel copy: {e}")
        if os.path.exists(JSON_CACHE_PATH):
            with open(JSON_CACHE_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        raise e
    finally:
        pass

    target_sheet = "ULBs_work_status (5)"
    if target_sheet not in wb.sheetnames:
        # Fallback to active sheet
        target_sheet = wb.active.title

    ws = wb[target_sheet]

    # Pre-calculate merged cells lookup
    merged_lookup = {}
    for rng in ws.merged_cells.ranges:
        top_val = ws.cell(rng.min_row, rng.min_col).value
        for r in range(rng.min_row, rng.max_row + 1):
            for c in range(rng.min_col, rng.max_col + 1):
                merged_lookup[(r, c)] = {
                    "min_row": rng.min_row,
                    "max_row": rng.max_row,
                    "min_col": rng.min_col,
                    "max_col": rng.max_col,
                    "rowspan": rng.max_row - rng.min_row + 1,
                    "colspan": rng.max_col - rng.min_col + 1,
                    "is_top_left": (r == rng.min_row and c == rng.min_col),
                    "value": top_val
                }

    records: List[Dict[str, Any]] = []
    current_ulb_sl = None
    current_ulb_name = None

    totals = {"arch": 103, "struct": 101, "mep": 177, "est": 220}
    agency_notes = {
        "struct": "03 Nos. Outsource Str. Agencies are required to complete the job for these 101 Mandays",
        "mep": "04 Nos Outsource MEP Agencies are required to complete the job for this 177 Mandays",
        "est": "03 Nos Estimator (Excluding Satyanarayan Mishra & Dehuri Babu) are required to complete this job"
    }

    for r in range(3, ws.max_row + 1):
        c1 = ws.cell(r, 1).value
        c2 = ws.cell(r, 2).value
        c3 = ws.cell(r, 3).value

        # Check if this row is a ULB Header
        if c2 is not None and not str(c2).isdigit() and not str(c2).endswith("."):
            current_ulb_name = str(c2).strip()
            current_ulb_sl = c1 if c1 is not None else current_ulb_sl
            continue

        # Check for Total row (Row 85)
        if (c3 and "TOTAL" in str(c3).upper()) or (c2 and "TOTAL" in str(c2).upper()):
            totals["arch"] = ws.cell(r, 6).value or totals["arch"]
            totals["struct"] = ws.cell(r, 7).value or totals["struct"]
            totals["mep"] = ws.cell(r, 8).value or totals["mep"]
            totals["est"] = ws.cell(r, 9).value or totals["est"]
            continue

        # Check for Agency Notes row (Row 86)
        if c3 is None and (ws.cell(r, 7).value or ws.cell(r, 8).value or ws.cell(r, 9).value):
            if ws.cell(r, 7).value:
                agency_notes["struct"] = str(ws.cell(r, 7).value).strip()
            if ws.cell(r, 8).value:
                agency_notes["mep"] = str(ws.cell(r, 8).value).strip()
            if ws.cell(r, 9).value:
                agency_notes["est"] = str(ws.cell(r, 9).value).strip()
            continue

        if c3 is not None and str(c3).strip():
            proj_name = str(c3).strip()
            proj_sl = c2
            dist = get_district_for_ulb(current_ulb_name or "Unknown")

            def resolve_cell(col_idx: int):
                val = ws.cell(r, col_idx).value
                merge_info = {"rowspan": 1, "colspan": 1, "is_top_left": True, "is_merged": False}
                if (r, col_idx) in merged_lookup:
                    m = merged_lookup[(r, col_idx)]
                    val = m["value"]
                    merge_info = {
                        "rowspan": m["rowspan"],
                        "colspan": m["colspan"],
                        "is_top_left": m["is_top_left"],
                        "is_merged": True,
                        "merge_group": f"r{m['min_row']}_c{m['min_col']}"
                    }
                return val, merge_info

            v_arch, m_arch = resolve_cell(6)
            v_struct, m_struct = resolve_cell(7)
            v_mep, m_mep = resolve_cell(8)
            v_est, m_est = resolve_cell(9)
            v_dpr, m_dpr = resolve_cell(10)
            v_appr, m_appr = resolve_cell(11)
            v_bill, m_bill = resolve_cell(12)

            records.append({
                "row_idx": r,
                "ulb_sl": current_ulb_sl,
                "ulb": current_ulb_name,
                "district": dist,
                "proj_sl": str(proj_sl).strip() if proj_sl is not None else "",
                "project_name": proj_name,
                "arch_mandays": v_arch,
                "arch_merge": m_arch,
                "struct_mandays": v_struct,
                "struct_merge": m_struct,
                "mep_mandays": v_mep,
                "mep_merge": m_mep,
                "est_mandays": v_est,
                "est_merge": m_est,
                "dpr_submission": v_dpr,
                "dpr_merge": m_dpr,
                "approval_month": v_appr,
                "approval_merge": m_appr,
                "billing_month": v_bill,
                "billing_merge": m_bill,
            })

    try:
        if os.path.exists(temp_path):
            os.remove(temp_path)
    except Exception:
        pass

    districts = sorted(list(set(r["district"] for r in records if r["district"])))
    ulbs = sorted(list(set(r["ulb"] for r in records if r["ulb"])))

    result = {
        "status": "success",
        "sheet_name": target_sheet,
        "total_records": len(records),
        "total_ulbs": len(ulbs),
        "districts": districts,
        "ulbs": ulbs,
        "totals": totals,
        "agency_notes": agency_notes,
        "records": records
    }

    # Save to JSON cache for instant load
    try:
        with open(JSON_CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2)
    except Exception as e:
        logger.warning(f"Could not save JSON cache: {e}")

    return result

def get_workplan_data() -> Dict[str, Any]:
    """Retrieve Work Plan data, using cached JSON if available or parsing Excel."""
    if os.path.exists(JSON_CACHE_PATH):
        try:
            with open(JSON_CACHE_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            logger.error(f"Error reading workplan JSON cache: {e}")
    return parse_workplan_excel()
