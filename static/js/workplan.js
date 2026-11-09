// ==========================================================================
// WORK PLAN MODULE (Independent Excel Timeline - Sheet 5)
// ==========================================================================

let workplanCache = null;
let workplanFilteredRecords = [];

function loadWorkPlan() {
  const tbody = document.getElementById('workplanTableBody');
  if (tbody && (!workplanCache || workplanCache.records.length === 0)) {
    tbody.innerHTML = `<tr><td colspan="12" style="text-align: center; padding: 40px; color: #64748b;">Loading Work Plan developmental timeline...</td></tr>`;
  }

  fetch('/api/workplan')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      workplanCache = data;
      initWorkPlanFilters();
      applyWorkPlanFilters();
    })
    .catch(err => {
      console.error('Error loading work plan:', err);
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="12" style="text-align: center; padding: 40px; color: #ef4444;">Failed to load Work Plan data. Please retry.</td></tr>`;
      }
    });
}

function initWorkPlanFilters() {
  if (!workplanCache) return;

  // Populate District Dropdown
  const distSelect = document.getElementById('wpFilterDistrict');
  if (distSelect && distSelect.options.length <= 1) {
    const districts = workplanCache.districts || [];
    distSelect.innerHTML = `<option value="ALL">All Districts</option>` +
      districts.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  }

  // Populate ULB Dropdown
  updateWorkPlanUlbDropdown();

  // Populate Month Dropdown
  const monthSelect = document.getElementById('wpFilterMonth');
  if (monthSelect && monthSelect.options.length <= 1) {
    const months = ['NOV', 'DEC', 'JAN', 'FEB'];
    monthSelect.innerHTML = `<option value="ALL">All Timeline Months</option>` +
      months.map(m => `<option value="${m}">${m}</option>`).join('');
  }
}

function onWorkPlanDistrictChange() {
  updateWorkPlanUlbDropdown();
  applyWorkPlanFilters();
}

function updateWorkPlanUlbDropdown() {
  if (!workplanCache) return;
  const distSelect = document.getElementById('wpFilterDistrict');
  const ulbSelect = document.getElementById('wpFilterUlb');
  if (!ulbSelect) return;

  const selectedDist = distSelect ? distSelect.value : 'ALL';
  const records = workplanCache.records || [];

  let matchingUlbs = [];
  if (selectedDist === 'ALL') {
    matchingUlbs = workplanCache.ulbs || [];
  } else {
    matchingUlbs = [...new Set(records.filter(r => r.district === selectedDist).map(r => r.ulb))].sort();
  }

  const currentVal = ulbSelect.value;
  ulbSelect.innerHTML = `<option value="ALL">All ULBs (${matchingUlbs.length})</option>` +
    matchingUlbs.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');

  if (matchingUlbs.includes(currentVal)) {
    ulbSelect.value = currentVal;
  }
}

function resetWorkPlanFilters() {
  const distSelect = document.getElementById('wpFilterDistrict');
  const ulbSelect = document.getElementById('wpFilterUlb');
  const projInput = document.getElementById('wpFilterProject');
  const monthSelect = document.getElementById('wpFilterMonth');

  if (distSelect) distSelect.value = 'ALL';
  if (ulbSelect) ulbSelect.value = 'ALL';
  if (projInput) projInput.value = '';
  if (monthSelect) monthSelect.value = 'ALL';

  updateWorkPlanUlbDropdown();
  applyWorkPlanFilters();
}

function applyWorkPlanFilters() {
  if (!workplanCache || !workplanCache.records) return;

  const distSelect = document.getElementById('wpFilterDistrict');
  const ulbSelect = document.getElementById('wpFilterUlb');
  const projInput = document.getElementById('wpFilterProject');
  const monthSelect = document.getElementById('wpFilterMonth');

  const selectedDist = distSelect ? distSelect.value : 'ALL';
  const selectedUlb = ulbSelect ? ulbSelect.value : 'ALL';
  const searchProj = projInput ? projInput.value.trim().toLowerCase() : '';
  const selectedMonth = monthSelect ? monthSelect.value : 'ALL';

  const allRecords = workplanCache.records;

  // Filter records
  const isSearchActive = (searchProj.length > 0) || (selectedMonth !== 'ALL');

  workplanFilteredRecords = allRecords.filter(r => {
    if (selectedDist !== 'ALL' && r.district !== selectedDist) return false;
    if (selectedUlb !== 'ALL' && r.ulb !== selectedUlb) return false;
    if (searchProj && !(r.project_name || '').toLowerCase().includes(searchProj)) return false;
    if (selectedMonth !== 'ALL') {
      const dpr = String(r.dpr_submission || '').toUpperCase();
      const app = String(r.approval_month || '').toUpperCase();
      const bill = String(r.billing_month || '').toUpperCase();
      if (!dpr.includes(selectedMonth) && !app.includes(selectedMonth) && !bill.includes(selectedMonth)) {
        return false;
      }
    }
    return true;
  });

  // Update summary badges
  updateWorkPlanSummaryBadges(workplanFilteredRecords);

  // Render Table:
  // If search is active (showing non-contiguous subset of projects), render flat rows with resolved values
  // If full view or ULB/District only filter, render merged cells with accurate rowspan
  renderWorkPlanTable(workplanFilteredRecords, isSearchActive);
}

function updateWorkPlanSummaryBadges(records) {
  const totalProjectsEl = document.getElementById('wpKpiTotalProjects');
  const totalUlbsEl = document.getElementById('wpKpiTotalUlbs');
  const badgeRecordsCount = document.getElementById('wpTableCountBadge');

  const uniqueUlbs = new Set(records.map(r => r.ulb)).size;

  if (totalProjectsEl) totalProjectsEl.innerText = records.length;
  if (totalUlbsEl) totalUlbsEl.innerText = uniqueUlbs;
  if (badgeRecordsCount) badgeRecordsCount.innerText = `${records.length} Projects (${uniqueUlbs} ULBs)`;
}

function renderWorkPlanTable(records, isSearchActive) {
  const tbody = document.getElementById('workplanTableBody');
  if (!tbody) return;

  if (!records || records.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="12" style="text-align: center; padding: 48px 20px; color: #64748b;">
          <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#94a3b8" stroke-width="1.5" style="margin-bottom: 8px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <div style="font-size: 14px; font-weight: 600; color: #475569;">No projects found matching the selected filters.</div>
          <p style="font-size: 12px; margin-top: 4px;">Try clearing search keywords or selecting "All Districts / All ULBs".</p>
          <button type="button" class="btn-primary" onclick="resetWorkPlanFilters()" style="margin-top: 12px; font-size: 12px; height: 30px; padding: 0 14px;">Reset Filters</button>
        </td>
      </tr>
    `;
    return;
  }

  // If search or month filter is active: render each matching project row with full resolved cell values (no broken rowspan)
  if (isSearchActive) {
    tbody.innerHTML = records.map((r, idx) => `
      <tr class="workplan-row">
        <td style="text-align: center; font-weight: 600; color: #475569;">${r.ulb_sl !== null ? r.ulb_sl : '-'}</td>
        <td style="font-weight: 600; color: #0284c7;">${escapeHtml(r.district || '')}</td>
        <td style="font-weight: 600; color: #0f172a;">${escapeHtml(r.ulb || '')}</td>
        <td style="text-align: center; font-weight: 600; color: #64748b;">${escapeHtml(r.proj_sl || String(idx + 1))}</td>
        <td style="font-weight: 600; color: #0f172a;">${escapeHtml(r.project_name || '')}</td>
        <td style="text-align: center;">${formatWorkPlanCell(r.arch_mandays)}</td>
        <td style="text-align: center;">${formatWorkPlanCell(r.struct_mandays)}</td>
        <td style="text-align: center;">${formatWorkPlanCell(r.mep_mandays)}</td>
        <td style="text-align: center;">${formatWorkPlanCell(r.est_mandays)}</td>
        <td style="text-align: center;">${formatWorkPlanMonthBadge(r.dpr_submission)}</td>
        <td style="text-align: center;">${formatWorkPlanMonthBadge(r.approval_month)}</td>
        <td style="text-align: center;">${formatWorkPlanMonthBadge(r.billing_month)}</td>
      </tr>
    `).join('');
    return;
  }

  // Full / District / ULB view: Render true merged cells (rowspan) exactly like Excel!
  // Re-calculate rowspans dynamically for the visible record set
  const rowsHtml = [];
  const total = records.length;

  for (let i = 0; i < total; i++) {
    const r = records[i];

    // Determine ULB row span in current filtered records
    let ulbRowSpanHtml = '';
    const isFirstInUlb = (i === 0 || records[i - 1].ulb !== r.ulb);
    if (isFirstInUlb) {
      let count = 1;
      while (i + count < total && records[i + count].ulb === r.ulb) {
        count++;
      }
      ulbRowSpanHtml = `
        <td rowspan="${count}" style="text-align: center; font-weight: 700; color: #334155; vertical-align: middle; background: #f8fafc; border-right: 1px solid #e2e8f0;">${r.ulb_sl !== null ? r.ulb_sl : '-'}</td>
        <td rowspan="${count}" style="font-weight: 600; color: #0284c7; vertical-align: middle; background: #f8fafc; border-right: 1px solid #e2e8f0;">${escapeHtml(r.district || '')}</td>
        <td rowspan="${count}" style="font-weight: 700; color: #0f172a; vertical-align: middle; background: #f8fafc; border-right: 2px solid #cbd5e1;">${escapeHtml(r.ulb || '')}</td>
      `;
    }

    // Helper for milestone columns with merge info
    function renderColCell(val, mergeInfo, colKey) {
      if (!mergeInfo.is_merged) {
        return `<td style="text-align: center;">${formatColValue(val, colKey)}</td>`;
      }
      // If it is top-left, calculate how many consecutive visible rows share this merge group
      if (mergeInfo.is_top_left) {
        let span = 1;
        while (i + span < total && records[i + span][`${colKey}_merge`] && records[i + span][`${colKey}_merge`].merge_group === mergeInfo.merge_group) {
          span++;
        }
        return `<td rowspan="${span}" style="text-align: center; vertical-align: middle; background: #fafbfc; border: 1px solid #e2e8f0;">${formatColValue(val, colKey)}</td>`;
      }
      // If not top-left, skip emitting td
      return '';
    }

    function formatColValue(val, colKey) {
      if (['dpr_submission', 'approval_month', 'billing_month'].includes(colKey)) {
        return formatWorkPlanMonthBadge(val);
      }
      return formatWorkPlanCell(val);
    }

    const archCell = renderColCell(r.arch_mandays, r.arch_merge, 'arch');
    const structCell = renderColCell(r.struct_mandays, r.struct_merge, 'struct');
    const mepCell = renderColCell(r.mep_mandays, r.mep_merge, 'mep');
    const estCell = renderColCell(r.est_mandays, r.est_merge, 'est');
    const dprCell = renderColCell(r.dpr_submission, r.dpr_merge, 'dpr_submission');
    const apprCell = renderColCell(r.approval_month, r.approval_merge, 'approval_month');
    const billCell = renderColCell(r.billing_month, r.billing_merge, 'billing_month');

    rowsHtml.push(`
      <tr class="workplan-row">
        ${ulbRowSpanHtml}
        <td style="text-align: center; font-weight: 600; color: #64748b;">${escapeHtml(r.proj_sl || String(i + 1))}</td>
        <td style="font-weight: 600; color: #0f172a;">${escapeHtml(r.project_name || '')}</td>
        ${archCell}
        ${structCell}
        ${mepCell}
        ${estCell}
        ${dprCell}
        ${apprCell}
        ${billCell}
      </tr>
    `);
  }

  tbody.innerHTML = rowsHtml.join('');
}

function formatWorkPlanCell(val) {
  if (val === null || val === undefined || val === '') return '<span style="color:#cbd5e1;">-</span>';
  const str = String(val).trim();
  const lower = str.toLowerCase();

  if (lower === 'done') {
    return `<span class="wp-badge wp-badge-done">✓ Done</span>`;
  }
  if (lower.includes('out-source') || lower.includes('outsource')) {
    return `<span class="wp-badge wp-badge-outsource">⚙ Out-source</span>`;
  }
  if (lower.includes('ankan') || lower.includes('basa')) {
    return `<span class="wp-badge wp-badge-arch">Ar. Ankan Basa</span>`;
  }
  if (/^\d+(\.\d+)?$/.test(str)) {
    return `<span class="wp-mandays-pill">${str}</span>`;
  }
  return `<span style="font-size: 11.5px; font-weight: 600; color: #334155;">${escapeHtml(str)}</span>`;
}

function formatWorkPlanMonthBadge(val) {
  if (val === null || val === undefined || val === '') return '<span style="color:#cbd5e1;">-</span>';
  const str = String(val).trim();
  const upper = str.toUpperCase();

  if (upper === 'DONE') {
    return `<span class="wp-badge wp-badge-done">✓ Done</span>`;
  }
  if (['NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT'].includes(upper)) {
    return `<span class="wp-badge wp-badge-month wp-month-${upper.toLowerCase()}">${upper}</span>`;
  }
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) {
    return `<span class="wp-badge wp-badge-date">${str}</span>`;
  }
  return `<span style="font-size: 11.5px; font-weight: 600; color: #0f172a;">${escapeHtml(str)}</span>`;
}

function exportWorkPlanToExcel() {
  if (!workplanFilteredRecords || workplanFilteredRecords.length === 0) {
    alert('No Work Plan records available to export.');
    return;
  }

  if (typeof XLSX === 'undefined') {
    alert('Excel export library is not available.');
    return;
  }

  const exportData = workplanFilteredRecords.map((r, idx) => ({
    'Sl No': r.ulb_sl !== null ? r.ulb_sl : '',
    'District': r.district || '',
    'Name of ULBs': r.ulb || '',
    'Project #': r.proj_sl || idx + 1,
    'Name of the Project': r.project_name || '',
    'MAN DAYS: Architectural Works': r.arch_mandays || '',
    'MAN DAYS: Structural Drawings': r.struct_mandays || '',
    'MAN DAYS: MEP Drawings': r.mep_mandays || '',
    'MAN DAYS: Estimation': r.est_mandays || '',
    'DPR Submission': r.dpr_submission || '',
    'Approval (Tentative Month)': r.approval_month || '',
    'Billing (Tentative Month)': r.billing_month || ''
  }));

  const ws = XLSX.utils.json_to_sheet(exportData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Work Plan Timeline');

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  XLSX.writeFile(wb, `ULBs_Work_Plan_Timeline_${dateStr}.xlsx`);
}

