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
        '',
        ''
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

// Global store for project sub-step states & per-project omissions:
// _pmisSubstepStates: { [containerId]: { [substepCode]: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' } }
// _pmisOmittedSteps:  { [containerId]: Set<stepCode> }
// _pmisOmittedSubs:   { [containerId]: Set<substepCode> }
window._pmisSubstepStates = window._pmisSubstepStates || {};
window._pmisStepsCache = window._pmisStepsCache || {};
window._pmisOmittedSteps = window._pmisOmittedSteps || {};
window._pmisOmittedSubs = window._pmisOmittedSubs || {};

const MAX_UPLOAD_DOC_BYTES = 4 * 1024 * 1024;
const ALLOWED_UPLOAD_DOC_EXTS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx', '.xls', '.xlsx'];

function parseClientCustomWeights(raw) {
  const empty = { omitted_steps: [], omitted_substeps: [], effective_weights: {}, effective_step_weights: {} };
  if (!raw) return empty;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object') {
      return {
        omitted_steps: Array.isArray(parsed.omitted_steps) ? parsed.omitted_steps.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [],
        omitted_substeps: Array.isArray(parsed.omitted_substeps) ? parsed.omitted_substeps.map(x => String(x).trim().toUpperCase()).filter(Boolean) : [],
        effective_weights: parsed.effective_weights || {},
        effective_step_weights: parsed.effective_step_weights || {}
      };
    }
  } catch (e) {}
  return empty;
}

/**
 * Computes effective weights for a project when steps or sub-steps are omitted.
 * Any omitted weight is split EQUALLY across remaining active sub-steps in that step
 * (and omitted full-step weight splits equally across active steps & their active sub-steps).
 */
function computeProjectEffectiveWeights(steps, omittedStepSet, omittedSubSet) {
  const reqOmitSteps = new Set([...(omittedStepSet || [])].map(s => String(s).toUpperCase()));
  const reqOmitSubs = new Set([...(omittedSubSet || [])].map(s => String(s).toUpperCase()));

  const effOmittedSteps = new Set();
  const effOmittedSubs = new Set();
  const activeSteps = [];
  const activeSubsByStepCode = {};

  (steps || []).forEach(s => {
    const sCode = String(s.step_code || s.id || '').trim().toUpperCase();
    const subs = s.substeps || [];
    const actSubs = subs.filter(ss => !reqOmitSubs.has(String(ss.substep_code || ss.id || '').trim().toUpperCase()));
    if (reqOmitSteps.has(sCode) || (subs.length > 0 && actSubs.length === 0)) {
      effOmittedSteps.add(sCode);
      subs.forEach(ss => effOmittedSubs.add(String(ss.substep_code || ss.id || '').trim().toUpperCase()));
    } else {
      activeSteps.push(s);
      activeSubsByStepCode[sCode] = actSubs;
      subs.forEach(ss => {
        const c = String(ss.substep_code || ss.id || '').trim().toUpperCase();
        if (reqOmitSubs.has(c)) effOmittedSubs.add(c);
      });
    }
  });

  if (activeSteps.length === 0 && (steps || []).length > 0) {
    effOmittedSteps.clear();
    effOmittedSubs.clear();
    steps.forEach(s => {
      const sCode = String(s.step_code || s.id || '').trim().toUpperCase();
      activeSteps.push(s);
      activeSubsByStepCode[sCode] = s.substeps || [];
    });
  }

  let omittedStepCents = 0;
  (steps || []).forEach(s => {
    const sCode = String(s.step_code || s.id || '').trim().toUpperCase();
    const sW = parseFloat(s.step_weight !== undefined ? s.step_weight : s.weight || 0);
    if (effOmittedSteps.has(sCode)) {
      omittedStepCents += Math.round(sW * 100);
    }
  });

  const effectiveStepWeights = {};
  const effectiveWeights = {};

  const nAct = activeSteps.length;
  const baseStepBonus = nAct > 0 ? Math.floor(omittedStepCents / nAct) : 0;
  const remStepCents = nAct > 0 ? (omittedStepCents % nAct) : 0;

  let actCursor = 0;
  (steps || []).forEach(s => {
    const sCode = String(s.step_code || s.id || '').trim().toUpperCase();
    const sW = parseFloat(s.step_weight !== undefined ? s.step_weight : s.weight || 0);
    const subs = s.substeps || [];

    if (effOmittedSteps.has(sCode)) {
      effectiveStepWeights[sCode] = 0.0;
      effectiveWeights[`STEP_${sCode}`] = 0.0;
      subs.forEach(ss => {
        effectiveWeights[String(ss.substep_code || ss.id || '').trim().toUpperCase()] = 0.0;
      });
      return;
    }

    const sCents = Math.round(sW * 100) + baseStepBonus + (actCursor < remStepCents ? 1 : 0);
    actCursor++;
    effectiveStepWeights[sCode] = Math.round(sCents) / 100.0;

    subs.forEach(ss => {
      const c = String(ss.substep_code || ss.id || '').trim().toUpperCase();
      if (effOmittedSubs.has(c)) effectiveWeights[c] = 0.0;
    });

    const actSubs = activeSubsByStepCode[sCode] || [];
    if (actSubs.length > 0) {
      const baseSubSum = actSubs.reduce((acc, ss) => acc + Math.round(parseFloat(ss.weight || 0) * 100), 0);
      const bonusCents = sCents - baseSubSum;
      const nSubs = actSubs.length;
      const eachBonus = Math.floor(bonusCents / nSubs);
      const remSub = ((bonusCents % nSubs) + nSubs) % nSubs;
      actSubs.forEach((ss, idx) => {
        const c = String(ss.substep_code || ss.id || '').trim().toUpperCase();
        const ssCents = Math.round(parseFloat(ss.weight || 0) * 100) + eachBonus + (idx < remSub ? 1 : 0);
        effectiveWeights[c] = Math.round(ssCents) / 100.0;
      });
    } else {
      effectiveWeights[`STEP_${sCode}`] = Math.round(sCents) / 100.0;
    }
  });

  return {
    omitted_steps: Array.from(effOmittedSteps).sort(),
    omitted_substeps: Array.from(effOmittedSubs).sort(),
    effective_weights: effectiveWeights,
    effective_step_weights: effectiveStepWeights
  };
}

function getCustomWeightsInputId(containerId) {
  return containerId === 'editProjectSubstepsContainer'
    ? 'editProjectCustomWeights'
    : 'createProjectCustomWeights';
}

function handleWorkOrderFileChange(inputEl) {
  const preview = document.getElementById('createWorkOrderPreview');
  const clearBtn = document.getElementById('btnClearWorkOrder');
  if (!inputEl || !inputEl.files || inputEl.files.length === 0) {
    if (preview) preview.innerHTML = '<span style="color:#64748b;">No Work Order file selected yet (PDF, JPG, PNG, DOC, DOCX — Max 4 MB).</span>';
    if (clearBtn) clearBtn.style.display = 'none';
    return;
  }
  const f = inputEl.files[0];
  const ext = ('.' + (f.name.split('.').pop() || '').toLowerCase());
  if (!ALLOWED_UPLOAD_DOC_EXTS.includes(ext)) {
    showToast(`Unsupported file format '${ext}'. Allowed: PDF, JPG, PNG, DOC, DOCX, XLS, XLSX.`, 'error');
    inputEl.value = '';
    if (preview) preview.innerHTML = '<span style="color:#dc2626;">Invalid file type selected. Please choose PDF, Image, or Word/Excel document.</span>';
    if (clearBtn) clearBtn.style.display = 'none';
    return;
  }
  if (f.size > MAX_UPLOAD_DOC_BYTES) {
    showToast('Work Order file exceeds 4 MB limit.', 'error');
    inputEl.value = '';
    if (preview) preview.innerHTML = '<span style="color:#dc2626;">File too large (max 4 MB).</span>';
    if (clearBtn) clearBtn.style.display = 'none';
    return;
  }
  const kb = (f.size / 1024).toFixed(1);
  if (preview) {
    preview.innerHTML = `<span class="wo-selected-pill">✓ ${escapeHtml(f.name)} (${kb} KB)</span>`;
  }
  if (clearBtn) clearBtn.style.display = 'inline-flex';
}

function clearCreateWorkOrderFile() {
  const inp = document.getElementById('createProjectWorkOrderFile');
  if (inp) inp.value = '';
  handleWorkOrderFileChange(inp);
}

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

function renderSubstepChecklist(projectTypeId, containerId, progressBadgeId, progressBarId, hiddenInputId, initialCompletedSubs, initialCustomWeightsJson = '') {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = `<div style="text-align:center; padding: 20px; color: #64748b;"><span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Loading project steps & sub-steps...</div>`;

  const states = parseClientSubstepState(initialCompletedSubs);
  const cw = parseClientCustomWeights(initialCustomWeightsJson);
  window._pmisSubstepStates[containerId] = states;
  window._pmisOmittedSteps[containerId] = new Set(cw.omitted_steps || []);
  window._pmisOmittedSubs[containerId] = new Set(cw.omitted_substeps || []);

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
  const omitSteps = window._pmisOmittedSteps[containerId] || new Set();
  const omitSubs = window._pmisOmittedSubs[containerId] || new Set();

  const computed = computeProjectEffectiveWeights(steps, omitSteps, omitSubs);
  const effOmittedStepsSet = new Set(computed.omitted_steps);
  const effOmittedSubsSet = new Set(computed.omitted_substeps);
  const effWeights = computed.effective_weights || {};
  const effStepWeights = computed.effective_step_weights || {};

  container.innerHTML = steps.map(s => {
    const subs = s.substeps || [];
    const stepCode = String(s.step_code || s.id).toUpperCase();
    const stepName = s.step_name || s.name;
    const baseStepWeight = parseFloat(s.step_weight !== undefined ? s.step_weight : s.weight || 0);
    const isStepOmitted = effOmittedStepsSet.has(stepCode);
    const stepWeight = isStepOmitted ? 0.0 : parseFloat(effStepWeights[stepCode] !== undefined ? effStepWeights[stepCode] : baseStepWeight);
    const stepDelta = Math.round((stepWeight - baseStepWeight) * 100) / 100;

    // Compute parent step status from its active sub-steps
    let stepStatus = 'NOT_STARTED'; // 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'OMITTED'
    let completedCount = 0;
    let inProgressCount = 0;
    let activeSubsCount = 0;
    let earnedWeight = 0.0;

    if (isStepOmitted) {
      stepStatus = 'OMITTED';
    } else if (subs.length > 0) {
      subs.forEach(ss => {
        const code = (ss.substep_code || ss.id).toUpperCase();
        if (effOmittedSubsSet.has(code)) return;
        activeSubsCount++;
        const st = states[code] || 'NOT_STARTED';
        const wt = parseFloat(effWeights[code] !== undefined ? effWeights[code] : ss.weight || 0);
        if (st === 'COMPLETED') {
          completedCount++;
          earnedWeight += wt;
        } else if (st === 'IN_PROGRESS') {
          inProgressCount++;
        }
      });

      if (activeSubsCount > 0 && completedCount === activeSubsCount) {
        stepStatus = 'COMPLETED';
      } else if (completedCount > 0 || inProgressCount > 0) {
        stepStatus = 'IN_PROGRESS';
      } else {
        stepStatus = 'NOT_STARTED';
      }
    } else {
      // Step has no sub-steps: user controls parent step directly
      const directKey = `STEP_${stepCode}`.toUpperCase();
      stepStatus = states[directKey] || states[stepCode] || 'NOT_STARTED';
      if (stepStatus === 'COMPLETED') {
        earnedWeight = stepWeight;
      }
    }

    // Header badge markup
    let badgeHtml = '';
    if (isStepOmitted) {
      badgeHtml = `<span class="step-status-badge step-status-omitted">Omitted (Split to Active Steps)</span>`;
    } else if (stepStatus === 'COMPLETED') {
      badgeHtml = `<span class="step-status-badge step-status-completed"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg> Completed (${earnedWeight.toFixed(1)}%)</span>`;
    } else if (stepStatus === 'IN_PROGRESS') {
      const countLabel = activeSubsCount > 0 ? `${completedCount}/${activeSubsCount} Done` : 'In-Progress';
      badgeHtml = `<span class="step-status-badge step-status-in-progress"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><polyline points="12 6 12 12 16 14"/></svg> In-Progress (${countLabel})</span>`;
    } else {
      badgeHtml = `<span class="step-status-badge step-status-yet-to-start"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg> Yet to Start</span>`;
    }

    const weightTagHtml = isStepOmitted
      ? `<span class="substep-weight-tag substep-weight-omitted" title="Original: ${baseStepWeight.toFixed(1)}% (redistributed equally)">0.0% (was ${baseStepWeight.toFixed(1)}%)</span>`
      : `<span class="substep-weight-tag">${stepWeight.toFixed(2).replace(/\.00$/, '.0')}% Weight${stepDelta > 0.005 ? ` <span class="wt-split-bonus">+${stepDelta.toFixed(2).replace(/0$/, '')}%</span>` : ''}</span>`;

    return `
      <div class="substeps-step-accordion ${isStepOmitted ? 'step-accordion-omitted' : (stepStatus === 'COMPLETED' ? 'step-accordion-completed' : (stepStatus === 'IN_PROGRESS' ? 'step-accordion-in-progress' : ''))}" id="stepCard_${containerId}_${stepCode}">
        <!-- Step Accordion Header -->
        <div class="step-acc-header ${isStepOmitted ? '' : 'expanded'}" onclick="toggleAccordionStep(this)">
          <div style="display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0;">
            <span class="step-num-bubble ${stepStatus === 'COMPLETED' ? 'bubble-completed' : (stepStatus === 'IN_PROGRESS' ? 'bubble-in-progress' : '')}">Step ${s.step_no}</span>
            <div style="min-width: 0;">
              <span class="step-title-main" style="font-weight: 700; font-size: 13.5px; color: ${isStepOmitted ? '#64748b' : '#0b1f3a'}; ${isStepOmitted ? 'text-decoration: line-through;' : ''}">${escapeHtml(stepName)}</span>
              <span style="font-size: 11px; color: #64748b; margin-left: 6px; font-weight: 600;">(${escapeHtml(stepCode)})</span>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex-shrink: 0;" onclick="event.stopPropagation();">
            ${weightTagHtml}
            ${badgeHtml}
            ${!isStepOmitted && activeSubsCount > 0 ? `
              <div style="display: inline-flex; gap: 4px; margin-left: 4px;">
                <button type="button" class="btn-micro-action" onclick="setAllSubstepsForStep('${containerId}', ${jsArg(stepCode)}, 'COMPLETED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')" title="Mark all active sub-steps in this step as Completed">
                  ✓ All Done
                </button>
                <button type="button" class="btn-micro-action" onclick="setAllSubstepsForStep('${containerId}', ${jsArg(stepCode)}, 'NOT_STARTED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')" title="Reset all active sub-steps in this step">
                  ↺ Reset
                </button>
              </div>
            ` : ''}
            <button type="button" class="${isStepOmitted ? 'btn-restore-omit' : 'btn-omit-step'}"
              onclick="toggleOmitStep('${containerId}', ${jsArg(stepCode)}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
              title="${isStepOmitted ? 'Restore this Step and rebalance weights' : 'Omit this Step for this project and split its weight equally across active steps'}">
              ${isStepOmitted ? '↺ Restore Step' : '✕ Omit Step'}
            </button>
            <svg class="chevron-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#64748b" stroke-width="2" style="margin-left: 2px; transition: transform 0.2s;"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>

        <!-- Step Body (List of Sub-steps with 3-Option Segmented Pill + Omit Button) -->
        <div class="step-acc-body" style="padding: 12px 14px; background: #fafcff; display: ${isStepOmitted ? 'none' : 'block'};">
          ${subs.length === 0 ? `
            <div style="padding: 12px 14px; background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 8px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
              <div>
                <div style="font-weight: 600; font-size: 12.5px; color: #334155;">No sub-steps defined under this step.</div>
                <div style="font-size: 11px; color: #64748b;">Update the execution status for this major step directly:</div>
              </div>
              <div class="substep-status-segmented-group">
                <button type="button" class="substep-status-btn ${stepStatus === 'NOT_STARTED' ? 'active-not-started' : ''}"
                  onclick="setDirectStepState('${containerId}', ${jsArg(stepCode)}, 'NOT_STARTED', ${stepWeight}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')">
                  ⚪ Yet to Start
                </button>
                <button type="button" class="substep-status-btn ${stepStatus === 'IN_PROGRESS' ? 'active-in-progress' : ''}"
                  onclick="setDirectStepState('${containerId}', ${jsArg(stepCode)}, 'IN_PROGRESS', ${stepWeight}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')">
                  ⏳ In-Progress
                </button>
                <button type="button" class="substep-status-btn ${stepStatus === 'COMPLETED' ? 'active-completed' : ''}"
                  onclick="setDirectStepState('${containerId}', ${jsArg(stepCode)}, 'COMPLETED', ${stepWeight}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')">
                  ✓ Completed (+${stepWeight.toFixed(1)}%)
                </button>
              </div>
            </div>
          ` : subs.map(ss => {
            const code = (ss.substep_code || ss.id).toUpperCase();
            const name = ss.substep_name || ss.name;
            const baseWt = parseFloat(ss.weight || 0);
            const isSubOmitted = effOmittedSubsSet.has(code);
            const wt = isSubOmitted ? 0.0 : parseFloat(effWeights[code] !== undefined ? effWeights[code] : baseWt);
            const wtDelta = Math.round((wt - baseWt) * 100) / 100;
            const currentSubStatus = states[code] || 'NOT_STARTED';

            return `
              <div class="substep-row-card ${isSubOmitted ? 'is-omitted' : (currentSubStatus === 'COMPLETED' ? 'is-completed' : (currentSubStatus === 'IN_PROGRESS' ? 'is-in-progress' : ''))}" id="row_${containerId}_${code}">
                <div class="substep-info-left">
                  <span class="substep-badge-code">${escapeHtml(code)}</span>
                  <div style="min-width: 0; flex: 1;">
                    <div class="substep-title-text" title="${escapeHtml(name)}" style="${isSubOmitted ? 'text-decoration: line-through; color: #94a3b8;' : ''}">${escapeHtml(name)}</div>
                    <div style="font-size: 10.5px; color: #64748b;">
                      ${isSubOmitted
                        ? `<span style="color:#dc2626; font-weight:600;">Omitted</span> (was ${baseWt.toFixed(2)}% &rarr; split equally across remaining sub-steps)`
                        : `Milestone weight: <strong style="color: #0b1f3a;">${wt.toFixed(2)}%</strong>${wtDelta > 0.005 ? ` <span class="wt-split-bonus">(+${wtDelta.toFixed(2)}% split from omitted)</span>` : ''}`
                      }
                    </div>
                  </div>
                </div>

                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  ${isSubOmitted ? '' : `
                    <div class="substep-status-segmented-group" role="group" aria-label="Status for ${code}">
                      <button type="button" class="substep-status-btn ${currentSubStatus === 'NOT_STARTED' ? 'active-not-started' : ''}"
                        onclick="setSubstepState('${containerId}', ${jsArg(code)}, 'NOT_STARTED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                        title="Mark ${code} as Yet to Start">
                        ⚪ Yet to Start
                      </button>
                      <button type="button" class="substep-status-btn ${currentSubStatus === 'IN_PROGRESS' ? 'active-in-progress' : ''}"
                        onclick="setSubstepState('${containerId}', ${jsArg(code)}, 'IN_PROGRESS', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                        title="Mark ${code} as In-Progress">
                        ⏳ In-Progress
                      </button>
                      <button type="button" class="substep-status-btn ${currentSubStatus === 'COMPLETED' ? 'active-completed' : ''}"
                        onclick="setSubstepState('${containerId}', ${jsArg(code)}, 'COMPLETED', '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                        title="Mark ${code} as Completed (+${wt.toFixed(2)}%)">
                        ✓ Completed
                      </button>
                    </div>
                  `}
                  <button type="button" class="${isSubOmitted ? 'btn-restore-omit' : 'btn-omit-substep'}"
                    onclick="toggleOmitSubstep('${containerId}', ${jsArg(stepCode)}, ${jsArg(code)}, '${progressBadgeId}', '${progressBarId}', '${hiddenInputId}')"
                    title="${isSubOmitted ? 'Restore this sub-step' : 'Omit this sub-step and split its weight equally'}">
                    ${isSubOmitted ? '↺ Include' : '✕ Omit'}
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

function toggleOmitStep(containerId, stepCode, progressBadgeId, progressBarId, hiddenInputId) {
  const steps = window._pmisStepsCache[containerId] || [];
  const states = window._pmisSubstepStates[containerId] || {};
  const omitSteps = new Set(window._pmisOmittedSteps[containerId] || []);
  const omitSubs = new Set(window._pmisOmittedSubs[containerId] || []);
  const sCode = String(stepCode || '').toUpperCase();

  const targetStep = steps.find(s => String(s.step_code || s.id || '').toUpperCase() === sCode);
  const subs = targetStep ? (targetStep.substeps || []) : [];

  if (omitSteps.has(sCode)) {
    omitSteps.delete(sCode);
    // Restore substeps of this step when restoring the whole step
    subs.forEach(ss => omitSubs.delete(String(ss.substep_code || ss.id || '').toUpperCase()));
  } else {
    // Check that at least 1 other step remains active
    const candidateSteps = new Set(omitSteps);
    candidateSteps.add(sCode);
    const activeRemaining = steps.filter(s => {
      const c = String(s.step_code || s.id || '').toUpperCase();
      if (candidateSteps.has(c)) return false;
      const ssList = s.substeps || [];
      return ssList.length === 0 || ssList.some(ss => !omitSubs.has(String(ss.substep_code || ss.id || '').toUpperCase()));
    });
    if (activeRemaining.length === 0) {
      showToast('At least one Step must remain active for the project.', 'warning');
      return;
    }
    omitSteps.add(sCode);
    delete states[`STEP_${sCode}`];
    delete states[sCode];
    subs.forEach(ss => {
      const c = String(ss.substep_code || ss.id || '').toUpperCase();
      omitSubs.add(c);
      delete states[c];
    });
  }

  window._pmisOmittedSteps[containerId] = omitSteps;
  window._pmisOmittedSubs[containerId] = omitSubs;
  renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function toggleOmitSubstep(containerId, stepCode, substepCode, progressBadgeId, progressBarId, hiddenInputId) {
  const steps = window._pmisStepsCache[containerId] || [];
  const states = window._pmisSubstepStates[containerId] || {};
  const omitSteps = new Set(window._pmisOmittedSteps[containerId] || []);
  const omitSubs = new Set(window._pmisOmittedSubs[containerId] || []);
  const sCode = String(stepCode || '').toUpperCase();
  const cCode = String(substepCode || '').toUpperCase();

  if (omitSubs.has(cCode)) {
    omitSubs.delete(cCode);
    omitSteps.delete(sCode);
  } else {
    const candidateSubs = new Set(omitSubs);
    candidateSubs.add(cCode);
    // Ensure at least 1 active step with an active sub-step (or sub-step-less step) remains
    const anyActive = steps.some(s => {
      const sc = String(s.step_code || s.id || '').toUpperCase();
      if (omitSteps.has(sc)) return false;
      const ssList = s.substeps || [];
      return ssList.length === 0 || ssList.some(ss => !candidateSubs.has(String(ss.substep_code || ss.id || '').toUpperCase()));
    });
    if (!anyActive) {
      showToast('At least one Sub-step must remain active for the project.', 'warning');
      return;
    }
    omitSubs.add(cCode);
    delete states[cCode];
    // If all substeps in parent step are now omitted, mark parent step omitted cleanly too
    const parentStep = steps.find(s => String(s.step_code || s.id || '').toUpperCase() === sCode);
    if (parentStep && (parentStep.substeps || []).length > 0) {
      const rem = (parentStep.substeps || []).filter(ss => !candidateSubs.has(String(ss.substep_code || ss.id || '').toUpperCase()));
      if (rem.length === 0) omitSteps.add(sCode);
    }
  }

  window._pmisOmittedSteps[containerId] = omitSteps;
  window._pmisOmittedSubs[containerId] = omitSubs;
  renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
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
  const omitSubs = window._pmisOmittedSubs[containerId] || new Set();
  const subs = targetStep.substeps || [];
  subs.forEach(ss => {
    const code = (ss.substep_code || ss.id).toUpperCase();
    if (!omitSubs.has(code)) {
      window._pmisSubstepStates[containerId][code] = newStatus;
    }
  });

  renderStepsHTML(containerId, progressBadgeId, progressBarId, hiddenInputId);
}

function updateChecklistProgressMetrics(containerId, progressBadgeId, progressBarId, hiddenInputId) {
  const steps = window._pmisStepsCache[containerId] || [];
  const states = window._pmisSubstepStates[containerId] || {};
  const omitSteps = window._pmisOmittedSteps[containerId] || new Set();
  const omitSubs = window._pmisOmittedSubs[containerId] || new Set();

  const computed = computeProjectEffectiveWeights(steps, omitSteps, omitSubs);
  const effOmittedStepsSet = new Set(computed.omitted_steps);
  const effOmittedSubsSet = new Set(computed.omitted_substeps);
  const effWeights = computed.effective_weights || {};
  const effStepWeights = computed.effective_step_weights || {};

  let totalPct = 0.0;

  steps.forEach(s => {
    const subs = s.substeps || [];
    const stepCode = String(s.step_code || s.id).toUpperCase();
    if (effOmittedStepsSet.has(stepCode)) return;
    const stepWeight = parseFloat(effStepWeights[stepCode] !== undefined ? effStepWeights[stepCode] : s.step_weight || s.weight || 0);

    if (subs.length > 0) {
      subs.forEach(ss => {
        const code = (ss.substep_code || ss.id).toUpperCase();
        if (effOmittedSubsSet.has(code)) return;
        const st = states[code] || 'NOT_STARTED';
        const wt = parseFloat(effWeights[code] !== undefined ? effWeights[code] : ss.weight || 0);
        if (st === 'COMPLETED') {
          totalPct += wt;
        }
      });
    } else {
      const directKey = `STEP_${stepCode}`;
      const st = states[directKey] || states[stepCode] || 'NOT_STARTED';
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
  const cwInp = document.getElementById(getCustomWeightsInputId(containerId));
  if (cwInp) {
    const hasOmit = computed.omitted_steps.length > 0 || computed.omitted_substeps.length > 0;
    cwInp.value = hasOmit ? JSON.stringify(computed) : '';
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
  const billingPct = parseFloat(document.getElementById('createProjectBillingPct')?.value || 2.0);
  const billClaimed = parseFloat(document.getElementById('createProjectBillClaimed')?.value || 0);
  const receivedUlb = parseFloat(document.getElementById('createProjectReceivedUlb')?.value || 0);
  const progPct = parseFloat(document.getElementById('createProjectLiveProgress')?.getAttribute('data-pct') || 0);
  const currentStatus = progPct >= 100.0 ? 'Completed' : (progPct > 0.0 ? 'In-Progress' : 'Yet to Start');

  if (!district || !ulb || !projectName || !projectTypeId) {
    showToast('Please fill in all mandatory fields (*)', 'error');
    return;
  }

  const woInput = document.getElementById('createProjectWorkOrderFile');
  const woFile = woInput && woInput.files && woInput.files[0] ? woInput.files[0] : null;
  if (!woFile) {
    showToast('Please upload the Work Order document before creating the project.', 'error');
    if (woInput) woInput.focus();
    return;
  }
  const woExt = '.' + (woFile.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_UPLOAD_DOC_EXTS.includes(woExt)) {
    showToast(`Unsupported Work Order file format '${woExt}'.`, 'error');
    return;
  }
  if (woFile.size > MAX_UPLOAD_DOC_BYTES) {
    showToast('Work Order file exceeds 4 MB size limit.', 'error');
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
    custom_weights_json: document.getElementById('createProjectCustomWeights')?.value || '',
    progress_pct: parseFloat(document.getElementById('createProjectLiveProgress')?.getAttribute('data-pct') || 0),
    created_by: currentUser ? currentUser.username : 'user'
  };

  isSubmittingProject = true;

  const submitBtn = document.getElementById('btnSubmitCreateProject');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = 'Creating Project & Uploading Work Order...';
  }

  fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Failed to create project'); });
      }
      return res.json();
    })
    .then(async (data) => {
      const formData = new FormData();
      formData.append('file', woFile);
      formData.append('doc_type', 'Work Order');
      formData.append('title', `Work Order - ${projectName}`);
      formData.append('uploaded_by', currentUser ? (currentUser.full_name || currentUser.username) : 'user');

      let docOk = true;
      let docErrMsg = '';
      try {
        const docRes = await fetch(`/api/projects/${data.id}/documents`, { method: 'POST', body: formData });
        if (!docRes.ok) {
          docOk = false;
          const errJson = await docRes.json().catch(() => ({}));
          docErrMsg = errJson.detail || `HTTP ${docRes.status}`;
        }
      } catch (docErr) {
        docOk = false;
        docErrMsg = docErr.message;
      }

      if (docOk) {
        showToast(`Project "${projectName}" & Work Order uploaded successfully!`, 'success');
      } else {
        showToast(`Project created, but Work Order upload failed (${docErrMsg}). You can upload it in Documents / Reports.`, 'warning');
      }
      document.getElementById('createProjectForm').reset();
      clearCreateWorkOrderFile();
      if (document.getElementById('createProjectCustomWeights')) document.getElementById('createProjectCustomWeights').value = '';
      if (document.getElementById('createProjectTimelineStart')) document.getElementById('createProjectTimelineStart').value = '';
      if (document.getElementById('createProjectTimelineEnd')) document.getElementById('createProjectTimelineEnd').value = '';
      if (document.getElementById('createProjectTimeline')) document.getElementById('createProjectTimeline').value = '';
      if (document.getElementById('createProjectTimelinePreview')) document.getElementById('createProjectTimelinePreview').innerText = '';
      
      // Refresh all views
      refreshAllData();
      if (typeof loadDocumentsView === 'function') loadDocumentsView();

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

  // SPEED FIX: keep the rows that are already on screen while fresh data loads (no blank flicker)
  if (!tbody.querySelector('tr[id^="proj-row-"]')) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 24px; color: #64748b;">Loading projects...</td></tr>`;
  }

  const reqId = (window.__updateTableReq = (window.__updateTableReq || 0) + 1);
  fetch(url)
    .then(res => res.json())
    .then(projects => {
      if (reqId !== window.__updateTableReq) return;   // a newer request is already running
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

  tbody.innerHTML = projects.map((p, idx) => buildUpdateProjectRowHtml(p, idx)).join('');
}

// One table row of the "Update Projects" list (re-used for the full list and for single-row refresh)
function buildUpdateProjectRowHtml(p, idx) {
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
            <button class="btn-action-edit" onclick="openEditChoiceModal(${p.id})">
              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              Edit
            </button>
            <button type="button" class="btn-action-issue" onclick="openProjectDelayIssueModal(${p.id})" style="background:#fef2f2; color:#dc2626; border:1px solid #fecaca; border-radius:6px; padding:4px 9px; font-size:12px; font-weight:600; display:inline-flex; align-items:center; gap:4px; cursor:pointer;" title="Report Delay / Bottleneck Issue">
              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px; height:13px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
              Issue
            </button>
            <button class="btn-action-delete" onclick="handleDeleteProject(${p.id}, ${jsArg(p.project_name)})">
              <svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              Delete
            </button>
          </div>
        </td>
      </tr>
    `;
}

// Re-draw ONE row from fresh data (no need to reload the whole list after an edit)
function patchUpdateProjectRow(p) {
  if (!p || p.id == null) return false;
  const row = document.getElementById('proj-row-' + p.id);
  if (!row) return false;
  const idx = Math.max(0, (parseInt((row.cells[0] && row.cells[0].textContent) || '1', 10) || 1) - 1);
  const tmp = document.createElement('tbody');
  tmp.innerHTML = buildUpdateProjectRowHtml(p, idx).trim();
  const fresh = tmp.firstElementChild;
  if (!fresh) return false;
  row.replaceWith(fresh);
  if (Array.isArray(allProjectsCache)) {
    const i = allProjectsCache.findIndex(x => String(x.id) === String(p.id));
    if (i >= 0) allProjectsCache[i] = Object.assign({}, allProjectsCache[i], p);
  }
  return true;
}

// ----------------- MODAL CHOICE: PHYSICAL VS FINANCIAL -----------------

let activeEditProjectId = null;
let activeEditProject = null;
let projectFinancialsCache = [];

function isProjectInvoiceStageActive(proj) {
  if (!proj) return false;
  // Use authoritative backend flag if available
  if (proj.invoice_billing_active !== undefined) {
    return Boolean(proj.invoice_billing_active);
  }
  // If overall project is 100% completed
  if (parseFloat(proj.progress_pct || 0) >= 100.0) return true;
  if ((proj.current_status || '').toLowerCase().includes('complete')) return true;

  // Check sub-step states for Step I (Invoice & Billing)
  const states = typeof proj.substep_states === 'object' && proj.substep_states
    ? proj.substep_states
    : parseClientSubstepState(proj.completed_substeps || '');

  for (const [key, val] of Object.entries(states)) {
    const k = key.toUpperCase().trim();
    const v = (val || '').toUpperCase().trim();
    if ((k.startsWith('I') || k.includes('INVOICE') || k.includes('BILLING')) && (v === 'IN_PROGRESS' || v === 'COMPLETED')) {
      return true;
    }
  }
  return false;
}

function openEditChoiceModal(projectId) {
  // Financial progress is decoupled into dedicated Financial Progress Update workspace;
  // physical edit modal opens directly.
  openPhysicalEditModal(projectId);
}

function _legacyOpenEditChoiceModal(projectId) {
  activeEditProjectId = projectId;
  activeEditProject = null;

  const noticeEl = document.getElementById('choiceFinancialNotice');
  if (noticeEl) noticeEl.style.display = 'none';

  fetch(`/api/projects/${projectId}`)
    .then(res => res.json())
    .then(proj => {
      activeEditProject = proj;

      const nameEl = document.getElementById('editChoiceProjectName');
      if (nameEl) nameEl.innerText = proj.project_name;

      const locEl = document.getElementById('editChoiceLocation');
      if (locEl) locEl.innerText = `${proj.district} • ${proj.ulb} (${proj.project_type_name})`;

      const isFinActive = isProjectInvoiceStageActive(proj);
      const finCard = document.getElementById('choiceFinancialCard');
      const badgeEl = document.getElementById('choiceFinancialStatusBadge');

      if (finCard) {
        if (isFinActive) {
          finCard.classList.remove('choice-card-disabled');
          if (badgeEl) {
            badgeEl.innerText = 'Active / Unlocked';
            badgeEl.style.background = '#dcfce7';
            badgeEl.style.color = '#15803d';
            badgeEl.style.border = '1px solid #bbf7d0';
            badgeEl.style.display = 'inline-block';
          }
        } else {
          finCard.classList.add('choice-card-disabled');
          if (badgeEl) {
            badgeEl.innerText = '🔒 Not Yet Started';
            badgeEl.style.background = '#fef2f2';
            badgeEl.style.color = '#dc2626';
            badgeEl.style.border = '1px solid #fecaca';
            badgeEl.style.display = 'inline-block';
          }
        }
      }

      openModal('editChoiceModal');
    })
    .catch(err => {
      console.error(err);
      showToast('Could not fetch project details', 'error');
    });
}

function selectUpdateType(type) {
  if (!activeEditProjectId) return;

  if (type === 'physical') {
    closeModal('editChoiceModal');
    openPhysicalEditModal(activeEditProjectId);
  } else if (type === 'financial') {
    const isFinActive = isProjectInvoiceStageActive(activeEditProject);
    if (!isFinActive) {
      showToast('Financial & Billing status is not yet started', 'warning');
      const noticeEl = document.getElementById('choiceFinancialNotice');
      if (noticeEl) {
        noticeEl.style.display = 'flex';
        noticeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    closeModal('editChoiceModal');
    openFinancialEditModal(activeEditProjectId);
  }
}

// ----------------- PHYSICAL PROGRESS UPDATE MODAL -----------------

function openPhysicalEditModal(projectId) {
  activeEditProjectId = projectId;

  fetch(`/api/projects/${projectId}`)
    .then(res => res.json())
    .then(proj => {
      document.getElementById('editProjectId').value = proj.id;
      document.getElementById('editProjectNameDisplay').innerText = proj.project_name;
      document.getElementById('editProjectLocationDisplay').innerText = `${proj.district} • ${proj.ulb} (${proj.project_type_name})`;

      const tlInput = document.getElementById('editProjectTimeline');
      if (tlInput) tlInput.value = proj.timeline || 'N/A';

      document.getElementById('editProjectRemarks').value = proj.remarks || '';

      // Update live status badge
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

      // Render Step & Sub-step Checklist for Physical Progress Modal (preserving project omissions/splits)
      renderSubstepChecklist(
        proj.project_type_id,
        'editProjectSubstepsContainer',
        'editProjectLiveProgress',
        'editProjectProgressBar',
        'editProjectCompletedSubsteps',
        proj.completed_substeps || '',
        proj.custom_weights_json || ''
      );

      openModal('editProjectModal');
    })
    .catch(err => {
      console.error(err);
      showToast('Could not load physical progress: ' + err.message, 'error');
    });
}

// Backwards compatibility alias
function openEditProjectModal(projectId) {
  openEditChoiceModal(projectId);
}

let isUpdatingProject = false;

function handleUpdateProjectSubmit(e) {
  if (e) e.preventDefault();

  if (isUpdatingProject) {
    console.warn('Project update already in progress.');
    return;
  }

  const projectId = document.getElementById('editProjectId').value;
  const newRemarks = document.getElementById('editProjectRemarks').value.trim();
  const completedSubs = document.getElementById('editProjectCompletedSubsteps')?.value || '';
  const customWeights = document.getElementById('editProjectCustomWeights')?.value || '';
  const progPct = parseFloat(document.getElementById('editProjectLiveProgress')?.getAttribute('data-pct') || 0);
  const currentStatus = progPct >= 100.0 ? 'Completed' : (progPct > 0.0 ? 'In-Progress' : 'Yet to Start');

  const payload = {
    current_status: currentStatus,
    remarks: newRemarks,
    completed_substeps: completedSubs,
    custom_weights_json: customWeights,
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
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Update failed'); });
      }
      return res.json();
    })
    .then(data => {
      showToast('Physical progress & status updated successfully!', 'success');
      closeModal('editProjectModal');
      // SPEED FIX: update only the changed row from the server response
      if (!patchUpdateProjectRow(data)) loadUpdateProjectsTable();
      // Update tables and dashboard everywhere
      refreshAllData();
    })
    .catch(err => {
      console.error(err);
      showToast('Error updating physical progress: ' + err.message, 'error');
    })
    .finally(() => {
      isUpdatingProject = false;
      if (updateBtn) {
        updateBtn.disabled = false;
        updateBtn.innerText = 'Update Physical Progress';
      }
    });
}

// ----------------- FINANCIAL PROGRESS MODAL WORKFLOW -----------------

function openFinancialEditModal(projectId) {
  activeEditProjectId = projectId;

  fetch(`/api/projects/${projectId}`)
    .then(res => res.json())
    .then(proj => {
      activeEditProject = proj;

      if (!isProjectInvoiceStageActive(proj)) {
        showToast('Financial & Billing status is not yet started', 'warning');
        return;
      }

      document.getElementById('finProjectId').value = proj.id;
      document.getElementById('finProjectNameDisplay').innerText = proj.project_name;
      document.getElementById('finProjectLocationDisplay').innerText = `${proj.district} • ${proj.ulb} (${proj.project_type_name})`;

      document.getElementById('finProjectDprCost').value = (proj.dpr_cost != null) ? proj.dpr_cost : 0;
      let effPct = 2.0;
      if (proj.submitted_billing_pct && Number(proj.submitted_billing_pct) > 0 && Number(proj.submitted_billing_pct) < 50) {
        effPct = Number(proj.submitted_billing_pct);
      } else if (proj.billing_pct != null && Number(proj.billing_pct) > 0 && Number(proj.billing_pct) < 50) {
        effPct = Number(proj.billing_pct);
      } else if ((proj.approved_billing_cost > 0 || proj.billing_cost > 0) && (proj.approved_dpr_cost > 0 || proj.dpr_cost > 0)) {
        const c = proj.approved_billing_cost > 0 ? proj.approved_billing_cost : proj.billing_cost;
        const d = proj.approved_dpr_cost > 0 ? proj.approved_dpr_cost : proj.dpr_cost;
        effPct = Math.round((c / d) * 10000) / 100;
      } else if (proj.billing_pct != null && proj.billing_pct > 0) {
        effPct = proj.billing_pct;
      }
      document.getElementById('finProjectBillingPct').value = effPct;

      updateFinBaselinePreview();
      resetFinRecordForm();
      loadFinancialRecords(projectId);

      openModal('financialProgressModal');
    })
    .catch(err => {
      console.error(err);
      showToast('Could not load financial details: ' + err.message, 'error');
    });
}

function updateFinBaselinePreview() {
  const dpr = parseFloat(document.getElementById('finProjectDprCost')?.value || 0);
  const pct = parseFloat(document.getElementById('finProjectBillingPct')?.value || 0);
  const bCost = dpr * (pct / 100);

  const badge = document.getElementById('finProjectBaselineCostBadge');
  if (badge) {
    badge.innerText = `Baseline Billing Cost: ${formatInrCurrency(bCost)}`;
  }
}

function saveFinBaseline() {
  const projectId = document.getElementById('finProjectId')?.value;
  if (!projectId) return;

  const dprCostVal = document.getElementById('finProjectDprCost')?.value;
  const billingPctVal = document.getElementById('finProjectBillingPct')?.value;
  const dprCost = (dprCostVal !== undefined && dprCostVal !== '' && !isNaN(parseFloat(dprCostVal))) ? parseFloat(dprCostVal) : 0;
  const billingPct = (billingPctVal !== undefined && billingPctVal !== '' && !isNaN(parseFloat(billingPctVal))) ? parseFloat(billingPctVal) : 2.0;

  fetch(`/api/projects/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dpr_cost: dprCost,
      billing_pct: billingPct
    })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Failed to update baseline'); });
      }
      return res.json();
    })
    .then(updated => {
      showToast('Project baseline DPR cost & billing % updated!', 'success');
      updateFinBaselinePreview();
      refreshAllData();
      loadUpdateProjectsTable();
    })
    .catch(err => {
      console.error(err);
      showToast('Error updating baseline: ' + err.message, 'error');
    });
}

function fillFinRecordBillingFromBaseline() {
  const dpr = parseFloat(document.getElementById('finProjectDprCost')?.value || 0);
  const pct = parseFloat(document.getElementById('finProjectBillingPct')?.value || 0);
  const bCost = round2(dpr * (pct / 100));

  const billingInput = document.getElementById('finRecordBilling');
  if (billingInput) {
    billingInput.value = bCost;
    updateFinRecordLivePreview();
  }
}

function updateFinRecordLivePreview() {
  const billing = parseFloat(document.getElementById('finRecordBilling')?.value || 0);
  const claimed = parseFloat(document.getElementById('finRecordClaimed')?.value || 0);
  const received = parseFloat(document.getElementById('finRecordReceived')?.value || 0);
  const balance = claimed > 0 ? (claimed - received) : (billing - received);

  const badge = document.getElementById('finRecordCalcBalanceBadge');
  if (badge) {
    badge.innerText = `Balance: ${formatInrCurrency(balance)}`;
    if (balance < 0) {
      badge.style.color = '#dc2626';
      badge.style.background = '#fef2f2';
      badge.style.borderColor = '#fecaca';
    } else {
      badge.style.color = '#047857';
      badge.style.background = '#f0fdf4';
      badge.style.borderColor = '#bbf7d0';
    }
  }
}

function resetFinRecordForm() {
  document.getElementById('editingFinRecordId').value = '';
  document.getElementById('finFormModeTitle').innerText = 'Add Monthly Financial Record';
  
  const modeBadge = document.getElementById('finFormModeBadge');
  if (modeBadge) modeBadge.style.display = 'none';

  const cancelBtn = document.getElementById('btnCancelEditFinRecord');
  if (cancelBtn) cancelBtn.style.display = 'none';

  const saveBtn = document.getElementById('btnSaveFinRecord');
  if (saveBtn) saveBtn.innerText = 'Save Monthly Record';

  const formCard = document.getElementById('finRecordFormCard');
  if (formCard) formCard.classList.remove('form-editing');

  // Set default current month & year
  const now = new Date();
  const curMonth = String(now.getMonth() + 1).padStart(2, '0');
  const curYear = String(now.getFullYear());

  const monthSel = document.getElementById('finRecordMonth');
  if (monthSel) monthSel.value = curMonth;

  const yearSel = document.getElementById('finRecordYear');
  if (yearSel) yearSel.value = curYear;

  document.getElementById('finRecordBilling').value = '';
  document.getElementById('finRecordClaimed').value = '';
  document.getElementById('finRecordReceived').value = '';
  document.getElementById('finRecordRemarks').value = '';

  updateFinRecordLivePreview();
}

const MONTH_NAMES = {
  '01': 'Jan', '02': 'Feb', '03': 'Mar', '04': 'Apr',
  '05': 'May', '06': 'Jun', '07': 'Jul', '08': 'Aug',
  '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Dec'
};

function handleSaveFinancialRecord() {
  const projectId = document.getElementById('finProjectId')?.value;
  if (!projectId) {
    showToast('Invalid project selected', 'error');
    return;
  }

  const recordId = document.getElementById('editingFinRecordId')?.value;
  const month = document.getElementById('finRecordMonth')?.value || '11';
  const year = document.getElementById('finRecordYear')?.value || '2026';
  const monthYear = `${year}-${month}`;
  const monthLabel = `${MONTH_NAMES[month] || month} ${year}`;

  const billing = parseFloat(document.getElementById('finRecordBilling')?.value || 0);
  const claimed = parseFloat(document.getElementById('finRecordClaimed')?.value || 0);
  const received = parseFloat(document.getElementById('finRecordReceived')?.value || 0);
  const remarks = document.getElementById('finRecordRemarks')?.value.trim();

  const payload = {
    month_year: monthYear,
    month_label: monthLabel,
    billing_cost: billing,
    bill_claimed: claimed,
    received_from_ulb: received,
    remarks: remarks || `Financial cycle for ${monthLabel}`
  };

  const isEditing = Boolean(recordId);
  const url = isEditing ? `/api/financials/${recordId}` : `/api/projects/${projectId}/financials`;
  const method = isEditing ? 'PUT' : 'POST';

  const saveBtn = document.getElementById('btnSaveFinRecord');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerText = isEditing ? 'Updating...' : 'Saving...';
  }

  fetch(url, {
    method: method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Failed to save financial record'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Financial record for ${monthLabel} saved successfully!`, 'success');
      resetFinRecordForm();
      loadFinancialRecords(projectId);
      refreshAllData();
      loadUpdateProjectsTable();
    })
    .catch(err => {
      console.error(err);
      showToast('Error saving record: ' + err.message, 'error');
    })
    .finally(() => {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerText = isEditing ? 'Update Monthly Record' : 'Save Monthly Record';
      }
    });
}

function loadFinancialRecords(projectId) {
  const tbody = document.getElementById('finSubmissionsTableBody');
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 20px; color: #64748b;">Loading monthly records...</td></tr>`;

  fetch(`/api/projects/${projectId}/financials`)
    .then(res => res.json())
    .then(records => {
      projectFinancialsCache = records || [];

      const countBadge = document.getElementById('finRecordsCountBadge');
      if (countBadge) {
        countBadge.innerText = `${projectFinancialsCache.length} ${projectFinancialsCache.length === 1 ? 'Record' : 'Records'}`;
      }

      let totalBilling = 0;
      let totalClaimed = 0;
      let totalReceived = 0;

      if (projectFinancialsCache.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" style="text-align: center; padding: 26px; color: #94a3b8; font-style: italic;">
              No monthly financial records added yet. Use the form above to record your first monthly cycle.
            </td>
          </tr>
        `;
      } else {
        tbody.innerHTML = projectFinancialsCache.map((r, idx) => {
          totalBilling += Number(r.billing_cost || 0);
          totalClaimed += Number(r.bill_claimed || 0);
          totalReceived += Number(r.received_from_ulb || 0);
          const bal = (Number(r.bill_claimed || 0) > 0) 
            ? ((Number(r.bill_claimed || 0)) - (Number(r.received_from_ulb || 0)))
            : ((Number(r.billing_cost || 0)) - (Number(r.received_from_ulb || 0)));
          const isBalNeg = bal < 0;

          return `
            <tr>
              <td style="text-align: center; font-weight: 600; color: #64748b;">${idx + 1}</td>
              <td style="font-weight: 700; color: var(--gov-navy); white-space: nowrap;">
                ${escapeHtml(r.month_label || r.month_year)}
              </td>
              <td style="text-align: right; font-weight: 700; color: #1d4ed8; font-family: monospace;">
                ${formatInrCurrency(r.billing_cost)}
              </td>
              <td style="text-align: right; font-weight: 600; color: #b45309; font-family: monospace;">
                ${formatInrCurrency(r.bill_claimed)}
              </td>
              <td style="text-align: right; font-weight: 600; color: #047857; font-family: monospace;">
                ${formatInrCurrency(r.received_from_ulb)}
              </td>
              <td style="text-align: right; font-weight: 700; color: ${isBalNeg ? '#dc2626' : '#047857'}; font-family: monospace;">
                ${formatInrCurrency(bal)}
              </td>
              <td style="max-width: 180px; font-size: 11.5px; color: #475569;">
                ${escapeHtml(r.remarks || '-')}
              </td>
              <td style="text-align: center;">
                <div class="fin-action-btn-group">
                  <button type="button" class="btn-fin-edit" onclick="editMonthlyRecord(${r.id})" title="Edit this submission">
                    <svg class="icon-svg icon-svg-xs" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    Edit
                  </button>
                  <button type="button" class="btn-fin-delete" onclick="deleteMonthlyRecord(${r.id}, ${jsArg(r.month_label || r.month_year)})" title="Delete this record">
                    <svg class="icon-svg icon-svg-xs" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          `;
        }).join('');
      }

      // Update Cumulative Summary Chips (Net Outstanding Balance = Total Claimed - Total Received)
      const totalBalance = totalClaimed > 0 ? (totalClaimed - totalReceived) : (totalBilling - totalReceived);
      const elTotBilling = document.getElementById('finSummaryTotalBilling');
      if (elTotBilling) elTotBilling.innerText = formatInrCurrency(totalBilling);

      const elTotClaimed = document.getElementById('finSummaryTotalClaimed');
      if (elTotClaimed) elTotClaimed.innerText = formatInrCurrency(totalClaimed);

      const elTotRecv = document.getElementById('finSummaryTotalReceived');
      if (elTotRecv) elTotRecv.innerText = formatInrCurrency(totalReceived);

      const elNetBal = document.getElementById('finSummaryNetBalance');
      if (elNetBal) {
        elNetBal.innerText = formatInrCurrency(totalBalance);
        elNetBal.style.color = totalBalance < 0 ? '#dc2626' : '#047857';
      }

      // Synchronize baseline DPR cost & badge with latest project state
      fetch(`/api/projects/${projectId}`)
        .then(res => res.json())
        .then(p => {
          const dprInput = document.getElementById('finProjectDprCost');
          if (dprInput && p) dprInput.value = (p.dpr_cost != null) ? p.dpr_cost : 0;
          const pctInput = document.getElementById('finProjectBillingPct');
          if (pctInput && p) {
            let effPct = 2.0;
            if (p.submitted_billing_pct && Number(p.submitted_billing_pct) > 0 && Number(p.submitted_billing_pct) < 50) {
              effPct = Number(p.submitted_billing_pct);
            } else if (p.billing_pct != null && Number(p.billing_pct) > 0 && Number(p.billing_pct) < 50) {
              effPct = Number(p.billing_pct);
            } else if ((p.approved_billing_cost > 0 || p.billing_cost > 0) && (p.approved_dpr_cost > 0 || p.dpr_cost > 0)) {
              const c = p.approved_billing_cost > 0 ? p.approved_billing_cost : p.billing_cost;
              const d = p.approved_dpr_cost > 0 ? p.approved_dpr_cost : p.dpr_cost;
              effPct = Math.round((c / d) * 10000) / 100;
            } else if (p.billing_pct != null && p.billing_pct > 0) {
              effPct = p.billing_pct;
            }
            pctInput.value = effPct;
          }
          updateFinBaselinePreview();
        })
        .catch(() => {});
    })
    .catch(err => {
      console.error(err);
      tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 16px; color: #dc2626;">Error loading records: ${escapeHtml(err.message)}</td></tr>`;
    });
}

function editMonthlyRecord(recordId) {
  const record = projectFinancialsCache.find(r => r.id === recordId);
  if (!record) {
    showToast('Record not found', 'error');
    return;
  }

  document.getElementById('editingFinRecordId').value = record.id;
  document.getElementById('finFormModeTitle').innerText = `Edit Monthly Record (${record.month_label || record.month_year})`;

  const modeBadge = document.getElementById('finFormModeBadge');
  if (modeBadge) modeBadge.style.display = 'inline-block';

  const cancelBtn = document.getElementById('btnCancelEditFinRecord');
  if (cancelBtn) cancelBtn.style.display = 'inline-block';

  const saveBtn = document.getElementById('btnSaveFinRecord');
  if (saveBtn) saveBtn.innerText = 'Update Monthly Record';

  const formCard = document.getElementById('finRecordFormCard');
  if (formCard) formCard.classList.add('form-editing');

  // Parse YYYY-MM
  if (record.month_year && record.month_year.includes('-')) {
    const [yr, mo] = record.month_year.split('-');
    const mSel = document.getElementById('finRecordMonth');
    if (mSel) mSel.value = mo;
    const ySel = document.getElementById('finRecordYear');
    if (ySel) ySel.value = yr;
  }

  document.getElementById('finRecordBilling').value = record.billing_cost !== undefined ? record.billing_cost : 0;
  document.getElementById('finRecordClaimed').value = record.bill_claimed !== undefined ? record.bill_claimed : 0;
  document.getElementById('finRecordReceived').value = record.received_from_ulb !== undefined ? record.received_from_ulb : 0;
  document.getElementById('finRecordRemarks').value = record.remarks || '';

  updateFinRecordLivePreview();

  formCard?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function deleteMonthlyRecord(recordId, monthLabel) {
  if (!confirm(`Are you sure you want to delete the financial record for ${monthLabel || 'this month'}?`)) {
    return;
  }

  const projectId = document.getElementById('finProjectId')?.value;

  fetch(`/api/financials/${recordId}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Delete failed'); });
      }
      return res.json();
    })
    .then(() => {
      showToast(`Financial record for ${monthLabel || 'selected month'} deleted successfully.`, 'success');
      if (projectId) loadFinancialRecords(projectId);
      refreshAllData();
      loadUpdateProjectsTable();
    })
    .catch(err => {
      console.error(err);
      showToast('Error deleting record: ' + err.message, 'error');
    });
}

function round2(num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}

// ----------------- DELETE PROJECT -----------------

function handleDeleteProject(projectId, projectName) {
  if (!confirm(`Are you sure you want to delete "${projectName}"?\n\nThis will completely remove the project from the database and all dashboards.`)) {
    return;
  }

  // SPEED FIX: remove the row from the screen immediately; the server call runs in the background
  // and the row comes back (with an error message) only if the delete really failed.
  const row = document.getElementById('proj-row-' + projectId);
  if (row) {
    row.style.opacity = '0.4';
    row.style.pointerEvents = 'none';
  }

  fetch(`/api/projects/${projectId}`, {
    method: 'DELETE'
  })
    .then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Delete failed'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(`Project deleted successfully`, 'success');
      const tbody = document.getElementById('updateProjectsTableBody');
      if (row && row.parentNode) row.remove();
      if (Array.isArray(allProjectsCache)) {
        allProjectsCache = allProjectsCache.filter(x => String(x.id) !== String(projectId));
      }
      if (tbody) {
        const rows = tbody.querySelectorAll('tr[id^="proj-row-"]');
        if (rows.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 32px; color: #64748b;">No projects found matching the filter criteria.</td></tr>`;
        } else {
          rows.forEach((r, i) => { if (r.cells[0]) r.cells[0].textContent = String(i + 1); });
        }
      }
      refreshAllData();
    })
    .catch(err => {
      console.error(err);
      if (row) {
        row.style.opacity = '';
        row.style.pointerEvents = '';
      }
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

  (typeof getProjectTypes === 'function' ? getProjectTypes() : fetch('/api/project-types').then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); }))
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