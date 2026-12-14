/**
 * Documents & Reports Repository Module
 * Displays project-wise Work Orders and project documents across both Admin and User panels.
 */

let documentsCache = [];
let docsUploadModalProjectId = null;
let isUploadingDoc = false;

function initDocumentsView() {
  if (typeof populateDistrictDropdown === 'function') {
    populateDistrictDropdown('docFilterDistrict', true);
  }
  if (typeof loadProjectTypesForSelect === 'function') {
    loadProjectTypesForSelect('docFilterType');
  }
  loadDocumentsView();
}

function onDocDistrictChange() {
  const dist = document.getElementById('docFilterDistrict')?.value || 'ALL';
  if (typeof populateUlbDropdown === 'function') {
    populateUlbDropdown(dist === 'ALL' ? '' : dist, 'docFilterUlb', true);
  }
  loadDocumentsView();
}

function resetDocumentsFilters() {
  const d = document.getElementById('docFilterDistrict');
  const u = document.getElementById('docFilterUlb');
  const t = document.getElementById('docFilterType');
  const s = document.getElementById('docFilterStatus');
  const q = document.getElementById('docFilterSearch');
  if (d) d.value = 'ALL';
  if (u) u.innerHTML = '<option value="ALL">All ULBs</option>';
  if (t) t.value = 'ALL';
  if (s) s.value = 'ALL';
  if (q) q.value = '';
  loadDocumentsView();
}

function formatFileSizeShort(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

function loadDocumentsView() {
  const tbody = document.getElementById('documentsTableBody');
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 28px; color: #64748b;">Loading project-wise documents...</td></tr>`;

  const dist = document.getElementById('docFilterDistrict')?.value || 'ALL';
  const ulb = document.getElementById('docFilterUlb')?.value || 'ALL';
  const typeId = document.getElementById('docFilterType')?.value || 'ALL';
  const status = document.getElementById('docFilterStatus')?.value || 'ALL';
  const search = document.getElementById('docFilterSearch')?.value?.trim() || '';

  const params = [];
  if (dist && dist !== 'ALL') params.push(`district=${encodeURIComponent(dist)}`);
  if (ulb && ulb !== 'ALL') params.push(`ulb=${encodeURIComponent(ulb)}`);
  if (typeId && typeId !== 'ALL') params.push(`project_type_id=${encodeURIComponent(typeId)}`);
  if (status && status !== 'ALL') params.push(`doc_status=${encodeURIComponent(status)}`);
  if (search) params.push(`search=${encodeURIComponent(search)}`);

  const url = '/api/documents' + (params.length ? '?' + params.join('&') : '');

  fetch(url)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      const summary = data.summary || {};
      const projects = data.projects || [];
      documentsCache = projects;

      const elTotalProj = document.getElementById('docKpiTotalProjects');
      const elWithWo = document.getElementById('docKpiWithWorkOrder');
      const elPendingWo = document.getElementById('docKpiPendingWorkOrder');
      const elTotalDocs = document.getElementById('docKpiTotalDocs');

      if (elTotalProj) elTotalProj.textContent = String(summary.total_projects ?? projects.length);
      if (elWithWo) elWithWo.textContent = String(summary.projects_with_work_order ?? 0);
      if (elPendingWo) elPendingWo.textContent = String(summary.pending_work_order ?? 0);
      if (elTotalDocs) elTotalDocs.textContent = String(summary.total_documents ?? 0);

      renderDocumentsTable(projects);
    })
    .catch(err => {
      console.error('Error loading documents:', err);
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 28px; color: #ef4444;">Failed to load documents: ${escapeHtml(err.message)}</td></tr>`;
    });
}

function renderDocumentsTable(projects) {
  const tbody = document.getElementById('documentsTableBody');
  if (!tbody) return;

  if (!projects || projects.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 32px; color: #64748b;">No projects found matching your filter criteria.</td></tr>`;
    return;
  }

  const canModify = currentUser && currentUser.role !== 'admin';

  tbody.innerHTML = projects.map((p, idx) => {
    const docs = p.documents || [];
    const woPill = p.has_work_order
      ? `<span class="doc-status-badge-ok">✓ Work Order Uploaded</span>`
      : `<span class="doc-status-badge-pending">⚠ Work Order Pending</span>`;

    const docsHtml = docs.length === 0
      ? `<div style="font-size: 12px; color: #94a3b8; font-style: italic;">No documents uploaded yet.</div>`
      : `<div class="doc-chips-list">${docs.map(d => {
          const isWo = (d.doc_type || '').toLowerCase().includes('work order');
          const ext = (d.file_name || '').split('.').pop().toLowerCase();
          const canPreview = ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext);
          return `
            <div class="doc-item-row">
              <div class="doc-item-meta">
                <span class="doc-type-tag ${isWo ? 'doc-type-wo' : ''}">${escapeHtml(d.doc_type)}</span>
                <strong class="doc-file-title" title="${escapeHtml(d.file_name)}">${escapeHtml(d.file_name)}</strong>
                <span class="doc-file-sub">${formatFileSizeShort(d.file_size)} &bull; ${escapeHtml(d.created_at || '')}</span>
              </div>
              <div class="doc-item-actions">
                ${canPreview ? `
                  <a class="doc-btn-view" href="${escapeHtml(d.view_url)}" target="_blank" rel="noopener noreferrer" title="Preview in new tab">View</a>
                ` : ''}
                <a class="doc-btn-dl" href="${escapeHtml(d.download_url)}" download="${escapeHtml(d.file_name)}" title="Download file">Download</a>
                ${canModify ? `
                  <button type="button" class="doc-btn-del" onclick="handleDeleteProjectDocument(${d.id}, ${jsArg(d.file_name)})" title="Delete document">&times;</button>
                ` : ''}
              </div>
            </div>
          `;
        }).join('')}</div>`;

    return `
      <tr>
        <td style="text-align:center; font-weight:600; color:#64748b;">${idx + 1}</td>
        <td>
          <div style="font-weight:700; color:#0b1f3a;">${escapeHtml(p.project_name)}</div>
          <div style="margin-top:4px;">${woPill}</div>
        </td>
        <td>
          <div style="font-weight:600; color:#1e293b;">${escapeHtml(p.district)}</div>
          <div style="font-size:11.5px; color:#64748b;">${escapeHtml(p.ulb)}</div>
        </td>
        <td><span style="font-size:12px; background:#f1f5f9; padding:3px 8px; border-radius:4px; font-weight:600;">${escapeHtml(p.project_type_name)}</span></td>
        <td style="text-align:center; font-weight:700; color:#0f172a;">${docs.length}</td>
        <td>${docsHtml}</td>
        <td style="text-align:center;">
          <button type="button" class="btn-action-edit" onclick="openUploadProjectDocModal(${p.project_id}, ${jsArg(p.project_name)})" title="Upload document for this project">
            + Upload
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function openUploadProjectDocModal(projectId, projectName) {
  docsUploadModalProjectId = projectId;
  const idEl = document.getElementById('uploadDocProjectId');
  const nameEl = document.getElementById('uploadDocProjectName');
  const fileEl = document.getElementById('uploadDocFileInput');
  const titleEl = document.getElementById('uploadDocTitleInput');
  const typeEl = document.getElementById('uploadDocTypeSelect');
  if (idEl) idEl.value = String(projectId);
  if (nameEl) nameEl.textContent = projectName || '';
  if (fileEl) fileEl.value = '';
  if (titleEl) titleEl.value = '';
  if (typeEl) typeEl.value = 'Work Order';
  if (typeof openModal === 'function') openModal('uploadProjectDocModal');
}

async function handleUploadProjectDocSubmit(e) {
  if (e) e.preventDefault();
  if (isUploadingDoc) return;

  const projectId = document.getElementById('uploadDocProjectId')?.value || docsUploadModalProjectId;
  const docType = document.getElementById('uploadDocTypeSelect')?.value || 'Work Order';
  const title = document.getElementById('uploadDocTitleInput')?.value?.trim() || '';
  const fileInput = document.getElementById('uploadDocFileInput');
  const file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;

  if (!projectId) {
    showToast('Invalid project selected.', 'error');
    return;
  }
  if (!file) {
    showToast('Please select a file to upload.', 'error');
    return;
  }
  if (file.size > 4 * 1024 * 1024) {
    showToast('File size exceeds 4 MB limit.', 'error');
    return;
  }

  const fd = new FormData();
  fd.append('file', file);
  fd.append('doc_type', docType);
  if (title) fd.append('title', title);
  fd.append('uploaded_by', currentUser ? (currentUser.full_name || currentUser.username) : 'user');

  const btn = document.getElementById('btnSubmitUploadDoc');
  isUploadingDoc = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Uploading...';
  }

  try {
    const res = await fetch(`/api/projects/${projectId}/documents`, { method: 'POST', body: fd });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || `HTTP ${res.status}`);
    }
    showToast('Document uploaded successfully!', 'success');
    if (typeof closeModal === 'function') closeModal('uploadProjectDocModal');
    loadDocumentsView();
  } catch (err) {
    console.error(err);
    showToast('Upload failed: ' + err.message, 'error');
  } finally {
    isUploadingDoc = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Upload Document';
    }
  }
}

function handleDeleteProjectDocument(docId, fileName) {
  if (!confirm(`Delete document "${fileName}"? This cannot be undone.`)) return;
  fetch(`/api/documents/${docId}`, { method: 'DELETE' })
    .then(res => {
      if (!res.ok) return res.json().catch(() => ({})).then(d => { throw new Error(d.detail || 'Delete failed'); });
      return res.json();
    })
    .then(() => {
      showToast(`Deleted "${fileName}"`, 'success');
      loadDocumentsView();
    })
    .catch(err => {
      console.error(err);
      showToast('Error deleting document: ' + err.message, 'error');
    });
}
