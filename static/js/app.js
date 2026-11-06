/**
 * Core Application Controller for PMIS - Urban Design
 * Handles Auth, Role Switching, Dashboard Filtering, KPIs & Routing
 */

let currentUser = null;
let odishaDistrictsMap = {};

document.addEventListener('DOMContentLoaded', function () {
  initTheme();
  checkAuthSession();
  loadSystemStatus();
  fetchDistrictMetadata();
  if (typeof loadProjectTypesForSelect === 'function') {
    loadProjectTypesForSelect('filterProjectType');
  }

  // Setup Event Listeners
  setupAuthEventListeners();
  setupFilterEventListeners();
  setupModalEventListeners();
});

// ----------------- AUTHENTICATION & SESSIONS -----------------

function checkAuthSession() {
  const savedUser = sessionStorage.getItem('pmis_user');
  if (savedUser) {
    try {
      currentUser = JSON.parse(savedUser);
      applyUserRoleUI();
      return;
    } catch (e) {
      sessionStorage.removeItem('pmis_user');
    }
  }
  showLoginView();
}

function showLoginView() {
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('appScreen').style.display = 'none';
}

function showAppView() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appScreen').style.display = 'flex';

  // Initialize map and views
  setTimeout(() => {
    initOdishaMap();
    if (typeof loadProjectTypesForSelect === 'function') {
      loadProjectTypesForSelect('filterProjectType');
    }
    loadDashboardKPIs();
    loadDashboardTable();
    initCreateProjectForm();
    initUpdateProjectView();
    initMasterManagement();
  }, 100);
}

function setupAuthEventListeners() {
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const username = document.getElementById('loginUsername').value.trim();
      const password = document.getElementById('loginPassword').value.trim();

      fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      })
        .then(res => {
          if (!res.ok) throw new Error('Invalid credentials');
          return res.json();
        })
        .then(data => {
          currentUser = data.user;
          sessionStorage.setItem('pmis_user', JSON.stringify(currentUser));
          applyUserRoleUI();
          showToast(`Welcome, ${currentUser.full_name}!`, 'success');
        })
        .catch(err => {
          showToast(err.message, 'error');
        });
    });
  }
}

function quickFillLogin(role) {
  if (role === 'admin') {
    document.getElementById('loginUsername').value = 'admin';
    document.getElementById('loginPassword').value = 'admin123';
  } else {
    document.getElementById('loginUsername').value = 'user';
    document.getElementById('loginPassword').value = 'user123';
  }
}

function logout() {
  sessionStorage.removeItem('pmis_user');
  currentUser = null;
  showLoginView();
  showToast('Logged out of PMIS.', 'info');
}

function toggleMobileDrawer() {
  const drawer = document.getElementById('mobileNavDrawer');
  const overlay = document.getElementById('mobileDrawerOverlay');
  if (drawer && overlay) {
    drawer.classList.toggle('open');
    overlay.classList.toggle('active');
  }
}

function closeMobileDrawer() {
  const drawer = document.getElementById('mobileNavDrawer');
  const overlay = document.getElementById('mobileDrawerOverlay');
  if (drawer) drawer.classList.remove('open');
  if (overlay) overlay.classList.remove('active');
}

function applyUserRoleUI() {
  showAppView();

  const userFullNameEl = document.getElementById('headerUserFullName');
  const userRoleTagEl = document.getElementById('headerUserRoleTag');
  const userRoleAvatarEl = document.getElementById('headerUserAvatar');
  const mainHeaderTitle = document.getElementById('mainHeaderTitle');
  const mainHeaderSubtitle = document.getElementById('mainHeaderSubtitle');
  const dbStatusPill = document.querySelector('.db-status-pill');

  if (currentUser.role === 'admin') {
    if (userFullNameEl) userFullNameEl.innerText = 'Admin';
    if (userRoleTagEl) userRoleTagEl.innerText = 'State PMIS Admin';
    if (mainHeaderTitle) mainHeaderTitle.innerText = 'Urban Design PMIS – Admin Control Tower';
    if (mainHeaderSubtitle) mainHeaderSubtitle.innerText = 'Urban Design Project Monitoring Information System';
    if (dbStatusPill) dbStatusPill.style.display = 'inline-flex';
  } else {
    if (userFullNameEl) userFullNameEl.innerText = currentUser.full_name || 'Project User';
    if (userRoleTagEl) userRoleTagEl.innerText = 'Field Project User';
    if (mainHeaderTitle) mainHeaderTitle.innerText = 'Urban Design PMIS – Project Portal';
    if (mainHeaderSubtitle) mainHeaderSubtitle.innerText = 'Project Entry & Master Management Workspace';
    if (dbStatusPill) dbStatusPill.style.display = 'none'; // Hide DB configuration from regular user
  }
  if (userRoleAvatarEl) userRoleAvatarEl.innerText = (currentUser.full_name || 'U').charAt(0);

  const userNavTabs = document.getElementById('userNavTabs');
  const adminSideNav = document.getElementById('adminSideNav');
  const adminExportGroup = document.getElementById('adminExportButtonGroup');
  const mobileUserNavGroup = document.getElementById('mobileUserNavGroup');

  if (currentUser.role === 'admin') {
    // Admin mode: side nav bar with Dashboard, Reports, Admin Settings, Logout
    if (userNavTabs) userNavTabs.style.setProperty('display', 'none', 'important');
    if (adminSideNav) {
      adminSideNav.style.setProperty('display', 'flex', 'important');
      adminSideNav.classList.remove('hidden-sidebar');
    }
    if (adminExportGroup) adminExportGroup.style.display = 'flex';
    if (mobileUserNavGroup) mobileUserNavGroup.style.display = 'block';
    switchTab('dashboard');
  } else {
    // User mode: top nav bar with Dashboard, Project Management, Master Management, Logout
    if (userNavTabs) userNavTabs.style.setProperty('display', 'flex', 'important');
    if (adminSideNav) {
      adminSideNav.style.setProperty('display', 'none', 'important');
      adminSideNav.classList.add('hidden-sidebar');
    }
    if (adminExportGroup) adminExportGroup.style.display = 'flex';
    if (mobileUserNavGroup) mobileUserNavGroup.style.display = 'block';
    switchTab('dashboard');
  }
}

// ----------------- TAB NAVIGATION -----------------

function switchTab(tabId) {
  // Update pane visibility
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
  const targetPane = document.getElementById(`tabPane_${tabId}`);
  if (targetPane) {
    targetPane.classList.add('active');
  }

  // Update navbar links
  document.querySelectorAll('.nav-link, .dropdown-link, .admin-sidebar-link').forEach(el => {
    el.classList.remove('active');
  });

  const matchingNavs = document.querySelectorAll(`[data-tab-target="${tabId}"]`);
  matchingNavs.forEach(el => el.classList.add('active'));

  // Parent tab active highlight
  if (tabId.startsWith('project_')) {
    const parentTab = document.getElementById('navItemProjectManagement');
    if (parentTab) parentTab.classList.add('active');
  } else if (tabId.startsWith('master_')) {
    const parentTab = document.getElementById('navItemMasterManagement');
    if (parentTab) parentTab.classList.add('active');
  }

  // Action on tab activation
  if (tabId === 'dashboard') {
    loadDashboardKPIs();
    loadDashboardTable();
    if (dashboardMap) {
      setTimeout(() => dashboardMap.invalidateSize(), 150);
    }
  } else if (tabId === 'project_update') {
    loadUpdateProjectsTable();
  } else if (tabId === 'master_types') {
    loadProjectTypesList();
  } else if (tabId === 'master_steps') {
    loadLifecycleStepsMaster();
  } else if (tabId === 'master_type_substeps') {
    initSubstepsMaster();
  } else if (tabId === 'master_status') {
    loadProjectTypesForMappingSelect();
  }
}

// ----------------- DISTRICT & ULB METADATA -----------------

function fetchDistrictMetadata() {
  fetch('/api/districts')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      if (data && data.district_ulb_map && typeof data.district_ulb_map === 'object') {
        odishaDistrictsMap = data.district_ulb_map;
        populateDistrictDropdown('filterDistrict', true);
        populateDistrictDropdown('createProjectDistrict', false);
        populateDistrictDropdown('updateFilterDistrict', true);
      }
    })
    .catch(err => {
      console.error('Error fetching districts:', err);
    });
}

function populateDistrictDropdown(selectId, includeAllOption = false) {
  const select = document.getElementById(selectId);
  if (!select) return;

  if (!odishaDistrictsMap || typeof odishaDistrictsMap !== 'object') {
    return;
  }
  const districts = Object.keys(odishaDistrictsMap).sort();
  let html = includeAllOption ? `<option value="ALL">All Districts</option>` : `<option value="">-- Choose District --</option>`;
  html += districts.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  select.innerHTML = html;
}

function populateUlbDropdown(districtName, selectId, includeAllOption = false) {
  const select = document.getElementById(selectId);
  if (!select) return;

  if (!districtName || districtName === 'ALL') {
    select.innerHTML = includeAllOption ? `<option value="ALL">All ULBs</option>` : `<option value="">-- Select District First --</option>`;
    select.disabled = !includeAllOption;
    return;
  }

  const ulbs = odishaDistrictsMap[districtName] || [];
  select.disabled = false;
  let html = includeAllOption ? `<option value="ALL">All ULBs</option>` : `<option value="">-- Choose ULB --</option>`;
  html += ulbs.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');
  select.innerHTML = html;
}

// ----------------- DASHBOARD FILTER LOGIC -----------------

function setupFilterEventListeners() {
  const distSelect = document.getElementById('filterDistrict');
  if (distSelect) {
    distSelect.addEventListener('change', function () {
      onDistrictFilterChange();
      applyDashboardFilters();
    });
  }

  const ulbSelect = document.getElementById('filterUlb');
  if (ulbSelect) {
    ulbSelect.addEventListener('change', applyDashboardFilters);
  }

  const typeSelect = document.getElementById('filterProjectType');
  if (typeSelect) {
    typeSelect.addEventListener('change', applyDashboardFilters);
  }

  const statusSelect = document.getElementById('filterStatus');
  if (statusSelect) {
    statusSelect.addEventListener('change', applyDashboardFilters);
  }

  const nameInput = document.getElementById('filterProjectName');
  if (nameInput) {
    nameInput.addEventListener('input', debounce(applyDashboardFilters, 300));
  }

  const resetBtn = document.getElementById('btnResetFilters');
  if (resetBtn) {
    resetBtn.addEventListener('click', resetDashboardFilters);
  }
}

function onDistrictFilterChange() {
  const distVal = document.getElementById('filterDistrict').value;
  populateUlbDropdown(distVal, 'filterUlb', true);
  if (typeof zoomToDistrict === 'function') {
    zoomToDistrict(distVal);
  }
}

function getFilterQueryString() {
  const dist = document.getElementById('filterDistrict') ? document.getElementById('filterDistrict').value : '';
  const ulb = document.getElementById('filterUlb') ? document.getElementById('filterUlb').value : '';
  const typeId = document.getElementById('filterProjectType') ? document.getElementById('filterProjectType').value : '';
  const status = document.getElementById('filterStatus') ? document.getElementById('filterStatus').value : '';
  const name = document.getElementById('filterProjectName') ? document.getElementById('filterProjectName').value.trim() : '';

  const params = [];
  if (dist && dist !== 'ALL') params.push(`district=${encodeURIComponent(dist)}`);
  if (ulb && ulb !== 'ALL') params.push(`ulb=${encodeURIComponent(ulb)}`);
  if (typeId && typeId !== 'ALL') {
    params.push(`project_type=${encodeURIComponent(typeId)}`);
    params.push(`project_type_id=${encodeURIComponent(typeId)}`);
  }
  if (status && status !== 'ALL') params.push(`status=${encodeURIComponent(status)}`);
  if (name) params.push(`search=${encodeURIComponent(name)}`);

  const timeline = document.getElementById('filterTimeline') ? document.getElementById('filterTimeline').value : '';
  if (timeline && timeline !== 'ALL') {
    params.push(`timeline=${encodeURIComponent(timeline)}`);
  }

  const mFilter = document.getElementById('financialMonthFilter');
  if (mFilter && mFilter.value && mFilter.value !== 'ALL') {
    params.push(`months=${encodeURIComponent(mFilter.value)}`);
  }

  return params.length > 0 ? `?${params.join('&')}` : '';
}

function triggerControlFilterApply() {
  applyDashboardFilters();
}

function focusSearch() {
  const input = document.getElementById('filterProjectName');
  if (input) {
    input.focus();
    input.select();
  }
}

function scrollToControlSection(sectionId) {
  const target = document.getElementById(sectionId);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function applyDashboardFilters() {
  loadControlTowerDashboard();
  const distVal = document.getElementById('filterDistrict') ? document.getElementById('filterDistrict').value : 'ALL';
  if (typeof zoomToDistrict === 'function') {
    zoomToDistrict(distVal);
  }
}

function populateTimelineDropdown(availableTimelines) {
  const el = document.getElementById('filterTimeline');
  if (!el) return;
  const currentVal = el.value || 'ALL';

  const options = new Set();
  if (Array.isArray(availableTimelines)) {
    availableTimelines.forEach(t => {
      if (t && t !== 'N/A' && t.trim()) options.add(t.trim());
    });
  }

  // Common Month-Year presets
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const years = [2025, 2026, 2027, 2028];
  years.forEach(y => {
    months.forEach(m => {
      options.add(`${m} ${y}`);
    });
  });

  el.innerHTML = '<option value="ALL">All Timelines</option>';
  options.forEach(optVal => {
    const opt = document.createElement('option');
    opt.value = optVal;
    opt.textContent = optVal;
    if (optVal === currentVal) opt.selected = true;
    el.appendChild(opt);
  });
}

function resetDashboardFilters() {
  if (document.getElementById('filterDistrict')) document.getElementById('filterDistrict').value = 'ALL';
  if (document.getElementById('filterUlb')) {
    populateUlbDropdown('ALL', 'filterUlb', true);
  }
  if (document.getElementById('filterProjectType')) document.getElementById('filterProjectType').value = 'ALL';
  if (document.getElementById('filterStatus')) document.getElementById('filterStatus').value = 'ALL';
  if (document.getElementById('filterTimeline')) document.getElementById('filterTimeline').value = 'ALL';
  if (document.getElementById('filterProjectName')) document.getElementById('filterProjectName').value = '';
  applyDashboardFilters();
  if (typeof resetMapZoom === 'function') {
    resetMapZoom();
  }
  showToast('Filters cleared', 'info');
}

// ----------------- FINANCIAL NUMBER FORMATTING HELPER -----------------

function formatInrCurrency(val) {
  if (val === null || val === undefined || isNaN(val)) return '₹ 0.00';
  const num = parseFloat(val);
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `₹ ${formatted}`;
}

// ----------------- STATUS PILL RENDERER -----------------

function renderStatusPill(statusText) {
  const st = (statusText || '').trim();
  const stLower = st.toLowerCase();

  if (stLower.includes('approved') || stLower.includes('complete')) {
    return `
      <span class="status-pill-green">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#16a34a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        ${escapeHtml(st)}
      </span>
    `;
  }
  if (stLower.includes('submit')) {
    return `
      <span class="status-pill-blue">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#2563eb" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        ${escapeHtml(st)}
      </span>
    `;
  }
  if (stLower.includes('pending') || stLower.includes('delay') || stLower.includes('not start')) {
    return `
      <span class="status-pill-amber">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#b45309" stroke-width="2"><polygon points="5 2 19 2 12 12 5 2"/><polygon points="5 22 19 22 12 12 5 22"/></svg>
        ${escapeHtml(st)}
      </span>
    `;
  }
  if (stLower.includes('review') || stLower.includes('structural') || stLower.includes('cost')) {
    return `
      <span class="status-pill-cyan">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#0891b2" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        ${escapeHtml(st)}
      </span>
    `;
  }
  return `
    <span class="status-pill-blue">
      <svg viewBox="0 0 24 24" width="11" height="11" fill="#2563eb"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="#ffffff"/></svg>
      ${escapeHtml(st)}
    </span>
  `;
}

// ----------------- ADMIN CONTROL TOWER DASHBOARD MASTER LOADER -----------------

// ----------------- THEME SWITCHER (DARK / LIGHT) -----------------

function initTheme() {
  const savedTheme = localStorage.getItem('pmis_theme') || 'light';
  setTheme(savedTheme);
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setTheme(newTheme);
  showToast(`Switched to ${newTheme === 'dark' ? 'Dark' : 'Light'} Mode`, 'info');
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('pmis_theme', theme);

  const moon = document.getElementById('themeIconMoon');
  const sun = document.getElementById('themeIconSun');
  if (moon && sun) {
    if (theme === 'dark') {
      moon.style.display = 'none';
      sun.style.display = 'block';
    } else {
      moon.style.display = 'block';
      sun.style.display = 'none';
    }
  }

  // Refresh active charts with theme styling
  if (window.lastDashboardData) {
    if (typeof renderProgressGauge === 'function') renderProgressGauge(window.lastDashboardData.progress_gauge);
    if (typeof renderProgressTrackingChart === 'function') renderProgressTrackingChart(window.lastDashboardData.progress_timeline);
    if (typeof renderDistrictBarChart === 'function') renderDistrictBarChart(window.lastDashboardData.district_chart);
  }
}

// Global lifecycle steps cache
let lifecycle7StepsCache = [];

function onFinancialMonthChange() {
  loadControlTowerDashboard();
}

function loadControlTowerDashboard() {
  const qs = getFilterQueryString();
  fetch(`/api/dashboard/control-tower${qs}`)
    .then(res => {
      if (!res.ok) throw new Error('Failed to load control tower data');
      return res.json();
    })
    .then(data => {
      window.lastDashboardData = data;

      if (data.available_timelines) {
        populateTimelineDropdown(data.available_timelines);
      }

      // 1. Populate Top 5 Physical KPI Cards
      const kpis = data.kpis || {};
      const elTotal = document.getElementById('kpiTotalProjects');
      if (elTotal) elTotal.innerText = kpis.total_projects !== undefined ? kpis.total_projects : 0;
      const elTotalTrend = document.getElementById('kpiTotalTrend');
      if (elTotalTrend) {
        elTotalTrend.innerHTML = kpis.total_projects_trend ? `<span class="trend-icon">▲</span> ${kpis.total_projects_trend}` : '';
      }

      const elActive = document.getElementById('kpiActiveProjects');
      if (elActive) elActive.innerText = kpis.active_projects !== undefined ? kpis.active_projects : 0;
      const elActiveTrend = document.getElementById('kpiActiveTrend');
      if (elActiveTrend) {
        elActiveTrend.innerHTML = kpis.active_projects_trend ? `<span class="trend-icon">▲</span> ${kpis.active_projects_trend}` : '';
      }

      const elCompleted = document.getElementById('kpiCompletedProjects');
      if (elCompleted) elCompleted.innerText = kpis.completed_projects !== undefined ? kpis.completed_projects : 0;
      const elCompletedTrend = document.getElementById('kpiCompletedTrend');
      if (elCompletedTrend) {
        elCompletedTrend.innerHTML = kpis.completed_projects_trend ? `<span class="trend-icon">▲</span> ${kpis.completed_projects_trend}` : '';
      }

      const elDelayed = document.getElementById('kpiDelayedProjects');
      if (elDelayed) elDelayed.innerText = kpis.delayed_projects !== undefined ? kpis.delayed_projects : 0;
      const elDelayedTrend = document.getElementById('kpiDelayedTrend');
      if (elDelayedTrend) {
        elDelayedTrend.innerHTML = kpis.delayed_projects_trend ? `<span class="trend-icon">▲</span> ${kpis.delayed_projects_trend}` : '';
      }

      const elDprPending = document.getElementById('kpiDprPending');
      if (elDprPending) elDprPending.innerText = kpis.dpr_pending !== undefined ? kpis.dpr_pending : 0;
      const elDprTrend = document.getElementById('kpiDprTrend');
      if (elDprTrend) {
        elDprTrend.innerHTML = kpis.dpr_pending_trend ? `<span class="trend-icon">▼</span> ${kpis.dpr_pending_trend}` : '';
      }

      // 2. Populate Financial Progress 5 KPIs (Clean formatted numbers without Cr.)
      const fin = data.financial_kpis || {};
      function formatCleanInr(valLakhs) {
        const v = parseFloat(valLakhs || 0);
        // Format as clean number e.g. 945.40 (or full lakhs formatted)
        const crVal = (v / 100).toFixed(2);
        return `₹ ${parseFloat(crVal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      }

      const elFinDpr = document.getElementById('finKpiDprCost');
      if (elFinDpr) elFinDpr.innerText = formatCleanInr(fin.completed_dpr_cost !== undefined ? fin.completed_dpr_cost : 0);

      const elFinBilling = document.getElementById('finKpiBillingCost');
      if (elFinBilling) elFinBilling.innerText = formatCleanInr(fin.billing_cost !== undefined ? fin.billing_cost : 0);

      const elFinClaimed = document.getElementById('finKpiBillClaimed');
      if (elFinClaimed) elFinClaimed.innerText = formatCleanInr(fin.bill_claimed !== undefined ? fin.bill_claimed : 0);

      const elFinRecv = document.getElementById('finKpiReceivedUlb');
      if (elFinRecv) elFinRecv.innerText = formatCleanInr(fin.received_from_ulb !== undefined ? fin.received_from_ulb : 0);

      const elFinBal = document.getElementById('finKpiBalance');
      if (elFinBal) elFinBal.innerText = formatCleanInr(fin.balance !== undefined ? fin.balance : 0);

      // Populate month filter options if not yet loaded
      const mSelect = document.getElementById('financialMonthFilter');
      if (mSelect && mSelect.options.length <= 1 && fin.available_months) {
        fin.available_months.forEach(m => {
          const opt = document.createElement('option');
          opt.value = m.month_year;
          opt.textContent = m.month_label || m.month_year;
          mSelect.appendChild(opt);
        });
      }

      // 3. Populate Major Steps Lifecycle Ribbon dynamically
      const steps7 = data.lifecycle_7steps || [];
      lifecycle7StepsCache = steps7;
      const trackEl = document.querySelector('.chevron-pipeline-track');
      const viewSubstepsBtn = document.querySelector('.btn-substep-expand');
      if (trackEl) {
        if (steps7.length === 0) {
          trackEl.innerHTML = `<div style="padding: 24px; text-align: center; color: #64748b; font-size: 13px; width: 100%;">No lifecycle steps created yet. Go to <strong>Master Management &gt; Step Master</strong> to define project stages.</div>`;
          if (viewSubstepsBtn) viewSubstepsBtn.style.display = 'none';
        } else {
          if (viewSubstepsBtn) viewSubstepsBtn.style.display = 'inline-flex';
          trackEl.innerHTML = steps7.map(s => {
            const isCompletedStep = s.step_no === steps7.length || (s.name && (s.name.toLowerCase().includes('commission') || s.name.toLowerCase().includes('handover')));
            const highlightClass = isCompletedStep ? 'stage-approved-highlight' : '';
            const greenClass = isCompletedStep ? 'val-green' : '';
            return `
              <div class="chevron-stage-box ${highlightClass}" data-stage="${escapeHtml(s.id)}" onclick="openSubstepDetailsForStep('${escapeHtml(s.id)}')" title="${escapeHtml(s.name)} (${s.weight}%)">
                <div class="stage-icon-wrap">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="${isCompletedStep ? '#16a34a' : '#475569'}" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>
                </div>
                <div class="stage-text-block">
                  <span class="stage-step-tag ${greenClass}">Step ${s.step_no} &bull; ${s.weight}%</span>
                  <span class="stage-label">${escapeHtml(s.name)}</span>
                  <span class="stage-count-val ${greenClass}" id="lcStage${s.id}">${s.project_count || 0}</span>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      // 4. Render Dual Progress Monitoring Charts (Radial Gauge + Line S-Curve)
      if (typeof renderProgressGauge === 'function') {
        renderProgressGauge(data.progress_gauge);
      }
      if (typeof renderProgressTrackingChart === 'function') {
        renderProgressTrackingChart(data.progress_timeline);
      }

      // 5. Render Horizontal Bar Chart (Projects by District)
      if (typeof renderDistrictBarChart === 'function') {
        renderDistrictBarChart(data.district_chart);
      }

      // 6. Populate Priority Exceptions Table
      const exTbody = document.getElementById('priorityExceptionsTableBody');
      if (exTbody) {
        const exceptions = data.priority_exceptions || [];
        if (exceptions.length === 0) {
          exTbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding: 24px; color: #64748b;">No priority exceptions recorded.</td></tr>';
        } else {
        exTbody.innerHTML = data.priority_exceptions.map((ex, idx) => {
          let stageBadgeClass = 'badge-submitted';
          const stageLower = (ex.current_stage || '').toLowerCase();
          if (stageLower.includes('pending')) stageBadgeClass = 'badge-pending';
          else if (stageLower.includes('cost')) stageBadgeClass = 'badge-cost';
          else if (stageLower.includes('structural') || stageLower.includes('review')) stageBadgeClass = 'badge-review';

          let prioPillClass = 'prio-high';
          const prioLower = (ex.priority || '').toLowerCase();
          if (prioLower === 'medium') prioPillClass = 'prio-med';
          else if (prioLower === 'low') prioPillClass = 'prio-low';

          return `
            <tr>
              <td>${idx + 1}</td>
              <td>${escapeHtml(ex.district)}</td>
              <td>${escapeHtml(ex.ulb)}</td>
              <td class="proj-name-cell" title="${escapeHtml(ex.project)}">${escapeHtml(ex.project)}</td>
              <td><span class="stage-badge ${stageBadgeClass}">${escapeHtml(ex.current_stage)}</span></td>
              <td class="issue-cell" title="${escapeHtml(ex.issue)}">${escapeHtml(ex.issue)}</td>
              <td>${escapeHtml(ex.owner)}</td>
              <td style="white-space:nowrap;">${escapeHtml(ex.due_date)}</td>
              <td><span class="prio-pill ${prioPillClass}">${escapeHtml(ex.priority)}</span></td>
            </tr>
          `;
        }).join('');
        }
      }

      // 7. Populate Project Register Table
      const projects = data.projects || [];
      allProjectsCache = projects;
      const countBadge = document.getElementById('dashboardTableCountBadge');
      if (countBadge) countBadge.innerText = `${data.projects_count || projects.length} Records`;

      const tbody = document.getElementById('dashboardTableBody');
      if (tbody) {
        if (projects.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 32px; color: #64748b;">No projects found for the selected filters.</td></tr>`;
        } else {
          tbody.innerHTML = projects.map((p, idx) => `
            <tr>
              <td style="font-weight:600; text-align:center;">${idx + 1}</td>
              <td><strong>${escapeHtml(p.district)}</strong></td>
              <td>${escapeHtml(p.ulb)}</td>
              <td style="font-weight:600; color: #0f172a;">${escapeHtml(p.project_name)}</td>
              <td><span style="font-size:11.5px; background:#f8fafc; border:1px solid #e2e8f0; padding:2px 7px; border-radius:4px;">${escapeHtml(p.project_type_name)}</span></td>
              <td>${renderStatusPill(p.current_status)}</td>
              <td><span style="font-size:11.5px; color:#475569; white-space:nowrap;">${escapeHtml(p.timeline || 'N/A')}</span></td>
              <td style="max-width:240px; font-size:11.5px; color:#64748b;">${escapeHtml(p.remarks || '-')}</td>
            </tr>
          `).join('');
        }
      }

      // 8. Update Last Refreshed Time
      const refreshEl = document.getElementById('lastRefreshedTime');
      if (refreshEl) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
        refreshEl.innerText = `${dateStr}, ${timeStr}`;
      }
    })
    .catch(err => {
      console.error('Error fetching control tower dashboard:', err);
      loadDashboardKPIsFallback();
      loadDashboardTableFallback();
    });
}

// ----------------- 18 SUB-STEPS MODAL HANDLERS -----------------

function openSubstepsModal() {
  const container = document.getElementById('substepsModalGridBody');
  if (!container) return;

  if (lifecycle7StepsCache.length === 0) {
    fetch('/api/lifecycle/steps')
      .then(res => res.json())
      .then(d => {
        renderSubstepsModalCards(d.steps || []);
        openModal('substepsModal');
      })
      .catch(() => openModal('substepsModal'));
  } else {
    renderSubstepsModalCards(lifecycle7StepsCache);
    openModal('substepsModal');
  }
}

function renderSubstepsModalCards(steps) {
  const container = document.getElementById('substepsModalGridBody');
  if (!container) return;

  if (!steps || steps.length === 0) {
    container.innerHTML = `<div style="padding: 30px 16px; text-align: center; color: #64748b; font-size: 13px;">No lifecycle steps or sub-steps created yet.<br/><br/>Go to <strong>Master Management &gt; Step Master</strong> to add lifecycle steps.</div>`;
    return;
  }

  container.innerHTML = steps.map(s => `
    <div class="substeps-modal-step-card">
      <div class="substeps-modal-step-title">
        <span>Step ${s.step_no} (${s.id}): ${escapeHtml(s.name)}</span>
        <span class="lifecycle-weight-pill">${s.weight}% Total Weight</span>
      </div>
      <div class="substeps-chips-row">
        ${(s.substeps || []).map(ss => `
          <div class="substep-chip" title="${escapeHtml(ss.name)} (${ss.weight}%)">
            <strong>${ss.id}</strong>
            <span>${escapeHtml(ss.name)}</span>
            <span class="substep-weight-tag">${ss.weight}%</span>
            ${ss.completed_count !== undefined ? `<span class="substep-chip-count" title="${ss.completed_count} projects completed this sub-step">${ss.completed_count}</span>` : ''}
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
}

function openSubstepDetailsForStep(stepId) {
  openSubstepsModal();
}

function loadDashboardKPIs() {
  loadControlTowerDashboard();
}

function loadDashboardTable() {
  // Handled by loadControlTowerDashboard
}

function loadDashboardKPIsFallback() {
  const qs = getFilterQueryString();
  fetch(`/api/dashboard/stats${qs}`)
    .then(res => res.json())
    .then(data => {
      const elTotal = document.getElementById('kpiTotalProjects');
      if (elTotal) elTotal.innerText = data.total_projects;
      const elActive = document.getElementById('kpiActiveProjects');
      if (elActive) elActive.innerText = data.active_projects;
      const elCompleted = document.getElementById('kpiCompletedProjects');
      if (elCompleted) elCompleted.innerText = data.completed_projects;
      const elDelayed = document.getElementById('kpiDelayedProjects');
      if (elDelayed) elDelayed.innerText = data.delayed_projects;
    })
    .catch(err => console.error(err));
}

function loadDashboardTableFallback() {
  const tbody = document.getElementById('dashboardTableBody');
  if (!tbody) return;
  const qs = getFilterQueryString();
  fetch(`/api/projects${qs}`)
    .then(res => res.json())
    .then(projects => {
      allProjectsCache = projects;
      const countBadge = document.getElementById('dashboardTableCountBadge');
      if (countBadge) countBadge.innerText = `${projects.length} Records`;
      tbody.innerHTML = projects.map((p, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(p.district)}</strong></td>
          <td>${escapeHtml(p.ulb)}</td>
          <td>${escapeHtml(p.project_name)}</td>
          <td>${escapeHtml(p.project_type_name)}</td>
          <td>${renderStatusPill(p.current_status)}</td>
          <td>${escapeHtml(p.timeline || 'N/A')}</td>
          <td>${escapeHtml(p.remarks || '-')}</td>
        </tr>
      `).join('');
    })
    .catch(err => console.error(err));
}

// ----------------- MODALS (EXPAND TABLE & MAP) -----------------

function setupModalEventListeners() {
  // Close modals on escape key
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
    }
  });

  // Edit project form submission
  const editForm = document.getElementById('editProjectForm');
  if (editForm) {
    editForm.addEventListener('submit', handleUpdateProjectSubmit);
  }

  // NeonDB config form
  const neonForm = document.getElementById('neonDbConfigForm');
  if (neonForm) {
    neonForm.addEventListener('submit', handleNeonConfigSubmit);
  }
}

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('active');
    const mb = modal.querySelector('.modal-body');
    if (mb) mb.scrollTop = 0;
  }
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.remove('active');
}

function openExpandedTableModal() {
  const modalBody = document.getElementById('expandedTableModalContent');
  if (!modalBody) return;

  if (!allProjectsCache || allProjectsCache.length === 0) {
    modalBody.innerHTML = `<div style="text-align:center; padding: 40px; color: #64748b;">No projects available to view.</div>`;
    openModal('expandedTableModal');
    return;
  }

  modalBody.innerHTML = `
    <table class="pmis-table">
      <thead>
        <tr>
          <th style="width: 50px;">Sl. No</th>
          <th>Name of District</th>
          <th>Name of the ULB</th>
          <th>Name of the Project</th>
          <th>Type of the Project</th>
          <th>Current Status</th>
          <th>Timeline</th>
          <th>Remarks</th>
        </tr>
      </thead>
      <tbody>
        ${allProjectsCache.map((p, idx) => `
          <tr>
            <td style="font-weight:600; text-align:center;">${idx + 1}</td>
            <td><strong>${escapeHtml(p.district)}</strong></td>
            <td>${escapeHtml(p.ulb)}</td>
            <td style="font-weight:600; color: #0b1f3a;">${escapeHtml(p.project_name)}</td>
            <td><span style="font-size:12px; background:#f1f5f9; padding:2px 8px; border-radius:4px;">${escapeHtml(p.project_type_name)}</span></td>
            <td>
              <span class="status-badge ${getBadgeClass(p.status_category)}">
                ${escapeHtml(p.current_status)}
              </span>
            </td>
            <td><span style="font-size:12px; color:#475569;">${escapeHtml(p.timeline || 'N/A')}</span></td>
            <td style="font-size:12px; color:#64748b;">${escapeHtml(p.remarks || '-')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  openModal('expandedTableModal');
}

// ----------------- SYSTEM STATUS & NEONDB -----------------

function loadSystemStatus() {
  fetch('/api/system/status')
    .then(res => res.json())
    .then(data => {
      const dot = document.getElementById('dbIndicatorDot');
      const text = document.getElementById('dbStatusPillText');
      const footerStatus = document.getElementById('footerDbStatus');

      if (data.is_neondb) {
        if (dot) dot.className = 'db-indicator-dot db-dot-neondb';
        if (text) text.innerText = 'NeonDB Connected';
        if (footerStatus) footerStatus.innerText = 'PostgreSQL (NeonDB Cloud)';
      } else {
        if (dot) dot.className = 'db-indicator-dot db-dot-sqlite';
        if (text) text.innerText = 'Local DB (Click to set NeonDB)';
        if (footerStatus) footerStatus.innerText = 'Local SQLite Database';
      }
    })
    .catch(err => console.error(err));
}

function handleNeonConfigSubmit(e) {
  e.preventDefault();
  const dbUrl = document.getElementById('neonDbUrlInput').value.trim();

  if (!dbUrl) {
    showToast('Please enter a valid connection string', 'error');
    return;
  }

  const btn = document.getElementById('btnSaveNeonConfig');
  if (btn) {
    btn.disabled = true;
    btn.innerText = 'Testing Connection...';
  }

  fetch('/api/config/neondb', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ database_url: dbUrl })
  })
    .then(res => {
      if (!res.ok) {
        return res.json().then(d => { throw new Error(d.detail || 'Connection failed'); });
      }
      return res.json();
    })
    .then(data => {
      showToast(data.message, 'success');
      closeModal('neonConfigModal');
      loadSystemStatus();
      refreshAllData();
    })
    .catch(err => {
      showToast('NeonDB Connection Failed: ' + err.message, 'error');
    })
    .finally(() => {
      if (btn) {
        btn.disabled = false;
        btn.innerText = 'Connect & Migrate';
      }
    });
}

// ----------------- UTILITIES & HELPERS -----------------

function refreshAllData() {
  loadDashboardKPIs();
  loadDashboardTable();
  refreshMapData();
}

function getBadgeClass(category) {
  if (category === 'COMPLETED') return 'badge-completed';
  if (category === 'DELAYED' || category === 'NOT_STARTED') return 'badge-delayed';
  return 'badge-active';
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const iconSvg = type === 'success'
    ? `<svg class="icon-svg icon-svg-sm" style="color:var(--status-green);" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`
    : type === 'error'
      ? `<svg class="icon-svg icon-svg-sm" style="color:var(--status-red);" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`
      : `<svg class="icon-svg icon-svg-sm" style="color:var(--accent-blue);" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    ${iconSvg}
    <span>${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

