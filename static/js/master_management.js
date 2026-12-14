/**
 * Master Management Module (Clean & Modular)
 * 1. Project Type Master: Add, Edit/Update, Delete Project Types
 * 2. Step Master (Type-Wise): Choose Project Type -> number of steps -> auto Step Name + Weight fields; Edit/Delete & Live Weight Balancing
 * 3. Type-Wise Sub-steps Master: Add, Edit/Update, Delete Sub-steps per Project Type & Reset Template
 * 4. Status Mapping: Add, View, Delete mapped statuses per Project Type
 */

let currentSelectedTypeId = null;
let majorStepsCache = [];
let substepModalSteps = [];   // major steps of the project type shown in Type-Wise Sub-steps Master

// Submission guards to prevent accidental double-clicks or duplicate requests
let isSavingType = false;
let isSavingEditType = false;
let isSavingStep = false;
let isSavingEditStep = false;
let isSavingSubstep = false;
let substepFormData = null;      // /substeps payload of the project type chosen inside the Add Sub-step popup
let substepFormRows = [];        // [{ name, weight, touched }]
let substepSelectedStepId = null;
let isSavingSubsteps = false;
const SUBSTEP_FORM_DEFAULT_COUNT = 1;
const SUBSTEP_MAX_ROWS = 30;
let isSavingStatus = false;
let _substepsStale = false;

// ---- Shared Project Types loader: ONE request is reused by every Master Management screen ----
let _projectTypesPromise = null;
let _projectTypesAt = 0;
const PROJECT_TYPES_TTL_MS = 30000;
function getProjectTypes(force) {
  const fresh = _projectTypesPromise && (Date.now() - _projectTypesAt) < PROJECT_TYPES_TTL_MS;
  if (force || !fresh) {
    _projectTypesAt = Date.now();
    _projectTypesPromise = fetch('/api/project-types')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch(err => { _projectTypesPromise = null; throw err; });
  }
  return _projectTypesPromise;
}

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

  getProjectTypes(true)
    .then(types => {
      const countEl = document.getElementById('projectTypesCountBadge');
      const n = Array.isArray(types) ? types.length : 0;
      if (countEl) countEl.innerText = `${n} ${n === 1 ? 'Type' : 'Types'}`;

      if (!Array.isArray(types) || types.length === 0) {
        container.innerHTML = `
          <div class="ptm-empty">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#94a3b8" stroke-width="1.5"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
            <div style="font-weight:600;">No project types created yet.</div>
            <div style="font-size:12px; color:#94a3b8; margin-top:3px;">Type a name above and click "Add Project Type".</div>
          </div>`;
        return;
      }

      container.innerHTML = `
        <table class="ptm-table">
          <thead>
            <tr>
              <th style="width: 70px; text-align:center;">#</th>
              <th>Type Name</th>
              <th style="text-align:center; width: 200px;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${types.map((t, idx) => `
              <tr${(window._lastAddedProjectTypeName && String(t.name).toLowerCase() === window._lastAddedProjectTypeName) ? ' class="ptm-row-new"' : ''}>
                <td style="text-align:center;"><span class="ptm-sl">${idx + 1}</span></td>
                <td>
                  <span class="ptm-type-name">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
                    ${escapeHtml(t.name)}
                  </span>
                </td>
                <td style="text-align:center;">
                  <div class="ptm-actions">
                    <button type="button" class="btn-action-edit" onclick="openEditProjectTypeModal(${t.id}, ${jsArg(t.name)}, ${jsArg(t.description || '')})" title="Edit Project Type">
                      <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      Edit
                    </button>
                    <button type="button" class="btn-action-delete" onclick="handleDeleteProjectType(${t.id}, ${jsArg(t.name)})" title="Delete Project Type">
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
      window._lastAddedProjectTypeName = name.toLowerCase();
      if (form) form.reset();
      loadProjectTypesList();
      setTimeout(() => { window._lastAddedProjectTypeName = null; }, 4000);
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
  window._editTypeKeepDesc = currentDesc || '';  // description field removed from UI; keep stored value unchanged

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
  const desc = window._editTypeKeepDesc || '';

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
// 2. STEP MASTER (TYPE-WISE)
//    Stage 1: choose Project Type
//    Stage 2: enter how many steps (4, 5, 7 ...)
//    Stage 3: that many "Step Name + Step Weight" fields appear automatically
//    Every Project Type keeps its own steps and weights.
// ======================================================================

let stepMasterSteps = [];          // saved steps of the chosen project type
let stepMasterExistingTotal = 0;   // sum of weights already saved for the chosen type
let stepFormRows = [];             // [{ name, weight, touched }]
const STEP_FORM_DEFAULT_COUNT = 1;

function stepCodeFromIndex(n) {
  // 0 -> A, 1 -> B ... 25 -> Z, 26 -> AA
  let code = '';
  n += 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    code = String.fromCharCode(65 + rem) + code;
    n = Math.floor((n - 1) / 26);
  }
  return code;
}

function nextFreeStepCodes(howMany) {
  const used = new Set(stepMasterSteps.map(s => String(s.step_code || '').toUpperCase()));
  const out = [];
  let i = 0;
  while (out.length < howMany) {
    const c = stepCodeFromIndex(i++);
    if (!used.has(c)) { out.push(c); used.add(c); }
  }
  return out;
}

function round2(v) { return Math.round((v + Number.EPSILON) * 100) / 100; }

function getSelectedStepTypeId() {
  const sel = document.getElementById('stepMasterProjectTypeSelect');
  const v = sel ? parseInt(sel.value, 10) : NaN;
  return isNaN(v) ? null : v;
}

// Entry point: called when the Step Master tab opens
function loadLifecycleStepsMaster() {
  const select = document.getElementById('stepMasterProjectTypeSelect');
  if (!select) return;

  getProjectTypes()
    .then(types => {
      if (!Array.isArray(types) || types.length === 0) {
        select.innerHTML = `<option value="">No Project Types - create one in Project Type Master first</option>`;
        stepMasterSteps = [];
        stepMasterExistingTotal = 0;
        stepFormRows = [];
        renderStepsList(null, { steps: [], total_weight: 0, is_balanced: false });
        renderStepRows();
        return;
      }

      select.innerHTML = types.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      const targetId = currentSelectedTypeId && types.some(t => t.id == currentSelectedTypeId)
        ? currentSelectedTypeId
        : types[0].id;
      select.value = targetId;
      currentSelectedTypeId = parseInt(targetId, 10);
      loadStepsForType(currentSelectedTypeId, true);
    })
    .catch(err => {
      console.error(err);
      select.innerHTML = `<option value="">Error loading project types</option>`;
    });
}

function onStepMasterTypeChange(typeId) {
  const id = parseInt(typeId, 10);
  if (isNaN(id)) return;
  currentSelectedTypeId = id;
  loadStepsForType(id, true);
}

function loadStepsForType(typeId, resetForm) {
  const container = document.getElementById('stepsMasterListContainer');
  if (container) {
    container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">Loading steps...</div>`;
  }

  fetch(`/api/masters/project-types/${typeId}/steps`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      stepMasterSteps = data.steps || [];
      majorStepsCache = stepMasterSteps;
      stepMasterExistingTotal = parseFloat(data.total_weight || 0);
      renderStepsList(typeId, data);
      if (resetForm) resetStepForm();
      else updateStepFormTotals();
    })
    .catch(err => {
      console.error(err);
      if (container) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: #ef4444;">Error loading steps master.</div>`;
      }
    });
}

function renderStepsList(typeId, data) {
  const container = document.getElementById('stepsMasterListContainer');
  const badge = document.getElementById('stepMasterTotalWeightBadge');
  const title = document.getElementById('stepMasterListTitle');
  if (!container) return;

  const steps = data.steps || [];
  const total = parseFloat(data.total_weight || 0);
  const sel = document.getElementById('stepMasterProjectTypeSelect');
  const typeName = sel && sel.selectedIndex >= 0 && sel.value ? sel.options[sel.selectedIndex].text : '';

  if (title) {
    title.innerText = typeName ? `Major Steps - ${typeName}` : 'Major Steps Master (100% Total Weight)';
  }

  if (badge) {
    const balanced = Math.abs(total - 100) < 0.05;
    badge.innerText = `Total: ${total.toFixed(1)}%${balanced ? ' \u2713' : ''}`;
    badge.style.background = balanced ? '#ecfdf5' : (total > 100 ? '#fef2f2' : '#fffbeb');
    badge.style.color = balanced ? '#065f46' : (total > 100 ? '#991b1b' : '#92400e');
    badge.style.border = `1px solid ${balanced ? '#a7f3d0' : (total > 100 ? '#fecaca' : '#fde68a')}`;
  }

  if (!typeId) {
    container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">Choose a Project Type to see its steps.</div>`;
    return;
  }

  if (steps.length === 0) {
    container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;">No steps yet for <strong>${escapeHtml(typeName)}</strong>.<br>Enter the number of steps on the left, fill the names &amp; weights, and click <strong>Save Steps</strong>.</div>`;
    return;
  }

  container.innerHTML = `
    <table class="data-table" style="width:100%;">
      <thead>
        <tr>
          <th style="width: 60px;">Code</th>
          <th style="width: 60px; text-align:center;">Step #</th>
          <th>Major Step Name</th>
          <th style="width: 90px; text-align:center;">Weight (%)</th>
          <th style="width: 90px; text-align:center;">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${steps.map(s => `
          <tr>
            <td style="font-weight:800; color: #0284c7; font-size:13px;">${escapeHtml(s.step_code)}</td>
            <td style="text-align:center; font-weight:700;">${s.step_no}</td>
            <td style="font-weight:600; color: #0b1f3a;">${escapeHtml(s.step_name)}</td>
            <td style="text-align:center; font-weight:700;">${parseFloat(s.weight).toFixed(2).replace(/\.?0+$/, '')}%</td>
            <td style="text-align:center;">
              <div style="display:flex; gap:6px; justify-content:center;">
                <button type="button" class="btn-action-edit" onclick="openEditStepModal(${s.id}, ${jsArg(s.step_code)}, ${s.step_no}, ${jsArg(s.step_name)}, ${s.weight}, ${s.display_order})" title="Edit Major Step Name & Weight">
                  <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button type="button" class="btn-action-delete" onclick="handleDeleteLifecycleStep(${s.id}, ${jsArg(s.step_name)})" title="Delete Major Step">
                  <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
              </div>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// ---------- Left form: number of steps -> auto-generated Step Name + Step Weight fields ----------

function getStepCountValue() {
  const input = document.getElementById('newStepCount');
  let n = input ? parseInt(input.value, 10) : NaN;
  if (isNaN(n)) n = 0;
  return Math.max(0, Math.min(26, n));
}

function resetStepForm() {
  const input = document.getElementById('newStepCount');
  if (input) input.value = STEP_FORM_DEFAULT_COUNT;
  stepFormRows = [];
  syncStepRowsToCount();
}

function changeStepCount(delta) {
  const input = document.getElementById('newStepCount');
  if (!input) return;
  const next = Math.max(1, Math.min(26, (parseInt(input.value, 10) || 0) + delta));
  input.value = next;
  syncStepRowsToCount();
}

function onStepCountInput() {
  const input = document.getElementById('newStepCount');
  if (!input) return;
  // Wait until a valid number is typed before touching the fields
  if (input.value === '' || isNaN(parseInt(input.value, 10))) return;
  if (parseInt(input.value, 10) > 26) input.value = 26;
  if (parseInt(input.value, 10) < 1) input.value = 1;
  syncStepRowsToCount();
}

function syncStepRowsToCount() {
  const n = getStepCountValue();
  while (stepFormRows.length < n) stepFormRows.push({ name: '', weight: '', touched: false });
  if (stepFormRows.length > n) stepFormRows.length = n;
  redistributeUntouchedWeights();
  renderStepRows();
}

// Untouched rows share whatever weight is still free equally (last row absorbs rounding)
function redistributeUntouchedWeights() {
  const remaining = Math.max(0, round2(100 - stepMasterExistingTotal));
  const touchedSum = stepFormRows
    .filter(r => r.touched)
    .reduce((a, r) => a + (parseFloat(r.weight) || 0), 0);
  const untouched = stepFormRows.filter(r => !r.touched);
  if (untouched.length === 0) return;

  const share = Math.max(0, round2(remaining - touchedSum));
  const each = Math.floor((share / untouched.length) * 100) / 100;
  let used = 0;
  untouched.forEach((r, i) => {
    if (i === untouched.length - 1) {
      r.weight = round2(share - used);
    } else {
      r.weight = each;
      used = round2(used + each);
    }
  });
}

function distributeStepWeightsEqually() {
  stepFormRows.forEach(r => { r.touched = false; });
  redistributeUntouchedWeights();
  renderStepRows();
}

function renderStepRows() {
  const container = document.getElementById('stepRowsContainer');
  const info = document.getElementById('stepFormTypeInfo');
  const saveBtn = document.getElementById('saveStepsBtn');
  if (!container) return;

  const typeId = getSelectedStepTypeId();
  const sel = document.getElementById('stepMasterProjectTypeSelect');
  const typeName = sel && sel.selectedIndex >= 0 && sel.value ? sel.options[sel.selectedIndex].text : '';
  const remaining = round2(100 - stepMasterExistingTotal);

  if (!typeId) {
    if (info) info.innerHTML = `<strong>Choose a Project Type first</strong> to add its steps.`;
    container.innerHTML = '';
    if (saveBtn) saveBtn.disabled = true;
    updateStepFormTotals();
    return;
  }

  if (info) {
    if (remaining <= 0.049) {
      info.innerHTML = `<strong>${escapeHtml(typeName)}</strong> already has <strong>100%</strong> allocated across ${stepMasterSteps.length} step(s). Edit or delete a step on the right to free up weight.`;
    } else if (stepMasterSteps.length > 0) {
      info.innerHTML = `Adding to <strong>${escapeHtml(typeName)}</strong> &mdash; ${stepMasterSteps.length} step(s) saved (${stepMasterExistingTotal.toFixed(1)}%). <strong>${remaining.toFixed(1)}%</strong> still available.`;
    } else {
      info.innerHTML = `Creating steps for <strong>${escapeHtml(typeName)}</strong> &mdash; total weight must be <strong>100%</strong>.`;
    }
  }

  const codes = nextFreeStepCodes(stepFormRows.length);
  container.innerHTML = stepFormRows.map((r, i) => `
    <div class="step-row-grid">
      <span class="step-code-badge">${escapeHtml(codes[i])}</span>
      <input type="text" placeholder="e.g. Feasibility &amp; Concept Design" value="${escapeHtml(r.name)}"
             oninput="onStepRowInput(${i}, 'name', this.value)" maxlength="200" />
      <input type="number" step="0.01" min="0.01" max="100" placeholder="e.g. 20" value="${r.weight === '' ? '' : r.weight}"
             oninput="onStepRowInput(${i}, 'weight', this.value)" />
    </div>
  `).join('');

  if (saveBtn) saveBtn.disabled = remaining <= 0.049;
  updateStepFormTotals();
}

function onStepRowInput(index, field, value) {
  const row = stepFormRows[index];
  if (!row) return;
  if (field === 'name') {
    row.name = value;
  } else {
    row.weight = value;
    row.touched = true;
  }
  if (field === 'weight') updateStepFormTotals();
}

function updateStepFormTotals() {
  const el = document.getElementById('stepFormTotals');
  if (!el) return;
  const newTotal = round2(stepFormRows.reduce((a, r) => a + (parseFloat(r.weight) || 0), 0));
  const grand = round2(stepMasterExistingTotal + newTotal);
  const balanced = Math.abs(grand - 100) < 0.05;
  const over = grand > 100.05;
  const color = balanced ? '#065f46' : (over ? '#991b1b' : '#92400e');
  const bg = balanced ? '#ecfdf5' : (over ? '#fef2f2' : '#fffbeb');
  const border = balanced ? '#a7f3d0' : (over ? '#fecaca' : '#fde68a');
  const msg = balanced ? 'Balanced \u2713' : (over ? `Over by ${round2(grand - 100)}%` : `${round2(100 - grand)}% left to allocate`);

  el.style.background = bg;
  el.style.color = color;
  el.style.border = `1px solid ${border}`;
  el.innerHTML = `
    <span>New steps: <strong>${newTotal}%</strong></span>
    ${stepMasterExistingTotal > 0 ? `<span>Already saved: <strong>${round2(stepMasterExistingTotal)}%</strong></span>` : ''}
    <span>Total: <strong>${grand}% / 100%</strong></span>
    <span style="font-weight:800;">${msg}</span>
  `;
}

function handleCreateLifecycleStep(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingStep) return false;

  const typeId = getSelectedStepTypeId();
  if (!typeId) {
    showToast('Please choose a Project Type first', 'error');
    return false;
  }
  if (stepFormRows.length === 0) {
    showToast('Enter the number of steps (at least 1)', 'error');
    return false;
  }

  const payloadSteps = [];
  for (let i = 0; i < stepFormRows.length; i++) {
    const r = stepFormRows[i];
    const name = (r.name || '').trim();
    const weight = parseFloat(r.weight);
    if (!name) {
      showToast(`Step ${i + 1}: please enter the step name`, 'error');
      return false;
    }
    if (isNaN(weight) || weight <= 0) {
      showToast(`Step ${i + 1}: please enter a weight greater than 0`, 'error');
      return false;
    }
    payloadSteps.push({ step_name: name, weight: weight });
  }

  const newTotal = round2(payloadSteps.reduce((a, s) => a + s.weight, 0));
  const grand = round2(stepMasterExistingTotal + newTotal);
  if (grand > 100.05) {
    showToast(`Total weight is ${grand}% - it cannot be more than 100%`, 'error');
    return false;
  }
  if (Math.abs(grand - 100) >= 0.05) {
    if (!confirm(`Total step weight is ${grand}%, not 100%.\nSave these steps anyway?`)) return false;
  }

  const form = document.getElementById('createLifecycleStepForm');
  const btn = form ? form.querySelector('button[type="submit"]') : null;
  const originalBtnHtml = btn ? btn.innerHTML : '';
  isSavingStep = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch(`/api/masters/project-types/${typeId}/steps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ steps: payloadSteps })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Failed to create steps'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`${payloadSteps.length} step(s) saved successfully!`, 'success');
      // The save response already carries the refreshed list - no second request needed
      stepMasterSteps = data.steps || [];
      majorStepsCache = stepMasterSteps;
      stepMasterExistingTotal = parseFloat(data.total_weight || 0);
      renderStepsList(typeId, data);
      resetStepForm();
      _substepsStale = true;   // Sub-steps screen reloads when it is opened next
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
      renderStepRows();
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
      const typeId = getSelectedStepTypeId();
      if (typeId) loadStepsForType(typeId, true);
      if (currentSelectedTypeId && document.getElementById('typeSubstepsGroupingContainer')) {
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
      const typeId = getSelectedStepTypeId();
      if (typeId) loadStepsForType(typeId, true);
      if (currentSelectedTypeId && document.getElementById('typeSubstepsGroupingContainer')) {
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

  getProjectTypes()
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
    .then(data => renderTypeSubsteps(data, typeId))
    .catch(err => {
      console.warn('Type sub-steps fetch notice:', err);
      container.innerHTML = `<div style="text-align:center; padding: 25px; color: #64748b;">No sub-steps configured yet for this project type. Click <strong>+ Add Sub-step</strong> above to add milestones.</div>`;
    });
}

function renderTypeSubsteps(data, typeId) {
  const container = document.getElementById('typeSubstepsGroupingContainer');
  const summaryEl = document.getElementById('substepTypeBalanceSummary');
  if (!container) return;
  _substepsStale = false;
  {
    {
      const isBalanced = data.is_overall_balanced;
      substepModalSteps = data.steps || [];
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
        container.innerHTML = `<div style="text-align:center; padding: 25px; color: #64748b;">No steps configured for this project type. Please create its Major Steps in <strong>Step Master</strong> first.</div>`;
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
                            ${(Math.round(parseFloat(ss.weight) * 100) / 100)}%
                          </span>
                        </td>
                        <td style="text-align:center; color:#64748b;">${ss.display_order}</td>
                        <td style="text-align:center;">
                          <div style="display:inline-flex; gap:6px;">
                            <button type="button" class="btn-action-edit" onclick="openEditSubstepModal(${ss.id}, ${typeId}, ${s.step_id}, ${jsArg(ss.substep_code)}, ${jsArg(ss.substep_name)}, ${ss.weight}, ${ss.display_order})" title="Edit Sub-step">
                              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                              Edit
                            </button>
                            <button type="button" class="btn-action-delete" onclick="handleDeleteTypeSubstep(${ss.id}, ${jsArg(ss.substep_code)}, ${jsArg(ss.substep_name)})" title="Delete Sub-step">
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
    }
  }
}

function openAddSubstepModal(stepId, typeId) {
  // Popup flow: Choose Project Type -> Choose Step -> Create Sub-step (count / + / weight)
  const tid = parseInt(typeId || currentSelectedTypeId, 10);
  substepSelectedStepId = stepId ? parseInt(stepId, 10) : null;
  substepFormData = null;
  substepFormRows = [];

  const typeSel = document.getElementById('createSubTypeSelect');
  const mainSel = document.getElementById('substepMasterProjectTypeSelect');
  if (typeSel && mainSel) {
    typeSel.innerHTML = mainSel.innerHTML;       // same project types as the page selector
    if (!isNaN(tid)) typeSel.value = String(tid);
  }
  setCreateSubStepsVisible(false, 'Loading steps...');
  openModal('createSubstepModal');
  if (!isNaN(tid)) loadSubstepFormData(tid);
}

function onCreateSubTypeChange(typeId) {
  substepSelectedStepId = null;
  loadSubstepFormData(parseInt(typeId, 10));
}

function loadSubstepFormData(typeId) {
  if (!typeId || isNaN(typeId)) {
    substepFormData = null;
    initSubstepCreateForm(null);
    return;
  }
  fetch(`/api/masters/project-types/${typeId}/substeps`)
    .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
    .then(data => { substepFormData = data; initSubstepCreateForm(typeId); })
    .catch(err => { console.warn(err); substepFormData = null; initSubstepCreateForm(typeId); });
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

  // Steps are type-wise: only offer the major steps of the project type being edited
  const steps = substepModalSteps || [];
  if (steps.length === 0) {
    sel.innerHTML = `<option value="">No steps for this project type - create them in Step Master</option>`;
    return;
  }
  sel.innerHTML = steps.map(s => `
    <option value="${s.step_id}" ${s.step_id == selectedStepId ? 'selected' : ''}>
      Step ${s.step_no} (${escapeHtml(s.step_code)}): ${escapeHtml(s.step_name)} [${s.step_weight}%]
    </option>
  `).join('');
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

// ----------------------------------------------------------------------
// Create Sub-step (inline): Project Type -> Choose Step -> count / manual fields
//   - Count (- / +) creates that many Name + Weight rows; free weight is shared equally
//   - "+" beside a name field adds one more field manually
//   - Editing a weight = manual entry; the other (untouched) rows re-share what is left
// ----------------------------------------------------------------------

function getSubstepStepData(stepId) {
  const steps = (substepFormData && substepFormData.steps) || [];
  return steps.find(s => String(s.step_id) === String(stepId)) || null;
}

// Free weight left in the chosen step = step weight - sub-steps already saved
function getSubstepRemaining() {
  const st = getSubstepStepData(substepSelectedStepId);
  if (!st) return 0;
  return Math.max(0, round2(parseFloat(st.step_weight || 0) - parseFloat(st.substeps_weight_sum || 0)));
}

function setCreateSubStepsVisible(hasSteps, message) {
  const area = document.getElementById('createSubStepsArea');
  const msg = document.getElementById('createSubNoStepsMsg');
  if (area) area.style.display = hasSteps ? 'block' : 'none';
  if (msg) {
    msg.style.display = (!hasSteps && message) ? 'block' : 'none';
    msg.innerHTML = message || '';
  }
}

function initSubstepCreateForm(typeId) {
  const sel = document.getElementById('substepMasterStepSelect');
  if (!sel) return;
  const steps = (substepFormData && substepFormData.steps) || [];

  if (!typeId || steps.length === 0) {
    setCreateSubStepsVisible(false, typeId ? 'No steps are configured for this project type yet. Create its Major Steps in <strong>Step Master</strong> first.' : '');
    sel.innerHTML = `<option value="">${typeId ? 'No steps for this project type - create them in Step Master first' : 'Choose a project type first'}</option>`;
    substepSelectedStepId = null;
    substepFormRows = [];
    renderSubstepRows();
    return;
  }

  // Keep the previous step if it still exists, else pick the first step that still has weight to fill
  const keep = steps.find(s => String(s.step_id) === String(substepSelectedStepId));
  const firstOpen = steps.find(s => !s.is_balanced && parseFloat(s.step_weight) > parseFloat(s.substeps_weight_sum));
  const chosen = keep || firstOpen || steps[0];
  substepSelectedStepId = chosen.step_id;
  setCreateSubStepsVisible(true);

  sel.innerHTML = steps.map(s => `
    <option value="${s.step_id}" ${s.step_id == chosen.step_id ? 'selected' : ''}>
      Step ${s.step_no} (${escapeHtml(s.step_code)}): ${escapeHtml(s.step_name)} [${parseFloat(s.step_weight).toFixed(1)}%]
    </option>
  `).join('');

  resetSubstepForm();
}

function onSubstepStepChange(stepId) {
  const id = parseInt(stepId, 10);
  substepSelectedStepId = isNaN(id) ? null : id;
  resetSubstepForm();
}

function resetSubstepForm() {
  const input = document.getElementById('newSubstepCount');
  if (input) input.value = SUBSTEP_FORM_DEFAULT_COUNT;
  substepFormRows = [];
  syncSubstepRowsToCount();
}

function getSubstepCountValue() {
  const input = document.getElementById('newSubstepCount');
  let n = input ? parseInt(input.value, 10) : NaN;
  if (isNaN(n)) n = 0;
  return Math.max(0, Math.min(SUBSTEP_MAX_ROWS, n));
}

function setSubstepCountInput(n) {
  const input = document.getElementById('newSubstepCount');
  if (input) input.value = n;
}

function changeSubstepCount(delta) {
  const next = Math.max(1, Math.min(SUBSTEP_MAX_ROWS, (parseInt((document.getElementById('newSubstepCount') || {}).value, 10) || 0) + delta));
  setSubstepCountInput(next);
  syncSubstepRowsToCount();
}

function onSubstepCountInput() {
  const input = document.getElementById('newSubstepCount');
  if (!input || input.value === '' || isNaN(parseInt(input.value, 10))) return;
  if (parseInt(input.value, 10) > SUBSTEP_MAX_ROWS) input.value = SUBSTEP_MAX_ROWS;
  if (parseInt(input.value, 10) < 1) input.value = 1;
  syncSubstepRowsToCount();
}

function syncSubstepRowsToCount() {
  const n = getSubstepCountValue();
  while (substepFormRows.length < n) substepFormRows.push({ name: '', weight: '', touched: false });
  if (substepFormRows.length > n) substepFormRows.length = n;
  redistributeSubstepWeights();
  renderSubstepRows();
}

// "+" beside a field: add one more field right below that row (manual entry)
function addSubstepRowAfter(index) {
  if (substepFormRows.length >= SUBSTEP_MAX_ROWS) {
    showToast(`Maximum ${SUBSTEP_MAX_ROWS} sub-steps at a time`, 'error');
    return;
  }
  substepFormRows.splice(index + 1, 0, { name: '', weight: '', touched: false });
  setSubstepCountInput(substepFormRows.length);
  redistributeSubstepWeights();
  renderSubstepRows();
  const inputs = document.querySelectorAll('#substepRowsContainer input[type="text"]');
  if (inputs[index + 1]) inputs[index + 1].focus();
}

function removeSubstepRow(index) {
  if (substepFormRows.length <= 1) return;
  substepFormRows.splice(index, 1);
  setSubstepCountInput(substepFormRows.length);
  redistributeSubstepWeights();
  renderSubstepRows();
}

// Untouched rows share the weight still free in the step equally (last row absorbs rounding)
function redistributeSubstepWeights() {
  const remaining = getSubstepRemaining();
  const touchedSum = substepFormRows
    .filter(r => r.touched)
    .reduce((a, r) => a + (parseFloat(r.weight) || 0), 0);
  const untouched = substepFormRows.filter(r => !r.touched);
  if (untouched.length === 0) return;

  const share = Math.max(0, round2(remaining - touchedSum));
  const each = Math.floor((share / untouched.length) * 100) / 100;
  let used = 0;
  untouched.forEach((r, i) => {
    if (i === untouched.length - 1) {
      r.weight = round2(share - used);
    } else {
      r.weight = each;
      used = round2(used + each);
    }
  });
}

function distributeSubstepWeightsEqually() {
  substepFormRows.forEach(r => { r.touched = false; });
  redistributeSubstepWeights();
  renderSubstepRows();
}

// Next free sub-step codes for the step: A1, A2 ... (skips codes already used in this project type)
function nextFreeSubstepCodes(howMany) {
  const st = getSubstepStepData(substepSelectedStepId);
  const prefix = st ? String(st.step_code || '').toUpperCase() : '';
  const used = new Set();
  ((substepFormData && substepFormData.steps) || []).forEach(s => {
    (s.substeps || []).forEach(ss => used.add(String(ss.substep_code || '').toUpperCase()));
  });
  const out = [];
  let n = 1;
  while (out.length < howMany) {
    const c = `${prefix}${n++}`;
    if (!used.has(c)) { out.push(c); used.add(c); }
  }
  return out;
}

function renderSubstepRows() {
  const container = document.getElementById('substepRowsContainer');
  const info = document.getElementById('substepFormInfo');
  const saveBtn = document.getElementById('saveSubstepsBtn');
  const summary = document.getElementById('substepStepWeightSummary');
  if (!container) return;

  const st = getSubstepStepData(substepSelectedStepId);

  if (!st) {
    if (info) info.innerHTML = `<strong>Choose a Project Type and a Step first</strong> to create its sub-steps.`;
    if (summary) summary.innerHTML = '';
    container.innerHTML = '';
    if (saveBtn) saveBtn.disabled = true;
    updateSubstepFormTotals();
    return;
  }

  const stepWeight = parseFloat(st.step_weight || 0);
  const saved = parseFloat(st.substeps_weight_sum || 0);
  const remaining = getSubstepRemaining();
  const savedCount = (st.substeps || []).length;

  if (summary) {
    summary.innerHTML = `
      <span style="font-size:12px; font-weight:700; padding:3px 10px; border-radius:12px; background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd;">Step Weight: ${stepWeight.toFixed(1)}%</span>
      <span style="font-size:12px; font-weight:700; padding:3px 10px; border-radius:12px; background:${remaining <= 0.049 ? '#ecfdf5' : '#fffbeb'}; color:${remaining <= 0.049 ? '#065f46' : '#92400e'}; border:1px solid ${remaining <= 0.049 ? '#a7f3d0' : '#fde68a'};">Available: ${remaining.toFixed(1)}%</span>
    `;
  }

  if (info) {
    const label = `Step ${st.step_no} (${escapeHtml(st.step_code)}) ${escapeHtml(st.step_name)}`;
    if (remaining <= 0.049) {
      info.innerHTML = `<strong>${label}</strong> already has its full <strong>${stepWeight.toFixed(1)}%</strong> allocated across ${savedCount} sub-step(s). Edit or delete a sub-step below to free up weight.`;
    } else if (savedCount > 0) {
      info.innerHTML = `Adding to <strong>${label}</strong> &mdash; ${savedCount} sub-step(s) saved (${saved.toFixed(1)}%). <strong>${remaining.toFixed(1)}%</strong> of ${stepWeight.toFixed(1)}% still available.`;
    } else {
      info.innerHTML = `Creating sub-steps for <strong>${label}</strong> &mdash; total sub-step weight should be <strong>${stepWeight.toFixed(1)}%</strong>.`;
    }
  }

  const codes = nextFreeSubstepCodes(substepFormRows.length);
  const canAdd = substepFormRows.length < SUBSTEP_MAX_ROWS;
  container.innerHTML = substepFormRows.map((r, i) => `
    <div class="sub-row-grid">
      <span class="step-code-badge">${escapeHtml(codes[i])}</span>
      <input type="text" placeholder="e.g. Hydraulic &amp; Catchment Study" value="${escapeHtml(r.name)}"
             oninput="onSubstepRowInput(${i}, 'name', this.value)" maxlength="200" />
      <button type="button" class="sub-add-btn" onclick="addSubstepRowAfter(${i})" ${canAdd ? '' : 'disabled'} title="Add another sub-step field below">+</button>
      <button type="button" class="sub-remove-btn" onclick="removeSubstepRow(${i})" ${substepFormRows.length <= 1 ? 'disabled' : ''} title="Remove this field">&minus;</button>
      <input type="number" step="0.01" min="0.01" max="100" id="substepWeightInput_${i}" placeholder="e.g. 5" value="${r.weight === '' ? '' : r.weight}"
             oninput="onSubstepRowInput(${i}, 'weight', this.value)" />
    </div>
  `).join('');

  if (saveBtn) saveBtn.disabled = remaining <= 0.049;
  updateSubstepFormTotals();
}

function onSubstepRowInput(index, field, value) {
  const row = substepFormRows[index];
  if (!row) return;
  if (field === 'name') {
    row.name = value;
    return;
  }
  row.weight = value;
  row.touched = true;
  // Manual weight: the untouched rows re-share what is left (updated in place so typing is not interrupted)
  redistributeSubstepWeights();
  substepFormRows.forEach((r, i) => {
    if (r.touched) return;
    const el = document.getElementById(`substepWeightInput_${i}`);
    if (el) el.value = r.weight === '' ? '' : r.weight;
  });
  updateSubstepFormTotals();
}

function updateSubstepFormTotals() {
  const el = document.getElementById('substepFormTotals');
  if (!el) return;
  const st = getSubstepStepData(substepSelectedStepId);
  if (!st) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = 'flex';

  const stepWeight = parseFloat(st.step_weight || 0);
  const saved = round2(parseFloat(st.substeps_weight_sum || 0));
  const newTotal = round2(substepFormRows.reduce((a, r) => a + (parseFloat(r.weight) || 0), 0));
  const grand = round2(saved + newTotal);
  const balanced = Math.abs(grand - stepWeight) < 0.05;
  const over = grand > stepWeight + 0.05;
  const color = balanced ? '#065f46' : (over ? '#991b1b' : '#92400e');
  const bg = balanced ? '#ecfdf5' : (over ? '#fef2f2' : '#fffbeb');
  const border = balanced ? '#a7f3d0' : (over ? '#fecaca' : '#fde68a');
  const msg = balanced ? 'Balanced ✓' : (over ? `Over by ${round2(grand - stepWeight)}%` : `${round2(stepWeight - grand)}% left to allocate`);

  el.style.background = bg;
  el.style.color = color;
  el.style.border = `1px solid ${border}`;
  el.innerHTML = `
    <span>New sub-steps: <strong>${newTotal}%</strong></span>
    ${saved > 0 ? `<span>Already saved: <strong>${saved}%</strong></span>` : ''}
    <span>Total: <strong>${grand}% / ${round2(stepWeight)}%</strong></span>
    <span style="font-weight:800;">${msg}</span>
  `;
}

async function handleCreateSubsteps(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (isSavingSubsteps) return false;

  const typeId = (document.getElementById('createSubTypeSelect') || {}).value || currentSelectedTypeId;
  const st = getSubstepStepData(substepSelectedStepId);
  if (!typeId) { showToast('Please choose a Project Type first', 'error'); return false; }
  if (!st) { showToast('Please choose a Step first', 'error'); return false; }
  if (substepFormRows.length === 0) { showToast('Enter the number of sub-steps (at least 1)', 'error'); return false; }

  const codes = nextFreeSubstepCodes(substepFormRows.length);
  const payload = [];
  for (let i = 0; i < substepFormRows.length; i++) {
    const r = substepFormRows[i];
    const name = (r.name || '').trim();
    const weight = parseFloat(r.weight);
    if (!name) { showToast(`Sub-step ${i + 1}: please enter the sub-step name`, 'error'); return false; }
    if (isNaN(weight) || weight <= 0) { showToast(`Sub-step ${i + 1}: please enter a weight greater than 0`, 'error'); return false; }
    payload.push({ code: codes[i], name, weight });
  }

  const stepWeight = parseFloat(st.step_weight || 0);
  const saved = round2(parseFloat(st.substeps_weight_sum || 0));
  const grand = round2(saved + round2(payload.reduce((a, p) => a + p.weight, 0)));
  if (grand > stepWeight + 0.05) {
    showToast(`Sub-step total is ${grand}% - it cannot be more than the step weight (${round2(stepWeight)}%)`, 'error');
    return false;
  }
  if (Math.abs(grand - stepWeight) >= 0.05) {
    if (!confirm(`Sub-step total is ${grand}%, not ${round2(stepWeight)}% (the step weight).\nSave these sub-steps anyway?`)) return false;
  }

  const btn = document.getElementById('saveSubstepsBtn');
  const originalBtnHtml = btn ? btn.innerHTML : '';
  isSavingSubsteps = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...`;
  }

  fetch(`/api/masters/project-types/${typeId}/substeps/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      step_id: st.step_id,
      substeps: payload.map(p => ({ substep_code: p.code, substep_name: p.name, weight: p.weight }))
    })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Failed to save sub-steps'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`${payload.length} sub-step(s) saved successfully!`, 'success');
      closeModal('createSubstepModal');
      // Response already holds the refreshed data: update the page behind the popup without another request
      const mainSel = document.getElementById('substepMasterProjectTypeSelect');
      if (mainSel) mainSel.value = String(typeId);
      currentSelectedTypeId = parseInt(typeId, 10);
      renderTypeSubsteps(data, parseInt(typeId, 10));
    })
    .catch(err => {
      showToast(err.message, 'error');
      loadSubstepFormData(parseInt(typeId, 10));   // keep popup open, refresh free weight
    })
    .finally(() => {
      isSavingSubsteps = false;
      if (btn) { btn.disabled = false; btn.innerHTML = originalBtnHtml; }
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

  if (!confirm(`Are you sure you want to reset THIS project type to the standard 7 steps & 18 sub-steps template?\nIts current steps and sub-steps will be replaced.`)) {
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
      showToast(`Steps & sub-steps reset to the standard template!`, 'success');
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

  getProjectTypes()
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
                  <button type="button" class="btn-action-delete" onclick="handleDeleteStatusMapping(${s.id}, ${jsArg(s.status_name)})">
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