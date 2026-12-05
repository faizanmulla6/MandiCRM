import { api, fmtINR, esc, toast, showModal } from '../api.js';

export async function renderMasters(container, { user, firm }) {
  let activeTab = 'farmers';
  const mobileSyncEnabled = Boolean(firm?.mobile_sync_enabled);

  async function render() {
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
        <div class="tabs" style="margin-bottom:0;flex:1;">
          <button class="tab-btn ${activeTab === 'farmers' ? 'active' : ''}" data-tab="farmers">Farmers Master</button>
          <button class="tab-btn ${activeTab === 'buyers' ? 'active' : ''}" data-tab="buyers">Buyers Master</button>
          <button class="tab-btn ${activeTab === 'vegetables' ? 'active' : ''}" data-tab="vegetables">Vegetables (Item Master)</button>
          <button class="tab-btn ${activeTab === 'hamali' ? 'active' : ''}" data-tab="hamali">Hamali Charges Master</button>
          <button class="tab-btn ${activeTab === 'transporters' ? 'active' : ''}" data-tab="transporters">Transporters (Drivers)</button>
          ${user.role === 'admin' ? `<button class="tab-btn ${activeTab === 'users' ? 'active' : ''}" data-tab="users">Users Management</button>` : ''}
        </div>
        ${mobileSyncEnabled ? `<a href="/api/mobile/export-bundle?download=1" class="btn btn-success btn-sm" title="Export all Masters & Stock for Android Mobile App first login">📱 Export Mobile Setup (.json)</a>` : ''}
      </div>
      <div id="masterTabBody"></div>
    `;
    container.querySelectorAll('.tab-btn').forEach(btn => {
      btn.onclick = () => { activeTab = btn.dataset.tab; render(); };
    });
    const body = document.getElementById('masterTabBody');
    if (activeTab === 'farmers') await renderPartyTab(body, 'farmers', 'Farmer');
    else if (activeTab === 'buyers') await renderPartyTab(body, 'buyers', 'Buyer');
    else if (activeTab === 'vegetables') await renderVegetablesTab(body);
    else if (activeTab === 'hamali') await renderHamaliTab(body);
    else if (activeTab === 'transporters') await renderTransportersTab(body);
    else if (activeTab === 'users') await renderUsersTab(body);
  }

  async function renderPartyTab(body, endpoint, label) {
    const res = await api.get(`/api/${endpoint}`);
    const list = res[endpoint];
    const addrField = endpoint === 'farmers' ? 'village' : 'address';
    const addrLabel = endpoint === 'farmers' ? 'Village / Place' : 'Shop / Address';

    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${label} Master (${list.length})</div>
            <div class="card-subtitle">Manage ${label.toLowerCase()}s, opening balances, and CSV bulk upload</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input type="text" id="partySearch" placeholder="Search ${label.toLowerCase()}..." style="width:200px;">
            <button class="btn btn-secondary" id="importCsvBtn">Upload CSV</button>
            <a class="btn btn-secondary" href="/api/${endpoint}/export-csv">Export CSV</a>
            <button class="btn btn-primary" id="addPartyBtn">+ Add ${label}</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table" id="partyTable">
            <thead>
              <tr>
                <th>Name</th>
                <th>Mobile No</th>
                <th>${addrLabel}</th>
                <th class="num">Opening Balance</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${list.map(p => `
                <tr>
                  <td><strong>${esc(p.name)}</strong></td>
                  <td>${esc(p.mobile_no || '—')}</td>
                  <td>${esc(p[addrField] || '—')}</td>
                  <td class="num">${fmtINR(p.opening_balance)}</td>
                  <td><span class="badge ${p.active ? 'badge-success' : 'badge-slate'}">${p.active ? 'Active' : 'Inactive'}</span></td>
                  <td>
                    <button class="btn btn-secondary btn-sm edit-party-btn" data-id="${p.id}">Edit</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('partySearch').addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      body.querySelectorAll('#partyTable tbody tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    });

    const openPartyModal = (existing = null) => {
      showModal({
        title: existing ? `Edit ${label}` : `Add ${label}`,
        bodyHtml: `
          <div class="form-group"><label>${label} Name *</label><input id="mName" value="${esc(existing?.name || '')}" required></div>
          <div class="form-grid">
            <div class="form-group"><label>Mobile No</label><input id="mMobile" value="${esc(existing?.mobile_no || '')}"></div>
            <div class="form-group"><label>Opening / Current Balance (₹)</label><input id="mBal" type="number" step="0.01" value="${existing ? existing.opening_balance : 0}"></div>
          </div>
          <div class="form-group"><label>${addrLabel}</label><input id="mAddr" value="${esc(existing?.[addrField] || '')}"></div>
          <div class="form-group"><label>Notes</label><input id="mNotes" value="${esc(existing?.notes || '')}"></div>
          ${existing ? `
            <div class="form-group"><label>Status</label>
              <select id="mActive">
                <option value="1" ${existing.active ? 'selected' : ''}>Active</option>
                <option value="0" ${!existing.active ? 'selected' : ''}>Inactive</option>
              </select>
            </div>` : ''}
        `,
        footerHtml: `
          <button class="btn btn-secondary" id="mCancel">Cancel</button>
          <button class="btn btn-primary" id="mSave">Save ${label}</button>
        `,
        onMount: (close) => {
          document.getElementById('mCancel').onclick = close;
          document.getElementById('mSave').onclick = async () => {
            try {
              const payload = {
                name: document.getElementById('mName').value.trim(),
                mobile_no: document.getElementById('mMobile').value.trim(),
                opening_balance: Number(document.getElementById('mBal').value) || 0,
                [addrField]: document.getElementById('mAddr').value.trim(),
                notes: document.getElementById('mNotes').value.trim(),
              };
              if (existing) {
                payload.active = document.getElementById('mActive').value === '1';
                await api.put(`/api/${endpoint}/${existing.id}`, payload);
                toast(`${label} updated`, 'success');
              } else {
                await api.post(`/api/${endpoint}`, payload);
                toast(`${label} added`, 'success');
              }
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('addPartyBtn').onclick = () => openPartyModal(null);
    body.querySelectorAll('.edit-party-btn').forEach(btn => {
      btn.onclick = () => {
        const item = list.find(x => x.id === Number(btn.dataset.id));
        openPartyModal(item);
      };
    });

    document.getElementById('importCsvBtn').onclick = () => {
      showModal({
        title: `Import ${label}s via CSV`,
        bodyHtml: `
          <p style="margin-bottom:10px;color:#64748b;">
            CSV format: <code>Name,Mobile_no,Current_Balance</code> (header row required).
          </p>
          <div class="form-group">
            <label>Choose CSV File</label>
            <input type="file" id="csvFile" accept=".csv,text/csv">
          </div>
          <div class="form-group">
            <label>Or Paste CSV Text</label>
            <textarea id="csvText" rows="6" placeholder="Name,Mobile_no,Current_Balance&#10;Ramesh Patil,9876543210,1500"></textarea>
          </div>
        `,
        footerHtml: `
          <button class="btn btn-secondary" id="csvCancel">Cancel</button>
          <button class="btn btn-primary" id="csvUploadBtn">Import CSV</button>
        `,
        onMount: (close) => {
          document.getElementById('csvCancel').onclick = close;
          document.getElementById('csvFile').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (file) {
              document.getElementById('csvText').value = await file.text();
            }
          });
          document.getElementById('csvUploadBtn').onclick = async () => {
            try {
              const csv = document.getElementById('csvText').value;
              const r = await api.post(`/api/${endpoint}/import-csv`, { csv });
              toast(`Imported ${r.imported} ${label.toLowerCase()}(s)`, 'success');
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };
  }

  async function renderTransportersTab(body) {
    const { transporters } = await api.get('/api/transporters');
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Transporters / Drivers Master (${transporters.length})</div>
            <div class="card-subtitle">Driver names from Aawak entries automatically link here &amp; feed the Transporter Ledger</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input type="text" id="trSearch" placeholder="Search transporter..." style="width:200px;">
            <button class="btn btn-primary" id="addTrBtn">+ Add Transporter</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Driver / Transporter Name</th>
                <th>Mobile</th>
                <th>Default Vehicle No</th>
                <th class="num">Opening Bal</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody id="trBody">
              ${transporters.length === 0 ? `<tr><td colspan="6" class="empty-state">No transporters yet.</td></tr>` :
                transporters.map(t => `
                  <tr data-search="${esc((t.name + ' ' + t.mobile_no + ' ' + t.vehicle_no).toLowerCase())}">
                    <td><strong>${esc(t.name)}</strong></td>
                    <td>${esc(t.mobile_no || '—')}</td>
                    <td>${esc(t.vehicle_no || '—')}</td>
                    <td class="num">${fmtINR(t.opening_balance)}</td>
                    <td><span class="badge ${t.active ? 'badge-success' : 'badge-slate'}">${t.active ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <button class="btn btn-secondary btn-xs tr-edit-btn" data-id="${t.id}">Edit</button>
                      <button class="btn btn-danger btn-xs tr-del-btn" data-id="${t.id}">Del</button>
                    </td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('trSearch').oninput = (e) => {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('#trBody tr[data-search]').forEach(tr => {
        tr.style.display = tr.dataset.search.includes(q) ? '' : 'none';
      });
    };

    const openTrModal = (existing = null) => {
      showModal({
        title: existing ? 'Edit Transporter / Driver' : 'Add Transporter / Driver',
        bodyHtml: `
          <div class="form-group"><label>Driver / Transporter Name *</label><input id="trName" value="${esc(existing?.name || '')}"></div>
          <div class="form-grid">
            <div class="form-group"><label>Mobile No</label><input id="trMob" value="${esc(existing?.mobile_no || '')}"></div>
            <div class="form-group"><label>Default Vehicle No</label><input id="trVeh" value="${esc(existing?.vehicle_no || '')}" style="text-transform:uppercase;"></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Opening Payable Balance (₹)</label><input id="trOpen" type="number" step="0.01" value="${existing?.opening_balance ?? 0}"></div>
            ${existing ? `
              <div class="form-group"><label>Status</label>
                <select id="trActive">
                  <option value="1" ${existing.active ? 'selected' : ''}>Active</option>
                  <option value="0" ${!existing.active ? 'selected' : ''}>Inactive</option>
                </select>
              </div>` : ''}
          </div>
          <div class="form-group"><label>Notes</label><input id="trNotes" value="${esc(existing?.notes || '')}"></div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="trCancel">Cancel</button><button class="btn btn-primary" id="trSave">Save</button>`,
        onMount: (close) => {
          document.getElementById('trCancel').onclick = close;
          document.getElementById('trSave').onclick = async () => {
            try {
              const payload = {
                name: document.getElementById('trName').value.trim(),
                mobile_no: document.getElementById('trMob').value.trim(),
                vehicle_no: document.getElementById('trVeh').value.trim().toUpperCase(),
                opening_balance: Number(document.getElementById('trOpen').value) || 0,
                notes: document.getElementById('trNotes').value.trim(),
              };
              if (existing) {
                payload.active = document.getElementById('trActive').value === '1';
                await api.put(`/api/transporters/${existing.id}`, payload);
                toast('Transporter updated', 'success');
              } else {
                await api.post('/api/transporters', payload);
                toast('Transporter added', 'success');
              }
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('addTrBtn').onclick = () => openTrModal();
    body.querySelectorAll('.tr-edit-btn').forEach(btn => {
      btn.onclick = () => openTrModal(transporters.find(t => t.id === Number(btn.dataset.id)));
    });
    body.querySelectorAll('.tr-del-btn').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Delete this transporter?')) return;
        try {
          await api.del(`/api/transporters/${btn.dataset.id}`);
          toast('Transporter deleted', 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });
  }

  async function renderVegetablesTab(body) {
    const { vegetables } = await api.get('/api/vegetables');
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Vegetables (Item Master)</div>
            <div class="card-subtitle">Rate calculation: Qty = Qty × Rate (divisor 1), Kg = (Qty ÷ 10) × Rate (divisor 10, e.g. 230 kg @ ₹70 = 23 × 70 = ₹1610)</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-secondary" id="importVegCsvBtn">Upload CSV</button>
            <a class="btn btn-secondary" href="/api/vegetables/export-csv">Export CSV</a>
            <button class="btn btn-primary" id="addVegBtn">+ Add Vegetable</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Vegetable Name</th>
                <th>Unit</th>
                <th class="num">Rate Divisor</th>
                <th>Calculation Formula</th>
                <th>Hamali Rule</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${vegetables.map(v => `
                <tr>
                  <td><strong>${esc(v.name)}</strong></td>
                  <td><span class="badge ${v.unit === 'Kg' ? 'badge-indigo' : 'badge-slate'}">${v.unit}</span></td>
                  <td class="num">${v.rate_divisor}</td>
                  <td>${v.rate_divisor === 1 ? 'Qty × Rate' : `(Qty ÷ ${v.rate_divisor}) × Rate`}</td>
                  <td>${v.hamali_rate ? `${fmtINR(v.hamali_rate)} (${v.hamali_charge_type.replace('_', ' ')})` : 'Uses Default'}</td>
                  <td><span class="badge ${v.active ? 'badge-success' : 'badge-slate'}">${v.active ? 'Active' : 'Inactive'}</span></td>
                  <td><button class="btn btn-secondary btn-sm edit-veg-btn" data-id="${v.id}">Edit</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const openVegModal = (existing = null) => {
      showModal({
        title: existing ? 'Edit Vegetable' : 'Add Vegetable',
        bodyHtml: `
          <div class="form-group"><label>Vegetable Name *</label><input id="vName" value="${esc(existing?.name || '')}"></div>
          <div class="form-grid">
            <div class="form-group"><label>Unit</label>
              <select id="vUnit">
                <option value="Qty" ${(!existing || existing.unit === 'Qty') ? 'selected' : ''}>Qty (per piece/box/crate)</option>
                <option value="Kg" ${existing?.unit === 'Kg' ? 'selected' : ''}>Kg (weight based)</option>
              </select>
            </div>
            <div class="form-group"><label>Rate Divisor (1 for Qty, 10 for per 10 Kg)</label>
              <input id="vDiv" type="number" step="0.01" value="${existing ? existing.rate_divisor : 1}">
            </div>
          </div>
          <div class="form-group"><label>Notes / Reference</label><input id="vNotes" value="${esc(existing?.notes || '')}"></div>
          ${existing ? `
            <div class="form-group"><label>Status</label>
              <select id="vActive">
                <option value="1" ${existing.active ? 'selected' : ''}>Active</option>
                <option value="0" ${!existing.active ? 'selected' : ''}>Inactive</option>
              </select>
            </div>` : ''}
        `,
        footerHtml: `
          <button class="btn btn-secondary" id="vCancel">Cancel</button>
          <button class="btn btn-primary" id="vSave">Save</button>
        `,
        onMount: (close) => {
          document.getElementById('vUnit').onchange = (e) => {
            if (!existing) {
              document.getElementById('vDiv').value = e.target.value === 'Kg' ? 10 : 1;
            }
          };
          document.getElementById('vCancel').onclick = close;
          document.getElementById('vSave').onclick = async () => {
            try {
              const payload = {
                name: document.getElementById('vName').value.trim(),
                unit: document.getElementById('vUnit').value,
                rate_divisor: Number(document.getElementById('vDiv').value) || 1,
                notes: document.getElementById('vNotes').value.trim(),
              };
              if (existing) {
                payload.active = document.getElementById('vActive').value === '1';
                await api.put(`/api/vegetables/${existing.id}`, payload);
                toast('Vegetable updated', 'success');
              } else {
                await api.post('/api/vegetables', payload);
                toast('Vegetable added', 'success');
              }
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('addVegBtn').onclick = () => openVegModal(null);
    document.getElementById('importVegCsvBtn').onclick = () => {
      showModal({
        title: 'Import Vegetables (Item Master) via CSV',
        bodyHtml: `
          <p style="margin-bottom:10px;color:#64748b;">
            CSV format: <code>Name,Unit,Rate_Divisor,Notes</code> (Unit: <code>Qty</code> or <code>Kg</code>).
          </p>
          <div class="form-group">
            <label>Choose CSV File</label>
            <input type="file" id="vegCsvFile" accept=".csv,text/csv">
          </div>
          <div class="form-group">
            <label>Or Paste CSV Text</label>
            <textarea id="vegCsvText" rows="6" placeholder="Name,Unit,Rate_Divisor,Notes&#10;Potato,Kg,10,Rate per 10Kg&#10;Brinjal,Qty,1,Qty*rate"></textarea>
          </div>
        `,
        footerHtml: `
          <button class="btn btn-secondary" id="vegCsvCancel">Cancel</button>
          <button class="btn btn-primary" id="vegCsvUploadBtn">Import CSV</button>
        `,
        onMount: (close) => {
          document.getElementById('vegCsvCancel').onclick = close;
          document.getElementById('vegCsvFile').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (file) document.getElementById('vegCsvText').value = await file.text();
          });
          document.getElementById('vegCsvUploadBtn').onclick = async () => {
            try {
              const r = await api.post('/api/vegetables/import-csv', { csv: document.getElementById('vegCsvText').value });
              toast(`Imported ${r.imported} vegetable(s)`, 'success');
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };
    body.querySelectorAll('.edit-veg-btn').forEach(btn => {
      btn.onclick = () => openVegModal(vegetables.find(v => v.id === Number(btn.dataset.id)));
    });
  }

  async function renderHamaliTab(body) {
    const [{ hamali_rates }, { vegetables }] = await Promise.all([
      api.get('/api/hamali'),
      api.get('/api/vegetables'),
    ]);

    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Hamali Charges Master (Item-wise & Default Per-Item)</div>
            <div class="card-subtitle">Deducted from Farmer receipts. Item-specific rules override the Default rule.</div>
          </div>
          <button class="btn btn-primary" id="addHamaliBtn">+ Set Item Hamali</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Applicable To</th>
                <th>Charge Method</th>
                <th class="num">Rate (₹)</th>
                <th>Description</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${hamali_rates.map(h => `
                <tr>
                  <td><strong>${h.vegetable_id ? esc(h.vegetable_name) : 'DEFAULT (All Other Items)'}</strong></td>
                  <td><span class="badge badge-indigo">${esc(h.charge_type.replace('_', ' '))}</span></td>
                  <td class="num"><strong>${fmtINR(h.rate)}</strong></td>
                  <td>${esc(h.description || '—')}</td>
                  <td>
                    <button class="btn btn-secondary btn-sm edit-hamali-btn" data-id="${h.id}">Edit</button>
                    ${h.vegetable_id ? `<button class="btn btn-danger btn-sm del-hamali-btn" data-id="${h.id}">Remove</button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const openHamaliModal = (existing = null) => {
      showModal({
        title: existing ? 'Edit Hamali Rule' : 'Set Item-Wise Hamali',
        bodyHtml: `
          <div class="form-group"><label>Vegetable</label>
            <select id="hVeg" ${existing ? 'disabled' : ''}>
              <option value="">DEFAULT (All Other Items)</option>
              ${vegetables.map(v => `<option value="${v.id}" ${existing?.vegetable_id === v.id ? 'selected' : ''}>${esc(v.name)} (${v.unit})</option>`).join('')}
            </select>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Charge Method</label>
              <select id="hType">
                <option value="per_bag" ${existing?.charge_type === 'per_bag' ? 'selected' : ''}>Per Bag</option>
                <option value="per_qty" ${existing?.charge_type === 'per_qty' ? 'selected' : ''}>Per Qty</option>
                <option value="per_10kg" ${existing?.charge_type === 'per_10kg' ? 'selected' : ''}>Per 10 Kg</option>
                <option value="fixed" ${existing?.charge_type === 'fixed' ? 'selected' : ''}>Fixed per Lot</option>
              </select>
            </div>
            <div class="form-group"><label>Rate (₹)</label>
              <input id="hRate" type="number" step="0.01" value="${existing ? existing.rate : 10}">
            </div>
          </div>
          <div class="form-group"><label>Description</label><input id="hDesc" value="${esc(existing?.description || '')}"></div>
        `,
        footerHtml: `
          <button class="btn btn-secondary" id="hCancel">Cancel</button>
          <button class="btn btn-primary" id="hSave">Save Hamali</button>
        `,
        onMount: (close) => {
          document.getElementById('hCancel').onclick = close;
          document.getElementById('hSave').onclick = async () => {
            try {
              const vegVal = document.getElementById('hVeg').value;
              await api.post('/api/hamali', {
                vegetable_id: vegVal ? Number(vegVal) : null,
                charge_type: document.getElementById('hType').value,
                rate: Number(document.getElementById('hRate').value) || 0,
                description: document.getElementById('hDesc').value.trim(),
              });
              toast('Hamali rule saved', 'success');
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('addHamaliBtn').onclick = () => openHamaliModal(null);
    body.querySelectorAll('.edit-hamali-btn').forEach(btn => {
      btn.onclick = () => openHamaliModal(hamali_rates.find(h => h.id === Number(btn.dataset.id)));
    });
    body.querySelectorAll('.del-hamali-btn').forEach(btn => {
      btn.onclick = async () => {
        await api.del(`/api/hamali/${btn.dataset.id}`);
        toast('Hamali rule removed', 'success');
        render();
      };
    });
  }

  async function renderUsersTab(body) {
    const { users } = await api.get('/api/users');
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Users Management</div>
            <div class="card-subtitle">Create admin and staff logins</div>
          </div>
          <button class="btn btn-primary" id="addUserBtn">+ Add User</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Username</th><th>Full Name</th><th>Role</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${users.map(u => `
                <tr>
                  <td><strong>${esc(u.username)}</strong></td>
                  <td>${esc(u.full_name)}</td>
                  <td><span class="badge badge-indigo">${esc(u.role)}</span></td>
                  <td><span class="badge ${u.active ? 'badge-success' : 'badge-slate'}">${u.active ? 'Active' : 'Disabled'}</span></td>
                  <td><button class="btn btn-secondary btn-sm edit-user-btn" data-id="${u.id}">Edit</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const PERM_DEFS = [
      ['dashboard_summary', 'Dashboard Summary (KPIs & Recent)'],
      ['aawak', 'Aawak Book & Pending Stock'],
      ['stock_adj', 'Stock Adjustment (Damage/Spoiled)'],
      ['txn_entry', 'Transactions Entry'],
      ['txn_edit', 'History, Edit & Delete'],
      ['reports', 'Reports & Receipts'],
      ['ledgers', 'Account Ledgers & Payments'],
      ['ledger_edit', 'Edit/Delete All Ledgers (Farmer/Buyer/Transporter/Staff)'],
      ['masters', 'Master Data'],
      ['accounts', 'My Accounts & Settings'],
    ];

    const openUserModal = (existing = null) => {
      const perms = existing?.permissions || { txn_entry: true, txn_edit: false, reports: true, ledgers: false, masters: false, accounts: false };
      showModal({
        title: existing ? 'Edit User & Privileges' : 'Add User & Privileges',
        bodyHtml: `
          ${!existing ? `<div class="form-group"><label>Username *</label><input id="uName"></div>` : ''}
          <div class="form-group"><label>Full Name *</label><input id="uFull" value="${esc(existing?.full_name || '')}"></div>
          <div class="form-grid">
            <div class="form-group"><label>Role</label>
              <select id="uRole">
                <option value="staff" ${existing?.role === 'staff' ? 'selected' : ''}>Staff (Custom Privileges)</option>
                <option value="admin" ${existing?.role === 'admin' ? 'selected' : ''}>Admin (Full Access)</option>
              </select>
            </div>
            <div class="form-group"><label>${existing ? 'New Password (leave blank to keep)' : 'Password *'}</label>
              <input id="uPass" type="password">
            </div>
          </div>
          <div class="form-group" id="permBoxWrap">
            <label>Module Privileges (for Staff)</label>
            <div class="perm-grid">
              ${PERM_DEFS.map(([k, lbl]) => `
                <label class="perm-item">
                  <input type="checkbox" class="u-perm" data-key="${k}" ${perms[k] ? 'checked' : ''}>
                  <span>${lbl}</span>
                </label>
              `).join('')}
            </div>
          </div>
          ${existing ? `
            <div class="form-group"><label>Status</label>
              <select id="uActive">
                <option value="1" ${existing.active ? 'selected' : ''}>Active</option>
                <option value="0" ${!existing.active ? 'selected' : ''}>Disabled</option>
              </select>
            </div>` : ''}
        `,
        footerHtml: `
          <button class="btn btn-secondary" id="uCancel">Cancel</button>
          <button class="btn btn-primary" id="uSave">Save User</button>
        `,
        onMount: (close) => {
          const roleEl = document.getElementById('uRole');
          const permWrap = document.getElementById('permBoxWrap');
          const syncVis = () => { permWrap.style.display = roleEl.value === 'admin' ? 'none' : ''; };
          roleEl.onchange = syncVis;
          syncVis();

          document.getElementById('uCancel').onclick = close;
          document.getElementById('uSave').onclick = async () => {
            try {
              const permissions = {};
              document.querySelectorAll('.u-perm').forEach(cb => { permissions[cb.dataset.key] = cb.checked; });
              if (existing) {
                await api.put(`/api/users/${existing.id}`, {
                  full_name: document.getElementById('uFull').value.trim(),
                  role: roleEl.value,
                  permissions,
                  password: document.getElementById('uPass').value || undefined,
                  active: document.getElementById('uActive').value === '1',
                });
                toast('User updated', 'success');
              } else {
                await api.post('/api/users', {
                  username: document.getElementById('uName').value.trim(),
                  full_name: document.getElementById('uFull').value.trim(),
                  role: roleEl.value,
                  permissions,
                  password: document.getElementById('uPass').value,
                });
                toast('User created', 'success');
              }
              close();
              render();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('addUserBtn').onclick = () => openUserModal(null);
    body.querySelectorAll('.edit-user-btn').forEach(btn => {
      btn.onclick = () => openUserModal(users.find(u => u.id === Number(btn.dataset.id)));
    });
  }

  await render();
}
