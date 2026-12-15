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
  fetchMasterProjectsList();

  // Restore collapsed sidebar state on desktop
  try {
    if (localStorage.getItem('pmis_sidebar_collapsed') === '1' && window.innerWidth > 900) {
      const sNav = document.getElementById('adminSideNav');
      if (sNav) sNav.classList.add('collapsed-sidebar');
    }
  } catch (e) { }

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
  const loginScreen = document.getElementById('loginScreen');
  const appScreen = document.getElementById('appScreen');
  if (loginScreen) loginScreen.style.setProperty('display', 'flex', 'important');
  if (appScreen) appScreen.style.setProperty('display', 'none', 'important');
}

function showAppView() {
  const loginScreen = document.getElementById('loginScreen');
  const appScreen = document.getElementById('appScreen');
  if (loginScreen) loginScreen.style.setProperty('display', 'none', 'important');
  if (appScreen) appScreen.style.setProperty('display', 'flex', 'important');

  // Immediately render cached dashboard at 0ms (instant UI paint)
  loadDashboardKPIs();

  // Initialize map and secondary views
  setTimeout(() => {
    initOdishaMap();
    if (typeof loadProjectTypesForSelect === 'function') {
      loadProjectTypesForSelect('filterProjectType');
    }
    initCreateProjectForm();
    initUpdateProjectView();
    initMasterManagement();
  }, 50);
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

function toggleSidebar() {
  if (window.innerWidth <= 992) {
    toggleMobileDrawer();
    return;
  }
  const sidebar = document.getElementById('adminSideNav');
  if (!sidebar) return;
  sidebar.classList.toggle('collapsed-sidebar');
  const isCollapsed = sidebar.classList.contains('collapsed-sidebar');
  try {
    localStorage.setItem('pmis_sidebar_collapsed', isCollapsed ? '1' : '0');
  } catch (e) { }
  if (typeof dashboardMap !== 'undefined' && dashboardMap) {
    setTimeout(() => {
      try { dashboardMap.invalidateSize(); } catch (e) { }
    }, 300);
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('resize', () => {
    if (window.innerWidth > 992) {
      closeMobileDrawer();
    }
    syncResponsiveRoleNavs();
    if (typeof dashboardMap !== 'undefined' && dashboardMap) {
      clearTimeout(window.__pmisMapResizeTimer);
      window.__pmisMapResizeTimer = setTimeout(() => {
        try { dashboardMap.invalidateSize(); } catch (e) { }
      }, 200);
    }
  });
}

function syncResponsiveRoleNavs() {
  if (!currentUser) return;
  const isMobile = window.innerWidth <= 992;
  const userNavTabs = document.getElementById('userNavTabs');
  const adminSideNav = document.getElementById('adminSideNav');
  if (currentUser.role === 'admin') {
    if (userNavTabs) userNavTabs.style.setProperty('display', 'none', 'important');
    if (adminSideNav) {
      adminSideNav.style.setProperty('display', isMobile ? 'none' : 'flex', 'important');
    }
  } else {
    if (userNavTabs) {
      userNavTabs.style.setProperty('display', isMobile ? 'none' : 'flex', 'important');
    }
    if (adminSideNav) {
      adminSideNav.style.setProperty('display', 'none', 'important');
    }
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMobileDrawer();
  }
});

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
  const mobileDrawerReportsLink = document.getElementById('mobileDrawerReportsLink');
  const mobileDrawerWorkTimelineUpdateLink = document.getElementById('mobileDrawerWorkTimelineUpdateLink');
  const mobileDrawerDbConfigLink = document.getElementById('mobileDrawerDbConfigLink');
  const adminSidebarWorkTimelineUpdateItem = document.getElementById('adminSidebarWorkTimelineUpdateItem');
  const navItemFinancialProgressUpdate = document.getElementById('navItemFinancialProgressUpdate');
  const mobileDrawerFinancialUpdateLink = document.getElementById('mobileDrawerFinancialUpdateLink');

  if (currentUser.role === 'admin') {
    // Admin mode: side nav bar with Dashboard, Work Plan, Reports, Logout (NO Financial Update in Admin)
    if (adminSideNav) {
      adminSideNav.classList.remove('hidden-sidebar');
      try {
        if (localStorage.getItem('pmis_sidebar_collapsed') === '1' && window.innerWidth > 992) {
          adminSideNav.classList.add('collapsed-sidebar');
        } else {
          adminSideNav.classList.remove('collapsed-sidebar');
        }
      } catch (e) { }
    }
    syncResponsiveRoleNavs();
    if (adminSidebarWorkTimelineUpdateItem) adminSidebarWorkTimelineUpdateItem.style.setProperty('display', 'none', 'important');
    if (adminExportGroup) adminExportGroup.style.display = 'flex';

    // Mobile Drawer for ADMIN: Hide User-only groups and update tabs
    if (mobileUserNavGroup) mobileUserNavGroup.style.setProperty('display', 'none', 'important');
    if (mobileDrawerWorkTimelineUpdateLink) mobileDrawerWorkTimelineUpdateLink.style.setProperty('display', 'none', 'important');
    if (mobileDrawerFinancialUpdateLink) mobileDrawerFinancialUpdateLink.style.setProperty('display', 'none', 'important');
    if (mobileDrawerReportsLink) mobileDrawerReportsLink.style.setProperty('display', 'flex', 'important');
    if (mobileDrawerDbConfigLink) mobileDrawerDbConfigLink.style.setProperty('display', 'flex', 'important');

    switchTab('dashboard');
  } else {
    // User mode: top nav bar with Dashboard, Work Plan, Work Timeline Update, Financial Progress Update, Project Management, Master Management, Logout
    if (adminSideNav) {
      adminSideNav.classList.add('hidden-sidebar');
    }
    syncResponsiveRoleNavs();
    if (adminExportGroup) adminExportGroup.style.display = 'flex';

    // Mobile Drawer for USER: Show Project Management & Master Management & Work Timeline Update & Financial Progress Update; Hide Admin Reports & DB config
    if (navItemFinancialProgressUpdate) navItemFinancialProgressUpdate.style.setProperty('display', 'block', 'important');
    if (mobileUserNavGroup) mobileUserNavGroup.style.setProperty('display', 'block', 'important');
    if (mobileDrawerWorkTimelineUpdateLink) mobileDrawerWorkTimelineUpdateLink.style.setProperty('display', 'flex', 'important');
    if (mobileDrawerFinancialUpdateLink) mobileDrawerFinancialUpdateLink.style.setProperty('display', 'flex', 'important');
    if (mobileDrawerReportsLink) mobileDrawerReportsLink.style.setProperty('display', 'none', 'important');
    if (mobileDrawerDbConfigLink) mobileDrawerDbConfigLink.style.setProperty('display', 'none', 'important');

    switchTab('dashboard');
  }
}

function toggleUserRoleQuickly() {
  // Deprecated: State PMIS Admin and Field Project User are separate authenticated accounts
}

// ----------------- TAB NAVIGATION -----------------

function switchTab(tabId) {
  // Update pane visibility
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
  const targetPane = document.getElementById(`tabPane_${tabId}`);
  if (targetPane) {
    targetPane.classList.add('active');
  }
  const mainWrapper = document.querySelector('.main-wrapper');
  if (mainWrapper) {
    mainWrapper.scrollTop = 0;
  }
  if (window.innerWidth <= 992) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // Update navbar, sidebar, and mobile drawer links
  document.querySelectorAll('.nav-link, .dropdown-link, .admin-sidebar-link, .mobile-nav-link').forEach(el => {
    el.classList.remove('active');
  });

  const matchingNavs = document.querySelectorAll(`[data-tab-target="${tabId}"]`);
  matchingNavs.forEach(el => el.classList.add('active'));

  const matchingSidebar = document.querySelectorAll(`[data-nav="${tabId}"]`);
  matchingSidebar.forEach(el => el.classList.add('active'));

  // Parent tab active highlight
  if (tabId.startsWith('project_')) {
    const parentTab = document.getElementById('navItemProjectManagement');
    if (parentTab) parentTab.classList.add('active');
  } else if (tabId === 'financial_update') {
    const parentTab = document.getElementById('navItemFinancialProgressUpdate');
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
  } else if (tabId === 'workplan') {
    if (typeof loadWorkPlan === 'function') {
      loadWorkPlan();
    }
  } else if (tabId === 'workplan_update') {
    if (typeof loadWorkPlanUpdateView === 'function') {
      loadWorkPlanUpdateView();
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
  } else if (tabId === 'financial_update') {
    if (typeof initFinancialProgressUpdateView === 'function') {
      initFinancialProgressUpdateView();
    }
  } else if (tabId === 'documents') {
    if (typeof initDocumentsView === 'function') {
      initDocumentsView();
    }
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

let allMasterProjectsCache = [];

function fetchMasterProjectsList() {
  try {
    const cached = localStorage.getItem('pmis_cached_master_projects');
    if (cached) {
      allMasterProjectsCache = JSON.parse(cached);
      populateProjectDropdown();
    }
  } catch (e) { }

  return fetch('/api/projects')
    .then(res => res.json())
    .then(projects => {
      allMasterProjectsCache = Array.isArray(projects) ? projects : [];
      populateProjectDropdown();
      try {
        localStorage.setItem('pmis_cached_master_projects', JSON.stringify(allMasterProjectsCache));
      } catch (e) { }
      return allMasterProjectsCache;
    })
    .catch(err => {
      console.warn('Could not fetch master projects list for filter:', err);
    });
}

function populateProjectDropdown() {
  const projSelect = document.getElementById('filterProjectName');
  if (!projSelect) return;

  const distVal = document.getElementById('filterDistrict')?.value || 'ALL';
  const ulbVal = document.getElementById('filterUlb')?.value || 'ALL';
  const typeVal = document.getElementById('filterProjectType')?.value || 'ALL';
  const currentVal = projSelect.value || 'ALL';

  let list = (allMasterProjectsCache && allMasterProjectsCache.length > 0)
    ? allMasterProjectsCache
    : (allProjectsCache || []);

  if (distVal && distVal !== 'ALL') {
    list = list.filter(p => (p.district || '').toLowerCase() === distVal.toLowerCase());
  }
  if (ulbVal && ulbVal !== 'ALL') {
    list = list.filter(p => (p.ulb || '').toLowerCase() === ulbVal.toLowerCase());
  }
  if (typeVal && typeVal !== 'ALL') {
    list = list.filter(p => String(p.project_type_id) === String(typeVal));
  }

  // Deduplicate project names
  const seen = new Set();
  const uniqueNames = [];
  list.forEach(p => {
    const name = (p.project_name || '').trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      uniqueNames.push(name);
    }
  });

  uniqueNames.sort((a, b) => a.localeCompare(b));

  let html = '<option value="ALL">All Projects</option>';
  uniqueNames.forEach(name => {
    const isSel = (name === currentVal) ? 'selected' : '';
    html += `<option value="${escapeHtml(name)}" ${isSel}>${escapeHtml(name)}</option>`;
  });
  projSelect.innerHTML = html;
}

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
    ulbSelect.addEventListener('change', function () {
      populateProjectDropdown();
      applyDashboardFilters();
    });
  }

  const typeSelect = document.getElementById('filterProjectType');
  if (typeSelect) {
    typeSelect.addEventListener('change', function () {
      populateProjectDropdown();
      applyDashboardFilters();
    });
  }

  const projSelect = document.getElementById('filterProjectName');
  if (projSelect) {
    projSelect.addEventListener('change', applyDashboardFilters);
  }

  const resetBtn = document.getElementById('btnResetFilters');
  if (resetBtn) {
    resetBtn.addEventListener('click', resetDashboardFilters);
  }
}

function onDistrictFilterChange() {
  const distVal = document.getElementById('filterDistrict').value;
  populateUlbDropdown(distVal, 'filterUlb', true);
  populateProjectDropdown();
  if (typeof zoomToDistrict === 'function') {
    zoomToDistrict(distVal);
  }
}

function getFilterQueryString() {
  const dist = document.getElementById('filterDistrict') ? document.getElementById('filterDistrict').value : '';
  const ulb = document.getElementById('filterUlb') ? document.getElementById('filterUlb').value : '';
  const typeId = document.getElementById('filterProjectType') ? document.getElementById('filterProjectType').value : '';
  const projSelect = document.getElementById('filterProjectName');
  const name = (projSelect && projSelect.value && projSelect.value !== 'ALL') ? projSelect.value.trim() : '';

  const params = [];
  if (dist && dist !== 'ALL') params.push(`district=${encodeURIComponent(dist)}`);
  if (ulb && ulb !== 'ALL') params.push(`ulb=${encodeURIComponent(ulb)}`);
  if (typeId && typeId !== 'ALL') {
    params.push(`project_type=${encodeURIComponent(typeId)}`);
    params.push(`project_type_id=${encodeURIComponent(typeId)}`);
  }
  if (name) params.push(`search=${encodeURIComponent(name)}`);

  return params.length > 0 ? `?${params.join('&')}` : '';
}

function populateTimelineDropdown(availableTimelines) {
  // Safe no-op since Timeline filter was removed
}

function triggerControlFilterApply() {
  applyDashboardFilters();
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

function resetDashboardFilters() {
  if (document.getElementById('filterDistrict')) document.getElementById('filterDistrict').value = 'ALL';
  if (document.getElementById('filterUlb')) {
    populateUlbDropdown('ALL', 'filterUlb', true);
  }
  if (document.getElementById('filterProjectType')) document.getElementById('filterProjectType').value = 'ALL';
  if (document.getElementById('filterProjectName')) {
    document.getElementById('filterProjectName').value = 'ALL';
    populateProjectDropdown();
  }
  applyDashboardFilters();
  if (typeof resetMapZoom === 'function') {
    resetMapZoom();
  }
  showToast('Filters cleared', 'info');
}

// ----------------- FINANCIAL NUMBER FORMATTING HELPER -----------------

// Compact Indian format: Crore (Cr) / Lakh (L) for dashboard Financial Progress cards
function formatInrCrLakh(val) {
  if (val === null || val === undefined || isNaN(val)) return '₹ 0.00';
  const num = parseFloat(val);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 10000000) return `₹ ${sign}${(abs / 10000000).toFixed(2)} Cr`;
  if (abs >= 100000) return `₹ ${sign}${(abs / 100000).toFixed(2)} L`;
  return formatInrCurrency(num);
}
window.formatInrCrLakh = formatInrCrLakh;

function formatInrCurrency(val) {
  if (val === null || val === undefined || isNaN(val)) return '₹ 0.00';
  const num = parseFloat(val);
  const isNegative = num < 0;
  const absNum = Math.abs(num);
  const formatted = absNum.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return isNegative ? `₹ -${formatted}` : `₹ ${formatted}`;
}

// ----------------- INDIAN RUPEES IN WORDS HELPER -----------------

function numberToIndianRupeesWords(num) {
  if (num === null || num === undefined || isNaN(num)) return '';
  num = parseFloat(num);
  if (num === 0) return 'Rupees Zero Only';

  const isNegative = num < 0;
  num = Math.abs(num);

  const integerPart = Math.floor(num);
  const decimalPart = Math.round((num - integerPart) * 100);

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];

  const tens = [
    '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
  ];

  function convertLessThanOneThousand(n) {
    let str = '';
    if (n >= 100) {
      str += ones[Math.floor(n / 100)] + ' Hundred ';
      n %= 100;
    }
    if (n >= 20) {
      str += tens[Math.floor(n / 10)] + (n % 10 !== 0 ? '-' + ones[n % 10] : '') + ' ';
    } else if (n > 0) {
      str += ones[n] + ' ';
    }
    return str.trim();
  }

  function convertIndian(n) {
    if (n === 0) return '';
    let result = '';

    // Crores (>= 1,00,00,000)
    const crores = Math.floor(n / 10000000);
    n %= 10000000;
    if (crores > 0) {
      result += convertLessThanOneThousand(crores) + ' Crore ';
    }

    // Lakhs (>= 1,00,000)
    const lakhs = Math.floor(n / 100000);
    n %= 100000;
    if (lakhs > 0) {
      result += convertLessThanOneThousand(lakhs) + ' Lakh ';
    }

    // Thousands (>= 1,000)
    const thousands = Math.floor(n / 1000);
    n %= 1000;
    if (thousands > 0) {
      result += convertLessThanOneThousand(thousands) + ' Thousand ';
    }

    // Remaining (< 1,000)
    if (n > 0) {
      result += convertLessThanOneThousand(n) + ' ';
    }

    return result.trim();
  }

  let words = convertIndian(integerPart);
  if (!words) words = 'Zero';

  let output = (isNegative ? 'Minus ' : '') + 'Rupees ' + words;

  if (decimalPart > 0) {
    const paiseWords = convertLessThanOneThousand(decimalPart);
    output += ' and ' + paiseWords + ' Paise';
  }

  output += ' Only';
  return output;
}
window.numberToIndianRupeesWords = numberToIndianRupeesWords;

// ----------------- STATUS PILL RENDERER -----------------

function renderStatusPill(statusText) {
  const st = (statusText || '').trim();
  const stLower = st.toLowerCase();

  // Completed -> Green
  if (stLower.includes('approved') || stLower.includes('complete') || stLower.includes('finish') || stLower.includes('inaugurat')) {
    return `
      <span class="status-pill-green">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#16a34a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        ${escapeHtml(st)}
      </span>
    `;
  }

  // Yet to Start / Not Started / Delayed / Blocked / On Hold -> Red
  if (stLower.includes('yet to start') || stLower.includes('not start') || stLower.includes('delay') || stLower.includes('block') || stLower.includes('halt') || stLower.includes('on hold')) {
    return `
      <span class="status-pill-red">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#dc2626" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        ${escapeHtml(st)}
      </span>
    `;
  }

  // In-Progress / Ongoing / all other in-progress stages -> Amber Yellow
  return `
    <span class="status-pill-amber">
      <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#b45309" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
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

  // Instant SWR Cache: Render immediately from local cache on 0ms for instant display
  if (!qs || qs === '?' || qs === '') {
    try {
      const cached = localStorage.getItem('pmis_cached_control_tower');
      if (cached) {
        renderControlTowerData(JSON.parse(cached));
      }
    } catch (e) { }
  }

  fetch(`/api/dashboard/control-tower${qs}`)
    .then(res => {
      if (!res.ok) throw new Error('Failed to load control tower data');
      return res.json();
    })
    .then(data => {
      renderControlTowerData(data);
      if (!qs || qs === '?' || qs === '') {
        try {
          localStorage.setItem('pmis_cached_control_tower', JSON.stringify(data));
        } catch (e) { }
      }
    })
    .catch(err => {
      console.error('Error fetching control tower dashboard:', err);
      loadDashboardKPIsFallback();
      loadDashboardTableFallback();
    });
}

function renderControlTowerData(data) {
  if (!data) return;
  window.lastDashboardData = data;

  // Available timelines populate handled safely
  if (typeof populateTimelineDropdown === 'function') {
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

  // Submitted / Approved / Pending are counted from the (already filtered) project list
  const kpiRows = Array.isArray(data.projects) ? data.projects : [];
  const pickCount = (serverVal, localFn) => (typeof serverVal === 'number' ? serverVal : kpiRows.filter(localFn).length);
  const cntSubmitted = pickCount(kpis.submitted_projects, isDprSubmittedProject);
  const cntApproved = pickCount(kpis.approved_projects, isDprApprovedProject);
  const cntPending = pickCount(kpis.pending_projects, isDprPendingProject);
  const setKpiNum = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setKpiNum('kpiSubmittedProjects', cntSubmitted);
  setKpiNum('kpiApprovedProjects', cntApproved);
  setKpiNum('kpiPendingProjects', cntPending);

  // 2. Populate Financial Progress KPIs (Projected | Submitted | Approved | Billing)
  const fin = data.financial_kpis || {};
  const setFin = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.innerText = formatInrCrLakh(v !== undefined && v !== null ? v : 0);
  };

  // Projected
  setFin('finKpiProjectedDprCost', fin.estimated_dpr_cost);
  setFin('finKpiProjectedEmcPrice', fin.projected_emc_revenue);
  // Submitted
  // Submitted values are computed from strictly submitted entries only
  const projRows = Array.isArray(data.projects) ? data.projects : [];
  const subDprFallback = projRows.reduce((a, p) => a + Number(p.submitted_dpr_cost || 0), 0);
  const subEmcFallback = projRows.reduce((a, p) => a + getPhaseFinancialValues(p, 'submitted').rev, 0);
  setFin('finKpiSubmittedDprCost', fin.submitted_dpr_cost !== undefined ? fin.submitted_dpr_cost : subDprFallback);
  setFin('finKpiSubmittedEmcRevenue', fin.submitted_emc_revenue !== undefined ? fin.submitted_emc_revenue : subEmcFallback);
  // Approved
  setFin('finKpiApprovedDprCost', fin.completed_dpr_cost);
  setFin('finKpiApprovedEmcRevenue', fin.billing_cost);
  // Billing
  setFin('finKpiBillClaimed', fin.bill_claimed);
  setFin('finKpiReceivedUlb', fin.received_from_ulb);
  const balVal = fin.balance !== undefined && fin.balance !== null ? fin.balance : 0;
  setFin('finKpiBalance', balVal);
  const elFinBal = document.getElementById('finKpiBalance');
  if (elFinBal) elFinBal.style.color = balVal < 0 ? '#dc2626' : '#16a34a';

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
              <div class="chevron-stage-box ${highlightClass}" data-stage="${escapeHtml(s.id)}" onclick="openStageProjectsModal(${jsArg(s.id)})" title="${escapeHtml(s.name)} (${s.weight}%)">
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
  if (typeof dashboardMap !== 'undefined' && dashboardMap) {
    setTimeout(() => { dashboardMap.invalidateSize(); }, 200);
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
}

// ----------------- 18 SUB-STEPS MODAL HANDLERS -----------------

// ----------------- STAGE PROJECTS & SUB-STEPS BREAKDOWN MODAL (ULB-WISE ACCORDION) -----------------

let currentStageModalStepCode = null;
let currentStageModalScope = 'ACTIVE'; // 'ACTIVE' | 'ALL' | 'COMPLETED'
let currentStageModalSearch = '';

function openStageProjectsModal(stepIdentifier) {
  openModal('substepsModal');

  const modalBody = document.getElementById('substepsModalGridBody');
  if (modalBody) {
    modalBody.innerHTML = `<div style="text-align:center; padding: 40px; color: #64748b; font-size: 13px;">Loading projects and stage execution details...</div>`;
  }

  // Ensure both steps and all projects are in cache
  const promises = [];
  if (!lifecycle7StepsCache || lifecycle7StepsCache.length === 0) {
    promises.push(
      fetch('/api/dashboard/control-tower')
        .then(res => res.json())
        .then(d => {
          if (d.lifecycle_7steps) lifecycle7StepsCache = d.lifecycle_7steps;
          if (d.projects && (!allProjectsCache || allProjectsCache.length === 0)) {
            allProjectsCache = d.projects;
          }
        })
        .catch(err => console.error(err))
    );
  }

  if (!allProjectsCache || allProjectsCache.length === 0) {
    promises.push(
      fetch('/api/projects')
        .then(res => res.json())
        .then(projs => {
          allProjectsCache = projs || [];
        })
        .catch(err => console.error(err))
    );
  }

  Promise.all(promises).then(() => {
    initStageProjectsModalView(stepIdentifier);
  });
}

function initStageProjectsModalView(stepIdentifier) {
  const steps = lifecycle7StepsCache || [];
  if (steps.length === 0) {
    const modalBody = document.getElementById('substepsModalGridBody');
    if (modalBody) {
      modalBody.innerHTML = `<div style="padding: 30px 16px; text-align: center; color: #64748b; font-size: 13px;">No lifecycle steps created yet. Go to <strong>Master Management &gt; Step Master</strong> to define project stages.</div>`;
    }
    return;
  }

  // Determine which step to display
  let selectedStep = null;
  if (stepIdentifier !== undefined && stepIdentifier !== null) {
    selectedStep = steps.find(s =>
      String(s.id).toUpperCase() === String(stepIdentifier).toUpperCase() ||
      String(s.step_code || '').toUpperCase() === String(stepIdentifier).toUpperCase() ||
      String(s.step_no) === String(stepIdentifier)
    );
  }

  if (!selectedStep) {
    // Default to the first step that has active projects, or the first step
    selectedStep = steps.find(s => (s.project_count || 0) > 0) || steps[0];
  }

  currentStageModalStepCode = selectedStep.step_code || selectedStep.id;

  // Render modal components
  renderStageNavRibbon();
  renderStageToolbar();
  renderStageProjectsBody();
}

function selectStageModalStep(stepCode) {
  currentStageModalStepCode = stepCode;
  currentStageModalSearch = '';
  const searchInput = document.getElementById('stageProjectSearch');
  if (searchInput) searchInput.value = '';

  renderStageNavRibbon();
  renderStageToolbar();
  renderStageProjectsBody();
}

function setStageModalScope(scope) {
  currentStageModalScope = scope;
  renderStageToolbar();
  renderStageProjectsBody();
}

function filterStageModalProjects() {
  const searchInput = document.getElementById('stageProjectSearch');
  currentStageModalSearch = searchInput ? searchInput.value.trim().toLowerCase() : '';
  renderStageProjectsBody();
}

// Helper: Calculate a project's sub-steps status for a given stage
function getProjectStageSubstepStatus(proj, stepObj) {
  const stepCode = String(stepObj.step_code || stepObj.id || '').toUpperCase();
  const omitSteps = new Set((proj.omitted_steps || []).map(x => String(x).toUpperCase()));
  const omitSubs = new Set((proj.omitted_substeps || []).map(x => String(x).toUpperCase()));
  const effWeights = proj.effective_weights || {};

  if (omitSteps.has(stepCode)) {
    return {
      isOmitted: true,
      isCompleted: false,
      isInProgress: false,
      isYetToStart: false,
      completedCount: 0,
      totalCount: 0,
      earnedWeight: 0,
      completedSubsteps: [],
      pendingSubsteps: []
    };
  }

  const allSubsteps = stepObj.substeps || [];
  const substeps = allSubsteps.filter(ss => !omitSubs.has(String(ss.substep_code || ss.id || '').toUpperCase()));
  if (substeps.length === 0) {
    return {
      isOmitted: allSubsteps.length > 0,
      isCompleted: false,
      isInProgress: false,
      isYetToStart: true,
      completedCount: 0,
      totalCount: 0,
      earnedWeight: 0,
      completedSubsteps: [],
      pendingSubsteps: []
    };
  }

  let pStates = proj.substep_states || {};
  if (Object.keys(pStates).length === 0 && proj.completed_substeps) {
    try {
      const parsed = typeof proj.completed_substeps === 'string' ? JSON.parse(proj.completed_substeps) : proj.completed_substeps;
      if (Array.isArray(parsed)) {
        pStates = {};
        parsed.forEach(c => pStates[String(c).toUpperCase()] = 'COMPLETED');
      } else if (typeof parsed === 'object' && parsed !== null) {
        pStates = {};
        Object.keys(parsed).forEach(k => pStates[String(k).toUpperCase()] = String(parsed[k]).toUpperCase());
      }
    } catch (e) { }
  }

  const completedSubs = [];
  const pendingSubs = [];
  let earned = 0;

  substeps.forEach(ss => {
    const code = String(ss.substep_code || ss.id || '').toUpperCase();
    const st = (pStates[code] || 'YET_TO_START').toUpperCase();
    const effWt = effWeights[code] !== undefined ? parseFloat(effWeights[code]) : parseFloat(ss.weight || 0);
    if (st === 'COMPLETED') {
      completedSubs.push({ ...ss, code, weight: effWt, state: 'COMPLETED' });
      earned += effWt;
    } else if (st === 'IN_PROGRESS') {
      pendingSubs.push({ ...ss, code, weight: effWt, state: 'IN_PROGRESS' });
    } else {
      pendingSubs.push({ ...ss, code, weight: effWt, state: 'YET_TO_START' });
    }
  });

  const isCompleted = substeps.length > 0 && completedSubs.length === substeps.length;
  const isInProgress = !isCompleted && (completedSubs.length > 0 || pendingSubs.some(s => s.state === 'IN_PROGRESS'));
  const isYetToStart = !isCompleted && !isInProgress;

  return {
    isOmitted: false,
    isCompleted,
    isInProgress,
    isYetToStart,
    completedCount: completedSubs.length,
    totalCount: substeps.length,
    earnedWeight: earned,
    completedSubsteps: completedSubs,
    pendingSubsteps: pendingSubs
  };
}

// Helper: Determine whether the project is ACTIVE, COMPLETED, OMITTED, or YET_TO_REACH for this step
function classifyProjectForStage(proj, targetStep, stepsList) {
  const targetIdx = stepsList.findIndex(s => (s.step_code || s.id) === (targetStep.step_code || targetStep.id));
  const priorSteps = stepsList.slice(0, targetIdx);
  const targetStatus = getProjectStageSubstepStatus(proj, targetStep);

  if (targetStatus.isOmitted) {
    return { classification: 'OMITTED', status: targetStatus };
  }
  if (targetStatus.isCompleted) {
    return { classification: 'COMPLETED', status: targetStatus };
  }

  const completedAllPrior = priorSteps.every(ps => {
    const psSt = getProjectStageSubstepStatus(proj, ps);
    return psSt.isOmitted || psSt.isCompleted;
  });
  if (completedAllPrior) {
    return { classification: 'ACTIVE', status: targetStatus };
  }

  return { classification: 'YET_TO_REACH', status: targetStatus };
}

function renderStageNavRibbon() {
  const ribbon = document.getElementById('stageNavRibbon');
  if (!ribbon) return;

  const steps = lifecycle7StepsCache || [];
  const projs = allProjectsCache || [];

  ribbon.innerHTML = steps.map(s => {
    const sCode = s.step_code || s.id;
    const isActiveTab = sCode === currentStageModalStepCode;

    // Count active projects in this stage
    let activeInStageCount = 0;
    projs.forEach(p => {
      const cls = classifyProjectForStage(p, s, steps);
      if (cls.classification === 'ACTIVE') activeInStageCount++;
    });

    return `
      <div class="stage-nav-tab ${isActiveTab ? 'active' : ''}" onclick="selectStageModalStep(${jsArg(sCode)})">
        <span>Step ${s.step_no} (${escapeHtml(sCode)}) &bull; ${parseFloat(s.weight).toFixed(1)}%</span>
        <span class="tab-count-badge">${activeInStageCount}</span>
      </div>
    `;
  }).join('');
}

function renderStageToolbar() {
  const toolbar = document.getElementById('stageToolbar');
  if (!toolbar) return;

  const steps = lifecycle7StepsCache || [];
  const projs = allProjectsCache || [];
  const targetStep = steps.find(s => (s.step_code || s.id) === currentStageModalStepCode) || steps[0];
  if (!targetStep) return;

  let activeCount = 0;
  let completedCount = 0;
  let yetToReachCount = 0;

  projs.forEach(p => {
    const cls = classifyProjectForStage(p, targetStep, steps);
    if (cls.classification === 'ACTIVE') activeCount++;
    else if (cls.classification === 'COMPLETED') completedCount++;
    else yetToReachCount++;
  });

  // If ACTIVE is selected but has 0 projects, auto-switch to COMPLETED or ALL so view is never empty
  if (currentStageModalScope === 'ACTIVE' && activeCount === 0 && (completedCount > 0 || projs.length > 0)) {
    currentStageModalScope = completedCount > 0 ? 'COMPLETED' : 'ALL';
  }

  toolbar.innerHTML = `
    <div style="display: flex; align-items: center; gap: 8px;">
      <span style="font-size: 11.5px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Filter Scope:</span>
      <div class="stage-scope-filters">
        <button type="button" class="stage-scope-btn ${currentStageModalScope === 'ACTIVE' ? 'active' : ''}" onclick="setStageModalScope('ACTIVE')">
          Active in Stage (${activeCount})
        </button>
        <button type="button" class="stage-scope-btn ${currentStageModalScope === 'COMPLETED' ? 'active' : ''}" onclick="setStageModalScope('COMPLETED')">
          Completed Stage (${completedCount})
        </button>
        <button type="button" class="stage-scope-btn ${currentStageModalScope === 'ALL' ? 'active' : ''}" onclick="setStageModalScope('ALL')">
          All Projects (${projs.length})
        </button>
      </div>
    </div>

    <div style="display: flex; align-items: center; gap: 8px;">
      <input type="text" class="stage-search-box" id="stageProjectSearch" placeholder="Search project name or ULB..." value="${escapeHtml(currentStageModalSearch)}" oninput="filterStageModalProjects()" />
      <button type="button" class="btn-secondary" onclick="toggleAllStageProjectAccordions(true)" style="height: 32px; padding: 0 10px; font-size: 11.5px; font-weight: 600;" title="Expand all project drop-downs">
        Expand All
      </button>
      <button type="button" class="btn-secondary" onclick="toggleAllStageProjectAccordions(false)" style="height: 32px; padding: 0 10px; font-size: 11.5px; font-weight: 600;" title="Collapse all project drop-downs">
        Collapse All
      </button>
    </div>
  `;
}

function renderStageProjectsBody() {
  const container = document.getElementById('substepsModalGridBody');
  const summaryEl = document.getElementById('stageModalFooterSummary');
  const titleEl = document.getElementById('stageModalHeaderTitle');
  const subtitleEl = document.getElementById('stageModalHeaderSubtitle');
  if (!container) return;

  const steps = lifecycle7StepsCache || [];
  const projs = allProjectsCache || [];
  const targetStep = steps.find(s => (s.step_code || s.id) === currentStageModalStepCode) || steps[0];
  if (!targetStep) {
    container.innerHTML = `<div style="text-align:center; padding: 30px; color: #64748b;">No stage selected.</div>`;
    return;
  }

  if (titleEl) {
    titleEl.textContent = `Step ${targetStep.step_no} (${targetStep.step_code || targetStep.id}): ${targetStep.name}`;
  }
  if (subtitleEl) {
    subtitleEl.textContent = `Allocated Stage Weight: ${parseFloat(targetStep.weight).toFixed(1)}% | ${(targetStep.substeps || []).length} Sub-steps Configured`;
  }

  // 1. Filter projects based on Scope and Search
  const matchingProjects = [];
  projs.forEach(p => {
    const cls = classifyProjectForStage(p, targetStep, steps);
    let keep = false;

    if (currentStageModalScope === 'ACTIVE' && cls.classification === 'ACTIVE') keep = true;
    else if (currentStageModalScope === 'COMPLETED' && cls.classification === 'COMPLETED') keep = true;
    else if (currentStageModalScope === 'ALL') keep = true;

    if (keep && currentStageModalSearch) {
      const q = currentStageModalSearch;
      const matchName = (p.project_name || '').toLowerCase().includes(q);
      const matchUlb = (p.ulb || '').toLowerCase().includes(q);
      const matchDist = (p.district || '').toLowerCase().includes(q);
      keep = matchName || matchUlb || matchDist;
    }

    if (keep) {
      matchingProjects.push({ proj: p, classification: cls.classification, status: cls.status });
    }
  });

  // Update footer summary
  if (summaryEl) {
    summaryEl.innerHTML = `Showing <strong>${matchingProjects.length}</strong> project${matchingProjects.length !== 1 ? 's' : ''} under <strong>Step ${targetStep.step_no} (${escapeHtml(targetStep.step_code || targetStep.id)})</strong> [Scope: ${currentStageModalScope}]`;
  }

  if (matchingProjects.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 48px 20px; background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 8px;">
        <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#94a3b8" stroke-width="1.5" style="margin-bottom: 10px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <h4 style="font-size: 14px; font-weight: 600; color: #475569; margin: 0 0 6px;">No projects found for current scope (${currentStageModalScope})</h4>
        <p style="font-size: 12.5px; color: #64748b; margin: 0 0 16px;">Try switching to <strong>"All Projects"</strong> or <strong>"Completed Stage"</strong> in the toolbar above.</p>
        <button type="button" class="btn-primary" onclick="setStageModalScope('ALL')" style="font-size: 12px; height: 32px; padding: 0 14px;">View All Projects</button>
      </div>
    `;
    return;
  }

  // 2. Group matching projects by ULB
  const ulbMap = {};
  matchingProjects.forEach(item => {
    const ulbName = item.proj.ulb || 'Other / Unassigned ULB';
    if (!ulbMap[ulbName]) {
      ulbMap[ulbName] = {
        ulb: ulbName,
        district: item.proj.district || '',
        items: []
      };
    }
    ulbMap[ulbName].items.push(item);
  });

  const sortedUlbs = Object.keys(ulbMap).sort();

  // 3. Render ULB cards with project accordions
  const substepsList = targetStep.substeps || [];

  container.innerHTML = sortedUlbs.map(ulbKey => {
    const group = ulbMap[ulbKey];
    return `
      <div class="stage-ulb-card">
        <div class="stage-ulb-header">
          <div class="stage-ulb-title">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#0b4ea2" stroke-width="2"><path d="M3 21h18M3 7v14M21 7v14M6 7V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v3M9 10h.01M15 10h.01M9 14h.01M15 14h.01M9 18h.01M15 18h.01"/></svg>
            <span>${escapeHtml(group.ulb)}</span>
            ${group.district ? `<span class="stage-ulb-district-badge">${escapeHtml(group.district)} District</span>` : ''}
          </div>
          <span class="stage-ulb-count-badge">${group.items.length} Project${group.items.length !== 1 ? 's' : ''}</span>
        </div>

        <div class="stage-ulb-projects-list">
          ${group.items.map(item => {
      const p = item.proj;
      const status = item.status;
      const classification = item.classification;

      let stageBadgeHtml = '';
      if (classification === 'OMITTED') {
        stageBadgeHtml = `<span class="badge-stage-not-started" style="background:#f1f5f9;color:#64748b;">⊘ Omitted (N/A)</span>`;
      } else if (classification === 'COMPLETED') {
        stageBadgeHtml = `<span class="badge-stage-completed">✓ Stage Completed</span>`;
      } else if (classification === 'ACTIVE') {
        stageBadgeHtml = `<span class="badge-stage-active">⏳ Active (${status.completedCount}/${status.totalCount} Sub-steps Done)</span>`;
      } else {
        stageBadgeHtml = `<span class="badge-stage-not-started">⚪ Yet to Reach</span>`;
      }

      // Sub-steps table rows (showing Omitted / redistributed weights cleanly)
      const omitStepsSet = new Set((p.omitted_steps || []).map(x => String(x).toUpperCase()));
      const omitSubsSet = new Set((p.omitted_substeps || []).map(x => String(x).toUpperCase()));
      const pEffW = p.effective_weights || {};
      const stepCodeU = String(targetStep.step_code || targetStep.id || '').toUpperCase();

      const rowsHtml = substepsList.map(ss => {
        const code = String(ss.substep_code || ss.id || '').toUpperCase();
        const isOm = omitStepsSet.has(stepCodeU) || omitSubsSet.has(code);
        const effWt = isOm ? 0 : (pEffW[code] !== undefined ? parseFloat(pEffW[code]) : parseFloat(ss.weight || 0));
        const pStates = p.substep_states || {};
        const st = (pStates[code] || 'YET_TO_START').toUpperCase();

        let badge = '';
        if (isOm) {
          badge = `<span class="ss-badge-pending" style="background:#f1f5f9;color:#64748b;border-color:#cbd5e1;">⊘ Omitted (N/A)</span>`;
        } else if (st === 'COMPLETED') {
          badge = `<span class="ss-badge-completed"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg> Completed (+${effWt.toFixed(1)}%)</span>`;
        } else if (st === 'IN_PROGRESS') {
          badge = `<span class="ss-badge-in-progress"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg> Pending (In-Progress)</span>`;
        } else {
          badge = `<span class="ss-badge-pending"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg> Pending (Yet to Start)</span>`;
        }

        return `
                <tr style="${isOm ? 'opacity:0.6;' : ''}">
                  <td style="font-weight: 700; color: #0f172a;">${escapeHtml(code)}</td>
                  <td style="${isOm ? 'text-decoration:line-through; color:#94a3b8;' : ''}">${escapeHtml(ss.name || ss.substep_name || '')}</td>
                  <td style="text-align: right; font-weight: 600; color: #475569;">${effWt.toFixed(2).replace(/\.00$/, '.0')}%</td>
                  <td style="text-align: center;">${badge}</td>
                </tr>
              `;
      }).join('');

      // Callout banner (Pending With or Completed)
      let calloutHtml = '';
      if (status.isCompleted) {
        calloutHtml = `
                <div class="stage-callout-completed">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#059669" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>
                  <span><strong>Stage Execution Completed:</strong> All ${status.totalCount} sub-steps of Step ${targetStep.step_no} have been marked as completed for this project (${status.earnedWeight.toFixed(1)}% earned).</span>
                </div>
              `;
      } else if (status.pendingSubsteps.length > 0) {
        calloutHtml = `
                <div class="stage-callout-pending">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#d97706" stroke-width="2" style="flex-shrink: 0; margin-top: 1px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                  <div style="flex: 1 1 auto;">
                    <strong>Pending with ${status.pendingSubsteps.length} Sub-step${status.pendingSubsteps.length > 1 ? 's' : ''}:</strong>
                    <div style="margin-top: 5px; display: flex; flex-wrap: wrap; gap: 6px;">
                      ${status.pendingSubsteps.map(ps => `
                        <span style="font-size: 11px; padding: 2px 8px; border-radius: 4px; background: #ffffff; border: 1px solid #fcd34d; color: #b45309; font-weight: 600;">
                          ${escapeHtml(ps.code)}: ${escapeHtml(ps.name || ps.substep_name || '')} (${parseFloat(ps.weight || 0).toFixed(1)}%) &bull; ${ps.state === 'IN_PROGRESS' ? '⏳ In-Progress' : '⚪ Yet to Start'}
                        </span>
                      `).join('')}
                    </div>
                  </div>
                </div>
              `;
      }

      return `
              <div class="stage-project-accordion" id="stageProjCard_${p.id}">
                <!-- Clickable Project Header -->
                <div class="stage-project-header" onclick="toggleStageProjectAccordion(${p.id})">
                  <div class="stage-proj-title-left">
                    <span class="stage-chevron-icon" id="stageChevron_${p.id}">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
                    </span>
                    <span class="stage-proj-name" title="${escapeHtml(p.project_name)}">${escapeHtml(p.project_name)}</span>
                    <span class="stage-proj-type-tag">${escapeHtml(p.project_type_name || 'Structural')}</span>
                  </div>

                  <div class="stage-proj-title-right">
                    ${stageBadgeHtml}
                    <span class="stage-proj-total-progress">${parseFloat(p.progress_pct || 0).toFixed(1)}% Total</span>
                  </div>
                </div>

                <!-- Collapsible Drop-down Content -->
                <div class="stage-proj-collapse-body" id="stageProjBody_${p.id}" style="display: none;">
                  ${calloutHtml}

                  <div style="margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 11.5px; font-weight: 700; color: #334155; text-transform: uppercase; letter-spacing: 0.5px;">Sub-step Execution Details</span>
                    <span style="font-size: 12px; font-weight: 600; color: #0b4ea2;">Earned: ${status.earnedWeight.toFixed(1)}% / ${parseFloat(targetStep.weight || 0).toFixed(1)}%</span>
                  </div>

                  <div class="stage-substeps-table-wrap">
                    <table class="stage-substeps-table">
                      <thead>
                        <tr>
                          <th style="width: 80px;">Code</th>
                          <th>Sub-step Name</th>
                          <th style="width: 90px; text-align: right;">Weight</th>
                          <th style="width: 180px; text-align: center;">Execution Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${rowsHtml}
                      </tbody>
                    </table>
                  </div>

                  <div style="margin-top: 12px; display: flex; justify-content: flex-end;">
                    <button type="button" class="btn-action-view-steps" onclick="event.stopPropagation(); openProjectStepDetailsModal(${p.id})">
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                      <span>View Full Project (All 9 Stages)</span>
                    </button>
                  </div>
                </div>
              </div>
            `;
    }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function toggleStageProjectAccordion(projId) {
  const body = document.getElementById(`stageProjBody_${projId}`);
  const icon = document.getElementById(`stageChevron_${projId}`);
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'block' : 'none';
  if (icon) {
    if (isHidden) icon.classList.add('expanded');
    else icon.classList.remove('expanded');
  }
}

function toggleAllStageProjectAccordions(expand) {
  const bodies = document.querySelectorAll('.stage-proj-collapse-body');
  const icons = document.querySelectorAll('.stage-chevron-icon');
  bodies.forEach(b => b.style.display = expand ? 'block' : 'none');
  icons.forEach(ic => {
    if (expand) ic.classList.add('expanded');
    else ic.classList.remove('expanded');
  });
}

// Backward compatibility alias for any legacy triggers
function openSubstepsModal() {
  openStageProjectsModal();
}

function openSubstepDetailsForStep(stepId) {
  openStageProjectsModal(stepId);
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

let expandedProjectsCache = [];

function getProjectActiveStep(proj, stepsList) {
  if (!stepsList || stepsList.length === 0) return null;
  const pct = parseFloat(proj.progress_pct || 0);
  const st = (proj.current_status || '').toLowerCase();
  const cat = (proj.status_category || '').toUpperCase();

  // Completed -> Last step (e.g. Step 9)
  if (pct >= 100 || cat === 'COMPLETED' || st.includes('completed') || st.includes('approved') || st.includes('finish') || st.includes('inaugurat')) {
    return stepsList[stepsList.length - 1];
  }

  // Parse substep states
  let pStates = proj.substep_states || {};
  if (Object.keys(pStates).length === 0 && proj.completed_substeps) {
    if (typeof parseSubstepStatesClient === 'function') {
      pStates = parseSubstepStatesClient(proj.completed_substeps);
    } else {
      try {
        const parsed = typeof proj.completed_substeps === 'string' ? JSON.parse(proj.completed_substeps) : proj.completed_substeps;
        if (Array.isArray(parsed)) {
          pStates = {};
          parsed.forEach(c => pStates[String(c).toUpperCase()] = 'COMPLETED');
        } else if (typeof parsed === 'object' && parsed !== null) {
          pStates = {};
          Object.keys(parsed).forEach(k => pStates[String(k).toUpperCase()] = String(parsed[k]).toUpperCase());
        }
      } catch (e) { }
    }
  }

  // Sequential evaluation: the first step where any substep is not COMPLETED is the active step
  for (let i = 0; i < stepsList.length; i++) {
    const s = stepsList[i];
    const subs = s.substeps || [];
    if (subs.length === 0) continue;
    const allSubsCompleted = subs.every(ss => {
      const code = String(ss.substep_code || ss.id || '').toUpperCase();
      return (pStates[code] || '').toUpperCase() === 'COMPLETED';
    });
    if (!allSubsCompleted) {
      return s;
    }
  }

  if (pct <= 0) return stepsList[0];
  return stepsList[stepsList.length - 1];
}

function openExpandedTableModal() {
  const modalBody = document.getElementById('expandedTableModalContent');
  if (!modalBody) return;

  modalBody.innerHTML = `<div style="text-align:center; padding: 40px; color: #64748b;">Loading full project registry...</div>`;
  openModal('expandedTableModal');

  const fetchSteps = (!lifecycle7StepsCache || lifecycle7StepsCache.length === 0)
    ? fetch('/api/dashboard/control-tower').then(res => res.json()).then(d => {
      if (d && d.lifecycle_7steps) lifecycle7StepsCache = d.lifecycle_7steps;
    }).catch(err => console.error(err))
    : Promise.resolve();

  Promise.all([
    fetch('/api/projects').then(res => res.json()),
    fetchSteps
  ])
    .then(([projects]) => {
      expandedProjectsCache = projects || [];
      allProjectsCache = expandedProjectsCache;
      renderExpandedTableModalStructure();
    })
    .catch(err => {
      console.error(err);
      expandedProjectsCache = allProjectsCache || [];
      renderExpandedTableModalStructure();
    });
}

function renderExpandedTableModalStructure() {
  const modalBody = document.getElementById('expandedTableModalContent');
  if (!modalBody) return;

  const districts = [...new Set(expandedProjectsCache.map(p => p.district).filter(Boolean))].sort();
  const types = [...new Set(expandedProjectsCache.map(p => p.project_type_name).filter(Boolean))].sort();
  const timelines = [...new Set(expandedProjectsCache.map(p => p.timeline).filter(t => t && t !== 'N/A'))].sort();

  const default9Steps = [
    { step_no: 1, step_code: 'STEP_1', name: 'Initial Site Assessment & Site Visit' },
    { step_no: 2, step_code: 'STEP_2', name: 'Survey, Investigation & Site Analysis' },
    { step_no: 3, step_code: 'STEP_3', name: 'Conceptual Planning & Budget Estimation' },
    { step_no: 4, step_code: 'STEP_4', name: 'Architectural Planning, Final Drawings & 3D Modelling' },
    { step_no: 5, step_code: 'STEP_5', name: 'Structural Design & Technical Vetting' },
    { step_no: 6, step_code: 'STEP_6', name: 'MEP Engineering & Statutory Departmental Approvals' },
    { step_no: 7, step_code: 'STEP_7', name: 'DPR Preparation & Submission to Executive Officer (EO)' },
    { step_no: 8, step_code: 'STEP_8', name: 'DPR Review, Institutional & Government Approval' },
    { step_no: 9, step_code: 'STEP_9', name: 'Tender Documentation, Working Drawings & Tender Assistance' }
  ];
  const stepsList = (lifecycle7StepsCache && lifecycle7StepsCache.length > 0) ? lifecycle7StepsCache : default9Steps;

  modalBody.innerHTML = `
    <!-- Top Filter Bar inside Expanded View (Report Page) -->
    <div class="expanded-filters-panel">
      <div class="exp-filter-cell">
        <label for="expFilterDistrict">District Name</label>
        <select id="expFilterDistrict" onchange="onExpDistrictChange()">
          <option value="ALL">All Districts</option>
          ${districts.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('')}
        </select>
      </div>

      <div class="exp-filter-cell">
        <label for="expFilterUlb">ULB Name</label>
        <select id="expFilterUlb" onchange="filterExpandedTable()">
          <option value="ALL">All ULBs</option>
        </select>
      </div>

      <div class="exp-filter-cell">
        <label for="expFilterType">Project Type</label>
        <select id="expFilterType" onchange="filterExpandedTable()">
          <option value="ALL">All Project Types</option>
          ${types.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
        </select>
      </div>

      <div class="exp-filter-cell">
        <label for="expFilterStatus">Status</label>
        <select id="expFilterStatus" onchange="filterExpandedTable()">
          <option value="ALL">All Status</option>
          <option value="COMPLETED">Completed</option>
          <option value="IN_PROGRESS">In-Progress</option>
          <option value="YET_TO_START">Yet to Start / Not Started</option>
        </select>
      </div>

      <div class="exp-filter-cell" style="min-width: 175px;">
        <label for="expFilterPhase">Lifecycle Phase</label>
        <select id="expFilterPhase" onchange="filterExpandedTable()">
          <option value="ALL">All Steps / Phases</option>
          ${stepsList.map(s => {
    const sVal = s.step_code || s.id || `STEP_${s.step_no}`;
    return `<option value="${escapeHtml(sVal)}">Step ${s.step_no}: ${escapeHtml(s.name)}</option>`;
  }).join('')}
        </select>
      </div>

      <div class="exp-filter-cell">
        <label for="expFilterProject">Project Selection</label>
        <select id="expFilterProject" onchange="onExpProjectSelectChange()">
          <option value="ALL">All Projects (${expandedProjectsCache.length})</option>
          ${expandedProjectsCache.map(p => `<option value="${p.id}">${escapeHtml(p.project_name)}</option>`).join('')}
        </select>
      </div>

      <div class="exp-filter-cell">
        <label for="expFilterTimeline">Timeline</label>
        <select id="expFilterTimeline" onchange="filterExpandedTable()">
          <option value="ALL">All Timelines</option>
          ${timelines.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
        </select>
      </div>

      <div class="exp-filter-actions">
        <button type="button" class="btn-primary" id="btnExpViewAction" onclick="handleExpandedViewProjectClick()" style="height: 32px; padding: 0 14px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 5px;" title="View Phase/Step and Sub-step execution breakdown for selected project">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          <span>View</span>
        </button>
        <button type="button" class="btn-secondary" onclick="resetExpandedTableFilters()" style="height: 32px; padding: 0 12px; font-size: 12px;" title="Reset filters">
          Reset
        </button>
      </div>
    </div>

    <!-- Scrollable Full Width Table Wrapper -->
    <div class="expanded-table-scroll-wrap">
      <table class="pmis-table" id="expandedProjectsTable">
        <thead>
          <tr>
            <th style="width: 50px; text-align: center;">Sl. No</th>
            <th style="width: 120px;">Name of District</th>
            <th style="width: 140px;">Name of the ULB</th>
            <th style="width: 170px;">Name of the Project</th>
            <th style="width: 170px;">Type of the Project</th>
            <th style="width: 125px;">Current Status</th>
            <th style="width: 115px;">Progress (%)</th>
            <th style="width: 130px;">Timeline</th>
            <th style="width: 140px;">Remarks</th>
            <th style="width: 110px; text-align: center;">Action</th>
          </tr>
        </thead>
        <tbody id="expandedTableBody">
          <!-- Rendered by filterExpandedTable -->
        </tbody>
      </table>
    </div>
  `;

  onExpDistrictChange();
  filterExpandedTable();
}

function onExpDistrictChange() {
  const dist = document.getElementById('expFilterDistrict') ? document.getElementById('expFilterDistrict').value : 'ALL';
  const ulbSelect = document.getElementById('expFilterUlb');
  if (!ulbSelect) return;

  const currentUlb = ulbSelect.value;
  let ulbs = [];
  if (dist === 'ALL') {
    ulbs = [...new Set(expandedProjectsCache.map(p => p.ulb).filter(Boolean))].sort();
  } else {
    ulbs = [...new Set(expandedProjectsCache.filter(p => p.district === dist).map(p => p.ulb).filter(Boolean))].sort();
  }

  ulbSelect.innerHTML = '<option value="ALL">All ULBs</option>' + ulbs.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');
  if (ulbs.includes(currentUlb)) {
    ulbSelect.value = currentUlb;
  }
  filterExpandedTable();
}

function onExpProjectSelectChange() {
  filterExpandedTable();
}

function resetExpandedTableFilters() {
  if (document.getElementById('expFilterDistrict')) document.getElementById('expFilterDistrict').value = 'ALL';
  onExpDistrictChange();
  if (document.getElementById('expFilterUlb')) document.getElementById('expFilterUlb').value = 'ALL';
  if (document.getElementById('expFilterType')) document.getElementById('expFilterType').value = 'ALL';
  if (document.getElementById('expFilterStatus')) document.getElementById('expFilterStatus').value = 'ALL';
  if (document.getElementById('expFilterPhase')) document.getElementById('expFilterPhase').value = 'ALL';
  if (document.getElementById('expFilterProject')) document.getElementById('expFilterProject').value = 'ALL';
  if (document.getElementById('expFilterTimeline')) document.getElementById('expFilterTimeline').value = 'ALL';
  filterExpandedTable();
}

function filterExpandedTable() {
  const dist = document.getElementById('expFilterDistrict') ? document.getElementById('expFilterDistrict').value : 'ALL';
  const ulb = document.getElementById('expFilterUlb') ? document.getElementById('expFilterUlb').value : 'ALL';
  const typeName = document.getElementById('expFilterType') ? document.getElementById('expFilterType').value : 'ALL';
  const projId = document.getElementById('expFilterProject') ? document.getElementById('expFilterProject').value : 'ALL';
  const timeline = document.getElementById('expFilterTimeline') ? document.getElementById('expFilterTimeline').value : 'ALL';
  const statusVal = document.getElementById('expFilterStatus') ? document.getElementById('expFilterStatus').value : 'ALL';
  const phaseVal = document.getElementById('expFilterPhase') ? document.getElementById('expFilterPhase').value : 'ALL';

  const default9Steps = [
    { step_no: 1, step_code: 'STEP_1', name: 'Initial Site Assessment & Site Visit' },
    { step_no: 2, step_code: 'STEP_2', name: 'Survey, Investigation & Site Analysis' },
    { step_no: 3, step_code: 'STEP_3', name: 'Conceptual Planning & Budget Estimation' },
    { step_no: 4, step_code: 'STEP_4', name: 'Architectural Planning, Final Drawings & 3D Modelling' },
    { step_no: 5, step_code: 'STEP_5', name: 'Structural Design & Technical Vetting' },
    { step_no: 6, step_code: 'STEP_6', name: 'MEP Engineering & Statutory Departmental Approvals' },
    { step_no: 7, step_code: 'STEP_7', name: 'DPR Preparation & Submission to Executive Officer (EO)' },
    { step_no: 8, step_code: 'STEP_8', name: 'DPR Review, Institutional & Government Approval' },
    { step_no: 9, step_code: 'STEP_9', name: 'Tender Documentation, Working Drawings & Tender Assistance' }
  ];
  const stepsList = (lifecycle7StepsCache && lifecycle7StepsCache.length > 0) ? lifecycle7StepsCache : default9Steps;

  let filtered = expandedProjectsCache.filter(p => {
    if (dist !== 'ALL' && p.district !== dist) return false;
    if (ulb !== 'ALL' && p.ulb !== ulb) return false;
    if (typeName !== 'ALL' && p.project_type_name !== typeName) return false;
    if (projId !== 'ALL' && String(p.id) !== String(projId)) return false;
    if (timeline !== 'ALL' && (!p.timeline || !p.timeline.includes(timeline))) return false;

    // Status Filter Check
    if (statusVal !== 'ALL') {
      const pct = parseFloat(p.progress_pct || 0);
      const st = (p.current_status || '').toLowerCase();
      const cat = (p.status_category || '').toUpperCase();
      const isComp = pct >= 100 || cat === 'COMPLETED' || st.includes('completed') || st.includes('approved') || st.includes('finish') || st.includes('inaugurat');
      const isYet = !isComp && (pct === 0 || cat === 'NOT_STARTED' || cat === 'DELAYED' || st.includes('not start') || st.includes('yet to start') || st.includes('delay') || st.includes('block') || st.includes('halt') || st.includes('on hold'));
      const isInProg = !isComp && !isYet;

      if (statusVal === 'COMPLETED' && !isComp) return false;
      if (statusVal === 'IN_PROGRESS' && !isInProg) return false;
      if (statusVal === 'YET_TO_START' && !isYet) return false;
    }

    // Lifecycle Phase / Steps Filter Check
    if (phaseVal !== 'ALL') {
      const activeStep = getProjectActiveStep(p, stepsList);
      if (!activeStep) return false;
      const sCode = String(activeStep.step_code || activeStep.id || '').toUpperCase();
      const sNo = String(activeStep.step_no);
      const targetVal = String(phaseVal).toUpperCase();
      if (sCode !== targetVal && sNo !== targetVal) return false;
    }

    return true;
  });

  // Update candidate projects in Project dropdown if ALL is selected
  const projSelect = document.getElementById('expFilterProject');
  if (projSelect && projId === 'ALL') {
    const candidateProjects = expandedProjectsCache.filter(p => {
      if (dist !== 'ALL' && p.district !== dist) return false;
      if (ulb !== 'ALL' && p.ulb !== ulb) return false;
      if (typeName !== 'ALL' && p.project_type_name !== typeName) return false;
      if (statusVal !== 'ALL') {
        const pct = parseFloat(p.progress_pct || 0);
        const st = (p.current_status || '').toLowerCase();
        const cat = (p.status_category || '').toUpperCase();
        const isComp = pct >= 100 || cat === 'COMPLETED' || st.includes('completed') || st.includes('approved') || st.includes('finish') || st.includes('inaugurat');
        const isYet = !isComp && (pct === 0 || cat === 'NOT_STARTED' || cat === 'DELAYED' || st.includes('not start') || st.includes('yet to start') || st.includes('delay') || st.includes('block') || st.includes('halt') || st.includes('on hold'));
        const isInProg = !isComp && !isYet;
        if (statusVal === 'COMPLETED' && !isComp) return false;
        if (statusVal === 'IN_PROGRESS' && !isInProg) return false;
        if (statusVal === 'YET_TO_START' && !isYet) return false;
      }
      if (phaseVal !== 'ALL') {
        const activeStep = getProjectActiveStep(p, stepsList);
        if (!activeStep) return false;
        const sCode = String(activeStep.step_code || activeStep.id || '').toUpperCase();
        const sNo = String(activeStep.step_no);
        const targetVal = String(phaseVal).toUpperCase();
        if (sCode !== targetVal && sNo !== targetVal) return false;
      }
      return true;
    });
    projSelect.innerHTML = `<option value="ALL">All Projects (${candidateProjects.length})</option>` +
      candidateProjects.map(p => `<option value="${p.id}">${escapeHtml(p.project_name)}</option>`).join('');
  }

  const tbody = document.getElementById('expandedTableBody');
  if (!tbody) return;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding: 40px; color: #64748b;">No projects found matching the selected filter criteria.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((p, idx) => {
    const pct = parseFloat(p.progress_pct || 0);
    const st = (p.current_status || '').toLowerCase();
    const cat = (p.status_category || '').toUpperCase();
    const isCompleted = pct >= 100 || cat === 'COMPLETED' || st.includes('completed') || st.includes('approved') || st.includes('finish') || st.includes('inaugurat');
    const isYetToStart = !isCompleted && (pct === 0 || cat === 'NOT_STARTED' || cat === 'DELAYED' || st.includes('not start') || st.includes('yet to start') || st.includes('delay') || st.includes('block') || st.includes('halt') || st.includes('on hold'));

    // Progress Bar & Percentage text colors:
    // Completed -> Green (#10b981 / #16a34a)
    // In-Progress -> Amber Yellow (#f59e0b / #b45309)
    // Yet to Start -> Red (#ef4444 / #dc2626)
    let barColor = '#f59e0b';
    let pctTextColor = '#b45309';
    if (isCompleted) {
      barColor = '#10b981';
      pctTextColor = '#16a34a';
    } else if (isYetToStart) {
      barColor = '#ef4444';
      pctTextColor = '#dc2626';
    }

    const badgeHtml = renderStatusPill(p.current_status);
    return `
      <tr data-project-id="${p.id}">
        <td style="font-weight:600; text-align:center;">${idx + 1}</td>
        <td><strong>${escapeHtml(p.district)}</strong></td>
        <td>${escapeHtml(p.ulb)}</td>
        <td style="font-weight:600; color: #0b1f3a;">${escapeHtml(p.project_name)}</td>
        <td><span style="font-size:11.5px; background:#f1f5f9; padding:2px 7px; border-radius:4px; border:1px solid #e2e8f0;">${escapeHtml(p.project_type_name)}</span></td>
        <td>${badgeHtml}</td>
        <td>
          <div style="display:flex; align-items:center; gap:6px;">
            <div style="flex:1; height:6px; background:#e2e8f0; border-radius:3px; overflow:hidden;">
              <div style="width:${pct}%; height:100%; background:${barColor}; transition: width 0.3s ease;"></div>
            </div>
            <strong style="font-size:11px; min-width:32px; color:${pctTextColor};">${pct.toFixed(1)}%</strong>
          </div>
        </td>
        <td><span style="font-size:12px; color:#475569;">${escapeHtml(p.timeline || 'N/A')}</span></td>
        <td style="font-size:12px; color:#64748b;">${escapeHtml(p.remarks || '-')}</td>
        <td style="text-align:center;">
          <button type="button" class="btn-action-view-steps" onclick="openProjectStepDetailsModal(${p.id})">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            <span>View Steps</span>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function handleExpandedViewProjectClick() {
  const projSelect = document.getElementById('expFilterProject');
  const projId = projSelect ? projSelect.value : 'ALL';

  if (projId && projId !== 'ALL') {
    openProjectStepDetailsModal(parseInt(projId, 10));
    return;
  }

  const visibleRows = document.querySelectorAll('#expandedTableBody tr[data-project-id]');
  if (visibleRows.length === 1) {
    const singleId = visibleRows[0].getAttribute('data-project-id');
    openProjectStepDetailsModal(parseInt(singleId, 10));
  } else {
    showToast('Please select a specific project from the "Project Selection" dropdown, or click "View Steps" on any project below.', 'info');
  }
}

// ----------------- PROJECT PHASE / STEP & SUB-STEP DETAILS MODAL -----------------

function openProjectStepDetailsModal(projectId) {
  const modal = document.getElementById('projectStepDetailsModal');
  const body = document.getElementById('projectStepDetailsModalBody');
  const title = document.getElementById('stepDetailsModalProjectName');
  const sub = document.getElementById('stepDetailsModalProjectSub');
  const badge = document.getElementById('stepDetailsModalLiveStatusBadge');
  const summary = document.getElementById('stepDetailsProgressSummary');

  if (!body) return;
  body.innerHTML = `<div style="text-align:center; padding: 40px; color: #64748b;">Loading step &amp; sub-step execution breakdown...</div>`;
  openModal('projectStepDetailsModal');

  fetch(`/api/projects/${projectId}`)
    .then(res => {
      if (!res.ok) throw new Error('Could not fetch project details');
      return res.json();
    })
    .then(proj => {
      if (title) title.innerText = proj.project_name;
      if (sub) sub.innerText = `${proj.district} • ${proj.ulb} (${proj.project_type_name || 'Project'}) • Timeline: ${proj.timeline || 'N/A'}`;
      if (badge) {
        badge.innerText = proj.current_status || 'Yet to Start';
        const stLower = (proj.current_status || '').toLowerCase();
        if (stLower.includes('complete')) {
          badge.style.background = '#ecfdf5'; badge.style.color = '#065f46'; badge.style.borderColor = '#a7f3d0';
        } else if (stLower.includes('progress')) {
          badge.style.background = '#e0f2fe'; badge.style.color = '#0369a1'; badge.style.borderColor = '#bae6fd';
        } else {
          badge.style.background = '#f1f5f9'; badge.style.color = '#64748b'; badge.style.borderColor = '#cbd5e1';
        }
      }
      if (summary) {
        summary.innerHTML = `Physical Execution Progress: <strong>${parseFloat(proj.progress_pct || 0).toFixed(1)}%</strong>`;
      }

      // Fetch type-wise steps & substeps hierarchy
      fetch(`/api/masters/project-types/${proj.project_type_id}/substeps`)
        .then(res => res.json())
        .then(typeData => {
          renderProjectStepDetailsTree(proj, typeData.steps || []);
        })
        .catch(err => {
          console.error(err);
          body.innerHTML = `<div style="padding: 24px; color: #ef4444; text-align: center;">Could not load lifecycle steps for this project type.</div>`;
        });
    })
    .catch(err => {
      console.error(err);
      body.innerHTML = `<div style="padding: 24px; color: #ef4444; text-align: center;">Failed to load project details: ${err.message}</div>`;
    });
}

function parseSubstepStatesClient(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && raw !== null) return raw;
  const s = String(raw).trim();
  if (s.startsWith('{') && s.endsWith('}')) {
    try {
      return JSON.parse(s);
    } catch (e) { }
  }
  const states = {};
  s.split(',').forEach(item => {
    const t = item.trim();
    if (!t) return;
    if (t.includes(':')) {
      const parts = t.split(':');
      states[parts[0].trim().toUpperCase()] = parts[1].trim().toUpperCase();
    } else {
      states[t.toUpperCase()] = 'COMPLETED';
    }
  });
  return states;
}

function renderProjectStepDetailsTree(proj, steps) {
  const body = document.getElementById('projectStepDetailsModalBody');
  if (!body) return;

  if (!steps || steps.length === 0) {
    body.innerHTML = `<div style="padding: 30px; text-align:center; color:#64748b;">No lifecycle steps or sub-steps configured for <strong>${escapeHtml(proj.project_type_name)}</strong>.<br/><br/>Configure them in <strong>Master Management &gt; Step Master</strong>.</div>`;
    return;
  }

  const clientStates = parseSubstepStatesClient(proj.completed_substeps || proj.substep_states);
  const curProg = parseFloat(proj.progress_pct || 0);

  let html = `
    <!-- Overall Progress Banner -->
    <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:14px 16px; margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <span style="font-size:12px; font-weight:700; color:#1e293b; text-transform:uppercase; letter-spacing:0.5px;">Current Execution Status</span>
        <span style="font-size:13px; font-weight:700; color:${curProg >= 100 ? '#16a34a' : (curProg > 0 ? '#0284c7' : '#64748b')};">${curProg.toFixed(1)}% Completed</span>
      </div>
      <div style="width:100%; height:8px; background:#e2e8f0; border-radius:4px; overflow:hidden;">
        <div style="width:${curProg}%; height:100%; background:${curProg >= 100 ? '#10b981' : (curProg > 0 ? '#0284c7' : '#94a3b8')}; transition:width 0.3s;"></div>
      </div>
    </div>
  `;

  steps.forEach(s => {
    const substeps = s.substeps || [];
    let completedCount = 0;
    let earnedWeight = 0.0;

    substeps.forEach(ss => {
      const st = (clientStates[ss.substep_code.toUpperCase()] || 'NOT_STARTED').toUpperCase();
      if (st === 'COMPLETED') {
        completedCount++;
        earnedWeight += parseFloat(ss.weight || 0);
      }
    });

    const isStepFullyDone = substeps.length > 0 && completedCount === substeps.length;
    const isStepStarted = completedCount > 0 || substeps.some(ss => (clientStates[ss.substep_code.toUpperCase()] || '').toUpperCase() === 'IN_PROGRESS');

    let stepBadgeHtml = '';
    if (isStepFullyDone) {
      stepBadgeHtml = `<span style="font-size:11px; font-weight:700; padding:3px 9px; border-radius:12px; background:#ecfdf5; color:#065f46; border:1px solid #a7f3d0;">✓ Phase / Step Completed</span>`;
    } else if (isStepStarted) {
      stepBadgeHtml = `<span style="font-size:11px; font-weight:700; padding:3px 9px; border-radius:12px; background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd;">⏳ Phase / Step In-Progress</span>`;
    } else {
      stepBadgeHtml = `<span style="font-size:11px; font-weight:600; padding:3px 9px; border-radius:12px; background:#f1f5f9; color:#64748b; border:1px solid #cbd5e1;">⚪ Yet to Start</span>`;
    }

    html += `
      <div class="step-phase-detail-card">
        <div class="step-phase-detail-header">
          <div>
            <strong style="font-size:13px; color:#0f172a;">Step ${s.step_no} (${escapeHtml(s.step_code)}): ${escapeHtml(s.step_name)}</strong>
            <span style="font-size:11.5px; color:#64748b; margin-left:8px;">[Weight: ${parseFloat(s.weight).toFixed(1)}%]</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:11px; color:#0369a1; font-weight:600;">Earned: ${earnedWeight.toFixed(1)}%</span>
            ${stepBadgeHtml}
          </div>
        </div>

        <div class="substeps-grid-container">
          ${substeps.length === 0 ? `<div style="grid-column: 1/-1; font-size:11.5px; color:#94a3b8; font-style:italic;">No sub-steps configured under this major step.</div>` : ''}
          ${substeps.map(ss => {
      const ssState = (clientStates[ss.substep_code.toUpperCase()] || 'NOT_STARTED').toUpperCase();
      let ssBadge = '';
      let cardBorder = '#e2e8f0';
      let cardBg = '#ffffff';

      if (ssState === 'COMPLETED') {
        ssBadge = `<span style="font-size:11px; font-weight:700; color:#065f46; background:#ecfdf5; padding:3px 8px; border-radius:6px; border:1px solid #a7f3d0;">✓ Completed (${parseFloat(ss.weight).toFixed(1)}%)</span>`;
        cardBorder = '#a7f3d0';
        cardBg = '#fcfdfd';
      } else if (ssState === 'IN_PROGRESS') {
        ssBadge = `<span style="font-size:11px; font-weight:700; color:#0369a1; background:#e0f2fe; padding:3px 8px; border-radius:6px; border:1px solid #bae6fd;">⏳ In-Progress (0.0%)</span>`;
        cardBorder = '#bae6fd';
        cardBg = '#fbfdff';
      } else {
        ssBadge = `<span style="font-size:11px; font-weight:600; color:#64748b; background:#f1f5f9; padding:3px 8px; border-radius:6px; border:1px solid #cbd5e1;">⚪ Yet to Start</span>`;
      }

      return `
              <div class="substep-status-chip" style="border-color:${cardBorder}; background:${cardBg};">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong style="font-size:12px; color:#0f172a;">${escapeHtml(ss.substep_code)}</strong>
                  <span style="font-size:10.5px; font-weight:700; color:#64748b;">${parseFloat(ss.weight).toFixed(1)}% Weight</span>
                </div>
                <div style="font-size:12px; color:#334155; margin:3px 0 6px;">${escapeHtml(ss.substep_name)}</div>
                <div style="display:flex; justify-content:flex-end;">
                  ${ssBadge}
                </div>
              </div>
            `;
    }).join('')}
        </div>
      </div>
    `;
  });

  body.innerHTML = html;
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

// Safe JS string literal for use inside a double-quoted inline HTML attribute (onclick="fn(jsArg(x))").
// Handles apostrophes, quotes, backslashes and < > & in names.
function jsArg(value) {
  return escapeHtml(JSON.stringify(value == null ? '' : String(value)));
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

// ----------------- 4-PHASE FINANCIAL PROGRESS UPDATE WORKSPACE -----------------

let financialProjectsCache = [];
let currentFinancialPhase = 'projected';
let finEmcEntryMode = 'amount';

const FIN_UNIT_MULTIPLIERS = { cr: 10000000, lakh: 100000, inr: 1 };

function parseAmountWithUnit(rawValue, selectedUnit) {
  const cleaned = String(rawValue == null ? '' : rawValue).replace(/[,₹\s]/g, '').replace(/^rs\.?/i, '');
  if (!cleaned) return { valid: true, empty: true, rupees: 0, unit: selectedUnit || 'inr' };
  const match = cleaned.match(/^([+-]?\d+(?:\.\d+)?)(cr|crore|crores|lakh|lakhs|lac|lacs|l|k|thousand)?$/i);
  if (!match) return { valid: false, empty: false, rupees: 0, unit: selectedUnit || 'inr' };
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num) || num < 0) return { valid: false, empty: false, rupees: 0, unit: selectedUnit || 'inr' };
  const suffix = (match[2] || '').toLowerCase();
  let unit = selectedUnit || 'inr';
  let mult = FIN_UNIT_MULTIPLIERS[unit] || 1;
  if (suffix.startsWith('cr')) { unit = 'cr'; mult = 10000000; }
  else if (suffix.startsWith('l')) { unit = 'lakh'; mult = 100000; }
  else if (suffix === 'k' || suffix === 'thousand') { unit = 'inr'; mult = 1000; }
  return { valid: true, empty: false, rupees: Math.round(num * mult * 100) / 100, unit };
}

function splitRupeesToUnit(rupeesVal, defaultUnit) {
  const val = Number(rupeesVal || 0);
  if (!val || val <= 0) return { display: '', unit: defaultUnit || 'inr' };
  if (val >= 10000000) {
    return { display: String(Math.round((val / 10000000) * 1000000) / 1000000), unit: 'cr' };
  }
  if (val >= 100000) {
    return { display: String(Math.round((val / 100000) * 1000000) / 1000000), unit: 'lakh' };
  }
  return { display: String(Math.round(val * 100) / 100), unit: 'inr' };
}

const FIN_PHASE_META = {
  projected: {
    key: 'projected',
    badge: 'Projected Phase',
    pillClass: 'fin-phase-pill-projected',
    tableLabel: 'All Projects — Projected Phase',
    dprCol: 'Projected DPR Cost',
    revCol: 'EMC Projected Revenue',
    dprLabel: 'Enter Projected DPR Cost (Excluding GST) <span style="color:#ef4444;">*</span>',
    revLabel: 'Enter EMC Projected Revenue <span style="color:#ef4444;">*</span>',
    pctLabel: 'Enter EMC Projected Revenue % <span style="color:#ef4444;">*</span>',
    resultLabel: 'EMC Projected Revenue',
    saveLabel: 'Save / Update Projected',
    endpoint: 'projected-financial'
  },
  submitted: {
    key: 'submitted',
    badge: 'Submitted Phase',
    pillClass: 'fin-phase-pill-submitted',
    tableLabel: 'All Projects — Submitted Phase',
    dprCol: 'Submitted DPR Cost',
    revCol: 'Submitted EMC Revenue',
    dprLabel: 'Enter Submitted DPR Cost (Excluding GST) <span style="color:#ef4444;">*</span>',
    revLabel: 'Enter Submitted EMC Revenue <span style="color:#ef4444;">*</span>',
    pctLabel: 'Enter Submitted EMC Revenue % <span style="color:#ef4444;">*</span>',
    resultLabel: 'Submitted EMC Revenue',
    saveLabel: 'Save / Update Submitted',
    endpoint: 'submitted-financial'
  },
  approved: {
    key: 'approved',
    badge: 'Approved Phase',
    pillClass: 'fin-phase-pill-approved',
    tableLabel: 'All Projects — Approved Phase',
    dprCol: 'Approved DPR Cost',
    revCol: 'Approved EMC Revenue',
    dprLabel: 'Enter Approved DPR Cost (Excluding GST) <span style="color:#ef4444;">*</span>',
    revLabel: 'Enter Approved EMC Revenue <span style="color:#ef4444;">*</span>',
    pctLabel: 'Enter Approved EMC Revenue % <span style="color:#ef4444;">*</span>',
    resultLabel: 'Approved EMC Revenue',
    saveLabel: 'Save / Update Approved',
    endpoint: 'approved-financial'
  },
  billing: {
    key: 'billing',
    badge: 'Billing Phase',
    pillClass: 'fin-phase-pill-billing',
    tableLabel: 'All Projects — Billing Phase',
    saveLabel: 'Save / Update Billing',
    endpoint: 'billing-financial'
  }
};

function finIsApprovedProject(p) {
  if (!p) return false;
  const st = (p.current_status || '').toLowerCase();
  const prog = Number(p.progress_pct || 0);
  const isComp = st.includes('approved') || st.includes('complete') || prog >= 100;
  return isComp || Number(p.approved_dpr_cost) > 0 || Number(p.approved_billing_cost) > 0 || Number(p.bill_claimed) > 0;
}

function getPhaseFinancialValues(p, phase) {
  if (!p) return { dpr: 0, pct: 0, rev: 0, claimed: 0, received: 0, balance: 0, entered: false };
  if (phase === 'projected') {
    const pDpr = Number(p.projected_dpr_cost || 0);
    const pPctRaw = Number(p.projected_billing_pct || 0);
    const pRevRaw = Number(p.projected_billing_cost || 0);
    const legDpr = Number(p.dpr_cost || 0);
    const dpr = pDpr > 0 ? pDpr : legDpr;
    let rev = 0;
    if (pRevRaw > 0) {
      rev = pRevRaw;
    } else if (pDpr > 0 && pPctRaw > 0) {
      rev = Math.round(pDpr * (pPctRaw / 100) * 100) / 100;
    } else if (legDpr > 0) {
      rev = Number(p.billing_cost || 0) > 0
        ? Number(p.billing_cost)
        : Math.round(legDpr * (Number(p.billing_pct || 0) / 100) * 100) / 100;
    }
    const pct = pPctRaw > 0
      ? pPctRaw
      : (dpr > 0 && rev > 0 ? Math.round((rev / dpr) * 10000) / 100 : (legDpr > 0 ? Number(p.billing_pct || 0) : 0));
    return { dpr, pct, rev, entered: dpr > 0 || rev > 0 };
  }
  if (phase === 'submitted') {
    const dpr = Number(p.submitted_dpr_cost || 0);
    const pctRaw = Number(p.submitted_billing_pct || 0);
    const revRaw = Number(p.submitted_billing_cost || 0);
    const rev = revRaw > 0 ? revRaw : (dpr > 0 && pctRaw > 0 ? Math.round(dpr * (pctRaw / 100) * 100) / 100 : 0);
    const pct = pctRaw > 0 ? pctRaw : (dpr > 0 && rev > 0 ? Math.round((rev / dpr) * 10000) / 100 : 0);
    return { dpr, pct, rev, entered: dpr > 0 || rev > 0 };
  }
  if (phase === 'approved') {
    const aDpr = Number(p.approved_dpr_cost || 0);
    const aPctRaw = Number(p.approved_billing_pct || 0);
    const aRevRaw = Number(p.approved_billing_cost || 0);
    const legDpr = Number(p.dpr_cost || 0);
    const isApp = finIsApprovedProject(p);
    const dpr = aDpr > 0 ? aDpr : (isApp ? legDpr : 0);
    let rev = 0;
    if (aRevRaw > 0) {
      rev = aRevRaw;
    } else if (aDpr > 0 && aPctRaw > 0) {
      rev = Math.round(aDpr * (aPctRaw / 100) * 100) / 100;
    } else if (isApp && legDpr > 0) {
      rev = Number(p.billing_cost || 0);
    }
    const pct = aPctRaw > 0
      ? aPctRaw
      : (dpr > 0 && rev > 0 ? Math.round((rev / dpr) * 10000) / 100 : (isApp && legDpr > 0 ? Number(p.billing_pct || 0) : 0));
    return { dpr, pct, rev, entered: aDpr > 0 || aRevRaw > 0 || (isApp && legDpr > 0) };
  }
  const claimed = Number(p.bill_claimed || 0);
  const received = Number(p.received_from_ulb || 0);
  const balance = Math.round((claimed - received) * 100) / 100;
  return { claimed, received, balance, entered: claimed > 0 || received > 0 };
}

function initFinancialProgressUpdateView() {
  fetchProjectsForFinancials().then(() => {
    populateFinPhaseFilterOptions();
    updateFinPhaseCardTotals();
    switchFinancialPhaseTab(currentFinancialPhase || 'projected', true);
  });
}

function fetchProjectsForFinancials() {
  return fetch('/api/projects')
    .then(res => {
      if (!res.ok) throw new Error('Failed to load projects');
      return res.json();
    })
    .then(data => {
      financialProjectsCache = data || [];
      allProjectsCache = data || [];
    })
    .catch(err => {
      console.error('Error fetching projects for financials:', err);
      financialProjectsCache = allProjectsCache || [];
    });
}

function switchFinancialPhaseTab(phase, preserveEdit) {
  if (!FIN_PHASE_META[phase]) phase = 'projected';
  currentFinancialPhase = phase;
  const meta = FIN_PHASE_META[phase];

  ['projected', 'submitted', 'approved', 'billing'].forEach(k => {
    const card = document.getElementById(`finPhaseTabCard_${k}`);
    if (card) card.classList.toggle('active', k === phase);
  });

  if (!preserveEdit) {
    closeFinPhaseEditForm();
  }

  const titleEl = document.getElementById('finPhaseTableTitle');
  if (titleEl) titleEl.innerText = meta.tableLabel;

  configureFinPhaseFormLabels(phase);
  renderFinPhaseProjectsTable();
}

function configureFinPhaseFormLabels(phase) {
  const meta = FIN_PHASE_META[phase] || FIN_PHASE_META.projected;
  const badgeEl = document.getElementById('finEditPhaseBadge');
  if (badgeEl) {
    badgeEl.className = `fin-phase-pill ${meta.pillClass}`;
    badgeEl.innerText = meta.badge;
  }

  const saveLbl = document.getElementById('btnSaveFinPhaseLabel');
  if (saveLbl) saveLbl.innerText = meta.saveLabel;

  const isBilling = phase === 'billing';
  const refStrip = document.getElementById('finPhaseRefStrip');
  const costSec = document.getElementById('finPhaseCostFormSection');
  const billingSec = document.getElementById('finPhaseBillingFormSection');

  if (refStrip) refStrip.style.display = isBilling ? 'grid' : 'none';
  if (costSec) costSec.style.display = isBilling ? 'none' : 'block';
  if (billingSec) billingSec.style.display = isBilling ? 'block' : 'none';

  if (!isBilling) {
    const dprLbl = document.getElementById('finPhaseDprLabel');
    const revLbl = document.getElementById('finPhaseRevLabel');
    const resLbl = document.getElementById('finPhaseCalcResultLabel');
    if (dprLbl) dprLbl.innerHTML = meta.dprLabel;
    if (revLbl) revLbl.innerHTML = finEmcEntryMode === 'pct' ? meta.pctLabel : meta.revLabel;
    if (resLbl) resLbl.innerText = meta.resultLabel;
  }
}

function setFinEmcEntryMode(mode, skipConvert) {
  if (mode !== 'amount' && mode !== 'pct') mode = 'amount';
  const prevMode = finEmcEntryMode;
  finEmcEntryMode = mode;

  const btnAmt = document.getElementById('finEmcModeBtn_amount');
  const btnPct = document.getElementById('finEmcModeBtn_pct');
  const amtWrap = document.getElementById('finPhaseRevAmountWrap');
  const pctWrap = document.getElementById('finPhasePctWrap');
  if (btnAmt) btnAmt.classList.toggle('active', mode === 'amount');
  if (btnPct) btnPct.classList.toggle('active', mode === 'pct');
  if (amtWrap) amtWrap.style.display = mode === 'amount' ? 'flex' : 'none';
  if (pctWrap) pctWrap.style.display = mode === 'pct' ? 'block' : 'none';

  if (!skipConvert && prevMode !== mode) {
    const dprParsed = parseAmountWithUnit(
      document.getElementById('finPhaseDprInput')?.value,
      document.getElementById('finPhaseDprUnit')?.value
    );
    const dpr = dprParsed.valid ? dprParsed.rupees : 0;
    if (mode === 'pct') {
      const revParsed = parseAmountWithUnit(
        document.getElementById('finPhaseRevInput')?.value,
        document.getElementById('finPhaseRevUnit')?.value
      );
      const rev = revParsed.valid ? revParsed.rupees : 0;
      const pctEl = document.getElementById('finPhasePctInput');
      if (pctEl && dpr > 0 && rev > 0) {
        pctEl.value = Math.round(((rev / dpr) * 100) * 10000) / 10000;
      }
    } else {
      const pct = parseFloat(document.getElementById('finPhasePctInput')?.value || '') || 0;
      if (dpr > 0 && pct > 0) {
        const rev = Math.round((dpr * (pct / 100)) * 100) / 100;
        const split = splitRupeesToUnit(rev, 'lakh');
        const revEl = document.getElementById('finPhaseRevInput');
        const unitEl = document.getElementById('finPhaseRevUnit');
        if (revEl) revEl.value = split.display;
        if (unitEl) unitEl.value = split.unit;
      }
    }
  }

  configureFinPhaseFormLabels(currentFinancialPhase);
  calculateFinPhaseLivePreview();
}

function populateFinPhaseFilterOptions() {
  const distEl = document.getElementById('finPhaseFilterDistrict');
  const typeEl = document.getElementById('finPhaseFilterType');
  if (distEl) {
    const prev = distEl.value;
    const dists = [...new Set(financialProjectsCache.map(p => (p.district || '').trim()).filter(Boolean))].sort();
    distEl.innerHTML = '<option value="">All Districts</option>' +
      dists.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
    if (prev && dists.includes(prev)) distEl.value = prev;
  }
  if (typeEl) {
    const prev = typeEl.value;
    const types = [...new Set(financialProjectsCache.map(p => (p.project_type_name || p.project_type || '').trim()).filter(Boolean))].sort();
    typeEl.innerHTML = '<option value="">All Categories</option>' +
      types.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
    if (prev && types.includes(prev)) typeEl.value = prev;
  }
  onFinPhaseDistrictChange(true);
}

function onFinPhaseDistrictChange(skipRender) {
  const distEl = document.getElementById('finPhaseFilterDistrict');
  const ulbEl = document.getElementById('finPhaseFilterUlb');
  if (ulbEl) {
    const prevUlb = ulbEl.value;
    const selDist = distEl ? distEl.value.trim().toLowerCase() : '';
    const source = selDist
      ? financialProjectsCache.filter(p => (p.district || '').trim().toLowerCase() === selDist)
      : financialProjectsCache;
    const ulbs = [...new Set(source.map(p => (p.ulb || '').trim()).filter(Boolean))].sort();
    ulbEl.innerHTML = '<option value="">All ULBs</option>' +
      ulbs.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');
    if (prevUlb && ulbs.includes(prevUlb)) ulbEl.value = prevUlb;
  }
  if (!skipRender) renderFinPhaseProjectsTable();
}

function resetFinPhaseFilters() {
  ['finPhaseFilterDistrict', 'finPhaseFilterUlb', 'finPhaseFilterType', 'finPhaseFilterEntry', 'finPhaseSearchInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  onFinPhaseDistrictChange(true);
  renderFinPhaseProjectsTable();
}

function updateFinPhaseCardTotals() {
  const totalCount = financialProjectsCache.length;
  ['projected', 'submitted', 'approved'].forEach(phase => {
    let sumDpr = 0;
    let sumRev = 0;
    let entered = 0;
    financialProjectsCache.forEach(p => {
      const v = getPhaseFinancialValues(p, phase);
      sumDpr += v.dpr;
      sumRev += v.rev;
      if (v.entered) entered += 1;
    });
    const cntEl = document.getElementById(`finCardCount_${phase}`);
    const amtEl = document.getElementById(`finCardAmount_${phase}`);
    const subEl = document.getElementById(`finCardSub_${phase}`);
    if (cntEl) cntEl.innerText = `${entered} / ${totalCount}`;
    if (amtEl) amtEl.innerText = formatInrCrLakh(sumDpr);
    if (subEl) subEl.innerText = `${phase === 'projected' ? 'EMC Projected Revenue' : 'EMC Revenue'}: ${formatInrCrLakh(sumRev)}`;
  });

  let sumClaimed = 0;
  let sumRecv = 0;
  let billEntered = 0;
  financialProjectsCache.forEach(p => {
    const v = getPhaseFinancialValues(p, 'billing');
    sumClaimed += v.claimed;
    sumRecv += v.received;
    if (v.entered) billEntered += 1;
  });
  const sumBal = Math.round((sumClaimed - sumRecv) * 100) / 100;
  const bCnt = document.getElementById('finCardCount_billing');
  const bAmt = document.getElementById('finCardAmount_billing');
  const bSub = document.getElementById('finCardSub_billing');
  if (bCnt) bCnt.innerText = `${billEntered} / ${totalCount}`;
  if (bAmt) bAmt.innerText = formatInrCrLakh(sumClaimed);
  if (bSub) bSub.innerText = `Balance: ${formatInrCrLakh(sumBal)}`;
}

function getFilteredFinPhaseProjects() {
  const distVal = (document.getElementById('finPhaseFilterDistrict')?.value || '').trim().toLowerCase();
  const ulbVal = (document.getElementById('finPhaseFilterUlb')?.value || '').trim().toLowerCase();
  const typeVal = (document.getElementById('finPhaseFilterType')?.value || '').trim().toLowerCase();
  const entryVal = (document.getElementById('finPhaseFilterEntry')?.value || '').trim().toLowerCase();
  const searchVal = (document.getElementById('finPhaseSearchInput')?.value || '').trim().toLowerCase();

  return financialProjectsCache.filter(p => {
    if (distVal && (p.district || '').trim().toLowerCase() !== distVal) return false;
    if (ulbVal && (p.ulb || '').trim().toLowerCase() !== ulbVal) return false;
    const pType = (p.project_type_name || p.project_type || '').trim().toLowerCase();
    if (typeVal && pType !== typeVal) return false;

    const vals = getPhaseFinancialValues(p, currentFinancialPhase);
    if (entryVal === 'entered' && !vals.entered) return false;
    if (entryVal === 'pending' && vals.entered) return false;

    if (searchVal) {
      const hay = `${p.project_name || p.name || ''} ${p.district || ''} ${p.ulb || ''} ${pType}`.toLowerCase();
      if (!hay.includes(searchVal)) return false;
    }
    return true;
  });
}

function renderFinPhaseProjectsTable() {
  const thead = document.getElementById('finPhaseTableHead');
  const tbody = document.getElementById('finPhaseTableBody');
  const countEl = document.getElementById('finPhaseTableCount');
  if (!thead || !tbody) return;

  const list = getFilteredFinPhaseProjects();
  if (countEl) {
    countEl.innerText = `Showing ${list.length} of ${financialProjectsCache.length} projects`;
  }

  const isBilling = currentFinancialPhase === 'billing';
  const meta = FIN_PHASE_META[currentFinancialPhase] || FIN_PHASE_META.projected;

  if (isBilling) {
    thead.innerHTML = `
      <tr>
        <th style="width: 44px; text-align: center;">SL</th>
        <th>District</th>
        <th>ULB</th>
        <th>Project Name</th>
        <th style="text-align: right;">Approved EMC Rev. (₹)</th>
        <th style="text-align: right;">Bill Claimed (₹)</th>
        <th style="text-align: right;">Received from ULB (₹)</th>
        <th style="text-align: right;">Balance Amount (₹)</th>
        <th style="text-align: center;">Entry Status</th>
        <th style="width: 82px; text-align: center;">Action</th>
      </tr>`;
  } else {
    thead.innerHTML = `
      <tr>
        <th style="width: 44px; text-align: center;">SL</th>
        <th>District</th>
        <th>ULB</th>
        <th>Project Name</th>
        <th>Category</th>
        <th style="text-align: right;">${escapeHtml(meta.dprCol)}</th>
        <th style="text-align: center;">EMC %</th>
        <th style="text-align: right;">${escapeHtml(meta.revCol)}</th>
        <th style="text-align: center;">Entry Status</th>
        <th style="width: 82px; text-align: center;">Action</th>
      </tr>`;
  }

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding: 24px; color: #64748b;">No projects match the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((p, idx) => {
    const pName = p.project_name || p.name || `Project #${p.id}`;
    const pType = p.project_type_name || p.project_type || 'Standard';
    const v = getPhaseFinancialValues(p, currentFinancialPhase);
    const entryPill = v.entered
      ? '<span class="status-badge status-badge-completed" style="font-size:10.5px; padding:2px 8px;">Entered</span>'
      : '<span class="status-badge status-badge-not-started" style="font-size:10.5px; padding:2px 8px;">Pending</span>';

    if (isBilling) {
      const appV = getPhaseFinancialValues(p, 'approved');
      const balColor = v.balance < 0 ? '#dc2626' : (v.entered ? '#16a34a' : '#64748b');
      return `
        <tr>
          <td style="text-align: center; color: #64748b; font-size: 12px;">${idx + 1}</td>
          <td><strong>${escapeHtml(p.district || '')}</strong></td>
          <td>${escapeHtml(p.ulb || '')}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(pName)}</strong></td>
          <td style="text-align: right; color: #475569; font-weight: 600;" title="${escapeHtml(formatInrCurrency(appV.rev))}">${formatInrCrLakh(appV.rev)}</td>
          <td style="text-align: right; font-weight: 700; color: #0b4ea2;" title="${escapeHtml(formatInrCurrency(v.claimed))}">${formatInrCrLakh(v.claimed)}</td>
          <td style="text-align: right; font-weight: 700; color: #166534;" title="${escapeHtml(formatInrCurrency(v.received))}">${formatInrCrLakh(v.received)}</td>
          <td style="text-align: right; font-weight: 800; color: ${balColor};" title="${escapeHtml(formatInrCurrency(v.balance))}">${formatInrCrLakh(v.balance)}</td>
          <td style="text-align: center;">${entryPill}</td>
          <td style="text-align: center;">
            <button type="button" class="btn-action-view" onclick="openFinPhaseEdit(${p.id})" style="height: 26px; padding: 0 10px; font-size: 11px;">Edit</button>
          </td>
        </tr>`;
    }

    return `
      <tr>
        <td style="text-align: center; color: #64748b; font-size: 12px;">${idx + 1}</td>
        <td><strong>${escapeHtml(p.district || '')}</strong></td>
        <td>${escapeHtml(p.ulb || '')}</td>
        <td><strong style="color: #0b1f3a;">${escapeHtml(pName)}</strong></td>
        <td style="font-size: 12px; color: #475569;">${escapeHtml(pType)}</td>
        <td style="text-align: right; font-weight: 700; color: #0f172a;" title="${escapeHtml(formatInrCurrency(v.dpr))}">${formatInrCrLakh(v.dpr)}</td>
        <td style="text-align: center; font-weight: 600; color: #2563eb;">${Number(v.pct || 0).toFixed(2)}%</td>
        <td style="text-align: right; font-weight: 700; color: #0b4ea2;" title="${escapeHtml(formatInrCurrency(v.rev))}">${formatInrCrLakh(v.rev)}</td>
        <td style="text-align: center;">${entryPill}</td>
        <td style="text-align: center;">
          <button type="button" class="btn-action-view" onclick="openFinPhaseEdit(${p.id})" style="height: 26px; padding: 0 10px; font-size: 11px;">Edit</button>
        </td>
      </tr>`;
  }).join('');
}

function openFinPhaseEdit(projectId) {
  const proj = financialProjectsCache.find(p => p.id === projectId);
  if (!proj) return;

  const card = document.getElementById('finPhaseEditCard');
  const idEl = document.getElementById('finEditProjectId');
  const nameEl = document.getElementById('finEditProjectName');
  const metaEl = document.getElementById('finEditProjectMeta');
  if (idEl) idEl.value = proj.id;

  const pName = proj.project_name || proj.name || `Project #${proj.id}`;
  const pType = proj.project_type_name || proj.project_type || 'Standard';
  if (nameEl) nameEl.innerText = pName;
  if (metaEl) metaEl.innerText = `${proj.district || 'N/A'} • ${proj.ulb || 'N/A'} • ${pType}`;

  configureFinPhaseFormLabels(currentFinancialPhase);

  if (currentFinancialPhase === 'billing') {
    const pv = getPhaseFinancialValues(proj, 'projected');
    const sv = getPhaseFinancialValues(proj, 'submitted');
    const av = getPhaseFinancialValues(proj, 'approved');

    const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.innerText = t; };
    setTxt('finRefProjDpr', formatInrCrLakh(pv.dpr));
    setTxt('finRefProjEmc', `${pv.pct.toFixed(2)}% • ${formatInrCrLakh(pv.rev)}`);
    setTxt('finRefSubDpr', formatInrCrLakh(sv.dpr));
    setTxt('finRefSubEmc', `${sv.pct.toFixed(2)}% • ${formatInrCrLakh(sv.rev)}`);
    setTxt('finRefAppDpr', formatInrCrLakh(av.dpr));
    setTxt('finRefAppEmc', `${av.pct.toFixed(2)}% • ${formatInrCrLakh(av.rev)}`);

    const claimedEl = document.getElementById('finPhaseBillClaimedInput');
    const claimedUnitEl = document.getElementById('finPhaseBillClaimedUnit');
    const recvEl = document.getElementById('finPhaseReceivedUlbInput');
    const recvUnitEl = document.getElementById('finPhaseReceivedUlbUnit');
    const lockClaimRecv = Number(proj.monthly_records_count) > 0;
    const lockMsg = lockClaimRecv ? 'This project has month-wise records. Edit Claimed / Received in Project Management.' : '';

    const claimedSplit = splitRupeesToUnit(proj.bill_claimed, 'lakh');
    const recvSplit = splitRupeesToUnit(proj.received_from_ulb, 'lakh');

    if (claimedEl) {
      claimedEl.value = claimedSplit.display;
      claimedEl.readOnly = lockClaimRecv;
      claimedEl.title = lockMsg;
      claimedEl.style.background = lockClaimRecv ? '#f1f5f9' : '';
    }
    if (claimedUnitEl) {
      claimedUnitEl.value = claimedSplit.unit;
      claimedUnitEl.disabled = lockClaimRecv;
    }
    if (recvEl) {
      recvEl.value = recvSplit.display;
      recvEl.readOnly = lockClaimRecv;
      recvEl.title = lockMsg;
      recvEl.style.background = lockClaimRecv ? '#f1f5f9' : '';
    }
    if (recvUnitEl) {
      recvUnitEl.value = recvSplit.unit;
      recvUnitEl.disabled = lockClaimRecv;
    }
  } else {
    const v = getPhaseFinancialValues(proj, currentFinancialPhase);
    const dprSplit = splitRupeesToUnit(v.dpr, 'cr');
    const revSplit = splitRupeesToUnit(v.rev, 'lakh');

    const dprEl = document.getElementById('finPhaseDprInput');
    const dprUnitEl = document.getElementById('finPhaseDprUnit');
    const revEl = document.getElementById('finPhaseRevInput');
    const revUnitEl = document.getElementById('finPhaseRevUnit');
    const pctEl = document.getElementById('finPhasePctInput');

    if (dprEl) dprEl.value = dprSplit.display;
    if (dprUnitEl) dprUnitEl.value = dprSplit.unit;
    if (revEl) revEl.value = revSplit.display;
    if (revUnitEl) revUnitEl.value = revSplit.unit;
    if (pctEl) pctEl.value = v.pct > 0 ? v.pct : '';
    setFinEmcEntryMode('amount', true);
  }

  if (card) {
    card.style.display = 'block';
    if (window.innerWidth <= 992) {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      const mainWrapper = document.querySelector('.main-wrapper');
      if (mainWrapper) {
        mainWrapper.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }
  calculateFinPhaseLivePreview();

  const focusEl = currentFinancialPhase === 'billing'
    ? document.getElementById('finPhaseBillClaimedInput')
    : document.getElementById('finPhaseDprInput');
  if (focusEl && !focusEl.readOnly) {
    setTimeout(() => focusEl.focus(), 120);
  }
}

function closeFinPhaseEditForm() {
  const card = document.getElementById('finPhaseEditCard');
  const idEl = document.getElementById('finEditProjectId');
  if (card) card.style.display = 'none';
  if (idEl) idEl.value = '';
}

function setFinConvertedHint(hintId, parsed) {
  const el = document.getElementById(hintId);
  if (!el) return;
  if (!parsed.valid) {
    el.style.color = '#dc2626';
    el.innerText = 'Enter a valid non-negative value (e.g. 92.5 or 2.5L)';
    return;
  }
  if (parsed.empty || parsed.rupees === 0) {
    el.style.color = '#64748b';
    el.innerText = 'Exact: ₹ 0.00';
    return;
  }
  el.style.color = '#0369a1';
  el.innerText = `Exact: ${formatInrCurrency(parsed.rupees)} (${numberToIndianRupeesWords(parsed.rupees)})`;
}

function calculateFinPhaseLivePreview() {
  if (currentFinancialPhase === 'billing') {
    const claimedParsed = parseAmountWithUnit(
      document.getElementById('finPhaseBillClaimedInput')?.value,
      document.getElementById('finPhaseBillClaimedUnit')?.value
    );
    const recvParsed = parseAmountWithUnit(
      document.getElementById('finPhaseReceivedUlbInput')?.value,
      document.getElementById('finPhaseReceivedUlbUnit')?.value
    );
    setFinConvertedHint('finPhaseBillClaimedHint', claimedParsed);
    setFinConvertedHint('finPhaseReceivedUlbHint', recvParsed);

    const claimed = claimedParsed.valid ? claimedParsed.rupees : 0;
    const recv = recvParsed.valid ? recvParsed.rupees : 0;
    const bal = Math.round((claimed - recv) * 100) / 100;

    const balEl = document.getElementById('finPhaseBalanceCalcResult');
    const wordsEl = document.getElementById('finPhaseBalanceWords');
    if (balEl) {
      balEl.innerText = `${formatInrCrLakh(bal)} (${formatInrCurrency(bal)})`;
      balEl.style.color = bal < 0 ? '#dc2626' : '#16a34a';
      balEl.style.background = bal < 0 ? '#fef2f2' : '#f0fdf4';
      balEl.style.borderColor = bal < 0 ? '#fecaca' : '#bbf7d0';
    }
    if (wordsEl) {
      if (bal === 0) {
        wordsEl.innerText = 'Formula: Bill Claimed − Received from ULB';
      } else {
        const prefix = bal < 0 ? 'Excess Received: ' : '';
        wordsEl.innerText = `${prefix}${numberToIndianRupeesWords(Math.abs(bal))}`;
      }
    }
    return;
  }

  const meta = FIN_PHASE_META[currentFinancialPhase] || FIN_PHASE_META.projected;
  const dprParsed = parseAmountWithUnit(
    document.getElementById('finPhaseDprInput')?.value,
    document.getElementById('finPhaseDprUnit')?.value
  );
  setFinConvertedHint('finPhaseDprHint', dprParsed);
  const dpr = dprParsed.valid ? dprParsed.rupees : 0;

  let rev = 0;
  let pct = 0;
  if (finEmcEntryMode === 'pct') {
    pct = parseFloat(document.getElementById('finPhasePctInput')?.value || '') || 0;
    rev = Math.round((dpr * (pct / 100)) * 100) / 100;
    const hintEl = document.getElementById('finPhaseRevHint');
    if (hintEl) {
      if (pct < 0 || pct > 100) {
        hintEl.style.color = '#dc2626';
        hintEl.innerText = 'EMC % must be between 0 and 100';
      } else {
        hintEl.style.color = '#0369a1';
        hintEl.innerText = `Calculated: ${formatInrCurrency(rev)} (${pct}%)`;
      }
    }
  } else {
    const revParsed = parseAmountWithUnit(
      document.getElementById('finPhaseRevInput')?.value,
      document.getElementById('finPhaseRevUnit')?.value
    );
    setFinConvertedHint('finPhaseRevHint', revParsed);
    rev = revParsed.valid ? revParsed.rupees : 0;
    pct = (dpr > 0 && rev > 0) ? Math.round(((rev / dpr) * 100) * 10000) / 10000 : 0;
  }

  const formulaEl = document.getElementById('finPhaseCalcFormulaText');
  const expEl = document.getElementById('finPhaseCalcExplanation');
  const resEl = document.getElementById('finPhaseCalcResult');
  const wordsEl = document.getElementById('finPhaseCalcWords');
  if (formulaEl) {
    formulaEl.innerText = finEmcEntryMode === 'pct'
      ? `${meta.resultLabel} = DPR Cost × (EMC % ÷ 100)`
      : `Effective EMC % = (${meta.resultLabel} ÷ DPR Cost) × 100`;
  }
  if (expEl) {
    expEl.innerText = finEmcEntryMode === 'pct'
      ? `${formatInrCrLakh(dpr)} × (${pct}% ÷ 100)`
      : `${formatInrCrLakh(rev)} ÷ ${formatInrCrLakh(dpr)} = ${pct.toFixed(2)}%`;
  }
  if (resEl) resEl.innerText = `${formatInrCrLakh(rev)} (${pct.toFixed(2)}%)`;
  if (wordsEl) wordsEl.innerText = rev > 0 ? `${formatInrCurrency(rev)} • ${numberToIndianRupeesWords(rev)}` : '';
}

function saveFinPhaseEntry() {
  const idVal = document.getElementById('finEditProjectId')?.value;
  const projectId = parseInt(idVal || '0', 10);
  if (!projectId) {
    showToast('Select a project row to edit first', 'error');
    return;
  }

  const phase = currentFinancialPhase;
  const meta = FIN_PHASE_META[phase] || FIN_PHASE_META.projected;
  let payload = {};

  if (phase === 'billing') {
    const claimedParsed = parseAmountWithUnit(
      document.getElementById('finPhaseBillClaimedInput')?.value,
      document.getElementById('finPhaseBillClaimedUnit')?.value
    );
    const recvParsed = parseAmountWithUnit(
      document.getElementById('finPhaseReceivedUlbInput')?.value,
      document.getElementById('finPhaseReceivedUlbUnit')?.value
    );
    if (!claimedParsed.valid || !recvParsed.valid) {
      showToast('Enter valid non-negative Cr / Lakhs / Rupee billing values', 'error');
      return;
    }
    payload = { bill_claimed: claimedParsed.rupees, received_from_ulb: recvParsed.rupees };
  } else {
    const dprParsed = parseAmountWithUnit(
      document.getElementById('finPhaseDprInput')?.value,
      document.getElementById('finPhaseDprUnit')?.value
    );
    if (!dprParsed.valid) {
      showToast('Enter a valid non-negative DPR cost (e.g. 92.5 Cr)', 'error');
      return;
    }
    const dpr = dprParsed.rupees;
    let rev = 0;
    let pct = 0;

    if (finEmcEntryMode === 'pct') {
      pct = parseFloat(document.getElementById('finPhasePctInput')?.value || '') || 0;
      if (pct < 0 || pct > 100) {
        showToast('Enter valid EMC % (0–100)', 'error');
        return;
      }
      rev = Math.round((dpr * (pct / 100)) * 100) / 100;
    } else {
      const revParsed = parseAmountWithUnit(
        document.getElementById('finPhaseRevInput')?.value,
        document.getElementById('finPhaseRevUnit')?.value
      );
      if (!revParsed.valid) {
        showToast(`Enter a valid non-negative ${meta.resultLabel} (e.g. 2.5 Lakhs)`, 'error');
        return;
      }
      rev = revParsed.rupees;
      pct = (dpr > 0 && rev > 0) ? Math.round(((rev / dpr) * 100) * 10000) / 10000 : 0;
    }

    if (phase === 'approved') {
      payload = { approved_dpr_cost: dpr, approved_billing_pct: pct, approved_billing_cost: rev };
    } else {
      payload = { dpr_cost: dpr, billing_pct: pct, billing_cost: rev };
    }
  }

  const btn = document.getElementById('btnSaveFinPhase');
  const lbl = document.getElementById('btnSaveFinPhaseLabel');
  if (btn) btn.disabled = true;
  if (lbl) lbl.innerText = 'Saving...';

  fetch(`/api/projects/${projectId}/${meta.endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(async res => {
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Failed to save ${meta.badge} entry`);
      }
      return res.json();
    })
    .then(updated => {
      if (updated && updated.warning) {
        showToast(updated.warning, 'info');
      } else {
        showToast(`${meta.badge} updated successfully!`, 'success');
      }
      const idx = financialProjectsCache.findIndex(p => p.id === projectId);
      if (idx !== -1) {
        financialProjectsCache[idx] = { ...financialProjectsCache[idx], ...updated };
      }
      const allIdx = (allProjectsCache || []).findIndex(p => p.id === projectId);
      if (allIdx !== -1) {
        allProjectsCache[allIdx] = { ...allProjectsCache[allIdx], ...updated };
      }
      closeFinPhaseEditForm();
      updateFinPhaseCardTotals();
      renderFinPhaseProjectsTable();
      loadControlTowerDashboard();
    })
    .catch(err => {
      console.error(err);
      showToast('Error saving financial entry: ' + err.message, 'error');
    })
    .finally(() => {
      if (btn) btn.disabled = false;
      if (lbl) lbl.innerText = meta.saveLabel;
    });
}

// ======================================================================
// KPI DETAILS DRILLDOWN MODAL ("i" INFO BUTTON ON ALL KPI CARDS)
// ======================================================================

let currentKpiModalType = null;
let currentKpiModalData = [];
let filteredKpiModalData = [];
let currentKpiModalConfig = null;

const KPI_MODAL_CONFIGS = {
  total_projects: {
    title: 'Total Projects',
    subtitle: 'All registered urban design projects across districts and ULBs',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#0284c7" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    filter: () => true,
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Project Type', 'Current Status', 'Progress', 'Estimated DPR Cost (₹)'],
    renderRow: (p, idx) => {
      const dpr = Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0));
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td><span class="type-pill">${escapeHtml(p.project_type_name || 'Urban Design')}</span></td>
          <td>${renderStatusPill(p.current_status)}</td>
          <td style="min-width: 135px;">
            <div style="display: flex; align-items: center; gap: 8px; min-width: 105px; max-width: 135px; margin: 0 auto;">
              <div style="flex: 1; height: 6px; background: #e2e8f0; border-radius: 3px; overflow: hidden; min-width: 45px;">
                <div style="height: 100%; width: ${Math.min(100, Math.max(0, p.progress_pct || 0))}%; background: ${p.progress_pct >= 100 ? '#10b981' : '#0b4ea2'};"></div>
              </div>
              <span style="font-size: 11px; font-weight: 700; color: #475569; white-space: nowrap;">${p.progress_pct || 0}%</span>
            </div>
          </td>
          <td style="text-align: right; font-weight: 600; color: #0b4ea2; white-space: nowrap;">${formatInrCurrency(dpr)}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Project Type', 'Current Status', 'Progress (%)', 'Estimated DPR Cost (INR)'],
    exportRow: (p, idx) => {
      const dpr = Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0));
      return [idx + 1, p.project_name, p.district, p.ulb, p.project_type_name || 'Urban Design', p.current_status, p.progress_pct || 0, dpr];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0)), 0);
      return {
        summaryHtml: `<span>Total Estimated DPR: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sumDpr)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumDpr)})</span>`,
        footHtml: `
          <tr>
            <td colspan="7" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Estimated DPR Cost:</td>
            <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
          </tr>
        `
      };
    }
  },

  active_projects: {
    title: 'Active Projects',
    subtitle: 'Projects currently active and in-progress across various lifecycle phases',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#16a34a"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="#ffffff"/></svg>',
    filter: (p) => {
      const st = (p.current_status || '').toLowerCase();
      const prog = Number(p.progress_pct || 0);
      const isComp = st.includes('approved') || st.includes('complete') || prog >= 100;
      const isDel = st.includes('delay') || st.includes('block') || st.includes('not start');
      return !isComp && !isDel;
    },
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Current Stage / Status', 'Progress', 'Estimated DPR Cost (₹)'],
    renderRow: (p, idx) => {
      const dpr = Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0));
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td><span class="stage-badge badge-submitted">${escapeHtml(p.current_status)}</span></td>
          <td style="min-width: 135px;">
            <div style="display: flex; align-items: center; gap: 8px; min-width: 105px; max-width: 135px; margin: 0 auto;">
              <div style="flex: 1; height: 6px; background: #e2e8f0; border-radius: 3px; overflow: hidden; min-width: 45px;">
                <div style="height: 100%; width: ${Math.min(100, Math.max(0, p.progress_pct || 0))}%; background: #2563eb;"></div>
              </div>
              <span style="font-size: 11px; font-weight: 700; color: #2563eb; white-space: nowrap;">${p.progress_pct || 0}%</span>
            </div>
          </td>
          <td style="text-align: right; font-weight: 600; color: #0b4ea2; white-space: nowrap;">${formatInrCurrency(dpr)}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Current Status', 'Progress (%)', 'Estimated DPR Cost (INR)'],
    exportRow: (p, idx) => {
      const dpr = Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0));
      return [idx + 1, p.project_name, p.district, p.ulb, p.current_status, p.progress_pct || 0, dpr];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0)), 0);
      return {
        summaryHtml: `<span>Active Projects Value: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sumDpr)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumDpr)})</span>`,
        footHtml: `
          <tr>
            <td colspan="6" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Active DPR Cost:</td>
            <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px; white-space: nowrap;">${formatInrCurrency(sumDpr)}</td>
          </tr>
        `
      };
    }
  },

  completed_projects: {
    title: 'Completed Projects',
    subtitle: 'Projects that have completed execution and achieved final approved handover',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#16a34a" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    filter: (p) => {
      const st = (p.current_status || '').toLowerCase();
      const prog = Number(p.progress_pct || 0);
      return st.includes('approved') || st.includes('complete') || prog >= 100;
    },
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Status', 'Progress', 'Approved DPR Cost (₹)'],
    renderRow: (p, idx) => {
      const dpr = Number(p.approved_dpr_cost > 0 ? p.approved_dpr_cost : (p.dpr_cost || 0));
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td><span class="stage-badge" style="background:#dcfce7; color:#15803d; border:1px solid #bbf7d0; font-weight:700;">Completed (100%)</span></td>
          <td style="text-align: center; font-weight: 700; color: #16a34a; white-space: nowrap;">100%</td>
          <td style="text-align: right; font-weight: 700; color: #16a34a; white-space: nowrap;">${formatInrCurrency(dpr)}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Status', 'Progress (%)', 'Approved DPR Cost (INR)'],
    exportRow: (p, idx) => {
      const dpr = Number(p.approved_dpr_cost > 0 ? p.approved_dpr_cost : (p.dpr_cost || 0));
      return [idx + 1, p.project_name, p.district, p.ulb, p.current_status, 100, dpr];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + Number(p.approved_dpr_cost > 0 ? p.approved_dpr_cost : (p.dpr_cost || 0)), 0);
      return {
        summaryHtml: `<span>Completed Value: <strong style="color:#16a34a; font-weight:800;">${formatInrCurrency(sumDpr)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumDpr)})</span>`,
        footHtml: `
          <tr>
            <td colspan="6" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Completed DPR Cost:</td>
            <td style="text-align: right; font-weight: 800; color: #16a34a; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
          </tr>
        `
      };
    }
  },

  delayed_projects: {
    title: 'Delayed / Blocked Projects',
    subtitle: 'Projects flagged with bottlenecks, pending site/land handovers, or delayed clearances',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#dc2626"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="1" fill="#ffffff"/></svg>',
    filter: (p) => {
      const st = (p.current_status || '').toLowerCase();
      const rem = (p.remarks || '').toLowerCase();
      return p.is_delayed || st.includes('delay') || st.includes('block') || st.includes('not start') || rem.includes('[issue') || rem.includes('delay');
    },
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Current Status', 'Delay Issue / Bottleneck', 'Progress'],
    renderRow: (p, idx) => {
      const rawIssue = p.delay_issue || p.remarks || 'Bottleneck / clearance pending';
      let catBadge = '';
      let issueText = rawIssue;
      const match = rawIssue.match(/\[Issue:\s*([^\]]+)\]\s*(.*)/i);
      if (match) {
        catBadge = `<span class="stage-badge" style="background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; font-weight:700; font-size:11px; margin-bottom:4px; display:inline-block;">${escapeHtml(match[1])}</span><br/>`;
        issueText = match[2];
      }
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td><span class="stage-badge" style="background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; font-weight:700;">${escapeHtml(p.current_status)}</span></td>
          <td style="color: #991b1b; font-size: 12px; line-height: 1.4; max-width: 340px;">
            ${catBadge}
            <span>${escapeHtml(issueText)}</span>
          </td>
          <td style="min-width: 135px;">
            <div style="display: flex; align-items: center; gap: 8px; min-width: 105px; max-width: 135px; margin: 0 auto;">
              <div style="flex: 1; height: 6px; background: #e2e8f0; border-radius: 3px; overflow: hidden; min-width: 45px;">
                <div style="height: 100%; width: ${Math.min(100, Math.max(0, p.progress_pct || 0))}%; background: #dc2626;"></div>
              </div>
              <span style="font-size: 11px; font-weight: 700; color: #dc2626; white-space: nowrap;">${p.progress_pct || 0}%</span>
            </div>
          </td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Current Status', 'Delay Issue / Bottleneck', 'Progress (%)'],
    exportRow: (p, idx) => [idx + 1, p.project_name, p.district, p.ulb, p.current_status, p.delay_issue || p.remarks || 'Pending clearance', p.progress_pct || 0],
    calcTotals: (items) => ({
      summaryHtml: `<span>Total Delayed / Blocked: <strong style="color:#dc2626; font-weight:800;">${items.length} Projects</strong></span>`,
      footHtml: ''
    })
  },

  dpr_pending: {
    title: 'DPR Approval Pending (EO / ILW Phase)',
    subtitle: 'Projects where DPR is prepared and awaiting approval at Executive Officer (EO) or ILW level',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#2563eb" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    filter: (p) => {
      if (p.dpr_pending_level) return true;
      const omitSteps = new Set((p.omitted_steps || []).map(x => String(x).toUpperCase()));
      const omitSubs = new Set((p.omitted_substeps || []).map(x => String(x).toUpperCase()));
      if (omitSteps.has('G')) return false;
      const s = p.substep_states || {};
      const g2 = omitSubs.has('G2') ? '' : (s.G2 || '').toUpperCase();
      const g3 = omitSubs.has('G3') ? 'COMPLETED' : (s.G3 || '').toUpperCase();
      const g5 = omitSubs.has('G5') ? '' : (s.G5 || '').toUpperCase();
      const g6 = omitSubs.has('G6') ? 'COMPLETED' : (s.G6 || '').toUpperCase();
      if ((g2 === 'COMPLETED' || g2 === 'IN_PROGRESS') && g3 !== 'COMPLETED' && !omitSubs.has('G3')) return true;
      if (((!omitSubs.has('G3') && g3 === 'COMPLETED') || g5 === 'COMPLETED' || g5 === 'IN_PROGRESS') && g6 !== 'COMPLETED' && !omitSubs.has('G6')) return true;
      return false;
    },
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Pending Approval Level', 'Current Status', 'Estimated DPR Cost (₹)', 'Remarks'],
    renderRow: (p, idx) => {
      const dpr = Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0));
      let level = p.dpr_pending_level;
      if (!level) {
        const s = p.substep_states || {};
        const g3 = (s.G3 || '').toUpperCase();
        level = (g3 !== 'COMPLETED') ? 'Pending at Executive Officer (EO)' : 'Pending at ILW';
      }
      const isEo = level.toLowerCase().includes('eo') || level.toLowerCase().includes('executive');
      const badgeStyle = isEo
        ? 'background: #fef3c7; color: #92400e; border: 1px solid #fde68a;'
        : 'background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;';
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td><span class="stage-badge" style="${badgeStyle} font-weight: 700;">${escapeHtml(level)}</span></td>
          <td>${renderStatusPill(p.current_status)}</td>
          <td style="text-align: right; font-weight: 600; color: #0b4ea2;">${formatInrCurrency(dpr)}</td>
          <td style="color: #64748b; font-size: 11px;">${escapeHtml(p.remarks || '-')}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Pending Approval Level', 'Current Status', 'Estimated DPR Cost (INR)', 'Remarks'],
    exportRow: (p, idx) => {
      const dpr = Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0));
      let level = p.dpr_pending_level || 'Pending at EO / ILW';
      return [idx + 1, p.project_name, p.district, p.ulb, level, p.current_status, dpr, p.remarks || ''];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + Number(p.submitted_dpr_cost > 0 ? p.submitted_dpr_cost : (p.dpr_cost || 0)), 0);
      return {
        summaryHtml: `<span>DPR Pending Projects: <strong style="color:#0b4ea2; font-weight:800;">${items.length} Projects</strong></span> &bull; <span>Total Value: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sumDpr)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumDpr)})</span>`,
        footHtml: `
          <tr>
            <td colspan="6" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Value Awaiting DPR Approval:</td>
            <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
            <td></td>
          </tr>
        `
      };
    }
  },

  estimated_dpr_cost: {
    title: 'Projected DPR Cost',
    subtitle: 'Project-wise Projected DPR values (strictly isolated from Submitted & Approved phases)',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#0b4ea2" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
    filter: (p) => getPhaseFinancialValues(p, 'projected').dpr > 0,
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Projected DPR Cost (₹)', 'Current Status', 'Progress'],
    renderRow: (p, idx) => {
      const dpr = getPhaseFinancialValues(p, 'projected').dpr;
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 700; color: #0b4ea2;">${formatInrCurrency(dpr)}</td>
          <td>${renderStatusPill(p.current_status)}</td>
          <td style="text-align: center; font-weight: 700; color: #475569;">${p.progress_pct || 0}%</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Projected DPR Cost (INR)', 'Current Status', 'Progress (%)'],
    exportRow: (p, idx) => {
      const dpr = getPhaseFinancialValues(p, 'projected').dpr;
      return [idx + 1, p.project_name, p.district, p.ulb, dpr, p.current_status, p.progress_pct || 0];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + getPhaseFinancialValues(p, 'projected').dpr, 0);
      return {
        summaryHtml: `<span>Total Projected DPR: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sumDpr)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumDpr)})</span>`,
        footHtml: `
          <tr>
            <td colspan="4" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Projected DPR Cost:</td>
            <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
            <td colspan="2"></td>
          </tr>
        `
      };
    }
  },

  projected_emc_revenue: {
    title: 'EMC Projected Revenue',
    subtitle: 'Project-wise EMC Projected Revenue (Projected DPR Cost × EMC Rate %)',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#2563eb" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
    filter: (p) => {
      const v = getPhaseFinancialValues(p, 'projected');
      return v.dpr > 0 || v.rev > 0;
    },
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Projected DPR Cost (₹)', 'EMC Rate (%)', 'EMC Projected Revenue (₹)'],
    renderRow: (p, idx) => {
      const v = getPhaseFinancialValues(p, 'projected');
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 600; color: #0f172a;">${formatInrCurrency(v.dpr)}</td>
          <td style="text-align: right; font-weight: 600; color: #64748b;">${v.pct.toFixed(2)}%</td>
          <td style="text-align: right; font-weight: 800; color: #2563eb;">${formatInrCurrency(v.rev)}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Projected DPR Cost (INR)', 'EMC Rate (%)', 'EMC Projected Revenue (INR)'],
    exportRow: (p, idx) => {
      const v = getPhaseFinancialValues(p, 'projected');
      return [idx + 1, p.project_name, p.district, p.ulb, v.dpr, v.pct.toFixed(2), v.rev];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + getPhaseFinancialValues(p, 'projected').dpr, 0);
      const sumRev = items.reduce((acc, p) => acc + getPhaseFinancialValues(p, 'projected').rev, 0);
      return {
        summaryHtml: `<span>Total EMC Projected Revenue: <strong style="color:#2563eb; font-weight:800;">${formatInrCurrency(sumRev)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumRev)})</span>`,
        footHtml: `
          <tr>
            <td colspan="4" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Summary:</td>
            <td style="text-align: right; font-weight: 700; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
            <td></td>
            <td style="text-align: right; font-weight: 800; color: #2563eb; padding: 10px 14px;">${formatInrCurrency(sumRev)}</td>
          </tr>
        `
      };
    }
  },

  completed_dpr_cost: {
    title: 'Approved DPR Cost',
    subtitle: 'Approved DPR cost (strictly isolated from Projected & Submitted phases)',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#10b981" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="16 12 12 8 8 12"/><line x1="12" y1="16" x2="12" y2="8"/></svg>',
    filter: (p) => finIsApprovedProject(p) && getPhaseFinancialValues(p, 'approved').dpr > 0,
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Approved DPR Cost (₹)', 'Current Status', 'Progress'],
    renderRow: (p, idx) => {
      const dpr = getPhaseFinancialValues(p, 'approved').dpr;
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 800; color: #0f172a;">${formatInrCurrency(dpr)}</td>
          <td>${renderStatusPill(p.current_status)}</td>
          <td style="text-align: center; font-weight: 700; color: #16a34a;">${p.progress_pct || 0}%</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Approved DPR Cost (INR)', 'Current Status', 'Progress (%)'],
    exportRow: (p, idx) => {
      const dpr = getPhaseFinancialValues(p, 'approved').dpr;
      return [idx + 1, p.project_name, p.district, p.ulb, dpr, p.current_status, p.progress_pct || 0];
    },
    calcTotals: (items) => {
      const sumDpr = items.reduce((acc, p) => acc + getPhaseFinancialValues(p, 'approved').dpr, 0);
      return {
        summaryHtml: `<span>Total Approved DPR: <strong style="color:#0f172a; font-weight:800;">${formatInrCurrency(sumDpr)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumDpr)})</span>`,
        footHtml: `
          <tr>
            <td colspan="4" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Approved DPR Cost:</td>
            <td style="text-align: right; font-weight: 800; color: #0f172a; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
            <td colspan="2"></td>
          </tr>
        `
      };
    }
  },

  billing_cost: {
    title: 'Approved EMC Revenue',
    subtitle: 'Project-wise approved EMC revenue based on Approved DPR and Approved EMC %',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#0b4ea2" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/></svg>',
    filter: (p) => finIsApprovedProject(p) && getPhaseFinancialValues(p, 'approved').rev > 0,
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Approved DPR Cost (₹)', 'EMC Rate (%)', 'Approved EMC Revenue (₹)'],
    renderRow: (p, idx) => {
      const v = getPhaseFinancialValues(p, 'approved');
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 600; color: #0f172a;">${formatInrCurrency(v.dpr)}</td>
          <td style="text-align: right; font-weight: 600; color: #64748b;">${v.pct.toFixed(2)}%</td>
          <td style="text-align: right; font-weight: 800; color: #0b4ea2;">${formatInrCurrency(v.rev)}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Approved DPR Cost (INR)', 'EMC Rate (%)', 'Approved EMC Revenue (INR)'],
    exportRow: (p, idx) => {
      const v = getPhaseFinancialValues(p, 'approved');
      return [idx + 1, p.project_name, p.district, p.ulb, v.dpr, v.pct.toFixed(2), v.rev];
    },
    calcTotals: (items) => {
      const sumBCost = items.reduce((acc, p) => acc + getPhaseFinancialValues(p, 'approved').rev, 0);
      return {
        summaryHtml: `<span>Total Approved EMC Revenue: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sumBCost)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumBCost)})</span>`,
        footHtml: `
          <tr>
            <td colspan="6" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Approved EMC Revenue:</td>
            <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px;">${formatInrCurrency(sumBCost)}</td>
          </tr>
        `
      };
    }
  },

  bill_claimed: {
    title: 'Bill Claimed (Approved Values)',
    subtitle: 'Submitted invoices and claims raised against approved project billing value',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#0b4ea2" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>',
    filter: (p) => Number(p.bill_claimed || 0) > 0,
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Approved Billing Cost (₹)', 'Bill Claimed (₹)', 'Claim Status'],
    renderRow: (p, idx) => {
      const bCost = Number(p.approved_billing_cost > 0 ? p.approved_billing_cost : (p.billing_cost || 0));
      const claimed = Number(p.bill_claimed || 0);
      const isFull = claimed >= bCost && bCost > 0;
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 600; color: #64748b;">${formatInrCurrency(bCost)}</td>
          <td style="text-align: right; font-weight: 800; color: #0b4ea2;">${formatInrCurrency(claimed)}</td>
          <td><span class="stage-badge" style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; font-weight:700;">${isFull ? '100% Claimed' : 'Claimed'}</span></td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Approved Billing Cost (INR)', 'Bill Claimed (INR)', 'Claim Status'],
    exportRow: (p, idx) => {
      const bCost = Number(p.approved_billing_cost > 0 ? p.approved_billing_cost : (p.billing_cost || 0));
      const claimed = Number(p.bill_claimed || 0);
      return [idx + 1, p.project_name, p.district, p.ulb, bCost, claimed, claimed >= bCost ? '100% Claimed' : 'Claimed'];
    },
    calcTotals: (items) => {
      const sumClaimed = items.reduce((acc, p) => acc + Number(p.bill_claimed || 0), 0);
      return {
        summaryHtml: `<span>Total Bill Claimed: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sumClaimed)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumClaimed)})</span>`,
        footHtml: `
          <tr>
            <td colspan="5" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Bill Claimed:</td>
            <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px;">${formatInrCurrency(sumClaimed)}</td>
            <td></td>
          </tr>
        `
      };
    }
  },

  received_from_ulb: {
    title: 'Received from ULB (Approved Values)',
    subtitle: 'Payments, disbursements, and fund receipts realized from Urban Local Bodies',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#16a34a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>',
    filter: (p) => Number(p.received_from_ulb || 0) > 0,
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Bill Claimed (₹)', 'Received from ULB (₹)', 'Payment Status'],
    renderRow: (p, idx) => {
      const claimed = Number(p.bill_claimed || 0);
      const recv = Number(p.received_from_ulb || 0);
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 600; color: #64748b;">${formatInrCurrency(claimed)}</td>
          <td style="text-align: right; font-weight: 800; color: #166534;">${formatInrCurrency(recv)}</td>
          <td><span class="stage-badge" style="background:#dcfce7; color:#15803d; border:1px solid #bbf7d0; font-weight:700;">Payment Realized</span></td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Bill Claimed (INR)', 'Received from ULB (INR)', 'Payment Status'],
    exportRow: (p, idx) => {
      const claimed = Number(p.bill_claimed || 0);
      const recv = Number(p.received_from_ulb || 0);
      return [idx + 1, p.project_name, p.district, p.ulb, claimed, recv, 'Payment Realized'];
    },
    calcTotals: (items) => {
      const sumRecv = items.reduce((acc, p) => acc + Number(p.received_from_ulb || 0), 0);
      return {
        summaryHtml: `<span>Total Received from ULB: <strong style="color:#166534; font-weight:800;">${formatInrCurrency(sumRecv)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(sumRecv)})</span>`,
        footHtml: `
          <tr>
            <td colspan="5" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Received from ULB:</td>
            <td style="text-align: right; font-weight: 800; color: #166534; padding: 10px 14px;">${formatInrCurrency(sumRecv)}</td>
            <td></td>
          </tr>
        `
      };
    }
  },

  balance: {
    title: 'Balance Amount (Billing)',
    subtitle: 'Outstanding balance receivable from ULBs (Bill Claimed − Received from ULB)',
    icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#16a34a" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    filter: (p) => {
      const v = getPhaseFinancialValues(p, 'billing');
      return v.entered || Math.abs(v.balance) > 0.01;
    },
    headers: ['SL', 'Project Name', 'District', 'ULB', 'Bill Claimed (₹)', 'Received from ULB (₹)', 'Balance Amount (₹)'],
    renderRow: (p, idx) => {
      const v = getPhaseFinancialValues(p, 'billing');
      return `
        <tr>
          <td style="text-align: center; color: #64748b;">${idx + 1}</td>
          <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
          <td>${escapeHtml(p.district)}</td>
          <td>${escapeHtml(p.ulb)}</td>
          <td style="text-align: right; font-weight: 600; color: #64748b; white-space: nowrap;">${formatInrCurrency(v.claimed)}</td>
          <td style="text-align: right; font-weight: 600; color: #166534; white-space: nowrap;">${formatInrCurrency(v.received)}</td>
          <td style="text-align: right; font-weight: 800; color: ${v.balance < 0 ? '#dc2626' : '#16a34a'}; white-space: nowrap;">${formatInrCurrency(v.balance)}</td>
        </tr>
      `;
    },
    exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Bill Claimed (INR)', 'Received from ULB (INR)', 'Balance Amount (INR)'],
    exportRow: (p, idx) => {
      const v = getPhaseFinancialValues(p, 'billing');
      return [idx + 1, p.project_name, p.district, p.ulb, v.claimed, v.received, v.balance];
    },
    calcTotals: (items) => {
      const sumBal = items.reduce((acc, p) => acc + getPhaseFinancialValues(p, 'billing').balance, 0);
      return {
        summaryHtml: `<span>Total Balance Amount: <strong style="color:${sumBal < 0 ? '#dc2626' : '#16a34a'}; font-weight:800;">${formatInrCurrency(sumBal)}</strong></span> <span style="font-size:11px; color:#64748b; font-style:italic;">(${numberToIndianRupeesWords(Math.abs(sumBal))})</span>`,
        footHtml: `
          <tr>
            <td colspan="6" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Balance Amount:</td>
            <td style="text-align: right; font-weight: 800; color: ${sumBal < 0 ? '#dc2626' : '#16a34a'}; padding: 10px 14px;">${formatInrCurrency(sumBal)}</td>
          </tr>
        `
      };
    }
  }
};

// ---- Dashboard Financial Progress: Submitted group modals (strictly submitted values) ----
KPI_MODAL_CONFIGS.submitted_dpr_cost = Object.assign({}, KPI_MODAL_CONFIGS.estimated_dpr_cost, {
  title: 'Submitted DPR Cost',
  subtitle: 'Project-wise DPR cost submitted for approval',
  filter: (p) => Number(p.submitted_dpr_cost) > 0,
  renderRow: (p, idx) => `
    <tr>
      <td style="text-align: center; color: #64748b;">${idx + 1}</td>
      <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
      <td>${escapeHtml(p.district)}</td>
      <td>${escapeHtml(p.ulb)}</td>
      <td style="text-align: right; font-weight: 700; color: #0b4ea2;">${formatInrCurrency(Number(p.submitted_dpr_cost || 0))}</td>
      <td>${renderStatusPill(p.current_status)}</td>
      <td style="text-align: center; font-weight: 700; color: #475569;">${p.progress_pct || 0}%</td>
    </tr>`,
  exportRow: (p, idx) => [idx + 1, p.project_name, p.district, p.ulb, Number(p.submitted_dpr_cost || 0), p.current_status, p.progress_pct || 0],
  calcTotals: (items) => {
    const sum = items.reduce((acc, p) => acc + Number(p.submitted_dpr_cost || 0), 0);
    return {
      summaryHtml: `<span>Total Submitted DPR Cost: <strong style="color:#0b4ea2; font-weight:800;">${formatInrCurrency(sum)}</strong></span>`,
      footHtml: `
        <tr>
          <td colspan="4" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Submitted DPR Cost:</td>
          <td style="text-align: right; font-weight: 800; color: #0b4ea2; padding: 10px 14px;">${formatInrCurrency(sum)}</td>
          <td colspan="2"></td>
        </tr>`
    };
  }
});
KPI_MODAL_CONFIGS.submitted_emc_revenue = Object.assign({}, KPI_MODAL_CONFIGS.projected_emc_revenue, {
  title: 'Submitted EMC Revenue',
  subtitle: 'Project-wise EMC Revenue on submitted DPR cost',
  filter: (p) => Number(p.submitted_dpr_cost) > 0 || Number(p.submitted_billing_cost) > 0,
  headers: ['SL', 'Project Name', 'District', 'ULB', 'Submitted DPR Cost (₹)', 'EMC Rate (%)', 'Submitted EMC Revenue (₹)'],
  exportHeaders: ['SL', 'Project Name', 'District', 'ULB', 'Submitted DPR Cost (INR)', 'EMC Rate (%)', 'Submitted EMC Revenue (INR)'],
  renderRow: (p, idx) => {
    const dpr = Number(p.submitted_dpr_cost || 0);
    const rev = Number(p.submitted_billing_cost || 0);
    const rate = Number(p.submitted_billing_pct || (dpr > 0 ? (rev / dpr) * 100 : 0));
    return `
    <tr>
      <td style="text-align: center; color: #64748b;">${idx + 1}</td>
      <td><strong style="color: #0b1f3a;">${escapeHtml(p.project_name)}</strong></td>
      <td>${escapeHtml(p.district)}</td>
      <td>${escapeHtml(p.ulb)}</td>
      <td style="text-align: right; font-weight: 600; color: #0f172a;">${formatInrCurrency(dpr)}</td>
      <td style="text-align: right; font-weight: 600; color: #64748b;">${rate.toFixed(2)}%</td>
      <td style="text-align: right; font-weight: 800; color: #2563eb;">${formatInrCurrency(rev)}</td>
    </tr>`;
  },
  exportRow: (p, idx) => {
    const dpr = Number(p.submitted_dpr_cost || 0);
    const rev = Number(p.submitted_billing_cost || 0);
    const rate = Number(p.submitted_billing_pct || (dpr > 0 ? (rev / dpr) * 100 : 0));
    return [idx + 1, p.project_name, p.district, p.ulb, dpr, rate.toFixed(2), rev];
  },
  calcTotals: (items) => {
    const sumDpr = items.reduce((acc, p) => acc + Number(p.submitted_dpr_cost || 0), 0);
    const sumRev = items.reduce((acc, p) => acc + Number(p.submitted_billing_cost || 0), 0);
    return {
      summaryHtml: `<span>Total Submitted EMC Revenue: <strong style="color:#2563eb; font-weight:800;">${formatInrCurrency(sumRev)}</strong></span>`,
      footHtml: `
        <tr>
          <td colspan="4" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Summary:</td>
          <td style="text-align: right; font-weight: 700; padding: 10px 14px;">${formatInrCurrency(sumDpr)}</td>
          <td></td>
          <td style="text-align: right; font-weight: 800; color: #2563eb; padding: 10px 14px;">${formatInrCurrency(sumRev)}</td>
        </tr>`
    };
  }
});



// ---- Dashboard top KPI strip: Submitted / Approved / Pending (DPR) ----
// Submitted = DPR submitted | Approved = DPR approved | Pending = submitted but not yet approved
function isDprSubmittedProject(p) { return KPI_MODAL_CONFIGS.submitted_dpr_cost.filter(p); }
function isDprApprovedProject(p) { return finIsApprovedProject(p); }
function isDprPendingProject(p) { return isDprSubmittedProject(p) && !isDprApprovedProject(p); }

KPI_MODAL_CONFIGS.submitted_projects = Object.assign({}, KPI_MODAL_CONFIGS.submitted_dpr_cost, {
  title: 'Submitted Projects',
  subtitle: 'Projects whose DPR has been submitted for approval',
  filter: isDprSubmittedProject
});
KPI_MODAL_CONFIGS.approved_projects = Object.assign({}, KPI_MODAL_CONFIGS.completed_dpr_cost, {
  title: 'Approved Projects',
  subtitle: 'Projects whose DPR is approved / sanctioned',
  filter: isDprApprovedProject
});
KPI_MODAL_CONFIGS.pending_projects = Object.assign({}, KPI_MODAL_CONFIGS.submitted_dpr_cost, {
  title: 'Pending Projects',
  subtitle: 'DPR submitted and waiting for approval',
  filter: isDprPendingProject,
  calcTotals: (items) => {
    const sum = items.reduce((acc, p) => acc + Number(p.submitted_dpr_cost || 0), 0);
    return {
      summaryHtml: `<span>Pending DPR Cost: <strong style="color:#d97706; font-weight:800;">${formatInrCurrency(sum)}</strong></span>`,
      footHtml: `
        <tr>
          <td colspan="4" style="text-align: right; font-weight: 700; padding: 10px 14px;">Total Pending DPR Cost:</td>
          <td style="text-align: right; font-weight: 800; color: #d97706; padding: 10px 14px;">${formatInrCurrency(sum)}</td>
          <td colspan="2"></td>
        </tr>`
    };
  }
});

// ---- Total Projects modal: Active / Blocked header buttons ----
let kpiModalAllData = [];
let kpiHeaderStatus = 'all';

function initKpiHeaderStatusBtns(type) {
  const wrap = document.getElementById('kpiHeaderStatusBtns');
  if (!wrap) return;
  if (type !== 'total_projects') {
    wrap.style.display = 'none';
    return;
  }
  wrap.style.display = 'inline-flex';
  const activeCnt = kpiModalAllData.filter(KPI_MODAL_CONFIGS.active_projects.filter).length;
  const blockedCnt = kpiModalAllData.filter(KPI_MODAL_CONFIGS.delayed_projects.filter).length;
  const a = document.getElementById('kpiBtnActiveCount');
  const b = document.getElementById('kpiBtnBlockedCount');
  if (a) a.innerText = activeCnt;
  if (b) b.innerText = blockedCnt;
  updateKpiHeaderStatusBtns();
}

function updateKpiHeaderStatusBtns() {
  const a = document.getElementById('kpiBtnActive');
  const b = document.getElementById('kpiBtnBlocked');
  if (a) a.classList.toggle('is-on', kpiHeaderStatus === 'active');
  if (b) b.classList.toggle('is-on', kpiHeaderStatus === 'blocked');
}

function setKpiHeaderStatus(status) {
  // clicking the selected button again goes back to all projects
  kpiHeaderStatus = (kpiHeaderStatus === status) ? 'all' : status;
  if (kpiHeaderStatus === 'active') {
    currentKpiModalData = kpiModalAllData.filter(KPI_MODAL_CONFIGS.active_projects.filter);
  } else if (kpiHeaderStatus === 'blocked') {
    currentKpiModalData = kpiModalAllData.filter(KPI_MODAL_CONFIGS.delayed_projects.filter);
  } else {
    currentKpiModalData = kpiModalAllData;
  }
  updateKpiHeaderStatusBtns();
  onKpiInfoSearchChange();
}
window.setKpiHeaderStatus = setKpiHeaderStatus;

function openKpiInfoModal(type, event) {
  if (event && event.stopPropagation) {
    event.stopPropagation();
  }

  const cfg = KPI_MODAL_CONFIGS[type];
  if (!cfg) {
    console.warn('Unknown KPI modal type:', type);
    return;
  }

  currentKpiModalType = type;
  currentKpiModalConfig = cfg;

  // Header and title
  const titleEl = document.getElementById('kpiInfoModalTitle');
  if (titleEl) titleEl.innerText = cfg.title;
  const subEl = document.getElementById('kpiInfoModalSubtitle');
  if (subEl) subEl.innerText = cfg.subtitle;
  const iconEl = document.getElementById('kpiInfoModalIcon');
  if (iconEl) iconEl.innerHTML = cfg.icon;

  // Retrieve projects dataset
  let allProjs = [];
  if (allProjectsCache && allProjectsCache.length > 0) {
    allProjs = allProjectsCache;
  } else if (window.lastDashboardData && window.lastDashboardData.projects && window.lastDashboardData.projects.length > 0) {
    allProjs = window.lastDashboardData.projects;
  }

  // Filter items
  currentKpiModalData = allProjs.filter(cfg.filter);
  kpiModalAllData = currentKpiModalData;
  kpiHeaderStatus = 'all';
  initKpiHeaderStatusBtns(type);
  filteredKpiModalData = [...currentKpiModalData];

  // Reset search box
  const searchInput = document.getElementById('kpiInfoSearchInput');
  if (searchInput) searchInput.value = '';

  renderKpiInfoTable();
  openModal('kpiInfoModal');
}

function renderKpiInfoTable() {
  const cfg = currentKpiModalConfig;
  if (!cfg) return;

  // Badge count
  const badgeEl = document.getElementById('kpiInfoModalBadge');
  if (badgeEl) {
    badgeEl.innerText = `${filteredKpiModalData.length} Projects`;
    if (filteredKpiModalData.length !== currentKpiModalData.length) {
      badgeEl.innerText = `${filteredKpiModalData.length} of ${currentKpiModalData.length} Projects`;
    }
  }

  // Header row
  const thead = document.getElementById('kpiInfoTableHead');
  if (thead) {
    thead.innerHTML = `
      <tr>
        ${cfg.headers.map((h, i) => {
      let align = 'left';
      let width = '';
      if (i === 0) { align = 'center'; width = 'width: 48px; min-width: 48px;'; }
      else if (h.includes('(₹)') || h.includes('(%)')) { align = 'right'; width = 'min-width: 130px;'; }
      else if (h.includes('Progress')) { align = 'center'; width = 'width: 140px; min-width: 130px;'; }
      else if (h.includes('Status')) { align = 'center'; width = 'min-width: 100px;'; }
      else if (h.includes('Delay') || h.includes('Bottleneck') || h.includes('Issue')) { width = 'min-width: 260px;'; }
      else if (h.includes('Project Name')) { width = 'min-width: 160px;'; }
      return `<th style="text-align: ${align}; ${width}">${escapeHtml(h)}</th>`;
    }).join('')}
      </tr>
    `;
  }

  // Table Body
  const tbody = document.getElementById('kpiInfoTableBody');
  if (tbody) {
    if (filteredKpiModalData.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="${cfg.headers.length}" style="text-align: center; padding: 40px 20px; color: #64748b;">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#94a3b8" stroke-width="1.5" style="margin-bottom: 8px;">
              <circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/>
            </svg>
            <div style="font-weight: 600; font-size: 13px;">No matching records found</div>
            <div style="font-size: 11.5px; color: #94a3b8; margin-top: 4px;">Try refining your search keyword</div>
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = filteredKpiModalData.map((p, idx) => cfg.renderRow(p, idx)).join('');
    }
  }

  // Footer & Summary
  const tfoot = document.getElementById('kpiInfoTableFoot');
  const sumStrip = document.getElementById('kpiInfoSummaryStrip');
  const totals = cfg.calcTotals ? cfg.calcTotals(filteredKpiModalData) : { summaryHtml: '', footHtml: '' };

  if (tfoot) tfoot.innerHTML = totals.footHtml || '';
  if (sumStrip) sumStrip.innerHTML = totals.summaryHtml || '';

  const noteEl = document.getElementById('kpiInfoFooterNote');
  if (noteEl) {
    noteEl.innerText = `Showing ${filteredKpiModalData.length} records`;
  }
  const wordsEl = document.getElementById('kpiInfoFooterWords');
  if (wordsEl) {
    wordsEl.innerText = totals.wordsText || '';
  }
}

function onKpiInfoSearchChange() {
  const searchInput = document.getElementById('kpiInfoSearchInput');
  const q = searchInput ? searchInput.value.trim().toLowerCase() : '';

  if (!q) {
    filteredKpiModalData = [...currentKpiModalData];
  } else {
    filteredKpiModalData = currentKpiModalData.filter(p => {
      const name = (p.project_name || '').toLowerCase();
      const dist = (p.district || '').toLowerCase();
      const ulb = (p.ulb || '').toLowerCase();
      const st = (p.current_status || '').toLowerCase();
      const rem = (p.remarks || '').toLowerCase();
      const level = (p.dpr_pending_level || '').toLowerCase();
      return name.includes(q) || dist.includes(q) || ulb.includes(q) || st.includes(q) || rem.includes(q) || level.includes(q);
    });
  }

  renderKpiInfoTable();
}

function exportKpiInfoToExcel() {
  const cfg = currentKpiModalConfig;
  if (!cfg || !filteredKpiModalData || filteredKpiModalData.length === 0) {
    if (typeof showToast === 'function') {
      showToast('No records to export', 'warning');
    } else {
      alert('No records to export');
    }
    return;
  }

  const exportHeaders = cfg.exportHeaders || cfg.headers;
  const rows = [exportHeaders];

  filteredKpiModalData.forEach((p, idx) => {
    if (cfg.exportRow) {
      rows.push(cfg.exportRow(p, idx));
    } else {
      rows.push([idx + 1, p.project_name, p.district, p.ulb, p.current_status, p.progress_pct || 0]);
    }
  });

  const csvContent = '\uFEFF' + rows.map(r =>
    r.map(cell => {
      const val = cell === null || cell === undefined ? '' : String(cell);
      return '"' + val.replace(/"/g, '""') + '"';
    }).join(',')
  ).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dStr = new Date().toISOString().slice(0, 10);
  link.setAttribute('href', url);
  link.setAttribute('download', `PMIS_${currentKpiModalType || 'KPI'}_Breakdown_${dStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  if (typeof showToast === 'function') {
    showToast(`Exported ${filteredKpiModalData.length} records to CSV`, 'success');
  }
}

// ----------------- PROJECT DELAY / ISSUE REPORTING -----------------

function openProjectDelayIssueModal(projectId) {
  let proj = null;
  if (typeof allProjectsCache !== 'undefined' && allProjectsCache && allProjectsCache.length > 0) {
    proj = allProjectsCache.find(p => p.id === projectId);
  }
  if (!proj && window.lastDashboardData && window.lastDashboardData.projects) {
    proj = window.lastDashboardData.projects.find(p => p.id === projectId);
  }

  if (!proj) {
    fetch(`/api/projects/${projectId}`)
      .then(res => res.json())
      .then(data => populateDelayIssueModal(data))
      .catch(err => {
        console.error(err);
        if (typeof showToast === 'function') {
          showToast('Could not load project details: ' + err.message, 'error');
        } else {
          alert('Could not load project details: ' + err.message);
        }
      });
    return;
  }

  populateDelayIssueModal(proj);
}

function openProjectDelayIssueModalByRow(rowIdx) {
  let proj = null;
  if (window.workplanCache && window.workplanCache.records) {
    const rec = window.workplanCache.records.find(r => r.row_idx === rowIdx);
    if (rec) {
      if (typeof allProjectsCache !== 'undefined' && allProjectsCache && allProjectsCache.length > 0) {
        proj = allProjectsCache.find(p => (p.project_name || '').trim().toLowerCase() === (rec.project_name || '').trim().toLowerCase() || p.id === rec.row_idx);
      }
      if (!proj) {
        proj = {
          id: rec.row_idx,
          project_name: rec.project_name,
          district: rec.district,
          ulb: rec.ulb,
          remarks: rec.remarks || '',
          current_status: 'Delayed'
        };
      }
    }
  }

  if (proj) {
    populateDelayIssueModal(proj);
  } else {
    openProjectDelayIssueModal(rowIdx);
  }
}

function populateDelayIssueModal(proj) {
  const idEl = document.getElementById('delayIssueProjectId');
  const rowIdxEl = document.getElementById('delayIssueRowIdx');
  const titleEl = document.getElementById('delayIssueProjectTitle');
  const badgeEl = document.getElementById('delayIssueMetaBadge');
  const delayedCheck = document.getElementById('delayIssueIsDelayed');
  const catEl = document.getElementById('delayIssueCategory');
  const descEl = document.getElementById('delayIssueDescription');
  const actionEl = document.getElementById('delayIssueActionPlan');
  const targetDateEl = document.getElementById('delayIssueTargetDate');

  if (idEl) idEl.value = proj.id || '';
  if (rowIdxEl) rowIdxEl.value = proj.row_idx || '';
  if (titleEl) titleEl.innerText = proj.project_name || 'Project';
  if (badgeEl) badgeEl.innerText = `${proj.district || ''} • ${proj.ulb || ''}`;

  if (delayedCheck) delayedCheck.checked = true;

  // Pre-fill existing remarks if already formatted
  const rem = proj.remarks || '';
  const match = rem.match(/\[Issue:\s*([^\]]+)\]\s*([^|]*)(?:\|\s*Action:\s*([^|]*))?(?:\|\s*Target:\s*([^|]*))?/i);
  if (match) {
    if (catEl && match[1]) catEl.value = match[1].trim();
    if (descEl && match[2]) descEl.value = match[2].trim();
    if (actionEl && match[3]) actionEl.value = match[3].trim();
    if (targetDateEl && match[4]) targetDateEl.value = match[4].trim();
  } else {
    if (descEl) descEl.value = rem;
    if (actionEl) actionEl.value = '';
    if (targetDateEl) targetDateEl.value = '';
  }

  if (typeof openModal === 'function') {
    openModal('projectDelayIssueModal');
  } else {
    const el = document.getElementById('projectDelayIssueModal');
    if (el) el.classList.add('active');
  }
}

async function handleSaveProjectDelayIssue(event) {
  if (event) event.preventDefault();

  const id = document.getElementById('delayIssueProjectId')?.value;
  if (!id) {
    if (typeof showToast === 'function') showToast('Project ID is missing', 'error');
    return;
  }

  const isDelayed = document.getElementById('delayIssueIsDelayed')?.checked;
  const issueCategory = document.getElementById('delayIssueCategory')?.value || 'Operational Bottleneck';
  const issueDescription = document.getElementById('delayIssueDescription')?.value?.trim() || '';
  const actionPlan = document.getElementById('delayIssueActionPlan')?.value?.trim() || '';
  const resolutionDate = document.getElementById('delayIssueTargetDate')?.value || '';

  if (isDelayed && !issueDescription) {
    if (typeof showToast === 'function') {
      showToast('Please provide the exact issue description / bottleneck details', 'error');
    } else {
      alert('Please provide the exact issue description / bottleneck details');
    }
    return;
  }

  const btn = document.getElementById('btnSaveDelayIssue');
  if (btn) {
    btn.disabled = true;
    btn.innerText = 'Saving...';
  }

  try {
    const res = await fetch(`/api/projects/${id}/delay-issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        is_delayed: Boolean(isDelayed),
        issue_category: issueCategory,
        issue_description: issueDescription,
        action_plan: actionPlan || null,
        resolution_date: resolutionDate || null
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || 'Failed to save project delay issue');
    }

    const data = await res.json();
    if (typeof closeModal === 'function') {
      closeModal('projectDelayIssueModal');
    } else {
      const el = document.getElementById('projectDelayIssueModal');
      if (el) el.classList.remove('active');
    }

    if (typeof showToast === 'function') {
      showToast(isDelayed ? 'Project delay issue recorded successfully' : 'Project delay resolved successfully', 'success');
    }

    // Update in-memory project cache
    if (typeof allProjectsCache !== 'undefined' && allProjectsCache && allProjectsCache.length > 0) {
      const idx = allProjectsCache.findIndex(p => p.id === Number(id));
      if (idx !== -1) {
        allProjectsCache[idx].is_delayed = Boolean(isDelayed);
        allProjectsCache[idx].remarks = data.project?.remarks || allProjectsCache[idx].remarks;
        allProjectsCache[idx].current_status = data.project?.current_status || allProjectsCache[idx].current_status;
        allProjectsCache[idx].delay_issue = data.project?.remarks || allProjectsCache[idx].remarks;
      }
    }

    // Refresh Dashboard & Control Tower data
    if (typeof loadDashboardData === 'function') {
      loadDashboardData();
    }
    if (typeof fetchControlTowerData === 'function') {
      fetchControlTowerData();
    }

    // Refresh open view tables
    if (typeof renderUpdateProjectsRows === 'function' && typeof allProjectsCache !== 'undefined' && allProjectsCache) {
      renderUpdateProjectsRows(allProjectsCache);
    }
    if (typeof applyWorkPlanUpdateFilters === 'function') {
      applyWorkPlanUpdateFilters();
    }
  } catch (err) {
    console.error(err);
    if (typeof showToast === 'function') {
      showToast('Error saving delay issue: ' + err.message, 'error');
    } else {
      alert('Error saving delay issue: ' + err.message);
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Save Issue & Update Status`;
    }
  }
}