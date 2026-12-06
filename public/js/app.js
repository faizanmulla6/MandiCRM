import { api, fmtINR, fmtDate, fmtNum, todayISO, esc, toast, showModal, hasPerm, readFileAsDataUrl, COMPANY_ATTRIBUTION, applyGlobalPrintStyles } from './api.js';
import { renderDashboard } from './views/dashboard.js';
import { renderTxnEntry } from './views/txnEntry.js';
import { renderTxnHistory } from './views/txnHistory.js';
import { renderReports } from './views/reports.js';
import { renderLedgers } from './views/ledgers.js';
import { renderMasters } from './views/masters.js';
import { renderAccounts } from './views/accounts.js';
import { renderAawak } from './views/aawak.js';

const root = document.getElementById('root');
let state = {
  user: null,
  firm: null,
  login_users: [],
  license_status: null,
  setup_completed: false,
  route: 'dashboard',
  routeParams: {},
};

let autoLogoutTimer = null;
let lastKeepaliveAt = 0;
const KEEPALIVE_INTERVAL_MS = 5 * 60 * 1000; // Slide backend session cookie every 5 min on activity

function resetAutoLogoutTimer() {
  if (autoLogoutTimer) {
    clearTimeout(autoLogoutTimer);
    autoLogoutTimer = null;
  }
  if (!state.user) return;
  const now = Date.now();
  if (now - lastKeepaliveAt >= KEEPALIVE_INTERVAL_MS) {
    lastKeepaliveAt = now;
    api.post('/api/auth/keepalive', {}).catch(() => {});
  }
  const autoEnabled = state.firm?.auto_logout_enabled === undefined ? true : Boolean(state.firm.auto_logout_enabled);
  if (!autoEnabled) return;
  const mins = Math.max(1, Number(state.firm?.auto_logout_minutes || 60));
  const timeoutMs = mins * 60 * 1000;
  autoLogoutTimer = setTimeout(async () => {
    try { await api.post('/api/auth/logout', {}); } catch (_) {}
    state.user = null;
    toast(`Session expired after ${mins} minute(s) of inactivity. Please sign in again.`, 'info');
    const boot = await api.get('/api/bootstrap');
    state.login_users = boot.login_users || [];
    renderLogin();
  }, timeoutMs);
}

['click', 'keydown', 'mousemove', 'scroll', 'input', 'touchstart'].forEach(evt => {
  window.addEventListener(evt, () => {
    if (state.user) resetAutoLogoutTimer();
  }, { passive: true });
});

window.addEventListener('mandi:session-expired', async () => {
  if (state.user) {
    state.user = null;
    if (autoLogoutTimer) clearTimeout(autoLogoutTimer);
    toast('Session expired after 1 hour. Please sign in again.', 'info');
    try {
      const boot = await api.get('/api/bootstrap');
      state.login_users = boot.login_users || [];
    } catch (_) {}
    renderLogin();
  }
});

async function init() {
  const boot = await api.get('/api/bootstrap');
  state.user = boot.user;
  state.firm = boot.firm;
  state.login_users = boot.login_users || [];
  state.license_status = boot.license_status || { valid: true };
  state.setup_completed = boot.setup_completed;

  if (state.license_status && !state.license_status.valid) {
    renderLicenseRenewal(state.license_status);
    return;
  }

  if (boot.needs_admin) {
    renderFirstAdminSetup();
  } else if (!state.user) {
    renderLogin();
  } else if (!state.setup_completed) {
    applyGlobalPrintStyles(state.firm);
    resetAutoLogoutTimer();
    renderOnboardingWizard();
  } else {
    applyGlobalPrintStyles(state.firm);
    resetAutoLogoutTimer();
    renderShell();
  }
}

function renderLicenseRenewal(licStatus) {
  root.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card wide" style="max-width:560px;">
        <div class="auth-brand">
          <img src="/logo.svg" class="firm-logo-img" alt="MandiCRM Logo">
          <div>
            <h1 style="color:#dc2626;">License Expired / Activation Required</h1>
            <p>${esc(licStatus.reason || 'Your license has expired. Please select a new license key to continue.')}</p>
          </div>
        </div>
        ${licStatus.license_id ? `
          <div style="background:#fef2f2;border:1px solid #fecaca;padding:10px 14px;border-radius:10px;margin-bottom:14px;font-size:13px;">
            <strong>License ID:</strong> ${esc(licStatus.license_id)} |
            <strong>Expired On:</strong> ${esc(licStatus.expires_at || '—')}
          </div>
        ` : ''}
        <div class="form-group">
          <label>Select New License Key File (.lic from Computer or USB)</label>
          <input type="file" id="renLicFile" accept=".lic,.txt">
        </div>
        <div class="form-group">
          <label>Or Paste New License Key (CMDT-LIC-...)</label>
          <textarea id="renLicText" rows="4" placeholder="CMDT-LIC-..."></textarea>
        </div>
        <button class="btn btn-primary" id="renLicBtn" style="width:100%;margin-top:6px;">Activate New License & Continue →</button>
        <div style="margin-top:18px;text-align:center;font-size:11.5px;color:#64748b;">${COMPANY_ATTRIBUTION}</div>
      </div>
    </div>
  `;
  document.getElementById('renLicFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) document.getElementById('renLicText').value = (await f.text()).trim();
  });
  document.getElementById('renLicBtn').onclick = async () => {
    try {
      await api.post('/api/license/renew', { license_key: document.getElementById('renLicText').value.trim() });
      toast('New license activated successfully!', 'success');
      await init();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

function renderFirstAdminSetup() {
  root.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand">
          <img src="/logo.svg" class="firm-logo-img" alt="MandiCRM Logo">
          <div>
            <h1>First-Time Setup</h1>
            <p>Create your Admin login to get started</p>
          </div>
        </div>
        <div class="form-group"><label>Your Full Name *</label><input id="saFull" placeholder="e.g. Rajesh Kumar"></div>
        <div class="form-group"><label>Username *</label><input id="saUser" placeholder="e.g. admin"></div>
        <div class="form-group"><label>Password *</label><input id="saPass" type="password" placeholder="At least 4 characters"></div>
        <button class="btn btn-primary" id="saBtn" style="width:100%;margin-top:8px;">Create Admin & Continue →</button>

        <div style="margin-top:18px;padding-top:16px;border-top:1px dashed #cbd5e1;">
          <div style="font-size:12.5px;font-weight:700;color:#334155;margin-bottom:6px;">Already have a backup? (Optional)</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <input type="file" id="saRestoreFile" accept=".db,.sqlite,.sqlite3" style="font-size:12px;padding:6px;">
            <button class="btn btn-secondary btn-sm" id="saRestoreBtn" style="white-space:nowrap;">Load Backup</button>
          </div>
        </div>

        <div style="margin-top:18px;text-align:center;font-size:11.5px;color:#64748b;">${COMPANY_ATTRIBUTION}</div>
      </div>
    </div>
  `;
  document.getElementById('saRestoreBtn').onclick = async () => {
    const file = document.getElementById('saRestoreFile').files[0];
    if (!file) return toast('Please select a .db backup file first.', 'error');
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch('/api/setup/restore-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buf,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backup restore failed');
      toast(data.message, 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  document.getElementById('saBtn').onclick = async () => {
    try {
      const res = await api.post('/api/setup/first-admin', {
        full_name: document.getElementById('saFull').value.trim(),
        username: document.getElementById('saUser').value.trim(),
        password: document.getElementById('saPass').value,
      });
      state.user = res.user;
      state.firm = res.firm;
      state.setup_completed = res.setup_completed;
      toast('Admin account created!', 'success');
      renderOnboardingWizard();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

function renderLogin() {
  const logoHtml = `<img src="${state.firm?.logo_data || '/logo.svg'}" class="firm-logo-img" alt="Logo">`;
  const usersList = state.login_users || [];
  root.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand">
          ${logoHtml}
          <div>
            <h1>${esc(state.firm?.firm_name || 'MandiCRM')}</h1>
            <p>Wholesale Vegetable Commission & Billing</p>
          </div>
        </div>
        <div class="form-group">
          <label>Select User</label>
          ${usersList.length > 0 ? `
            <select id="lUser">
              ${usersList.map(u => `<option value="${esc(u.username)}">${esc(u.full_name)} (${esc(u.role)})</option>`).join('')}
            </select>
          ` : `<input id="lUser" autocomplete="username" placeholder="Username">`}
        </div>
        <div class="form-group"><label>Password</label><input id="lPass" type="password" autocomplete="current-password" placeholder="Enter password" autofocus></div>
        <button class="btn btn-primary" id="lBtn" style="width:100%;margin-top:8px;">Sign In</button>
        <div style="margin-top:18px;text-align:center;font-size:11.5px;color:#64748b;">${COMPANY_ATTRIBUTION}</div>
      </div>
    </div>
  `;
  const submit = async () => {
    try {
      const res = await api.post('/api/auth/login', {
        username: document.getElementById('lUser').value.trim(),
        password: document.getElementById('lPass').value,
      });
      state.user = res.user;
      state.firm = res.firm;
      state.setup_completed = res.setup_completed;
      resetAutoLogoutTimer();
      if (!state.setup_completed) renderOnboardingWizard();
      else renderShell();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  document.getElementById('lBtn').onclick = submit;
  document.getElementById('lPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

  // Hidden Superadmin Recovery Login shortcut on Login Page: Ctrl + Alt + C
  const onLoginKey = (e) => {
    if (!document.getElementById('lBtn')) {
      window.removeEventListener('keydown', onLoginKey);
      return;
    }
    if (e.ctrlKey && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      showModal({
        title: 'Superadmin Recovery Login',
        bodyHtml: `
          <div class="form-group"><label>Username</label><input id="saRecUser" autocomplete="off" placeholder="Enter username"></div>
          <div class="form-group"><label>Password</label><input id="saRecPass" type="password" autocomplete="off" placeholder="Enter password"></div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="saRecCancel">Cancel</button><button class="btn btn-primary" id="saRecSubmit">Sign In</button>`,
        onMount: (close) => {
          document.getElementById('saRecCancel').onclick = close;
          const doLogin = async () => {
            try {
              const res = await api.post('/api/auth/login', {
                username: document.getElementById('saRecUser').value.trim(),
                password: document.getElementById('saRecPass').value,
              });
              close();
              window.removeEventListener('keydown', onLoginKey);
              state.user = res.user;
              state.firm = res.firm;
              state.setup_completed = res.setup_completed;
              resetAutoLogoutTimer();
              if (!state.setup_completed) renderOnboardingWizard();
              else renderShell();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
          document.getElementById('saRecSubmit').onclick = doLogin;
          document.getElementById('saRecPass').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') doLogin(); });
          document.getElementById('saRecUser').focus();
        },
      });
    }
  };
  window.addEventListener('keydown', onLoginKey);
}

function renderOnboardingWizard() {
  let step = 1;
  let logoData = state.firm?.logo_data || '';

  function renderStep() {
    if (step === 1) {
      root.innerHTML = `
        <div class="auth-wrap">
          <div class="auth-card wide">
            <div class="auth-brand">
              <div class="logo">1</div>
              <div>
                <h1>Firm Details, Logo & Default Commission</h1>
                <p>Step 1 of 3 — Enter your commission agency details</p>
              </div>
            </div>
            <div class="form-group">
              <label>Company Logo (Optional)</label>
              <div style="display:flex;align-items:center;gap:12px;">
                <img id="obLogoPrev" src="${logoData}" class="firm-logo-img" style="width:52px;height:52px;${logoData ? '' : 'display:none;'}">
                <input type="file" id="obLogoFile" accept="image/*" style="flex:1;">
              </div>
            </div>
            <div class="form-group"><label>Firm / Agency Name *</label><input id="obFirm" value="${esc(state.firm?.firm_name || '')}" placeholder="e.g. Shree Ganesh Vegetable Commission"></div>
            <div class="form-grid">
              <div class="form-group"><label>Proprietor Name</label><input id="obProp" value="${esc(state.firm?.proprietor_name || '')}"></div>
              <div class="form-group"><label>Mobile No</label><input id="obMob" value="${esc(state.firm?.mobile_no || '')}"></div>
            </div>
            <div class="form-grid">
              <div class="form-group"><label>Default Commission (%)*</label><input id="obComm" type="number" step="0.1" value="${state.firm?.default_commission_pct ?? 8}"></div>
              <div class="form-group"><label>APMC License / GST (Optional)</label><input id="obGst" value="${esc(state.firm?.gst_or_license_no || '')}"></div>
            </div>
            <div class="form-group"><label>Address</label><input id="obAddr" value="${esc(state.firm?.address || '')}"></div>
            <div style="display:flex;justify-content:flex-end;margin-top:14px;">
              <button class="btn btn-primary" id="obStep1Next">Save & Next (Users) →</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('obLogoFile').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        logoData = await readFileAsDataUrl(f);
        const img = document.getElementById('obLogoPrev');
        img.src = logoData;
        img.style.display = '';
      });
      document.getElementById('obStep1Next').onclick = async () => {
        try {
          const res = await api.post('/api/setup/complete', {
            firm_name: document.getElementById('obFirm').value.trim(),
            proprietor_name: document.getElementById('obProp').value.trim(),
            mobile_no: document.getElementById('obMob').value.trim(),
            default_commission_pct: Number(document.getElementById('obComm').value) || 8,
            gst_or_license_no: document.getElementById('obGst').value.trim(),
            address: document.getElementById('obAddr').value.trim(),
            logo_data: logoData,
          });
          state.firm = res.firm;
          state.setup_completed = true;
          step = 2;
          renderStep();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    } else if (step === 2) {
      root.innerHTML = `
        <div class="auth-wrap">
          <div class="auth-card wide">
            <div class="auth-brand">
              <div class="logo">2</div>
              <div>
                <h1>Optional: Create Staff User & Privileges</h1>
                <p>Step 2 of 3 — Add another operator login with custom privileges or skip</p>
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group"><label>Staff Full Name</label><input id="suFull" placeholder="Optional"></div>
              <div class="form-group"><label>Username</label><input id="suUser" placeholder="Optional"></div>
              <div class="form-group"><label>Password</label><input id="suPass" type="password" placeholder="Optional"></div>
            </div>
            <div class="form-group">
              <label>Staff Privileges</label>
              <div class="perm-grid">
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="dashboard_summary"> Dashboard Summary</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="aawak" checked> Aawak Book &amp; Pending Stock</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="stock_adj"> Stock Adjustment (Damage/Spoiled)</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="txn_entry" checked> Transactions Entry</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="txn_edit"> History & Edit</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="reports" checked> Reports & Receipts</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="ledgers"> Account Ledgers</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="ledger_edit"> Edit/Delete Ledger Payments</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="masters"> Master Data</label>
                <label class="perm-item"><input type="checkbox" class="su-perm" data-key="accounts"> My Accounts</label>
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:14px;">
              <button class="btn btn-secondary" id="obSkip2">Skip →</button>
              <button class="btn btn-primary" id="obAddUser">Create Staff & Next →</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('obSkip2').onclick = () => { step = 3; renderStep(); };
      document.getElementById('obAddUser').onclick = async () => {
        const u = document.getElementById('suUser').value.trim();
        const f = document.getElementById('suFull').value.trim();
        const p = document.getElementById('suPass').value;
        if (!u && !f) { step = 3; return renderStep(); }
        const permissions = {};
        document.querySelectorAll('.su-perm').forEach(cb => { permissions[cb.dataset.key] = cb.checked; });
        try {
          await api.post('/api/users', { username: u, full_name: f, password: p, role: 'staff', permissions });
          toast('Staff user created', 'success');
          step = 3;
          renderStep();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    } else {
      root.innerHTML = `
        <div class="auth-wrap">
          <div class="auth-card wide">
            <div class="auth-brand">
              <div class="logo">3</div>
              <div>
                <h1>Optional: Upload Master CSVs</h1>
                <p>Step 3 of 3 — Farmers/Buyers: Name,Mobile_no,Current_Balance | Vegetables: Name,Unit,Rate_Divisor</p>
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label>Farmers Master CSV</label>
                <input type="file" id="obFarmerCsv" accept=".csv,text/csv">
              </div>
              <div class="form-group">
                <label>Buyers Master CSV</label>
                <input type="file" id="obBuyerCsv" accept=".csv,text/csv">
              </div>
              <div class="form-group">
                <label>Vegetables (Item Master) CSV</label>
                <input type="file" id="obVegCsv" accept=".csv,text/csv">
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:16px;">
              <button class="btn btn-secondary" id="obFinishSkip">Skip & Open Dashboard</button>
              <button class="btn btn-success" id="obUploadFinish">Upload CSV & Open Dashboard →</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('obFinishSkip').onclick = () => renderShell();
      document.getElementById('obUploadFinish').onclick = async () => {
        try {
          const fFile = document.getElementById('obFarmerCsv').files[0];
          const bFile = document.getElementById('obBuyerCsv').files[0];
          const vFile = document.getElementById('obVegCsv').files[0];
          if (fFile) {
            const r = await api.post('/api/farmers/import-csv', { csv: await fFile.text() });
            toast(`Imported ${r.imported} farmers`, 'success');
          }
          if (bFile) {
            const r = await api.post('/api/buyers/import-csv', { csv: await bFile.text() });
            toast(`Imported ${r.imported} buyers`, 'success');
          }
          if (vFile) {
            const r = await api.post('/api/vegetables/import-csv', { csv: await vFile.text() });
            toast(`Imported ${r.imported} vegetables`, 'success');
          }
          renderShell();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    }
  }
  renderStep();
}

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', perm: null },
  { id: 'aawak', label: '1. Aawak Book & Stock', perm: 'aawak' },
  { id: 'txn-entry', label: '2. Transactions Entry', perm: 'txn_entry' },
  { id: 'txn-history', label: '3. History & Edit', perm: 'txn_edit' },
  { id: 'reports', label: '4. Reports & Receipts', perm: 'reports' },
  { id: 'ledgers', label: '5. Account Ledger', perm: 'ledgers' },
  { id: 'masters', label: '6. Master Data', perm: 'masters' },
  { id: 'accounts', label: '7. My Accounts', perm: 'accounts' },
];

// V2: Global keyboard shortcuts (Alt+1..Alt+8 to navigate, Esc to close modal)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const closeBtn = document.getElementById('modalCloseBtn');
    if (closeBtn) closeBtn.click();
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.shiftKey && /^[1-8]$/.test(e.key)) {
    const visibleNav = NAV_ITEMS.filter(it => !it.perm || hasPerm(state.user, it.perm));
    const target = visibleNav[Number(e.key) - 1];
    if (target && state.user) {
      e.preventDefault();
      navigate(target.id);
    }
  }
});

function navigate(route, params = {}) {
  state.route = route;
  state.routeParams = params;
  const layoutEl = document.querySelector('.layout');
  if (layoutEl) {
    if (route === 'txn-entry') {
      layoutEl.classList.add('sidebar-collapsed');
    } else {
      layoutEl.classList.remove('sidebar-collapsed');
    }
  }
  renderCurrentView();
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.route === route);
  });
}

function renderShell() {
  const initials = (state.user?.full_name || 'U').slice(0, 2).toUpperCase();
  const visibleNav = NAV_ITEMS.filter(it => !it.perm || hasPerm(state.user, it.perm));
  const brandLogoSrc = state.firm?.logo_data || '/logo.svg';
  const isCollapsed = localStorage.getItem('mandicrm_sidebar_collapsed') === '1';

  root.innerHTML = `
    <div class="layout ${isCollapsed ? 'sidebar-collapsed' : ''}" id="appLayout">
      <aside class="sidebar" id="appSidebar">
        <div class="sidebar-brand" id="sbBrandHome" title="Go to Dashboard" style="cursor:pointer;">
          <img src="${brandLogoSrc}" class="firm-logo-img" id="sbLogoImg" alt="Logo">
          <div>
            <div class="title" id="sbFirmName">${esc(state.firm?.firm_name || 'MandiCRM')}</div>
            <div class="subtitle">Commission & Billing</div>
          </div>
        </div>
        <nav class="nav-section">
          <div class="nav-group">
            <div class="nav-label">Navigation</div>
            ${visibleNav.map(it => `
              <button class="nav-item ${state.route === it.id ? 'active' : ''}" data-route="${it.id}">${it.label}</button>
            `).join('')}
          </div>
        </nav>
        <div class="sidebar-footer">
          <div class="avatar">${initials}</div>
          <div class="user-info">
            <div class="user-name">${esc(state.user.full_name)}</div>
            <div class="user-role">${esc(state.user.role)}</div>
          </div>
          <button class="btn btn-secondary btn-sm" id="logoutBtn" title="Sign out">Exit</button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <div style="display:flex;align-items:center;gap:12px;">
            <button class="btn btn-secondary btn-sm" id="sidebarToggleBtn" title="Toggle Navigation Menu" style="padding:6px 10px;font-size:16px;line-height:1;">☰</button>
            <img src="${brandLogoSrc}" class="firm-logo-img" id="topbarLogoImg" title="Go to Dashboard" alt="Logo" style="width:32px;height:32px;cursor:pointer;">
            <div class="page-title" id="pageTitle">Dashboard</div>
          </div>
          <div class="topbar-right">
            <span class="badge badge-indigo">Default Comm: ${state.firm?.default_commission_pct ?? 8}%</span>
            <button class="btn btn-secondary btn-sm" id="changePwdBtn">Change Password</button>
          </div>
        </header>
        <main class="content" id="viewContainer"></main>
        <footer class="app-footer no-print">
          ${COMPANY_ATTRIBUTION}
          ${state.user?.role === 'admin' ? `<button id="hiddenProfitBtn" title="" style="background:none;border:none;color:#cbd5e1;cursor:pointer;margin-left:8px;font-size:11px;">•</button>` : ''}
        </footer>
      </div>
    </div>
  `;

  document.getElementById('sidebarToggleBtn').onclick = () => {
    const layout = document.getElementById('appLayout');
    const next = !layout.classList.contains('sidebar-collapsed');
    layout.classList.toggle('sidebar-collapsed', next);
    localStorage.setItem('mandicrm_sidebar_collapsed', next ? '1' : '0');
  };
  document.getElementById('sbBrandHome').onclick = () => navigate('dashboard');
  document.getElementById('topbarLogoImg').onclick = () => navigate('dashboard');

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.onclick = () => navigate(btn.dataset.route);
  });
  document.getElementById('sidebarToggleBtn').onclick = () => {
    const layoutEl = document.querySelector('.layout');
    if (layoutEl) layoutEl.classList.toggle('sidebar-collapsed');
  };
  document.getElementById('logoutBtn').onclick = async () => {
    await api.post('/api/auth/logout', {});
    state.user = null;
    if (autoLogoutTimer) clearTimeout(autoLogoutTimer);
    try {
      const boot = await api.get('/api/bootstrap');
      state.login_users = boot.login_users || [];
    } catch (_) {}
    renderLogin();
  };

  document.getElementById('changePwdBtn').onclick = () => {
    showModal({
      title: `Change Password — ${state.user.full_name}`,
      bodyHtml: `
        <div class="form-group"><label>Current Password *</label><input type="password" id="cpCur"></div>
        <div class="form-group"><label>New Password * (min 4 chars)</label><input type="password" id="cpNew"></div>
        <div class="form-group"><label>Confirm New Password *</label><input type="password" id="cpConf"></div>
      `,
      footerHtml: `<button class="btn btn-secondary" id="cpCancel">Cancel</button><button class="btn btn-primary" id="cpSave">Update Password</button>`,
      onMount: (close) => {
        document.getElementById('cpCancel').onclick = close;
        document.getElementById('cpSave').onclick = async () => {
          const cur = document.getElementById('cpCur').value;
          const nw = document.getElementById('cpNew').value;
          const cf = document.getElementById('cpConf').value;
          if (nw !== cf) return toast('New passwords do not match.', 'error');
          try {
            await api.post('/api/auth/change-password', { current_password: cur, new_password: nw });
            toast('Password changed successfully!', 'success');
            close();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      },
    });
  };

  const hiddenBtn = document.getElementById('hiddenProfitBtn');
  if (hiddenBtn) {
    hiddenBtn.onclick = openActualProfitModal;
  }

  renderCurrentView();
}

async function openActualProfitModal() {
  let fromDate = todayISO().slice(0, 8) + '01';
  let toDate = todayISO();

  async function loadAndShow() {
    const qs = new URLSearchParams({ fromDate, toDate }).toString();
    const data = await api.get(`/api/reports/actual-profit?${qs}`);
    showModal({
      title: 'Actual Profit Report (Owner Only)',
      wide: true,
      bodyHtml: `
        <div class="form-grid no-print" style="margin-bottom:14px;">
          <div class="form-group"><label>From Date</label><input type="date" id="apFrom" value="${fromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="apTo" value="${toDate}"></div>
          <div class="form-group" style="justify-content:flex-end;"><button class="btn btn-primary" id="apLoadBtn">Load</button></div>
        </div>
        <div class="mandi-bill">
          <div class="mandi-bill-top">
            <div class="mandi-bill-brand">
              <div>
                <h2>${esc(state.firm?.firm_name || 'ACTUAL PROFIT REPORT')}</h2>
                <div class="cat">DAY-WISE ACTUAL PROFIT SUMMARY (${fmtDate(fromDate)} to ${fmtDate(toDate)})</div>
                <div class="sub">Formula: (Buyer Sale w/o Comm) − (Farmer Gross Sale × 0.92)</div>
              </div>
            </div>
          </div>
          <table class="mandi-table compact-a4-table">
            <thead>
              <tr>
                <th>Date</th>
                <th class="num">Txns</th>
                <th class="num">Buyer Sale (w/o Comm)</th>
                <th class="num">Farmer Gross Sale</th>
                <th class="num">Farmer × 0.92</th>
                <th class="num">Actual Profit</th>
              </tr>
            </thead>
            <tbody>
              ${data.days.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:16px;">No data in range.</td></tr>` :
                data.days.map(d => `
                  <tr class="item-row">
                    <td>${fmtDate(d.date)}</td>
                    <td class="num">${d.txn_count}</td>
                    <td class="num">${fmtNum(d.buyer_sale_wo_comm, 2)}</td>
                    <td class="num">${fmtNum(d.farmer_gross, 2)}</td>
                    <td class="num">${fmtNum(d.farmer_92, 2)}</td>
                    <td class="num"><strong style="color:#059669;">${fmtNum(d.actual_profit, 2)}</strong></td>
                  </tr>
                `).join('')}
              <tr class="total-row">
                <td>SUMMARY TOTAL</td>
                <td class="num">${data.summary.total_txns}</td>
                <td class="num">${fmtNum(data.summary.total_buyer_sale_wo_comm, 2)}</td>
                <td class="num">${fmtNum(data.summary.total_farmer_gross, 2)}</td>
                <td class="num">${fmtNum(data.summary.total_farmer_92, 2)}</td>
                <td class="num" style="color:#059669;">₹ ${fmtNum(data.summary.total_actual_profit, 2)}</td>
              </tr>
            </tbody>
          </table>
          <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Owner Confidential</span></div>
        </div>
      `,
      footerHtml: `<button class="btn btn-secondary" id="apClose">Close</button><button class="btn btn-primary" id="apPrint">Print A4</button>`,
      onMount: (close) => {
        document.getElementById('apClose').onclick = close;
        document.getElementById('apLoadBtn').onclick = () => {
          fromDate = document.getElementById('apFrom').value;
          toDate = document.getElementById('apTo').value;
          loadAndShow();
        };
        document.getElementById('apPrint').onclick = () => {
          document.body.classList.add('printing-modal');
          window.print();
          setTimeout(() => document.body.classList.remove('printing-modal'), 300);
        };
      },
    });
  }
  await loadAndShow();
}

async function renderCurrentView() {
  const container = document.getElementById('viewContainer');
  const titleEl = document.getElementById('pageTitle');
  const navItem = NAV_ITEMS.find(n => n.id === state.route);
  if (titleEl && navItem) titleEl.textContent = navItem.label;

  const ctx = {
    user: state.user,
    firm: state.firm,
    navigate,
    editTxnId: state.routeParams.editTxnId || null,
    onFirmUpdated: (f) => {
      state.firm = f;
      applyGlobalPrintStyles(f);
      resetAutoLogoutTimer();
      renderShell();
    },
  };

  try {
    if (state.route === 'dashboard') await renderDashboard(container, ctx);
    else if (state.route === 'aawak') await renderAawak(container, ctx);
    else if (state.route === 'txn-entry') await renderTxnEntry(container, ctx);
    else if (state.route === 'txn-history') await renderTxnHistory(container, ctx);
    else if (state.route === 'reports') await renderReports(container, ctx);
    else if (state.route === 'ledgers') await renderLedgers(container, ctx);
    else if (state.route === 'masters') await renderMasters(container, ctx);
    else if (state.route === 'accounts') await renderAccounts(container, ctx);
  } catch (err) {
    container.innerHTML = `<div class="card"><p style="color:#dc2626;">Error: ${esc(err.message)}</p></div>`;
  }
}

init();
