import { api, fmtINR, fmtDate, todayISO, esc, toast, readFileAsDataUrl } from '../api.js';

export async function renderAccounts(container, { user, onFirmUpdated }) {
  let activeTab = 'commission';
  let selYear = String(new Date().getFullYear());
  let fromDate = todayISO().slice(0, 8) + '01';
  let toDate = todayISO();

  async function render() {
    container.innerHTML = `
      <div class="tabs no-print">
        <button class="tab-btn ${activeTab === 'commission' ? 'active' : ''}" data-tab="commission">Monthly Commission Earned</button>
        <button class="tab-btn ${activeTab === 'cashbook' ? 'active' : ''}" data-tab="cashbook">My Firm Ledger / Cashbook</button>
        ${user.role === 'admin' ? `
          <button class="tab-btn ${activeTab === 'firm' ? 'active' : ''}" data-tab="firm">Firm Details & Commission</button>
          <button class="tab-btn ${activeTab === 'backup' ? 'active' : ''}" data-tab="backup">Database Backup & Restore</button>
        ` : ''}
      </div>
      <div id="accBody"></div>
    `;
    container.querySelectorAll('.tab-btn').forEach(b => {
      b.onclick = () => { activeTab = b.dataset.tab; render(); };
    });
    const body = document.getElementById('accBody');
    if (activeTab === 'commission') await renderCommission(body);
    else if (activeTab === 'cashbook') await renderCashbook(body);
    else if (activeTab === 'firm') await renderFirmSettings(body);
    else if (activeTab === 'backup') await renderBackup(body);
  }

  async function renderCommission(body) {
    const { months } = await api.get(`/api/reports/monthly-commission?year=${selYear}`);
    const totalComm = months.reduce((s, m) => s + m.commission_earned, 0);
    const totalGross = months.reduce((s, m) => s + m.gross_sales, 0);
    const totalTxns = months.reduce((s, m) => s + m.txn_count, 0);

    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Monthly Commission Earned (${selYear})</div>
            <div class="card-subtitle">Total Annual Commission: <strong>${fmtINR(totalComm)}</strong> on Gross Sales ${fmtINR(totalGross)} (${totalTxns} txns)</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <input type="number" id="commYear" value="${selYear}" style="width:100px;">
            <button class="btn btn-primary btn-sm" id="commLoad">Go</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Month</th><th class="num">Txns</th><th class="num">Bags</th><th class="num">Gross Sales</th><th class="num">Commission Earned</th><th class="num">Hamali</th><th class="num">Transport</th><th class="num">Net Farmer Payable</th></tr></thead>
            <tbody>
              ${months.map(m => `
                <tr>
                  <td><strong>${m.month_name}</strong></td>
                  <td class="num">${m.txn_count}</td>
                  <td class="num">${m.total_bags}</td>
                  <td class="num">${fmtINR(m.gross_sales)}</td>
                  <td class="num"><strong style="color:#059669;">${fmtINR(m.commission_earned)}</strong></td>
                  <td class="num">${fmtINR(m.total_hamali)}</td>
                  <td class="num">${fmtINR(m.total_transport)}</td>
                  <td class="num">${fmtINR(m.net_farmer_payable)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('commLoad').onclick = () => {
      selYear = document.getElementById('commYear').value;
      renderCommission(body);
    };
  }

  async function renderCashbook(body) {
    const qs = new URLSearchParams({ fromDate, toDate }).toString();
    const cb = await api.get(`/api/reports/cashbook?${qs}`);
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">My Firm Cashbook / Ledger</div>
            <div class="card-subtitle">Inflow (Cash Commission + Buyer Receipts) vs Outflow (Farmer Payments & Advances)</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input type="date" id="cbFrom" value="${fromDate}">
            <input type="date" id="cbTo" value="${toDate}">
            <button class="btn btn-primary btn-sm" id="cbLoad">Go</button>
          </div>
        </div>
        <div class="metrics-grid" style="margin-bottom:16px;">
          <div class="metric-card green"><div class="metric-label">Total Inflow</div><div class="metric-value">${fmtINR(cb.total_inflow)}</div></div>
          <div class="metric-card red"><div class="metric-label">Total Outflow</div><div class="metric-value">${fmtINR(cb.total_outflow)}</div></div>
          <div class="metric-card"><div class="metric-label">Net Cash Position</div><div class="metric-value">${fmtINR(cb.net_cash)}</div></div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Category</th><th>Ref</th><th>Description</th><th class="num">Inflow (+)</th><th class="num">Outflow (-)</th></tr></thead>
            <tbody>
              ${cb.entries.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:20px;color:#64748b;">No entries in this period.</td></tr>` :
                cb.entries.map(e => `
                  <tr>
                    <td>${fmtDate(e.date)}</td>
                    <td><span class="badge ${e.inflow ? 'badge-success' : 'badge-warning'}">${esc(e.category)}</span></td>
                    <td>${esc(e.ref)}</td>
                    <td>${esc(e.description)}</td>
                    <td class="num">${e.inflow ? fmtINR(e.inflow) : '—'}</td>
                    <td class="num">${e.outflow ? fmtINR(e.outflow) : '—'}</td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('cbLoad').onclick = () => {
      fromDate = document.getElementById('cbFrom').value;
      toDate = document.getElementById('cbTo').value;
      renderCashbook(body);
    };
  }

  async function renderFirmSettings(body) {
    const { firm } = await api.get('/api/settings/firm');
    let logoData = firm.logo_data || '';
    body.innerHTML = `
      <div class="card" style="max-width:680px;">
        <div class="card-title" style="margin-bottom:14px;">Firm Details & Default Commission</div>
        <div class="form-group">
          <label>Company Logo (Optional — shown on site & receipts)</label>
          <div style="display:flex;align-items:center;gap:12px;">
            <img id="fLogoPreview" src="${logoData}" class="firm-logo-img" style="width:54px;height:54px;${logoData ? '' : 'display:none;'}">
            <input type="file" id="fLogoFile" accept="image/*" style="flex:1;">
            <button type="button" class="btn btn-secondary btn-sm" id="fLogoClear" style="${logoData ? '' : 'display:none;'}">Remove</button>
          </div>
        </div>
        <div class="form-group"><label>Firm Name *</label><input id="fName" value="${esc(firm.firm_name)}"></div>
        <div class="form-grid">
          <div class="form-group"><label>Proprietor Name</label><input id="fProp" value="${esc(firm.proprietor_name)}"></div>
          <div class="form-group"><label>Mobile No</label><input id="fMob" value="${esc(firm.mobile_no)}"></div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label>GST / APMC License No</label><input id="fGst" value="${esc(firm.gst_or_license_no)}"></div>
          <div class="form-group"><label>Default Commission (%)</label><input id="fComm" type="number" step="0.1" value="${firm.default_commission_pct}"></div>
        </div>
        <div class="form-group"><label>Address</label><textarea id="fAddr" rows="2">${esc(firm.address)}</textarea></div>
        <div class="form-group"><label>WhatsApp Bill Footer Message</label><input id="fWaFooter" value="${esc(firm.whatsapp_footer ?? COMPANY_ATTRIBUTION)}" placeholder="Footer message shown at bottom of WhatsApp bills"></div>
        <button class="btn btn-primary" id="saveFirmBtn">Save Firm Settings</button>
      </div>
    `;
    document.getElementById('fLogoFile').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      logoData = await readFileAsDataUrl(f);
      const img = document.getElementById('fLogoPreview');
      img.src = logoData;
      img.style.display = '';
      document.getElementById('fLogoClear').style.display = '';
    });
    document.getElementById('fLogoClear').onclick = () => {
      logoData = '';
      document.getElementById('fLogoPreview').style.display = 'none';
      document.getElementById('fLogoClear').style.display = 'none';
      document.getElementById('fLogoFile').value = '';
    };
    document.getElementById('saveFirmBtn').onclick = async () => {
      try {
        const res = await api.put('/api/settings/firm', {
          firm_name: document.getElementById('fName').value.trim(),
          proprietor_name: document.getElementById('fProp').value.trim(),
          mobile_no: document.getElementById('fMob').value.trim(),
          gst_or_license_no: document.getElementById('fGst').value.trim(),
          default_commission_pct: Number(document.getElementById('fComm').value) || 8,
          address: document.getElementById('fAddr').value.trim(),
          whatsapp_footer: document.getElementById('fWaFooter').value.trim(),
          logo_data: logoData,
        });
        toast('Firm settings saved', 'success');
        if (onFirmUpdated) onFirmUpdated(res.firm);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  async function renderBackup(body) {
    const auto = await api.get('/api/backup/auto-settings');
    body.innerHTML = `
      <div class="form-grid" style="margin-bottom:18px;">
        <div class="card">
          <div class="card-title">Download Full Database Backup</div>
          <p class="card-subtitle" style="margin:8px 0 16px;">Creates a consistent SQLite snapshot (.db) of all Farmers, Buyers, Vegetables, Transactions, and Ledgers.</p>
          <a href="/api/backup/download" class="btn btn-primary">Download .db Backup</a>
        </div>
        <div class="card">
          <div class="card-title">Restore Database from Backup</div>
          <p class="card-subtitle" style="margin:8px 0 16px;">Upload a previously downloaded <code>.db</code> backup file. This replaces current data after integrity verification.</p>
          <input type="file" id="restoreFile" accept=".db" style="margin-bottom:12px;width:100%;">
          <button class="btn btn-danger" id="restoreBtn">Restore Backup</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Auto Backup Setup</div>
            <div class="card-subtitle">Automatically saves a <code>.db</code> snapshot Daily, Weekly, or Monthly.</div>
          </div>
          <button class="btn btn-secondary btn-sm" id="runBackupNowBtn">Run Backup Now</button>
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label>Auto Backup Status</label>
            <select id="abEnabled">
              <option value="1" ${auto.auto_backup_enabled ? 'selected' : ''}>Enabled</option>
              <option value="0" ${!auto.auto_backup_enabled ? 'selected' : ''}>Disabled</option>
            </select>
          </div>
          <div class="form-group">
            <label>Backup Frequency</label>
            <select id="abFreq">
              <option value="daily" ${auto.auto_backup_frequency === 'daily' ? 'selected' : ''}>Daily</option>
              <option value="weekly" ${auto.auto_backup_frequency === 'weekly' ? 'selected' : ''}>Weekly</option>
              <option value="monthly" ${(!auto.auto_backup_frequency || auto.auto_backup_frequency === 'monthly') ? 'selected' : ''}>Monthly</option>
            </select>
          </div>
          <div class="form-group" id="abDayWrap" style="${auto.auto_backup_frequency && auto.auto_backup_frequency !== 'monthly' ? 'display:none;' : ''}">
            <label>Day of Month (1–28)</label>
            <input type="number" min="1" max="28" id="abDay" value="${auto.auto_backup_day || 1}">
          </div>
        </div>
        <div class="form-group">
          <label>Backup Folder Path (leave blank for default)</label>
          <div style="display:flex;gap:8px;">
            <input type="text" id="abDir" value="${esc(auto.auto_backup_dir || '')}" placeholder="Click Browse to choose a folder (optional)" style="flex:1;">
            <button type="button" class="btn btn-secondary" id="abBrowseBtn">Browse...</button>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
          <span style="font-size:12px;color:#64748b;">
            Folder: <strong>${auto.has_custom_dir ? esc(auto.auto_backup_dir) : 'Default Backup Folder'}</strong> | Last Backup: <strong>${esc(auto.last_auto_backup_at || 'Never')}</strong>
          </span>
          <button class="btn btn-primary" id="saveAutoBackupBtn">Save Auto Backup Settings</button>
        </div>
        ${auto.files.length > 0 ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Backup File</th><th class="num">Size</th><th>Created</th></tr></thead>
              <tbody>
                ${auto.files.slice(0, 10).map(f => `
                  <tr><td><strong>${esc(f.name)}</strong></td><td class="num">${f.size_kb} KB</td><td>${esc(f.modified_at)}</td></tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Service Control (Stop / Restart Server)</div>
            <div class="card-subtitle">Manage the background MandiCRM server process directly from settings.</div>
          </div>
          <div style="display:flex;gap:10px;">
            <button class="btn btn-secondary" id="restartSvcBtn">Restart Service</button>
            <button class="btn btn-danger" id="stopSvcBtn">Stop Service</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('abFreq').onchange = (e) => {
      document.getElementById('abDayWrap').style.display = e.target.value === 'monthly' ? '' : 'none';
    };

    document.getElementById('abBrowseBtn').onclick = async () => {
      try {
        const res = await api.post('/api/system/browse-folder', {});
        if (res.path) {
          document.getElementById('abDir').value = res.path;
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    document.getElementById('saveAutoBackupBtn').onclick = async () => {
      try {
        await api.put('/api/backup/auto-settings', {
          auto_backup_enabled: document.getElementById('abEnabled').value === '1',
          auto_backup_frequency: document.getElementById('abFreq').value,
          auto_backup_day: Number(document.getElementById('abDay').value) || 1,
          auto_backup_dir: document.getElementById('abDir').value.trim(),
        });
        toast('Auto backup settings saved', 'success');
        renderBackup(body);
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    document.getElementById('runBackupNowBtn').onclick = async () => {
      try {
        const res = await api.post('/api/backup/run-now', {});
        toast(`Backup saved: ${res.path}`, 'success');
        renderBackup(body);
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    document.getElementById('restartSvcBtn').onclick = async () => {
      if (!confirm('Restart the MandiCRM background service now?')) return;
      try {
        await api.post('/api/service/restart', {});
        toast('Restarting service... reloading in 2 seconds', 'info');
        setTimeout(() => window.location.reload(), 2000);
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    document.getElementById('stopSvcBtn').onclick = async () => {
      if (!confirm('Stop the MandiCRM service? You will need to launch MandiCRM again to reopen the app.')) return;
      try {
        await api.post('/api/service/stop', {});
        body.innerHTML = `<div class="card"><h3>Service Stopped</h3><p style="color:#64748b;margin-top:6px;">MandiCRM background service has been stopped. You can close this tab.</p></div>`;
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    document.getElementById('restoreBtn').onclick = async () => {
      const file = document.getElementById('restoreFile').files[0];
      if (!file) return toast('Please choose a .db backup file first.', 'error');
      if (!confirm('This will replace all current database data with the selected backup. Continue?')) return;
      try {
        const buf = await file.arrayBuffer();
        const res = await fetch('/api/backup/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buf,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Restore failed');
        toast(data.message, 'success');
        setTimeout(() => window.location.reload(), 1000);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  await render();
}
