// ==========================================================================
// WORK PLAN & WORK TIMELINE UPDATE MODULE (Independent Excel Sheet 5 Fidelity)
// ==========================================================================

let workplanCache = null;
let workplanFilteredRecords = [];
let workplanUpdateFilteredRecords = [];

// ----------------- DATA LOADING -----------------

function loadWorkPlan(forceRefresh = false) {
  const tbody = document.getElementById('workplanTableBody');
  if (tbody && (!workplanCache || workplanCache.records.length === 0 || forceRefresh)) {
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
      // Also update Work Timeline Update view if on screen
      if (document.getElementById('workplanUpdateTableBody')) {
        initWorkPlanUpdateFilters();
        applyWorkPlanUpdateFilters();
      }
    })
    .catch(err => {
      console.error('Error loading work plan:', err);
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="12" style="text-align: center; padding: 40px; color: #ef4444;">Failed to load Work Plan data. Please retry.</td></tr>`;
      }
    });
}

function loadWorkPlanUpdateView() {
  const tbody = document.getElementById('workplanUpdateTableBody');
  if (tbody && (!workplanCache || workplanCache.records.length === 0)) {
    tbody.innerHTML = `<tr><td colspan="12" style="text-align: center; padding: 30px; color: #64748b;">Loading work timeline projects...</td></tr>`;
  }

  if (workplanCache && workplanCache.records && workplanCache.records.length > 0) {
    initWorkPlanUpdateFilters();
    applyWorkPlanUpdateFilters();
  } else {
    loadWorkPlan();
  }
}

// ----------------- TABULAR VIEW FILTERS (Sheet 5) -----------------

function initWorkPlanFilters() {
  if (!workplanCache) return;

  const distSelect = document.getElementById('wpFilterDistrict');
  if (distSelect && distSelect.options.length <= 1) {
    const districts = workplanCache.districts || [];
    distSelect.innerHTML = `<option value="ALL">All Districts</option>` +
      districts.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  }

  updateWorkPlanUlbDropdown();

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

// When a Timeline Month is selected, show ONLY that month in the month columns
// (other months are blanked). Original records stay untouched for edit/export.
function wpMonthOnlyView(records, selectedMonth) {
  if (!selectedMonth || selectedMonth === 'ALL') return records;
  const keep = (v) => (String(v || '').trim().toUpperCase() === selectedMonth ? v : null);
  return records.map(r => Object.assign({}, r, {
    dpr_submission: keep(r.dpr_submission),
    approval_month: keep(r.approval_month),
    billing_month: keep(r.billing_month)
  }));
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
  const isSearchActive = (searchProj.length > 0) || (selectedMonth !== 'ALL');

  workplanFilteredRecords = allRecords.filter(r => {
    if (selectedDist !== 'ALL' && r.district !== selectedDist) return false;
    if (selectedUlb !== 'ALL' && r.ulb !== selectedUlb) return false;
    if (searchProj && !(r.project_name || '').toLowerCase().includes(searchProj)) return false;
    if (selectedMonth !== 'ALL') {
      const dpr = String(r.dpr_submission || '').toUpperCase();
      const app = String(r.approval_month || '').toUpperCase();
      const bill = String(r.billing_month || '').toUpperCase();
      if (dpr.trim() !== selectedMonth && app.trim() !== selectedMonth && bill.trim() !== selectedMonth) {
        return false;
      }
    }
    return true;
  });

  updateWorkPlanSummaryBadges(workplanFilteredRecords);
  renderWorkPlanTable(wpMonthOnlyView(workplanFilteredRecords, selectedMonth), isSearchActive);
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

// ----------------- TABULAR VIEW RENDERING (Merged Cells Fidelity) -----------------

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

  // Flat rendering for non-contiguous search results
  if (isSearchActive) {
    tbody.innerHTML = records.map((r, idx) => `
      <tr class="workplan-row">
        <td style="text-align: center; font-weight: 600; color: #475569;">${r.ulb_sl !== null ? r.ulb_sl : '-'}</td>
        <td style="font-weight: 600; color: #0284c7;">${escapeHtml(r.district || '')}</td>
        <td style="font-weight: 600; color: #0f172a;">${escapeHtml(r.ulb || '')}</td>
        <td style="text-align: center; font-weight: 600; color: #64748b;">${escapeHtml(r.proj_sl || String(idx + 1))}</td>
        <td style="font-weight: 600; color: #0f172a;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span>${escapeHtml(r.project_name || '')}</span>
            <button type="button" onclick="openEditWorkTimelineModal(${r.row_idx})" title="Edit Project Timeline" style="background:none; border:none; cursor:pointer; color:#0b4ea2; padding:2px;">
              <svg class="icon-svg" style="width:13px; height:13px;" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
          </div>
        </td>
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

  // Merged view with true rowspan fidelity, accounting for value changes
  const rowsHtml = [];
  const total = records.length;

  for (let i = 0; i < total; i++) {
    const r = records[i];

    // Determine ULB rowspan in visible records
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

    // Dynamic merged cell renderer that splits if a cell value was independently updated
    function renderColCell(val, mergeInfo, colKey) {
      if (!mergeInfo || !mergeInfo.is_merged) {
        return `<td style="text-align: center;">${formatColValue(val, colKey)}</td>`;
      }

      // Check if previous visible row shares this merge group AND has identical value
      const prevSame = (i > 0 && records[i - 1][`${colKey}_merge`] &&
                        records[i - 1][`${colKey}_merge`].merge_group === mergeInfo.merge_group &&
                        records[i - 1][colKey] === val);

      if (prevSame) {
        // Handled by the predecessor cell's rowspan
        return '';
      }

      // Calculate how many consecutive rows share this merge group AND have identical value
      let span = 1;
      while (i + span < total &&
             records[i + span][`${colKey}_merge`] &&
             records[i + span][`${colKey}_merge`].merge_group === mergeInfo.merge_group &&
             records[i + span][colKey] === val) {
        span++;
      }

      if (span > 1) {
        return `<td rowspan="${span}" style="text-align: center; vertical-align: middle; background: #fafbfc; border: 1px solid #e2e8f0;">${formatColValue(val, colKey)}</td>`;
      }
      return `<td style="text-align: center; border: 1px solid #e2e8f0;">${formatColValue(val, colKey)}</td>`;
    }

    function formatColValue(val, colKey) {
      if (['dpr_submission', 'approval_month', 'billing_month'].includes(colKey)) {
        return formatWorkPlanMonthBadge(val);
      }
      return formatWorkPlanCell(val);
    }

    const archCell = renderColCell(r.arch_mandays, r.arch_merge, 'arch_mandays');
    const structCell = renderColCell(r.struct_mandays, r.struct_merge, 'struct_mandays');
    const mepCell = renderColCell(r.mep_mandays, r.mep_merge, 'mep_mandays');
    const estCell = renderColCell(r.est_mandays, r.est_merge, 'est_mandays');
    const dprCell = renderColCell(r.dpr_submission, r.dpr_merge, 'dpr_submission');
    const apprCell = renderColCell(r.approval_month, r.approval_merge, 'approval_month');
    const billCell = renderColCell(r.billing_month, r.billing_merge, 'billing_month');

    rowsHtml.push(`
      <tr class="workplan-row">
        ${ulbRowSpanHtml}
        <td style="text-align: center; font-weight: 600; color: #64748b;">${escapeHtml(r.proj_sl || String(i + 1))}</td>
        <td style="font-weight: 600; color: #0f172a;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span>${escapeHtml(r.project_name || '')}</span>
            <button type="button" onclick="openEditWorkTimelineModal(${r.row_idx})" title="Edit Project Timeline" style="background:none; border:none; cursor:pointer; color:#0b4ea2; padding:2px;">
              <svg class="icon-svg" style="width:13px; height:13px;" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
          </div>
        </td>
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

// ----------------- WORK TIMELINE UPDATE VIEW (User Interactive Table) -----------------

function initWorkPlanUpdateFilters() {
  if (!workplanCache) return;

  const distSelect = document.getElementById('wpUpFilterDistrict');
  if (distSelect && distSelect.options.length <= 1) {
    const districts = workplanCache.districts || [];
    distSelect.innerHTML = `<option value="ALL">All Districts</option>` +
      districts.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  }

  updateWorkPlanUpdateUlbDropdown();

  const monthSelect = document.getElementById('wpUpFilterMonth');
  if (monthSelect && monthSelect.options.length <= 1) {
    const months = ['NOV', 'DEC', 'JAN', 'FEB'];
    monthSelect.innerHTML = `<option value="ALL">All Timeline Months</option>` +
      months.map(m => `<option value="${m}">${m}</option>`).join('');
  }
}

function onWorkPlanUpdateDistrictChange() {
  updateWorkPlanUpdateUlbDropdown();
  applyWorkPlanUpdateFilters();
}

function updateWorkPlanUpdateUlbDropdown() {
  if (!workplanCache) return;
  const distSelect = document.getElementById('wpUpFilterDistrict');
  const ulbSelect = document.getElementById('wpUpFilterUlb');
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

function resetWorkPlanUpdateFilters() {
  const distSelect = document.getElementById('wpUpFilterDistrict');
  const ulbSelect = document.getElementById('wpUpFilterUlb');
  const projInput = document.getElementById('wpUpFilterProject');
  const monthSelect = document.getElementById('wpUpFilterMonth');

  if (distSelect) distSelect.value = 'ALL';
  if (ulbSelect) ulbSelect.value = 'ALL';
  if (projInput) projInput.value = '';
  if (monthSelect) monthSelect.value = 'ALL';

  updateWorkPlanUpdateUlbDropdown();
  applyWorkPlanUpdateFilters();
}

function applyWorkPlanUpdateFilters() {
  if (!workplanCache || !workplanCache.records) return;

  const distSelect = document.getElementById('wpUpFilterDistrict');
  const ulbSelect = document.getElementById('wpUpFilterUlb');
  const projInput = document.getElementById('wpUpFilterProject');
  const monthSelect = document.getElementById('wpUpFilterMonth');

  const selectedDist = distSelect ? distSelect.value : 'ALL';
  const selectedUlb = ulbSelect ? ulbSelect.value : 'ALL';
  const searchProj = projInput ? projInput.value.trim().toLowerCase() : '';
  const selectedMonth = monthSelect ? monthSelect.value : 'ALL';

  const allRecords = workplanCache.records;

  workplanUpdateFilteredRecords = allRecords.filter(r => {
    if (selectedDist !== 'ALL' && r.district !== selectedDist) return false;
    if (selectedUlb !== 'ALL' && r.ulb !== selectedUlb) return false;
    if (searchProj && !(r.project_name || '').toLowerCase().includes(searchProj)) return false;
    if (selectedMonth !== 'ALL') {
      const dpr = String(r.dpr_submission || '').toUpperCase();
      const app = String(r.approval_month || '').toUpperCase();
      const bill = String(r.billing_month || '').toUpperCase();
      if (dpr.trim() !== selectedMonth && app.trim() !== selectedMonth && bill.trim() !== selectedMonth) {
        return false;
      }
    }
    return true;
  });

  const countBadge = document.getElementById('wpUpdateCountBadge');
  if (countBadge) {
    countBadge.innerText = `${workplanUpdateFilteredRecords.length} Projects`;
  }

  renderWorkPlanUpdateTable(wpMonthOnlyView(workplanUpdateFilteredRecords, selectedMonth));
}

function renderWorkPlanUpdateTable(records) {
  const tbody = document.getElementById('workplanUpdateTableBody');
  if (!tbody) return;

  if (!records || records.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="12" style="text-align: center; padding: 40px 20px; color: #64748b;">
          <div style="font-size: 14px; font-weight: 600; color: #475569;">No timeline projects found matching filters.</div>
          <button type="button" class="btn-primary" onclick="resetWorkPlanUpdateFilters()" style="margin-top: 10px; font-size: 12px; height: 30px; padding: 0 14px;">Reset Filters</button>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = records.map((r, idx) => `
    <tr class="workplan-row">
      <td style="text-align: center; font-weight: 600; color: #64748b;">${idx + 1}</td>
      <td><span style="font-weight: 600; color: #0284c7;">${escapeHtml(r.district || '')}</span></td>
      <td><span style="font-weight: 600; color: #0f172a;">${escapeHtml(r.ulb || '')}</span></td>
      <td>
        <div style="font-weight: 700; color: #0f172a;">${escapeHtml(r.project_name || '')}</div>
        ${r.remarks ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px;"><em>${escapeHtml(r.remarks)}</em></div>` : ''}
        ${r.updated_at ? `<div style="font-size: 10px; color: #94a3b8; margin-top: 2px;">Updated: ${escapeHtml(r.updated_at.slice(0, 10))} by ${escapeHtml(r.updated_by || 'User')}</div>` : ''}
      </td>
      <td style="text-align: center;">${formatWorkPlanCell(r.arch_mandays)}</td>
      <td style="text-align: center;">${formatWorkPlanCell(r.struct_mandays)}</td>
      <td style="text-align: center;">${formatWorkPlanCell(r.mep_mandays)}</td>
      <td style="text-align: center;">${formatWorkPlanCell(r.est_mandays)}</td>
      <td style="text-align: center;">${formatWorkPlanMonthBadge(r.dpr_submission)}</td>
      <td style="text-align: center;">${formatWorkPlanMonthBadge(r.approval_month)}</td>
      <td style="text-align: center;">${formatWorkPlanMonthBadge(r.billing_month)}</td>
      <td style="text-align: center;">
        <div style="display: inline-flex; align-items: center; gap: 4px; justify-content: center;">
          <button type="button" class="btn-primary" onclick="openEditWorkTimelineModal(${r.row_idx})" style="height: 28px; padding: 0 10px; font-size: 11.5px; border-radius: 4px; display: inline-flex; align-items: center; gap: 4px;" title="Update Project Timeline Status">
            <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" style="width: 12px; height: 12px;"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            <span>Update</span>
          </button>
          <button type="button" class="btn-action-issue" onclick="openProjectDelayIssueModalByRow(${r.row_idx})" style="height: 28px; padding: 0 9px; font-size: 11.5px; border-radius: 4px; display: inline-flex; align-items: center; gap: 4px; background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; cursor: pointer; font-weight: 600;" title="Report Delay / Bottleneck Issue">
            <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <span>Issue</span>
          </button>
        </div>
      </td>
    </tr>
  `).join('');
}

// ----------------- TIMELINE UPDATE MODAL & FORM LOGIC -----------------

function openEditWorkTimelineModal(rowIdx) {
  if (!workplanCache || !workplanCache.records) return;

  const rec = workplanCache.records.find(r => r.row_idx === rowIdx);
  if (!rec) {
    alert('Project record not found.');
    return;
  }

  document.getElementById('editWpRowIdx').value = rec.row_idx;
  document.getElementById('editWpProjectTitle').innerText = rec.project_name || 'Project';
  document.getElementById('editWpMetaBadge').innerText = `${rec.district || ''} • ${rec.ulb || ''}`;

  document.getElementById('editWpArch').value = rec.arch_mandays || '';
  document.getElementById('editWpStruct').value = rec.struct_mandays || '';
  document.getElementById('editWpMep').value = rec.mep_mandays || '';
  document.getElementById('editWpEst').value = rec.est_mandays || '';
  document.getElementById('editWpDpr').value = rec.dpr_submission || '';
  document.getElementById('editWpApproval').value = rec.approval_month || '';
  document.getElementById('editWpBilling').value = rec.billing_month || '';
  document.getElementById('editWpRemarks').value = rec.remarks || '';

  // Check if this project is part of a merge group (e.g. multiple ponds in Keonjhar)
  const groupOption = document.getElementById('editWpGroupOption');
  const groupLabel = document.getElementById('editWpGroupLabel');
  const groupCheckbox = document.getElementById('editWpApplyToGroup');

  if (groupCheckbox) groupCheckbox.checked = false;

  let groupCount = 0;
  if (rec.dpr_merge && rec.dpr_merge.is_merged && rec.dpr_merge.merge_group) {
    const mg = rec.dpr_merge.merge_group;
    groupCount = workplanCache.records.filter(r => r.dpr_merge && r.dpr_merge.merge_group === mg).length;
  }

  if (groupCount > 1 && groupOption && groupLabel) {
    groupOption.style.display = 'block';
    groupLabel.innerText = `Apply this milestone status to all ${groupCount} related projects in this ${escapeHtml(rec.ulb)} group`;
  } else if (groupOption) {
    groupOption.style.display = 'none';
  }

  openModal('editWorkTimelineModal');
}

function quickSetWpField(fieldId, value) {
  const el = document.getElementById(fieldId);
  if (el) {
    el.value = value;
    el.focus();
  }
}

function saveWorkTimelineUpdate(event) {
  if (event) event.preventDefault();

  const rowIdx = parseInt(document.getElementById('editWpRowIdx').value, 10);
  if (!rowIdx) return;

  const submitBtn = document.getElementById('btnSubmitWorkTimelineUpdate');
  const origBtnText = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span>Saving...</span>`;
  }

  const payload = {
    row_idx: rowIdx,
    arch_mandays: document.getElementById('editWpArch').value.trim(),
    struct_mandays: document.getElementById('editWpStruct').value.trim(),
    mep_mandays: document.getElementById('editWpMep').value.trim(),
    est_mandays: document.getElementById('editWpEst').value.trim(),
    dpr_submission: document.getElementById('editWpDpr').value.trim(),
    approval_month: document.getElementById('editWpApproval').value.trim(),
    billing_month: document.getElementById('editWpBilling').value.trim(),
    remarks: document.getElementById('editWpRemarks').value.trim(),
    apply_to_group: document.getElementById('editWpApplyToGroup') ? document.getElementById('editWpApplyToGroup').checked : false,
    updated_by: (currentUser && currentUser.full_name) ? currentUser.full_name : 'Field User'
  };

  fetch('/api/workplan/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(result => {
      closeModal('editWorkTimelineModal');
      if (typeof showToast === 'function') {
        showToast('Work timeline status updated successfully! Changes reflected across the system.', 'success');
      } else {
        alert('Work timeline status updated successfully!');
      }

      // Update in-memory cache directly with returned updated data
      if (result.data) {
        workplanCache = result.data;
      }

      // Refresh both views
      applyWorkPlanUpdateFilters();
      applyWorkPlanFilters();
    })
    .catch(err => {
      console.error('Error saving timeline update:', err);
      if (typeof showToast === 'function') {
        showToast(`Failed to update timeline: ${err.message}`, 'error');
      } else {
        alert(`Failed to update timeline: ${err.message}`);
      }
    })
    .finally(() => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origBtnText;
      }
    });
}

// ----------------- BADGE & FORMATTING HELPERS -----------------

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

// ----------------- EXPORT TO EXCEL -----------------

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
    'Billing (Tentative Month)': r.billing_month || '',
    'Remarks': r.remarks || ''
  }));

  const ws = XLSX.utils.json_to_sheet(exportData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Work Plan Timeline');

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  XLSX.writeFile(wb, `ULBs_Work_Plan_Timeline_${dateStr}.xlsx`);
}