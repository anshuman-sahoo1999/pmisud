/**
 * Project Management Module
 * Handles Create Project Form and Update Project Table
 */

// Cache for Project Types and Statuses
let projectTypesCache = [];
let statusesByTypeCache = {};
let allProjectsCache = [];

// 7 Major Steps & 18 Sub-steps Reference Definition (100% Weightage)
const LIFECYCLE_STEPS_DEF = [
  {
    id: "A",
    step_no: 1,
    name: "Feasibility & Concept Design",
    weight: 20.0,
    substeps: [
      { id: "A1", name: "Topographical & Drone Site Survey", weight: 5.0 },
      { id: "A2", name: "Citizen & Stakeholder Consultation", weight: 5.0 },
      { id: "A3", name: "Draft Concept Master Plan", weight: 5.0 },
      { id: "A4", name: "Preliminary Architectural Schema", weight: 5.0 }
    ]
  },
  {
    id: "B",
    step_no: 2,
    name: "DPR & Detailed Cost Estimation",
    weight: 20.0,
    substeps: [
      { id: "B1", name: "Geotechnical & Soil Investigation", weight: 6.67 },
      { id: "B2", name: "Structural & MEP Working Drawings", weight: 6.67 },
      { id: "B3", name: "Comprehensive BOQ & Rate Analysis", weight: 6.66 }
    ]
  },
  {
    id: "C",
    step_no: 3,
    name: "Statutory Approvals & Clearances",
    weight: 10.0,
    substeps: [
      { id: "C1", name: "ULB Council Resolution & Land Handover", weight: 5.0 },
      { id: "C2", name: "Environmental (OSPCB) & Traffic NOC", weight: 5.0 }
    ]
  },
  {
    id: "D",
    step_no: 4,
    name: "Technical & Administrative Sanction",
    weight: 10.0,
    substeps: [
      { id: "D1", name: "Chief Engineer Technical Sanction (TS)", weight: 5.0 },
      { id: "D2", name: "HUDD Administrative Sanction (AS)", weight: 5.0 }
    ]
  },
  {
    id: "E",
    step_no: 5,
    name: "Tendering & Contractor Award",
    weight: 10.0,
    substeps: [
      { id: "E1", name: "e-Procurement Floating & Pre-Bid Meeting", weight: 5.0 },
      { id: "E2", name: "Bid Evaluation & Work Order Issue", weight: 5.0 }
    ]
  },
  {
    id: "F",
    step_no: 6,
    name: "Civil Construction & Site Execution",
    weight: 20.0,
    substeps: [
      { id: "F1", name: "Sub-structure & Foundation Works", weight: 6.67 },
      { id: "F2", name: "Super-structure & Hardscaping", weight: 6.67 },
      { id: "F3", name: "MEP Utilities & Urban Lighting", weight: 6.66 }
    ]
  },
  {
    id: "G",
    step_no: 7,
    name: "Quality Audit & Commissioning",
    weight: 10.0,
    substeps: [
      { id: "G1", name: "Third-Party Quality Audit & As-Built Docs", weight: 5.0 },
      { id: "G2", name: "Public Commissioning & Handover to ULB", weight: 5.0 }
    ]
  }
];

// Initialize Create Project Form
function initCreateProjectForm() {
  populateDistrictDropdown('createProjectDistrict');
  loadProjectTypesForSelect('createProjectTypeSelect', function(types) {
    if (types && types.length > 0) {
      loadStatusesForType(types[0].id, 'createProjectStatusSelect');
      renderSubstepChecklist(
        types[0].id,
        'createProjectSubstepsContainer',
        'createProjectLiveProgress',
        'createProjectProgressBar',
        'createProjectCompletedSubsteps',
        ''
      );
    }
  });

  const distSelect = document.getElementById('createProjectDistrict');
  if (distSelect) {
    distSelect.addEventListener('change', function() {
      populateUlbDropdown(this.value, 'createProjectUlbSelect');
    });
  }

  const typeSelect = document.getElementById('createProjectTypeSelect');
  if (typeSelect) {
    typeSelect.addEventListener('change', function() {
      loadStatusesForType(this.value, 'createProjectStatusSelect');
      renderSubstepChecklist(
        this.value,
        'createProjectSubstepsContainer',
        'createProjectLiveProgress',
        'createProjectProgressBar',
        'createProjectCompletedSubsteps',
        document.getElementById('createProjectCompletedSubsteps')?.value || ''
      );
    });
  }

  const form = document.getElementById('createProjectForm');
  if (form) {
    form.addEventListener('submit', handleCreateProjectSubmit);
  }
}

function renderSubstepChecklist(projectTypeId, containerId, progressBadgeId, progressBarId, hiddenInputId, initialCompletedSubs) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const completedList = (initialCompletedSubs || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  const completedSet = new Set(completedList);

  function renderFromSteps(steps) {
    container.innerHTML = steps.map(s => {
      const subs = s.substeps || [];
      const stepCode = s.step_code || s.id;
      const stepName = s.step_name || s.name;
      const stepWeight = s.step_weight !== undefined ? s.step_weight : s.weight;
      const isStepCleared = subs.length > 0 && subs.every(ss => completedSet.has((ss.substep_code || ss.id).toUpperCase()));

      return `
        <div class="substeps-step-accordion">
          <div class="step-acc-header expanded" onclick="toggleAccordionStep(this)">
            <span>Step ${s.step_no} (${stepCode}): ${escapeHtml(stepName)}</span>
            <span style="display:flex; align-items:center; gap:8px;">
              <span class="substep-weight-tag">${parseFloat(stepWeight).toFixed(1)}% Total</span>
              ${isStepCleared ? '<span style="color:#16a34a; font-weight:700;">✓ Complete</span>' : ''}
            </span>
          </div>
          <div class="step-acc-body">
            ${subs.length === 0 ? `
              <div style="padding:8px 12px; font-size:11px; color:#94a3b8; font-style:italic;">No sub-steps defined for this step.</div>
            ` : subs.map(ss => {
              const code = (ss.substep_code || ss.id).toUpperCase();
              const name = ss.substep_name || ss.name;
              const wt = parseFloat(ss.weight || 0);
              return `
                <label class="substep-check-item">
                  <input type="checkbox" data-id="${escapeHtml(code)}" data-weight="${wt}"
                    ${completedSet.has(code) ? 'checked' : ''}
                    onchange="onSubstepCheckChange('${containerId}', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')" />
                  <strong>${escapeHtml(code)}</strong>
                  <span>${escapeHtml(name)}</span>
                  <span class="substep-weight-tag">${wt.toFixed(2)}%</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId);
  }

  if (projectTypeId) {
    fetch(`/api/masters/project-types/${projectTypeId}/substeps`)
      .then(res => res.json())
      .then(data => {
        if (data.steps && data.steps.length > 0) {
          renderFromSteps(data.steps);
        } else {
          const container = document.getElementById(containerId);
          if (container) {
            container.innerHTML = '<div style="padding: 16px; text-align: center; color: #64748b; font-size: 13px;">No sub-steps defined for this project type yet. Go to Master Management &gt; Sub-steps Master to configure.</div>';
          }
        }
      })
      .catch(err => {
        console.warn('Could not fetch custom substeps for type:', err);
        const container = document.getElementById(containerId);
        if (container) {
          container.innerHTML = '<div style="padding: 16px; text-align: center; color: #64748b; font-size: 13px;">No sub-steps configured yet.</div>';
        }
      });
  } else {
    const container = document.getElementById(containerId);
    if (container) {
      container.innerHTML = '<div style="padding: 16px; text-align: center; color: #64748b; font-size: 13px;">Please select a Project Type to load its sub-steps.</div>';
    }
  }
}

function onSubstepCheckChange(containerId, progressBadgeId, progressBarId, hiddenInputId) {
  updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const checkedBoxes = container.querySelectorAll('input[type="checkbox"]:checked');
  let totalPct = 0;
  const checkedIds = [];

  checkedBoxes.forEach(chk => {
    const id = chk.getAttribute('data-id');
    const wt = parseFloat(chk.getAttribute('data-weight') || 0);
    totalPct += wt;
    if (id) checkedIds.push(id);
  });

  totalPct = Math.min(100.0, Math.round(totalPct * 10) / 10);

  const badge = document.getElementById(progressBadgeId);
  if (badge) {
    badge.innerText = `${totalPct.toFixed(1)}%`;
    badge.setAttribute('data-pct', totalPct);
    if (totalPct >= 100) {
      badge.style.background = '#ecfdf5';
      badge.style.borderColor = '#a7f3d0';
      badge.style.color = '#065f46';
    } else if (totalPct >= 50) {
      badge.style.background = '#eff6ff';
      badge.style.borderColor = '#bfdbfe';
      badge.style.color = '#1e40af';
    } else {
      badge.style.background = '#fffbeb';
      badge.style.borderColor = '#fde68a';
      badge.style.color = '#92400e';
    }
  }

  const pBar = document.getElementById(progressBarId);
  if (pBar) {
    pBar.style.width = `${totalPct}%`;
  }

  const hiddenInp = document.getElementById(hiddenInputId);
  if (hiddenInp) {
    hiddenInp.value = checkedIds.join(',');
  }
}

function toggleAccordionStep(headerEl) {
  headerEl.classList.toggle('expanded');
  const body = headerEl.nextElementSibling;
  if (body) {
    body.style.display = headerEl.classList.contains('expanded') ? 'block' : 'none';
  }
}

function handleCreateProjectSubmit(e) {
  e.preventDefault();

  const district = document.getElementById('createProjectDistrict').value;
  const ulb = document.getElementById('createProjectUlbSelect').value;
  const projectName = document.getElementById('createProjectName').value.trim();
  const projectTypeId = document.getElementById('createProjectTypeSelect').value;
  const currentStatus = document.getElementById('createProjectStatusSelect').value;
  const timeline = document.getElementById('createProjectTimeline').value.trim();
  const remarks = document.getElementById('createProjectRemarks').value.trim();
  const dprCost = parseFloat(document.getElementById('createProjectDprCost')?.value || 0);
  const billingPct = parseFloat(document.getElementById('createProjectBillingPct')?.value || 80);
  const billClaimed = parseFloat(document.getElementById('createProjectBillClaimed')?.value || 0);
  const receivedUlb = parseFloat(document.getElementById('createProjectReceivedUlb')?.value || 0);

  if (!district || !ulb || !projectName || !projectTypeId || !currentStatus) {
    showToast('Please fill in all mandatory fields (*)', 'error');
    return;
  }

  const payload = {
    district: district,
    ulb: ulb,
    project_name: projectName,
    project_type_id: parseInt(projectTypeId),
    current_status: currentStatus,
    timeline: timeline,
    remarks: remarks,
    dpr_cost: dprCost,
    billing_pct: billingPct,
    bill_claimed: billClaimed,
    received_from_ulb: receivedUlb,
    completed_substeps: document.getElementById('createProjectCompletedSubsteps')?.value || '',
    progress_pct: parseFloat(document.getElementById('createProjectLiveProgress')?.getAttribute('data-pct') || 0),
    created_by: currentUser ? currentUser.username : 'user'
  };

  const submitBtn = document.getElementById('btnSubmitCreateProject');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = 'Creating Project...';
  }

  fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to create project');
      return res.json();
    })
    .then(data => {
      showToast(`Project "${projectName}" created successfully!`, 'success');
      document.getElementById('createProjectForm').reset();
      
      // Refresh all views
      refreshAllData();

      // Switch to dashboard or update table
      if (typeof switchTab === 'function') {
        switchTab('dashboard');
      }
    })
    .catch(err => {
      console.error(err);
      showToast('Error creating project: ' + err.message, 'error');
    })
    .finally(() => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerText = 'Create Project';
      }
    });
}

// ----------------- UPDATE PROJECT TABLE -----------------

function initUpdateProjectView() {
  populateDistrictDropdown('updateFilterDistrict');
  loadProjectTypesForSelect('updateFilterType');
  loadUpdateProjectsTable();

  // Search and filter listeners
  const searchInput = document.getElementById('updateSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', debounce(loadUpdateProjectsTable, 300));
  }

  const distFilter = document.getElementById('updateFilterDistrict');
  if (distFilter) {
    distFilter.addEventListener('change', function() {
      populateUlbDropdown(this.value, 'updateFilterUlb');
      loadUpdateProjectsTable();
    });
  }

  const ulbFilter = document.getElementById('updateFilterUlb');
  if (ulbFilter) {
    ulbFilter.addEventListener('change', loadUpdateProjectsTable);
  }

  const typeFilter = document.getElementById('updateFilterType');
  if (typeFilter) {
    typeFilter.addEventListener('change', loadUpdateProjectsTable);
  }
}

function loadUpdateProjectsTable() {
  const tbody = document.getElementById('updateProjectsTableBody');
  if (!tbody) return;

  const district = document.getElementById('updateFilterDistrict') ? document.getElementById('updateFilterDistrict').value : '';
  const ulb = document.getElementById('updateFilterUlb') ? document.getElementById('updateFilterUlb').value : '';
  const typeId = document.getElementById('updateFilterType') ? document.getElementById('updateFilterType').value : '';
  const search = document.getElementById('updateSearchInput') ? document.getElementById('updateSearchInput').value : '';

  let url = '/api/projects?';
  const params = [];
  if (district && district !== 'ALL') params.push(`district=${encodeURIComponent(district)}`);
  if (ulb && ulb !== 'ALL') params.push(`ulb=${encodeURIComponent(ulb)}`);
  if (typeId && typeId !== 'ALL') params.push(`project_type_id=${encodeURIComponent(typeId)}`);
  if (search) params.push(`search=${encodeURIComponent(search)}`);
  url += params.join('&');

  tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 24px; color: #64748b;">Loading projects...</td></tr>`;

  fetch(url)
    .then(res => res.json())
    .then(projects => {
      allProjectsCache = projects;
      renderUpdateProjectsRows(projects);
    })
    .catch(err => {
      console.error(err);
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 24px; color: #ef4444;">Failed to load projects</td></tr>`;
    });
}

function renderUpdateProjectsRows(projects) {
  const tbody = document.getElementById('updateProjectsTableBody');
  if (!tbody) return;

  if (projects.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 32px; color: #64748b;">No projects found matching the filter criteria.</td></tr>`;
    return;
  }

  tbody.innerHTML = projects.map((p, idx) => {
    const badgeClass = getBadgeClass(p.status_category);
    return `
      <tr id="proj-row-${p.id}">
        <td style="font-weight:600; text-align:center;">${idx + 1}</td>
        <td><strong>${escapeHtml(p.district)}</strong></td>
        <td>${escapeHtml(p.ulb)}</td>
        <td style="font-weight:600; color: #0b1f3a;">${escapeHtml(p.project_name)}</td>
        <td><span style="font-size:12px; background:#f1f5f9; padding:2px 8px; border-radius:4px;">${escapeHtml(p.project_type_name)}</span></td>
        <td>
          <span class="status-badge ${badgeClass}" id="proj-status-badge-${p.id}">
            ${escapeHtml(p.current_status)}
          </span>
          <div style="font-size:10.5px; font-weight:700; color:#0284c7; margin-top:2px;">
            ${(p.progress_pct !== undefined ? p.progress_pct : 0)}% Progress
          </div>
        </td>
        <td><span style="font-size:12px; color:#475569;">${escapeHtml(p.timeline || 'N/A')}</span></td>
        <td style="max-width:200px; font-size:12px; color:#64748b;">${escapeHtml(p.remarks || '-')}</td>
        <td>
          <div class="action-btn-group">
            <button class="btn-action-edit" onclick="openEditProjectModal(${p.id})">
              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              Edit
            </button>
            <button class="btn-action-delete" onclick="handleDeleteProject(${p.id}, '${escapeHtml(p.project_name)}')">
              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              Delete
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// ----------------- EDIT PROJECT MODAL -----------------

function openEditProjectModal(projectId) {
  fetch(`/api/projects/${projectId}`)
    .then(res => res.json())
    .then(proj => {
      document.getElementById('editProjectId').value = proj.id;
      document.getElementById('editProjectNameDisplay').innerText = proj.project_name;
      document.getElementById('editProjectLocationDisplay').innerText = `${proj.district} • ${proj.ulb} (${proj.project_type_name})`;
      document.getElementById('editProjectTimeline').value = proj.timeline || '';
      document.getElementById('editProjectRemarks').value = proj.remarks || '';

      // Set financial inputs
      const dprInput = document.getElementById('editProjectDprCost');
      if (dprInput) dprInput.value = proj.dpr_cost || 0;

      const pctInput = document.getElementById('editProjectBillingPct');
      if (pctInput) pctInput.value = proj.billing_pct || 80;

      const claimInput = document.getElementById('editProjectBillClaimed');
      if (claimInput) claimInput.value = proj.bill_claimed || 0;

      const recvInput = document.getElementById('editProjectReceivedUlb');
      if (recvInput) recvInput.value = proj.received_from_ulb || 0;

      // Populate dynamic status dropdown based on this project's Project Type
      loadStatusesForType(proj.project_type_id, 'editProjectStatusSelect', proj.current_status);

      // Render 7-Step & 18-Sub-step Checklist for Edit Modal
      renderSubstepChecklist(
        proj.project_type_id,
        'editProjectSubstepsContainer',
        'editProjectLiveProgress',
        'editProjectProgressBar',
        'editProjectCompletedSubsteps',
        proj.completed_substeps || ''
      );

      // Load monthly financial records for this project
      loadMonthlyRecordsForEditModal(proj.id);

      openModal('editProjectModal');
    })
    .catch(err => {
      console.error(err);
      showToast('Could not fetch project details', 'error');
    });
}

function handleUpdateProjectSubmit(e) {
  e.preventDefault();

  const projectId = document.getElementById('editProjectId').value;
  const newStatus = document.getElementById('editProjectStatusSelect').value;
  const newTimeline = document.getElementById('editProjectTimeline').value.trim();
  const newRemarks = document.getElementById('editProjectRemarks').value.trim();

  const dprCost = parseFloat(document.getElementById('editProjectDprCost')?.value || 0);
  const billingPct = parseFloat(document.getElementById('editProjectBillingPct')?.value || 80);
  const billClaimed = parseFloat(document.getElementById('editProjectBillClaimed')?.value || 0);
  const receivedUlb = parseFloat(document.getElementById('editProjectReceivedUlb')?.value || 0);
  const completedSubs = document.getElementById('editProjectCompletedSubsteps')?.value || '';
  const progPct = parseFloat(document.getElementById('editProjectLiveProgress')?.getAttribute('data-pct') || 0);

  if (!newStatus) {
    showToast('Please select a valid Status', 'error');
    return;
  }

  const payload = {
    current_status: newStatus,
    timeline: newTimeline,
    remarks: newRemarks,
    dpr_cost: dprCost,
    billing_pct: billingPct,
    bill_claimed: billClaimed,
    received_from_ulb: receivedUlb,
    completed_substeps: completedSubs,
    progress_pct: progPct
  };

  const updateBtn = document.getElementById('btnSubmitUpdateProject');
  if (updateBtn) {
    updateBtn.disabled = true;
    updateBtn.innerText = 'Updating...';
  }

  fetch(`/api/projects/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(res => {
      if (!res.ok) throw new Error('Update failed');
      return res.json();
    })
    .then(data => {
      showToast('Project updated successfully!', 'success');
      closeModal('editProjectModal');
      
      // Update tables and map everywhere
      refreshAllData();
      loadUpdateProjectsTable();
    })
    .catch(err => {
      console.error(err);
      showToast('Error updating project: ' + err.message, 'error');
    })
    .finally(() => {
      if (updateBtn) {
        updateBtn.disabled = false;
        updateBtn.innerText = 'Update Project';
      }
    });
}

// ----------------- MONTHLY FINANCIAL RECORDS IN MODAL -----------------

function loadMonthlyRecordsForEditModal(projectId) {
  const container = document.getElementById('editProjectMonthlyRecordsContainer');
  if (!container) return;

  container.innerHTML = `<div style="font-size: 11px; color: #64748b; padding: 6px;">Loading monthly records...</div>`;

  fetch(`/api/projects/${projectId}/financials`)
    .then(res => res.json())
    .then(records => {
      if (!records || records.length === 0) {
        container.innerHTML = `<div style="font-size: 11px; color: #94a3b8; font-style: italic; padding: 6px;">No monthly billing cycles added yet. Click "+ Add Monthly Cycle" to create one.</div>`;
        return;
      }

      container.innerHTML = `
        <table style="width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 4px;">
          <thead>
            <tr style="background: #f1f5f9; color: var(--text-muted); text-align: left; border-bottom: 1px solid var(--border-color);">
              <th style="padding: 4px 6px;">Month</th>
              <th style="padding: 4px 6px;">Billing Cost</th>
              <th style="padding: 4px 6px;">Claimed</th>
              <th style="padding: 4px 6px;">Received</th>
              <th style="padding: 4px 6px; text-align: center;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${records.map(r => `
              <tr style="border-bottom: 1px solid #eef2f6;">
                <td style="padding: 4px 6px; font-weight: 600; color: var(--gov-navy);">${escapeHtml(r.month_label || r.month_year)}</td>
                <td style="padding: 4px 6px; font-weight: 700; color: #1d4ed8;">₹ ${r.billing_cost.toFixed(2)} L</td>
                <td style="padding: 4px 6px; color: #b45309;">₹ ${r.bill_claimed.toFixed(2)} L</td>
                <td style="padding: 4px 6px; color: #047857;">₹ ${r.received_from_ulb.toFixed(2)} L</td>
                <td style="padding: 4px 6px; text-align: center;">
                  <button type="button" onclick="deleteMonthlyRecord(${r.id})" style="background: none; border: none; color: #dc2626; cursor: pointer; padding: 2px;" title="Remove record">
                    <svg class="icon-svg icon-svg-xs" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    })
    .catch(err => {
      console.error(err);
      container.innerHTML = `<div style="font-size: 11px; color: #ef4444; padding: 6px;">Error loading monthly records.</div>`;
    });
}

function toggleAddMonthlyRecordForm() {
  const form = document.getElementById('inlineAddMonthForm');
  if (!form) return;
  const isHidden = form.style.display === 'none' || !form.style.display;
  form.style.display = isHidden ? 'block' : 'none';

  // Set default current month
  const monthInput = document.getElementById('newRecMonth');
  if (monthInput && !monthInput.value) {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    monthInput.value = `${d.getFullYear()}-${mm}`;
  }
}

function saveMonthlyRecordFromModal() {
  const projectId = document.getElementById('editProjectId')?.value;
  const monthVal = document.getElementById('newRecMonth')?.value;
  const billingVal = parseFloat(document.getElementById('newRecBilling')?.value || 0);
  const claimVal = parseFloat(document.getElementById('newRecClaimed')?.value || 0);
  const recvVal = parseFloat(document.getElementById('newRecRecv')?.value || 0);

  if (!projectId || !monthVal) {
    showToast('Please select a valid month', 'error');
    return;
  }

  // Format month label like "Jan 2026"
  const [yr, mo] = monthVal.split('-');
  const dateObj = new Date(parseInt(yr), parseInt(mo) - 1, 1);
  const monthLabel = dateObj.toLocaleString('en-US', { month: 'short', year: 'numeric' });

  const payload = {
    month_year: monthVal,
    month_label: monthLabel,
    billing_cost: billingVal,
    bill_claimed: claimVal,
    received_from_ulb: recvVal,
    remarks: `Manual entry for ${monthLabel}`
  };

  fetch(`/api/projects/${projectId}/financials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(res => {
      if (!res.ok) throw new Error('Save failed');
      return res.json();
    })
    .then(data => {
      showToast(`Monthly record for ${monthLabel} saved!`, 'success');
      loadMonthlyRecordsForEditModal(projectId);
      document.getElementById('inlineAddMonthForm').style.display = 'none';
      document.getElementById('newRecBilling').value = '';
      document.getElementById('newRecClaimed').value = '';
      document.getElementById('newRecRecv').value = '';
      refreshAllData();
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}

function deleteMonthlyRecord(recordId) {
  const projectId = document.getElementById('editProjectId')?.value;
  if (!confirm('Remove this monthly financial record?')) return;

  fetch(`/api/financials/${recordId}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) throw new Error('Delete failed');
      return res.json();
    })
    .then(() => {
      showToast('Record removed', 'info');
      if (projectId) loadMonthlyRecordsForEditModal(projectId);
      refreshAllData();
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}

// ----------------- DELETE PROJECT -----------------

function handleDeleteProject(projectId, projectName) {
  if (!confirm(`Are you sure you want to delete "${projectName}"?\n\nThis will completely remove the project from the database and all dashboards.`)) {
    return;
  }

  fetch(`/api/projects/${projectId}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) throw new Error('Delete failed');
      return res.json();
    })
    .then(data => {
      showToast(`Project deleted successfully`, 'success');
      refreshAllData();
      loadUpdateProjectsTable();
    })
    .catch(err => {
      console.error(err);
      showToast('Error deleting project: ' + err.message, 'error');
    });
}

// Helper: load statuses for a given project type
function loadStatusesForType(projectTypeId, selectElementId, selectedValue = null) {
  const select = document.getElementById(selectElementId);
  if (!select) return;

  select.innerHTML = `<option value="">Loading statuses...</option>`;

  fetch(`/api/project-type-statuses?project_type_id=${projectTypeId}`)
    .then(res => res.json())
    .then(statuses => {
      if (statuses.length === 0) {
        select.innerHTML = `<option value="In-Progress">In-Progress (Default)</option>`;
        return;
      }

      select.innerHTML = statuses.map(s => {
        const isSel = (selectedValue && selectedValue.trim().toLowerCase() === s.status_name.trim().toLowerCase()) ? 'selected' : '';
        return `<option value="${escapeHtml(s.status_name)}" ${isSel}>${escapeHtml(s.status_name)} (${s.category})</option>`;
      }).join('');
    })
    .catch(err => {
      console.error(err);
      select.innerHTML = `<option value="">Failed to load statuses</option>`;
    });
}

function loadProjectTypesForSelect(selectElementId, callback) {
  const select = document.getElementById(selectElementId);
  if (!select) return;

  fetch('/api/project-types')
    .then(res => res.json())
    .then(types => {
      projectTypesCache = types;
      const isFilter = selectElementId.toLowerCase().includes('filter');
      let optionsHtml = isFilter ? `<option value="ALL">All Project Types</option>` : '';
      if (!isFilter && (!types || types.length === 0)) {
        optionsHtml = `<option value="">-- No Project Types Created Yet --</option>`;
      }
      optionsHtml += (types || []).map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      select.innerHTML = optionsHtml;
      if (callback) callback(types);
    })
    .catch(err => {
      console.error(err);
    });
}

