/**
 * Master Management Module (Clean & Modular)
 * 1. Project Type Master: Add, Edit/Update, Delete Project Types
 * 2. Step Master: Add, Edit/Update, Delete Major Steps & Live Weight Balancing
 * 3. Type-Wise Sub-steps Master: Add, Edit/Update, Delete Sub-steps per Project Type & Reset Template
 * 4. Status Mapping: Add, View, Delete mapped statuses per Project Type
 */

let currentSelectedTypeId = null;
let majorStepsCache = [];

// Submission guards to prevent accidental double-clicks or duplicate requests
let isSavingType = false;
let isSavingEditType = false;
let isSavingStep = false;
let isSavingEditStep = false;
let isSavingSubstep = false;
let isSavingStatus = false;

function initMasterManagement() {
  // Bind submit handlers cleanly without duplicate triggers
  const formType = document.getElementById('createProjectTypeForm');
  if (formType) formType.onsubmit = handleCreateProjectType;

  const editTypeForm = document.getElementById('editProjectTypeForm');
  if (editTypeForm) editTypeForm.onsubmit = handleSaveEditProjectType;

  const formStep = document.getElementById('createLifecycleStepForm');
  if (formStep) formStep.onsubmit = handleCreateLifecycleStep;

  const editStepForm = document.getElementById('editStepForm');
  if (editStepForm) editStepForm.onsubmit = handleSaveEditLifecycleStep;

  const formStatus = document.getElementById('createStatusMappingForm');
  if (formStatus) formStatus.onsubmit = handleCreateStatusMapping;

  const formSubstep = document.getElementById('typeSubstepForm');
  if (formSubstep) formSubstep.onsubmit = handleSaveTypeSubstep;

  const typeMappingSelect = document.getElementById('mappingProjectTypeSelect');
  if (typeMappingSelect) {
    typeMappingSelect.onchange = function () {
      loadStatusesForMapping(this.value);
    };
  }

  // Load data asynchronously
  loadProjectTypesList();
  loadProjectTypesForMappingSelect();
  loadLifecycleStepsMaster();
  initSubstepsMaster();
}

// ======================================================================
// 1. PROJECT TYPE MASTER (Add, Edit, Update, Delete)
// ======================================================================

function loadProjectTypesList() {
  const container = document.getElementById('projectTypesListContainer');
  if (!container) return;

  container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">Loading project types...</div>`;

  fetch('/api/project-types')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(types => {
      if (!Array.isArray(types) || types.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">No project types created yet.</div>`;
        return;
      }

      container.innerHTML = `
        <table class="pmis-table">
          <thead>
            <tr>
              <th style="width: 50px;">#</th>
              <th>Type Name</th>
              <th>Description</th>
              <th style="text-align:center;">Statuses Mapped</th>
              <th style="text-align:center;">Projects Count</th>
              <th style="text-align:center; width: 160px;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${types.map((t, idx) => `
              <tr>
                <td style="text-align:center; font-weight:600;">${idx + 1}</td>
                <td style="font-weight:700; color: #0b1f3a;">${escapeHtml(t.name)}</td>
                <td style="font-size:12px; color: #64748b;">${escapeHtml(t.description || '-')}</td>
                <td style="text-align:center;"><span style="background:#e0f2fe; color:#0369a1; padding:3px 9px; border-radius:12px; font-weight:700; font-size:12px;">${t.statuses_count || 0}</span></td>
                <td style="text-align:center;"><span style="background:#f1f5f9; color:#334155; padding:3px 9px; border-radius:12px; font-weight:700; font-size:12px;">${t.projects_count || 0}</span></td>
                <td style="text-align:center;">
                  <div style="display:inline-flex; gap:6px;">
                    <button type="button" class="btn-action-edit" onclick="openEditProjectTypeModal(${t.id}, '${escapeHtml(t.name).replace(/'/g, "\\'")}', '${escapeHtml(t.description || '').replace(/'/g, "\\'")}')" title="Edit Project Type Name & Description">
                      <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      Edit
                    </button>
                    <button type="button" class="btn-action-delete" onclick="handleDeleteProjectType(${t.id}, '${escapeHtml(t.name).replace(/'/g, "\\'")}')" title="Delete Project Type">
                      <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    })
    .catch(err => {
      console.error(err);
      container.innerHTML = `<div style="text-align:center; padding: 20px; color: #ef4444;">Error loading project types.</div>`;
    });
}

function handleCreateProjectType(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingType) return false;

  const form = document.getElementById('createProjectTypeForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';

  const nameInput = document.getElementById('newProjectTypeName');
  const descInput = document.getElementById('newProjectTypeDesc');
  const name = nameInput ? nameInput.value.trim() : '';
  const desc = descInput ? descInput.value.trim() : '';

  if (!name) {
    showToast('Please enter a Project Type name', 'error');
    return false;
  }

  isSavingType = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch('/api/project-types', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name, description: desc })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to create'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Project Type "${name}" created successfully!`, 'success');
      if (form) form.reset();
      loadProjectTypesList();
      loadProjectTypesForMappingSelect();
      if (typeof initSubstepsMaster === 'function') initSubstepsMaster();
      if (typeof loadProjectTypesForSelect === 'function') {
        loadProjectTypesForSelect('createProjectTypeSelect');
        loadProjectTypesForSelect('filterProjectType');
        loadProjectTypesForSelect('updateFilterType');
      }
    })
    .catch(err => {
      showToast(err.message, 'error');
    })
    .finally(() => {
      isSavingType = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    });

  return false;
}

function openEditProjectTypeModal(id, currentName, currentDesc) {
  const modal = document.getElementById('editProjectTypeModal');
  if (!modal) return;

  document.getElementById('editProjectTypeId').value = id;
  document.getElementById('editProjectTypeName').value = currentName || '';
  document.getElementById('editProjectTypeDesc').value = currentDesc || '';

  openModal('editProjectTypeModal');
}

function handleSaveEditProjectType(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingEditType) return false;

  const form = document.getElementById('editProjectTypeForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';

  const id = document.getElementById('editProjectTypeId').value;
  const name = document.getElementById('editProjectTypeName').value.trim();
  const desc = document.getElementById('editProjectTypeDesc').value.trim();

  if (!name) {
    showToast('Project Type name cannot be empty', 'error');
    return false;
  }

  isSavingEditType = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch(`/api/project-types/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name, description: desc })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to update'); });
      }
      return res.json();
    })
    .then(data => {
      closeModal('editProjectTypeModal');
      showToast(`Project Type "${name}" updated successfully!`, 'success');
      loadProjectTypesList();
      loadProjectTypesForMappingSelect();
      if (typeof initSubstepsMaster === 'function') initSubstepsMaster();
      if (typeof loadProjectTypesForSelect === 'function') {
        loadProjectTypesForSelect('createProjectTypeSelect');
        loadProjectTypesForSelect('filterProjectType');
        loadProjectTypesForSelect('updateFilterType');
      }
    })
    .catch(err => {
      showToast(err.message, 'error');
    })
    .finally(() => {
      isSavingEditType = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    });

  return false;
}

function handleDeleteProjectType(id, name) {
  if (!confirm(`Are you sure you want to delete Project Type "${name}"?\n(Only allowed if no projects are currently using this type)`)) {
    return;
  }

  fetch(`/api/project-types/${id}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to delete'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(data.message || `Project Type "${name}" deleted.`, 'success');
      loadProjectTypesList();
      loadProjectTypesForMappingSelect();
      if (typeof initSubstepsMaster === 'function') initSubstepsMaster();
      if (typeof loadProjectTypesForSelect === 'function') {
        loadProjectTypesForSelect('createProjectTypeSelect');
        loadProjectTypesForSelect('filterProjectType');
        loadProjectTypesForSelect('updateFilterType');
      }
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}

// ======================================================================
// 2. STEP MASTER (Major Steps: Add, Edit, Update, Delete)
// ======================================================================

function loadLifecycleStepsMaster() {
  const container = document.getElementById('stepsMasterListContainer');
  if (!container) return;

  container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">Loading major steps...</div>`;

  fetch('/api/masters/steps')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      majorStepsCache = data.steps || [];
      const steps = majorStepsCache;
      const totalWeight = data.total_weight !== undefined ? data.total_weight : 100.0;
      const isBalanced = data.is_balanced;

      const badge = document.getElementById('stepMasterTotalWeightBadge');
      if (badge) {
        badge.innerText = `Total: ${totalWeight.toFixed(1)}% ${isBalanced ? '• Balanced ✓' : '• Unbalanced'}`;
        badge.style.background = isBalanced ? '#ecfdf5' : '#fffbeb';
        badge.style.borderColor = isBalanced ? '#a7f3d0' : '#fde68a';
        badge.style.color = isBalanced ? '#065f46' : '#92400e';
      }

      // Automatically suggest next step number & display order
      const nextStepNo = steps.length > 0 ? Math.max(...steps.map(s => s.step_no || 0)) + 1 : 1;
      const stepNoInput = document.getElementById('newStepNo');
      const orderInput = document.getElementById('newStepOrder');
      if (stepNoInput) stepNoInput.value = nextStepNo;
      if (orderInput) orderInput.value = nextStepNo;

      if (steps.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">No major steps found.</div>`;
        return;
      }

      container.innerHTML = `
        <table class="pmis-table">
          <thead>
            <tr>
              <th style="width: 50px;">Code</th>
              <th style="width: 60px; text-align:center;">Step #</th>
              <th>Major Step Name</th>
              <th style="text-align:center;">Weight (%)</th>
              <th style="text-align:center; width: 60px;">Order</th>
              <th style="text-align:center; width: 160px;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${steps.map(s => `
              <tr>
                <td style="font-weight:800; color: #0284c7; font-size:13px;">${escapeHtml(s.step_code)}</td>
                <td style="text-align:center; font-weight:700;">${s.step_no}</td>
                <td style="font-weight:600; color: #0b1f3a;">${escapeHtml(s.step_name)}</td>
                <td style="text-align:center;"><span style="background:#e0f2fe; color:#0369a1; padding:3px 10px; border-radius:12px; font-weight:800; font-size:12px;">${parseFloat(s.weight).toFixed(1)}%</span></td>
                <td style="text-align:center; color:#64748b;">${s.display_order}</td>
                <td style="text-align:center;">
                  <div style="display:inline-flex; gap:6px;">
                    <button type="button" class="btn-action-edit" onclick="openEditStepModal(${s.id}, '${escapeHtml(s.step_code)}', ${s.step_no}, '${escapeHtml(s.step_name).replace(/'/g, "\\'")}', ${s.weight}, ${s.display_order})" title="Edit Major Step Name & Weight">
                      <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      Edit
                    </button>
                    <button type="button" class="btn-action-delete" onclick="handleDeleteLifecycleStep(${s.id}, '${escapeHtml(s.step_name).replace(/'/g, "\\'")}')" title="Delete Major Step">
                      <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    })
    .catch(err => {
      console.error(err);
      container.innerHTML = `<div style="text-align:center; padding: 20px; color: #ef4444;">Error loading steps master.</div>`;
    });
}

function handleCreateLifecycleStep(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingStep) return false;

  const form = document.getElementById('createLifecycleStepForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';

  const codeInput = document.getElementById('newStepCode');
  const stepNoInput = document.getElementById('newStepNo');
  const nameInput = document.getElementById('newStepName');
  const weightInput = document.getElementById('newStepWeight');
  const orderInput = document.getElementById('newStepOrder');

  const code = codeInput ? codeInput.value.trim().toUpperCase() : '';
  const stepNo = stepNoInput ? parseInt(stepNoInput.value, 10) : NaN;
  const name = nameInput ? nameInput.value.trim() : '';
  const weight = weightInput ? parseFloat(weightInput.value) : NaN;
  const order = (orderInput && orderInput.value) ? parseInt(orderInput.value, 10) : stepNo;

  if (!code || !name || isNaN(weight) || isNaN(stepNo)) {
    showToast('Please fill all required step fields', 'error');
    return false;
  }

  isSavingStep = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch('/api/masters/steps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      step_code: code,
      step_no: stepNo,
      step_name: name,
      weight: weight,
      display_order: order,
      icon: 'circle'
    })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to create major step'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Major Step "${code}: ${name}" created successfully!`, 'success');
      if (form) form.reset();
      loadLifecycleStepsMaster();
      if (currentSelectedTypeId) {
        loadTypeSubstepsForSelectedType(currentSelectedTypeId);
      }
    })
    .catch(err => {
      showToast(err.message, 'error');
    })
    .finally(() => {
      isSavingStep = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    });

  return false;
}

function openEditStepModal(id, code, stepNo, name, weight, order) {
  const modal = document.getElementById('editStepModal');
  if (!modal) return;

  document.getElementById('editStepId').value = id;
  document.getElementById('editStepCode').value = code || '';
  document.getElementById('editStepNo').value = stepNo || 1;
  document.getElementById('editStepName').value = name || '';
  document.getElementById('editStepWeight').value = weight || 10;
  document.getElementById('editStepOrder').value = order || 1;

  openModal('editStepModal');
}

function handleSaveEditLifecycleStep(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingEditStep) return false;

  const form = document.getElementById('editStepForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';

  const id = document.getElementById('editStepId').value;
  const code = document.getElementById('editStepCode').value.trim().toUpperCase();
  const stepNo = parseInt(document.getElementById('editStepNo').value, 10);
  const name = document.getElementById('editStepName').value.trim();
  const weight = parseFloat(document.getElementById('editStepWeight').value);
  const order = parseInt(document.getElementById('editStepOrder').value, 10) || stepNo;

  if (!name || !code || isNaN(weight) || isNaN(stepNo)) {
    showToast('Please fill in all required step fields', 'error');
    return false;
  }

  isSavingEditStep = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch(`/api/masters/steps/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      step_code: code,
      step_no: stepNo,
      step_name: name,
      weight: weight,
      display_order: order
    })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to update major step'); });
      }
      return res.json();
    })
    .then(data => {
      closeModal('editStepModal');
      showToast(`Major Step "${code}: ${name}" updated successfully!`, 'success');
      loadLifecycleStepsMaster();
      if (currentSelectedTypeId) {
        loadTypeSubstepsForSelectedType(currentSelectedTypeId);
      }
    })
    .catch(err => {
      showToast(err.message, 'error');
    })
    .finally(() => {
      isSavingEditStep = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    });

  return false;
}

function handleDeleteLifecycleStep(id, name) {
  if (!confirm(`Are you sure you want to delete Major Step "${name}"?\nThis will also delete any sub-steps grouped under it.`)) {
    return;
  }

  fetch(`/api/masters/steps/${id}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to delete step'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(data.message || `Step deleted.`, 'success');
      loadLifecycleStepsMaster();
      if (currentSelectedTypeId) {
        loadTypeSubstepsForSelectedType(currentSelectedTypeId);
      }
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}

// ======================================================================
// 3. TYPE-WISE SUB-STEPS MASTER (Add, Edit, Update, Delete per Project Type)
// ======================================================================

function initSubstepsMaster() {
  const select = document.getElementById('substepMasterProjectTypeSelect');
  if (!select) return;

  fetch('/api/project-types')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(types => {
      if (!Array.isArray(types) || types.length === 0) {
        select.innerHTML = `<option value="">No Project Types Available</option>`;
        return;
      }

      select.innerHTML = types.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');

      const targetId = currentSelectedTypeId && types.some(t => t.id == currentSelectedTypeId)
        ? currentSelectedTypeId
        : types[0].id;

      select.value = targetId;
      loadTypeSubstepsForSelectedType(targetId);
    })
    .catch(err => {
      console.error(err);
      select.innerHTML = `<option value="">Error loading project types</option>`;
    });
}

function loadTypeSubstepsForSelectedType(typeId) {
  currentSelectedTypeId = typeId;
  const container = document.getElementById('typeSubstepsGroupingContainer');
  const summaryEl = document.getElementById('substepTypeBalanceSummary');
  if (!container) return;

  container.innerHTML = `<div style="text-align:center; padding: 25px; color: #64748b;">Loading type-specific sub-steps...</div>`;

  if (!typeId) return;
  fetch(`/api/masters/project-types/${typeId}/substeps`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      const isBalanced = data.is_overall_balanced;
      const totalSub = data.total_substeps_weight || 0.0;
      const totalSteps = data.total_steps_weight || 100.0;

      if (summaryEl) {
        summaryEl.innerHTML = `
          <span style="font-size:12px; font-weight:700; padding:4px 12px; border-radius:14px; background:${isBalanced ? '#ecfdf5' : '#fffbeb'}; color:${isBalanced ? '#065f46' : '#92400e'}; border:1px solid ${isBalanced ? '#a7f3d0' : '#fde68a'};">
            Total Sub-steps Weight: ${totalSub.toFixed(1)}% / ${totalSteps.toFixed(1)}% ${isBalanced ? '• Balanced ✓' : '• Unbalanced'}
          </span>
          <button type="button" class="btn-primary" onclick="openAddSubstepModal(null, ${typeId})" style="padding: 5px 12px; font-size:12px;">
            + Add Sub-step
          </button>
        `;
      }

      if (!data.steps || data.steps.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 25px; color: #64748b;">No steps configured. Please configure Major Steps first.</div>`;
        return;
      }

      let html = '';
      data.steps.forEach(s => {
        const stepBalanced = s.is_balanced;
        const subCount = s.substeps ? s.substeps.length : 0;

        html += `
          <div class="content-card" style="margin-bottom: 16px; border-radius:8px; border:1px solid #e2e8f0; overflow:hidden;">
            <!-- Major Step Group Header -->
            <div style="background:#f8fafc; padding: 10px 16px; border-bottom: 1px solid #e2e8f0; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
              <div style="display:flex; align-items:center; gap:10px;">
                <span style="background:#0284c7; color:#fff; font-weight:800; font-size:11px; padding:2px 8px; border-radius:4px;">
                  Step ${s.step_no} (${escapeHtml(s.step_code)})
                </span>
                <span style="font-weight:700; font-size:14px; color:#0f172a;">
                  ${escapeHtml(s.step_name)}
                </span>
                <span style="background:#e0f2fe; color:#0369a1; font-weight:700; font-size:11px; padding:2px 8px; border-radius:10px;">
                  Target: ${parseFloat(s.step_weight).toFixed(1)}%
                </span>
              </div>
              <div style="display:flex; align-items:center; gap:8px;">
                <span style="font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:10px; background:${stepBalanced ? '#ecfdf5' : '#fffbeb'}; color:${stepBalanced ? '#065f46' : '#92400e'}; border:1px solid ${stepBalanced ? '#a7f3d0' : '#fde68a'};">
                  Sub-steps Sum: ${parseFloat(s.substeps_weight_sum).toFixed(1)}% (${subCount}) ${stepBalanced ? '✓' : '⚠️'}
                </span>
                <button type="button" class="btn-action-edit" onclick="openAddSubstepModal(${s.step_id}, ${typeId})" style="padding: 3px 8px; font-size:11.5px;">
                  + Add Sub-step
                </button>
              </div>
            </div>

            <!-- Sub-steps Table -->
            <div class="table-responsive-wrapper" style="padding: 0;">
              ${subCount === 0 ? `
                <div style="padding: 16px; text-align:center; color: #94a3b8; font-size: 13px;">
                  No sub-steps mapped under this step for "${escapeHtml(data.project_type_name)}". Click <strong>+ Add Sub-step</strong> to create one.
                </div>
              ` : `
                <table class="pmis-table" style="margin: 0; border: none;">
                  <thead>
                    <tr style="background:#ffffff;">
                      <th style="width: 50px;">#</th>
                      <th style="width: 70px;">Code</th>
                      <th>Sub-step Name</th>
                      <th style="text-align:center; width: 110px;">Weight (%)</th>
                      <th style="text-align:center; width: 70px;">Order</th>
                      <th style="text-align:center; width: 150px;">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${s.substeps.map((ss, sIdx) => `
                      <tr>
                        <td style="text-align:center; color:#64748b;">${sIdx + 1}</td>
                        <td style="font-weight:700; color:#0284c7;">${escapeHtml(ss.substep_code)}</td>
                        <td style="font-weight:600; color:#1e293b;">${escapeHtml(ss.substep_name)}</td>
                        <td style="text-align:center;">
                          <span style="background:#f1f5f9; color:#0f172a; padding:2px 8px; border-radius:8px; font-weight:700; font-size:12px;">
                            ${parseFloat(ss.weight).toFixed(1)}%
                          </span>
                        </td>
                        <td style="text-align:center; color:#64748b;">${ss.display_order}</td>
                        <td style="text-align:center;">
                          <div style="display:inline-flex; gap:6px;">
                            <button type="button" class="btn-action-edit" onclick="openEditSubstepModal(${ss.id}, ${typeId}, ${s.step_id}, '${escapeHtml(ss.substep_code)}', '${escapeHtml(ss.substep_name).replace(/'/g, "\\'")}', ${ss.weight}, ${ss.display_order})" title="Edit Sub-step">
                              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                              Edit
                            </button>
                            <button type="button" class="btn-action-delete" onclick="handleDeleteTypeSubstep(${ss.id}, '${escapeHtml(ss.substep_code)}', '${escapeHtml(ss.substep_name).replace(/'/g, "\\'")}')" title="Delete Sub-step">
                              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              `}
            </div>
          </div>
        `;
      });

      container.innerHTML = html;
    })
    .catch(err => {
      console.warn('Type sub-steps fetch notice:', err);
      container.innerHTML = `<div style="text-align:center; padding: 25px; color: #64748b;">No sub-steps configured yet for this project type. Click <strong>+ Add Sub-step</strong> above to add milestones.</div>`;
    });
}

function openAddSubstepModal(stepId, typeId) {
  const modalTitle = document.getElementById('typeSubstepModalTitle');
  if (modalTitle) modalTitle.innerText = 'Add Type-Wise Sub-step';

  document.getElementById('modalSubstepId').value = '';
  document.getElementById('modalSubstepTypeId').value = typeId || currentSelectedTypeId;
  document.getElementById('modalSubstepCode').value = '';
  document.getElementById('modalSubstepName').value = '';
  document.getElementById('modalSubstepWeight').value = '5.0';
  document.getElementById('modalSubstepOrder').value = '1';

  populateModalStepDropdown(stepId);
  openModal('typeSubstepModal');
}

function openEditSubstepModal(substepId, typeId, stepId, code, name, weight, order) {
  const modalTitle = document.getElementById('typeSubstepModalTitle');
  if (modalTitle) modalTitle.innerText = `Edit Sub-step (${code})`;

  document.getElementById('modalSubstepId').value = substepId;
  document.getElementById('modalSubstepTypeId').value = typeId;
  document.getElementById('modalSubstepCode').value = code || '';
  document.getElementById('modalSubstepName').value = name || '';
  document.getElementById('modalSubstepWeight').value = weight || 5.0;
  document.getElementById('modalSubstepOrder').value = order || 1;

  populateModalStepDropdown(stepId);
  openModal('typeSubstepModal');
}

function populateModalStepDropdown(selectedStepId) {
  const sel = document.getElementById('modalSubstepStepId');
  if (!sel) return;

  if (majorStepsCache && majorStepsCache.length > 0) {
    sel.innerHTML = majorStepsCache.map(s => `
      <option value="${s.id}" ${s.id == selectedStepId ? 'selected' : ''}>
        Step ${s.step_no} (${s.step_code}): ${escapeHtml(s.step_name)} [${s.weight}%]
      </option>
    `).join('');
  } else {
    fetch('/api/masters/steps')
      .then(res => res.json())
      .then(data => {
        majorStepsCache = data.steps || [];
        sel.innerHTML = majorStepsCache.map(s => `
          <option value="${s.id}" ${s.id == selectedStepId ? 'selected' : ''}>
            Step ${s.step_no} (${s.step_code}): ${escapeHtml(s.step_name)} [${s.weight}%]
          </option>
        `).join('');
      });
  }
}

function handleSaveTypeSubstep(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingSubstep) return false;

  const form = document.getElementById('typeSubstepForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';

  const substepId = document.getElementById('modalSubstepId').value;
  const typeId = document.getElementById('modalSubstepTypeId').value || currentSelectedTypeId;
  const stepId = parseInt(document.getElementById('modalSubstepStepId').value, 10);
  const code = document.getElementById('modalSubstepCode').value.trim().toUpperCase();
  const name = document.getElementById('modalSubstepName').value.trim();
  const weight = parseFloat(document.getElementById('modalSubstepWeight').value);
  const order = parseInt(document.getElementById('modalSubstepOrder').value, 10) || 1;

  if (!code || !name || isNaN(weight) || isNaN(stepId)) {
    showToast('Please fill all required sub-step fields', 'error');
    return false;
  }

  isSavingSubstep = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  const isEdit = !!substepId;
  const url = isEdit
    ? `/api/masters/substeps/${substepId}`
    : `/api/masters/project-types/${typeId}/substeps`;
  const method = isEdit ? 'PUT' : 'POST';

  fetch(url, {
    method: method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      step_id: stepId,
      substep_code: code,
      substep_name: name,
      weight: weight,
      display_order: order
    })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to save sub-step'); });
      }
      return res.json();
    })
    .then(data => {
      closeModal('typeSubstepModal');
      showToast(`Sub-step "${code}: ${name}" saved successfully!`, 'success');
      loadTypeSubstepsForSelectedType(typeId);
    })
    .catch(err => {
      showToast(err.message, 'error');
    })
    .finally(() => {
      isSavingSubstep = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    });

  return false;
}

function handleDeleteTypeSubstep(substepId, code, name) {
  if (!confirm(`Delete sub-step "${code}: ${name}" for this project type?`)) {
    return;
  }

  fetch(`/api/masters/substeps/${substepId}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to delete sub-step'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(data.message || 'Sub-step deleted.', 'success');
      loadTypeSubstepsForSelectedType(currentSelectedTypeId);
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}

function handleResetTypeSubstepsToDefault() {
  if (!currentSelectedTypeId) return;

  if (!confirm(`Are you sure you want to reset sub-steps for this project type to the standard 18 sub-steps template?\nAny custom sub-steps will be overwritten.`)) {
    return;
  }

  fetch(`/api/masters/project-types/${currentSelectedTypeId}/substeps/reset`, {
    method: 'POST'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to reset sub-steps'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Sub-steps reset to standard 18 sub-steps template!`, 'success');
      loadTypeSubstepsForSelectedType(currentSelectedTypeId);
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}

// ======================================================================
// 4. PROJECT TYPE STATUS MAPPING
// ======================================================================

function loadProjectTypesForMappingSelect() {
  const select = document.getElementById('mappingProjectTypeSelect');
  if (!select) return;

  fetch('/api/project-types')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(types => {
      if (!Array.isArray(types) || types.length === 0) {
        select.innerHTML = `<option value="">No Project Types Available</option>`;
        return;
      }

      select.innerHTML = types.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      loadStatusesForMapping(types[0].id);
    })
    .catch(err => {
      console.error(err);
      select.innerHTML = `<option value="">Error loading project types</option>`;
    });
}

function loadStatusesForMapping(projectTypeId) {
  const container = document.getElementById('statusMappingListContainer');
  if (!container) return;

  if (!projectTypeId) {
    container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">Please select a project type above.</div>`;
    return;
  }

  container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">Loading mapped statuses...</div>`;

  fetch(`/api/project-type-statuses?project_type_id=${projectTypeId}`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(statuses => {
      if (!Array.isArray(statuses) || statuses.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">No statuses mapped for this project type yet.</div>`;
        return;
      }

      container.innerHTML = `
        <table class="pmis-table">
          <thead>
            <tr>
              <th style="width: 50px;">Order</th>
              <th>Status Name</th>
              <th style="text-align:center;">Category</th>
              <th style="text-align:center;">Weightage</th>
              <th style="text-align:center;">Color</th>
              <th style="text-align:center;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${statuses.map(s => `
              <tr>
                <td style="text-align:center; font-weight:600;">${s.display_order}</td>
                <td style="font-weight:700; color: #0b1f3a;">${escapeHtml(s.status_name)}</td>
                <td style="text-align:center;">
                  <span class="status-badge status-${s.category.toLowerCase()}">${s.category}</span>
                </td>
                <td style="text-align:center; font-weight:700; color: #0284c7;">${s.weightage}%</td>
                <td style="text-align:center;">
                  <span style="display:inline-block; width:18px; height:18px; border-radius:50%; background-color:${s.color_code || '#cbd5e1'}; vertical-align:middle; border:1px solid rgba(0,0,0,0.1);"></span>
                </td>
                <td style="text-align:center;">
                  <button type="button" class="btn-action-delete" onclick="handleDeleteStatusMapping(${s.id}, '${escapeHtml(s.status_name).replace(/'/g, "\\'")}')">
                    <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    Delete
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
      container.innerHTML = `<div style="text-align:center; padding: 20px; color: #ef4444;">Error loading statuses.</div>`;
    });
}

function handleCreateStatusMapping(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingStatus) return false;

  const form = document.getElementById('createStatusMappingForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';

  const typeId = document.getElementById('mappingProjectTypeSelect').value;
  const statusName = document.getElementById('newStatusName').value.trim();
  const category = document.getElementById('newStatusCategory').value;
  const weightage = parseInt(document.getElementById('newStatusWeightage').value, 10) || 0;
  const order = parseInt(document.getElementById('newStatusOrder').value, 10) || 0;

  if (!typeId) {
    showToast('Please select a project type first', 'error');
    return false;
  }
  if (!statusName) {
    showToast('Please enter a status name', 'error');
    return false;
  }

  isSavingStatus = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch('/api/project-type-statuses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_type_id: parseInt(typeId, 10),
      status_name: statusName,
      category: category,
      weightage: weightage,
      display_order: order
    })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to add status'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Status "${statusName}" mapped successfully!`, 'success');
      document.getElementById('newStatusName').value = '';
      loadStatusesForMapping(typeId);
      loadProjectTypesList();
    })
    .catch(err => {
      showToast(err.message, 'error');
    })
    .finally(() => {
      isSavingStatus = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    });

  return false;
}

function handleDeleteStatusMapping(id, name) {
  if (!confirm(`Are you sure you want to delete status "${name}"?`)) {
    return;
  }

  fetch(`/api/project-type-statuses/${id}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to delete'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Status "${name}" deleted.`, 'success');
      const typeId = document.getElementById('mappingProjectTypeSelect').value;
      loadStatusesForMapping(typeId);
      loadProjectTypesList();
    })
    .catch(err => {
      showToast(err.message, 'error');
    });
}
