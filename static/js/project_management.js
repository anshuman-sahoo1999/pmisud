/**
 * Project Management Module
 * Handles Create Project Form and Update Project Table
 */

// Cache for Project Types and Statuses
let projectTypesCache = [];
let statusesByTypeCache = {};
let allProjectsCache = [];

// Month & Year Picker Helpers for Project Timelines
const PMIS_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PMIS_MONTH_MAP = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

function formatYmToHuman(ymStr) {
  if (!ymStr) return '';
  const parts = ymStr.split('-');
  if (parts.length === 2) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (m >= 1 && m <= 12) {
      return `${PMIS_MONTHS[m - 1]} ${y}`;
    }
  }
  return ymStr;
}

function parseHumanToYm(str) {
  if (!str) return '';
  str = str.trim();
  if (/^\d{4}-\d{2}$/.test(str)) return str;
  const match = str.match(/([a-zA-Z]+)[,\s\-]+(\d{4})/);
  if (match) {
    const monStr = match[1].toLowerCase().substring(0, 3);
    const yearStr = match[2];
    const mNum = PMIS_MONTH_MAP[monStr];
    if (mNum) {
      return `${yearStr}-${String(mNum).padStart(2, '0')}`;
    }
  }
  return '';
}

function syncTimelineInput(startId, endId, hiddenId, previewId) {
  const startEl = document.getElementById(startId);
  const endEl = document.getElementById(endId);
  const hiddenEl = document.getElementById(hiddenId);
  const prevEl = document.getElementById(previewId);

  const startYm = startEl ? startEl.value : '';
  const endYm = endEl ? endEl.value : '';

  let finalStr = '';
  if (startYm && endYm) {
    finalStr = `${formatYmToHuman(startYm)} - ${formatYmToHuman(endYm)}`;
  } else if (endYm) {
    finalStr = formatYmToHuman(endYm);
  } else if (startYm) {
    finalStr = formatYmToHuman(startYm);
  }

  if (hiddenEl) hiddenEl.value = finalStr;
  if (prevEl) {
    prevEl.innerText = finalStr ? `Timeline: ${finalStr}` : '';
  }
  return finalStr;
}

function syncCreateTimeline() {
  return syncTimelineInput('createProjectTimelineStart', 'createProjectTimelineEnd', 'createProjectTimeline', 'createProjectTimelinePreview');
}

function syncEditTimeline() {
  return syncTimelineInput('editProjectTimelineStart', 'editProjectTimelineEnd', 'editProjectTimeline', 'editProjectTimelinePreview');
}

function setTimelinePickers(timelineStr, startId, endId, hiddenId, previewId) {
  const startEl = document.getElementById(startId);
  const endEl = document.getElementById(endId);
  const hiddenEl = document.getElementById(hiddenId);
  const prevEl = document.getElementById(previewId);

  if (hiddenEl) hiddenEl.value = timelineStr || '';

  if (!timelineStr || timelineStr === 'N/A' || timelineStr.trim() === '') {
    if (startEl) startEl.value = '';
    if (endEl) endEl.value = '';
    if (prevEl) prevEl.innerText = '';
    return;
  }

  if (timelineStr.includes('-')) {
    const parts = timelineStr.split('-');
    const sStr = parts[0].trim();
    const eStr = parts[1].trim();
    const sYm = parseHumanToYm(sStr);
    const eYm = parseHumanToYm(eStr);
    if (startEl) startEl.value = sYm;
    if (endEl) endEl.value = eYm;
  } else {
    const ym = parseHumanToYm(timelineStr);
    if (startEl) startEl.value = '';
    if (endEl) endEl.value = ym;
  }
  if (prevEl) {
    prevEl.innerText = `Timeline: ${timelineStr}`;
  }
}

// Initialize Create Project Form
function initCreateProjectForm() {
  populateDistrictDropdown('createProjectDistrict');
  loadProjectTypesForSelect('createProjectTypeSelect', function(types) {
    if (types && types.length > 0) {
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

  const tStart = document.getElementById('createProjectTimelineStart');
  if (tStart) {
    tStart.addEventListener('input', syncCreateTimeline);
    tStart.addEventListener('change', syncCreateTimeline);
  }
  const tEnd = document.getElementById('createProjectTimelineEnd');
  if (tEnd) {
    tEnd.addEventListener('input', syncCreateTimeline);
    tEnd.addEventListener('change', syncCreateTimeline);
  }
}

// Global store for project sub-step states: { [containerId]: { [substepCode]: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' } }
window._pmisSubstepStates = window._pmisSubstepStates || {};
window._pmisStepsCache = window._pmisStepsCache || {};

function parseClientSubstepState(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && raw !== null) return raw;
  const s = String(raw).trim();
  if (s.startsWith('{') && s.endsWith('}')) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'object' && parsed !== null) {
        const out = {};
        for (const [k, v] of Object.entries(parsed)) {
          out[String(k).toUpperCase()] = String(v).toUpperCase();
        }
        return out;
      }
    } catch (e) {}
  }
  // Legacy comma-separated fallback (e.g. "A1,A2")
  const out = {};
  s.split(',').forEach(c => {
    const clean = c.trim().toUpperCase();
    if (clean) out[clean] = 'COMPLETED';
  });
  return out;
}

function renderSubstepChecklist(projectTypeId, containerId, progressBadgeId, progressBarId, hiddenInputId, initialCompletedSubs) {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;"><span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Loading project steps & sub-steps...</div>`;

  const states = parseClientSubstepState(initialCompletedSubs);
  window._pmisSubstepStates[containerId] = states;

  if (!projectTypeId) {
    container.innerHTML = '<div style="padding: 16px; text-align: center; color: #64748b; font-size: 13px;">Please select a Project Type to configure its lifecycle steps & sub-steps.</div>';
    return;
  }

  fetch(`/api/masters/project-types/${projectTypeId}/substeps`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      const steps = data.steps || [];
      window._pmisStepsCache[containerId] = steps;

      if (steps.length === 0) {
        container.innerHTML = `
          <div style="padding: 18px; text-align: center; color: #64748b; font-size: 13px; background: #f8fafc; border-radius: 8px; border: 1px dashed #cbd5e1;">
            No lifecycle steps created yet. Go to <strong>Master Management &gt; Step Master</strong> to create project steps.
          </div>
        `;
        updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId);
        return;
      }

      renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
    })
    .catch(err => {
      console.warn('Could not fetch custom substeps for type:', err);
      container.innerHTML = '<div style="padding: 16px; text-align: center; color: #ef4444; font-size: 13px;">Error loading steps.</div>';
    });
}

function renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const steps = window._pmisStepsCache[containerId] || [];
  const states = window._pmisSubstepStates[containerId] || {};

  container.innerHTML = steps.map(s => {
    const subs = s.substeps || [];
    const stepCode = s.step_code || s.id;
    const stepName = s.step_name || s.name;
    const stepWeight = parseFloat(s.step_weight !== undefined ? s.step_weight : s.weight || 0);

    // Compute parent step status from its sub-steps
    let stepStatus = 'NOT_STARTED'; // 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'
    let completedCount = 0;
    let inProgressCount = 0;
    let earnedWeight = 0.0;

    if (subs.length > 0) {
      subs.forEach(ss => {
        const code = (ss.substep_code || ss.id).toUpperCase();
        const st = states[code] || 'NOT_STARTED';
        const wt = parseFloat(ss.weight || 0);
        if (st === 'COMPLETED') {
          completedCount++;
          earnedWeight += wt;
        } else if (st === 'IN_PROGRESS') {
          inProgressCount++;
        }
      });

      if (completedCount === subs.length) {
        stepStatus = 'COMPLETED';
      } else if (completedCount > 0 || inProgressCount > 0) {
        stepStatus = 'IN_PROGRESS';
      } else {
        stepStatus = 'NOT_STARTED';
      }
    } else {
      // Step has no sub-steps: user controls parent step directly
      const directKey = `STEP_${stepCode}`.toUpperCase();
      stepStatus = states[directKey] || states[stepCode.toUpperCase()] || 'NOT_STARTED';
      if (stepStatus === 'COMPLETED') {
        earnedWeight = stepWeight;
      }
    }

    // Header badge markup
    let badgeHtml = '';
    if (stepStatus === 'COMPLETED') {
      badgeHtml = `<span class="step-status-badge step-status-completed"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg> Completed (${earnedWeight.toFixed(1)}%)</span>`;
    } else if (stepStatus === 'IN_PROGRESS') {
      const countLabel = subs.length > 0 ? `${completedCount}/${subs.length} Done` : 'In-Progress';
      badgeHtml = `<span class="step-status-badge step-status-in-progress"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><polyline points="12 6 12 12 16 14"/></svg> In-Progress (${countLabel})</span>`;
    } else {
      badgeHtml = `<span class="step-status-badge step-status-yet-to-start"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg> Yet to Start</span>`;
    }

    return `
      <div class="substeps-step-accordion ${stepStatus === 'COMPLETED' ? 'step-accordion-completed' : (stepStatus === 'IN_PROGRESS' ? 'step-accordion-in-progress' : '')}" id="stepCard_${containerId}_${stepCode}">
        <!-- Step Accordion Header -->
        <div class="step-acc-header expanded" onclick="toggleAccordionStep(this)">
          <div style="display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0;">
            <span class="step-num-bubble ${stepStatus === 'COMPLETED' ? 'bubble-completed' : (stepStatus === 'IN_PROGRESS' ? 'bubble-in-progress' : '')}">Step ${s.step_no}</span>
            <div style="min-width: 0;">
              <span style="font-weight: 700; font-size: 13.5px; color: #0b1f3a;">${escapeHtml(stepName)}</span>
              <span style="font-size: 11px; color: #64748b; margin-left: 6px; font-weight: 600;">(${escapeHtml(stepCode)})</span>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;" onclick="event.stopPropagation();">
            <span class="substep-weight-tag">${stepWeight.toFixed(1)}% Weight</span>
            ${badgeHtml}
            ${subs.length > 0 ? `
              <div style="display: inline-flex; gap: 4px; margin-left: 6px;">
                <button type="button" class="btn-micro-action" onclick="setAllSubstepsForStep('${containerId}', '${escapeHtml(stepCode)}', 'COMPLETED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')" title="Mark all sub-steps in this step as Completed">
                  ✓ All Done
                </button>
                <button type="button" class="btn-micro-action" onclick="setAllSubstepsForStep('${containerId}', '${escapeHtml(stepCode)}', 'NOT_STARTED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')" title="Reset all sub-steps in this step">
                  ↺ Reset
                </button>
              </div>
            ` : ''}
            <svg class="chevron-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#64748b" stroke-width="2" style="margin-left: 4px; transition: transform 0.2s;"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>

        <!-- Step Body (List of Sub-steps with 3-Option Segmented Pill) -->
        <div class="step-acc-body" style="padding: 12px 14px; background: #fafcff;">
          ${subs.length === 0 ? `
            <div style="padding: 12px 14px; background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 8px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
              <div>
                <div style="font-weight: 600; font-size: 12.5px; color: #334155;">No sub-steps defined under this step.</div>
                <div style="font-size: 11px; color: #64748b;">Update the execution status for this major step directly:</div>
              </div>
              <div class="substep-status-segmented-group">
                <button type="button" class="substep-status-btn ${stepStatus === 'NOT_STARTED' ? 'active-not-started' : ''}"
                  onclick="setDirectStepState('${containerId}', '${escapeHtml(stepCode)}', 'NOT_STARTED', ${stepWeight}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')">
                  ⚪ Yet to Start
                </button>
                <button type="button" class="substep-status-btn ${stepStatus === 'IN_PROGRESS' ? 'active-in-progress' : ''}"
                  onclick="setDirectStepState('${containerId}', '${escapeHtml(stepCode)}', 'IN_PROGRESS', ${stepWeight}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')">
                  ⏳ In-Progress
                </button>
                <button type="button" class="substep-status-btn ${stepStatus === 'COMPLETED' ? 'active-completed' : ''}"
                  onclick="setDirectStepState('${containerId}', '${escapeHtml(stepCode)}', 'COMPLETED', ${stepWeight}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')">
                  ✓ Completed (+${stepWeight.toFixed(1)}%)
                </button>
              </div>
            </div>
          ` : subs.map(ss => {
            const code = (ss.substep_code || ss.id).toUpperCase();
            const name = ss.substep_name || ss.name;
            const wt = parseFloat(ss.weight || 0);
            const currentSubStatus = states[code] || 'NOT_STARTED';

            return `
              <div class="substep-row-card ${currentSubStatus === 'COMPLETED' ? 'is-completed' : (currentSubStatus === 'IN_PROGRESS' ? 'is-in-progress' : '')}" id="row_${containerId}_${code}">
                <div class="substep-info-left">
                  <span class="substep-badge-code">${escapeHtml(code)}</span>
                  <div style="min-width: 0; flex: 1;">
                    <div class="substep-title-text" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
                    <div style="font-size: 10.5px; color: #64748b;">Milestone weight: <strong style="color: #0b1f3a;">${wt.toFixed(2)}%</strong></div>
                  </div>
                </div>

                <!-- 3 Clear Options: Yet to Start, In-Progress, Completed -->
                <div class="substep-status-segmented-group" role="group" aria-label="Status for ${code}">
                  <button type="button" class="substep-status-btn ${currentSubStatus === 'NOT_STARTED' ? 'active-not-started' : ''}"
                    onclick="setSubstepState('${containerId}', '${escapeHtml(code)}', 'NOT_STARTED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                    title="Mark ${code} as Yet to Start">
                    ⚪ Yet to Start
                  </button>
                  <button type="button" class="substep-status-btn ${currentSubStatus === 'IN_PROGRESS' ? 'active-in-progress' : ''}"
                    onclick="setSubstepState('${containerId}', '${escapeHtml(code)}', 'IN_PROGRESS', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                    title="Mark ${code} as In-Progress">
                    ⏳ In-Progress
                  </button>
                  <button type="button" class="substep-status-btn ${currentSubStatus === 'COMPLETED' ? 'active-completed' : ''}"
                    onclick="setSubstepState('${containerId}', '${escapeHtml(code)}', 'COMPLETED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                    title="Mark ${code} as Completed (+${wt.toFixed(1)}%)">
                    ✓ Completed
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');

  updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function setSubstepState(containerId, code, newStatus, progressBadgeId, progressBarId, hiddenInputId) {
  window._pmisSubstepStates[containerId] = window._pmisSubstepStates[containerId] || {};
  window._pmisSubstepStates[containerId][code.toUpperCase()] = newStatus;
  renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function setDirectStepState(containerId, stepCode, newStatus, stepWeight, progressBadgeId, progressBarId, hiddenInputId) {
  window._pmisSubstepStates[containerId] = window._pmisSubstepStates[containerId] || {};
  const key = `STEP_${stepCode}`.toUpperCase();
  window._pmisSubstepStates[containerId][key] = newStatus;
  renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function setAllSubstepsForStep(containerId, stepCode, newStatus, progressBadgeId, progressBarId, hiddenInputId) {
  const steps = window._pmisStepsCache[containerId] || [];
  const targetStep = steps.find(s => (s.step_code || s.id).toUpperCase() === stepCode.toUpperCase());
  if (!targetStep) return;

  window._pmisSubstepStates[containerId] = window._pmisSubstepStates[containerId] || {};
  const subs = targetStep.substeps || [];
  subs.forEach(ss => {
    const code = (ss.substep_code || ss.id).toUpperCase();
    window._pmisSubstepStates[containerId][code] = newStatus;
  });

  renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId) {
  const steps = window._pmisStepsCache[containerId] || [];
  const states = window._pmisSubstepStates[containerId] || {};

  let totalPct = 0.0;
  let totalCompletedSubs = 0;
  let totalInProgressSubs = 0;

  steps.forEach(s => {
    const subs = s.substeps || [];
    const stepCode = s.step_code || s.id;
    const stepWeight = parseFloat(s.step_weight !== undefined ? s.step_weight : s.weight || 0);

    if (subs.length > 0) {
      subs.forEach(ss => {
        const code = (ss.substep_code || ss.id).toUpperCase();
        const st = states[code] || 'NOT_STARTED';
        const wt = parseFloat(ss.weight || 0);
        if (st === 'COMPLETED') {
          totalPct += wt;
          totalCompletedSubs++;
        } else if (st === 'IN_PROGRESS') {
          totalInProgressSubs++;
        }
      });
    } else {
      // Step without sub-steps
      const directKey = `STEP_${stepCode}`.toUpperCase();
      const st = states[directKey] || states[stepCode.toUpperCase()] || 'NOT_STARTED';
      if (st === 'COMPLETED') {
        totalPct += stepWeight;
      }
    }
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

  // Update live auto-computed execution status badge in Edit Modal or Create Form
  const statusBadge = containerId === 'editProjectSubstepsContainer'
    ? document.getElementById('editProjectLiveStatusBadge')
    : document.getElementById('createProjectLiveStatusBadge');

  if (statusBadge) {
    if (totalPct >= 100.0) {
      statusBadge.innerText = '✓ Completed';
      statusBadge.style.background = '#ecfdf5';
      statusBadge.style.color = '#065f46';
      statusBadge.style.borderColor = '#a7f3d0';
    } else if (totalPct > 0.0) {
      statusBadge.innerText = '⏳ In-Progress';
      statusBadge.style.background = '#e0f2fe';
      statusBadge.style.color = '#0369a1';
      statusBadge.style.borderColor = '#bae6fd';
    } else {
      statusBadge.innerText = '⚪ Yet to Start';
      statusBadge.style.background = '#f1f5f9';
      statusBadge.style.color = '#64748b';
      statusBadge.style.borderColor = '#cbd5e1';
    }
  }

  const hiddenInp = document.getElementById(hiddenInputId);
  if (hiddenInp) {
    hiddenInp.value = JSON.stringify(states);
  }
}

function toggleAccordionStep(headerEl) {
  headerEl.classList.toggle('expanded');
  const body = headerEl.nextElementSibling;
  if (body) {
    body.style.display = headerEl.classList.contains('expanded') ? 'block' : 'none';
  }
}

let isSubmittingProject = false;

function handleCreateProjectSubmit(e) {
  if (e) e.preventDefault();

  if (isSubmittingProject) {
    console.warn('Project creation already in progress. Ignoring duplicate submission.');
    return;
  }

  const district = document.getElementById('createProjectDistrict').value;
  const ulb = document.getElementById('createProjectUlbSelect').value;
  const projectName = document.getElementById('createProjectName').value.trim();
  const projectTypeId = document.getElementById('createProjectTypeSelect').value;
  const timeline = syncCreateTimeline() || (document.getElementById('createProjectTimeline') ? document.getElementById('createProjectTimeline').value.trim() : '') || 'N/A';
  const remarks = document.getElementById('createProjectRemarks').value.trim();
  const dprCost = parseFloat(document.getElementById('createProjectDprCost')?.value || 0);
  const billingPct = parseFloat(document.getElementById('createProjectBillingPct')?.value || 80);
  const billClaimed = parseFloat(document.getElementById('createProjectBillClaimed')?.value || 0);
  const receivedUlb = parseFloat(document.getElementById('createProjectReceivedUlb')?.value || 0);
  const progPct = parseFloat(document.getElementById('createProjectLiveProgress')?.getAttribute('data-pct') || 0);
  const currentStatus = progPct >= 100.0 ? 'Completed' : (progPct > 0.0 ? 'In-Progress' : 'Yet to Start');

  if (!district || !ulb || !projectName || !projectTypeId) {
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

  isSubmittingProject = true;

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
      if (document.getElementById('createProjectTimelineStart')) document.getElementById('createProjectTimelineStart').value = '';
      if (document.getElementById('createProjectTimelineEnd')) document.getElementById('createProjectTimelineEnd').value = '';
      if (document.getElementById('createProjectTimeline')) document.getElementById('createProjectTimeline').value = '';
      if (document.getElementById('createProjectTimelinePreview')) document.getElementById('createProjectTimelinePreview').innerText = '';
      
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
      isSubmittingProject = false;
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

  const timelineFilter = document.getElementById('updateFilterTimeline');
  if (timelineFilter) {
    timelineFilter.addEventListener('change', loadUpdateProjectsTable);
  }
}

function loadUpdateProjectsTable() {
  const tbody = document.getElementById('updateProjectsTableBody');
  if (!tbody) return;

  const district = document.getElementById('updateFilterDistrict') ? document.getElementById('updateFilterDistrict').value : '';
  const ulb = document.getElementById('updateFilterUlb') ? document.getElementById('updateFilterUlb').value : '';
  const typeId = document.getElementById('updateFilterType') ? document.getElementById('updateFilterType').value : '';
  const timeline = document.getElementById('updateFilterTimeline') ? document.getElementById('updateFilterTimeline').value : '';
  const search = document.getElementById('updateSearchInput') ? document.getElementById('updateSearchInput').value : '';

  let url = '/api/projects?';
  const params = [];
  if (district && district !== 'ALL') params.push(`district=${encodeURIComponent(district)}`);
  if (ulb && ulb !== 'ALL') params.push(`ulb=${encodeURIComponent(ulb)}`);
  if (typeId && typeId !== 'ALL') params.push(`project_type_id=${encodeURIComponent(typeId)}`);
  if (timeline && timeline !== 'ALL') params.push(`timeline=${encodeURIComponent(timeline)}`);
  if (search) params.push(`search=${encodeURIComponent(search)}`);
  url += params.join('&');

  tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 24px; color: #64748b;">Loading projects...</td></tr>`;

  fetch(url)
    .then(res => res.json())
    .then(projects => {
      allProjectsCache = projects;
      renderUpdateProjectsRows(projects);

      // Populate updateFilterTimeline if empty
      const tSelect = document.getElementById('updateFilterTimeline');
      if (tSelect && tSelect.options.length <= 1) {
        const tSet = new Set();
        projects.forEach(p => {
          if (p.timeline && p.timeline !== 'N/A') tSet.add(p.timeline.trim());
        });
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const years = [2025, 2026, 2027, 2028];
        years.forEach(y => {
          months.forEach(m => tSet.add(`${m} ${y}`));
        });
        tSet.forEach(val => {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = val;
          tSelect.appendChild(opt);
        });
      }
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
      setTimelinePickers(proj.timeline, 'editProjectTimelineStart', 'editProjectTimelineEnd', 'editProjectTimeline', 'editProjectTimelinePreview');
      const eStart = document.getElementById('editProjectTimelineStart');
      if (eStart) {
        eStart.oninput = syncEditTimeline;
        eStart.onchange = syncEditTimeline;
      }
      const eEnd = document.getElementById('editProjectTimelineEnd');
      if (eEnd) {
        eEnd.oninput = syncEditTimeline;
        eEnd.onchange = syncEditTimeline;
      }
      document.getElementById('editProjectRemarks').value = proj.remarks || '';

      // Set financial inputs
      const dprInput = document.getElementById('editProjectDprCost');
      if (dprInput) dprInput.value = proj.dpr_cost !== undefined ? proj.dpr_cost : 0;

      const pctInput = document.getElementById('editProjectBillingPct');
      if (pctInput) pctInput.value = proj.billing_pct !== undefined ? proj.billing_pct : 80;

      const claimInput = document.getElementById('editProjectBillClaimed');
      if (claimInput) claimInput.value = proj.bill_claimed !== undefined ? proj.bill_claimed : 0;

      const recvInput = document.getElementById('editProjectReceivedUlb');
      if (recvInput) recvInput.value = proj.received_from_ulb !== undefined ? proj.received_from_ulb : 0;

      if (typeof updateEditProjectFinancialPreview === 'function') {
        updateEditProjectFinancialPreview();
      }

      // Update live status badge based on project progress
      const stBadge = document.getElementById('editProjectLiveStatusBadge');
      if (stBadge) {
        const curPct = parseFloat(proj.progress_pct || 0);
        if (curPct >= 100.0) {
          stBadge.innerText = '✓ Completed';
          stBadge.style.background = '#ecfdf5';
          stBadge.style.color = '#065f46';
          stBadge.style.borderColor = '#a7f3d0';
        } else if (curPct > 0.0) {
          stBadge.innerText = '⏳ In-Progress';
          stBadge.style.background = '#e0f2fe';
          stBadge.style.color = '#0369a1';
          stBadge.style.borderColor = '#bae6fd';
        } else {
          stBadge.innerText = '⚪ Yet to Start';
          stBadge.style.background = '#f1f5f9';
          stBadge.style.color = '#64748b';
          stBadge.style.borderColor = '#cbd5e1';
        }
      }

      // Render 7-Step & 18-Sub-step Checklist for Edit Modal
      renderSubstepChecklist(
        proj.project_type_id,
        'editProjectSubstepsContainer',
        'editProjectLiveProgress',
        'editProjectProgressBar',
        'editProjectCompletedSubsteps',
        proj.completed_substeps || ''
      );

      openModal('editProjectModal');
    })
    .catch(err => {
      console.error(err);
      showToast('Could not fetch project details', 'error');
    });
}

let isUpdatingProject = false;

function handleUpdateProjectSubmit(e) {
  if (e) e.preventDefault();

  if (isUpdatingProject) {
    console.warn('Project update already in progress. Ignoring duplicate submission.');
    return;
  }

  const projectId = document.getElementById('editProjectId').value;
  const newTimeline = syncEditTimeline() || (document.getElementById('editProjectTimeline') ? document.getElementById('editProjectTimeline').value.trim() : '') || 'N/A';
  const newRemarks = document.getElementById('editProjectRemarks').value.trim();

  const dprCost = parseFloat(document.getElementById('editProjectDprCost')?.value || 0);
  const billingPct = parseFloat(document.getElementById('editProjectBillingPct')?.value || 80);
  const billClaimed = parseFloat(document.getElementById('editProjectBillClaimed')?.value || 0);
  const receivedUlb = parseFloat(document.getElementById('editProjectReceivedUlb')?.value || 0);
  const completedSubs = document.getElementById('editProjectCompletedSubsteps')?.value || '';
  const progPct = parseFloat(document.getElementById('editProjectLiveProgress')?.getAttribute('data-pct') || 0);
  const currentStatus = progPct >= 100.0 ? 'Completed' : (progPct > 0.0 ? 'In-Progress' : 'Yet to Start');

  const payload = {
    current_status: currentStatus,
    timeline: newTimeline,
    remarks: newRemarks,
    dpr_cost: dprCost,
    billing_pct: billingPct,
    bill_claimed: billClaimed,
    received_from_ulb: receivedUlb,
    completed_substeps: completedSubs,
    progress_pct: progPct
  };

  isUpdatingProject = true;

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
      isUpdatingProject = false;
      if (updateBtn) {
        updateBtn.disabled = false;
        updateBtn.innerText = 'Update Project';
      }
    });
}

// ----------------- LIVE FINANCIAL PREVIEW HELPERS -----------------

function updateEditProjectFinancialPreview() {
  const dpr = parseFloat(document.getElementById('editProjectDprCost')?.value || 0);
  const pct = parseFloat(document.getElementById('editProjectBillingPct')?.value || 0);
  const claimed = parseFloat(document.getElementById('editProjectBillClaimed')?.value || 0);

  const bCost = dpr * (pct / 100);
  const bal = bCost - claimed;

  const bBadge = document.getElementById('editProjectCalcBillingBadge');
  if (bBadge) {
    bBadge.innerText = `Billing Cost: ${formatInrCurrency(bCost)}`;
  }

  const balBadge = document.getElementById('editProjectCalcBalanceBadge');
  if (balBadge) {
    balBadge.innerText = `Balance (Billing - Claimed): ${formatInrCurrency(bal)}`;
    if (bal < 0) {
      balBadge.style.color = '#dc2626';
      balBadge.style.background = '#fef2f2';
      balBadge.style.borderColor = '#fecaca';
    } else {
      balBadge.style.color = '#047857';
      balBadge.style.background = '#f0fdf4';
      balBadge.style.borderColor = '#bbf7d0';
    }
  }
}

function updateCreateProjectFinancialPreview() {
  const dpr = parseFloat(document.getElementById('createProjectDprCost')?.value || 0);
  const pct = parseFloat(document.getElementById('createProjectBillingPct')?.value || 0);
  const claimed = parseFloat(document.getElementById('createProjectBillClaimed')?.value || 0);

  const bCost = dpr * (pct / 100);
  const bal = bCost - claimed;

  const bBadge = document.getElementById('createProjectCalcBillingBadge');
  if (bBadge) {
    bBadge.innerText = `Billing Cost: ${formatInrCurrency(bCost)}`;
  }

  const balBadge = document.getElementById('createProjectCalcBalanceBadge');
  if (balBadge) {
    balBadge.innerText = `Balance (Billing - Claimed): ${formatInrCurrency(bal)}`;
    if (bal < 0) {
      balBadge.style.color = '#dc2626';
      balBadge.style.background = '#fef2f2';
      balBadge.style.borderColor = '#fecaca';
    } else {
      balBadge.style.color = '#047857';
      balBadge.style.background = '#f0fdf4';
      balBadge.style.borderColor = '#bbf7d0';
    }
  }
}

// ----------------- MONTHLY FINANCIAL RECORDS (LEGACY STUBS) -----------------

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
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(types => {
      if (!Array.isArray(types)) {
        types = [];
      }
      projectTypesCache = types;
      const isFilter = selectElementId.toLowerCase().includes('filter');
      let optionsHtml = isFilter ? `<option value="ALL">All Project Types</option>` : '';
      if (!isFilter && (!types || types.length === 0)) {
        optionsHtml = `<option value="">-- No Project Types Created Yet --</option>`;
      }
      optionsHtml += types.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      select.innerHTML = optionsHtml;
      if (callback) callback(types);
    })
    .catch(err => {
      console.error('Error loading project types for select:', err);
      select.innerHTML = `<option value="">-- No Project Types Available --</option>`;
    });
}

