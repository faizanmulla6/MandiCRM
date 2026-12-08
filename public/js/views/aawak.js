import {
  api,
  esc,
  fmtNum,
  fmtDate,
  todayISO,
  toast,
  showModal,
  attachAutocomplete,
  printThermalReceipt,
  renderMandiBrandHtml,
  printModalReceipt,
  shareOnWhatsApp,
  buildAawakWhatsAppText,
  renderThermalAawakHtml,
  getWhatsAppFooter,
  COMPANY_ATTRIBUTION
} from '../api.js';
import { getDraftAawakDeductions } from './txnEntry.js';

export async function renderAawak(container, ctx, subTab = 'entry', editAawak = null) {
  let currentTab = subTab || 'entry';
  let histFromDate = todayISO().slice(0, 8) + '01';
  let histToDate = todayISO();
  let histSearch = '';
  let adjFromDate = todayISO().slice(0, 8) + '01';
  let adjToDate = todayISO();
  let adjSearch = '';
  const histQs = new URLSearchParams({ fromDate: histFromDate, toDate: histToDate, search: histSearch }).toString();
  const adjQs = new URLSearchParams({ fromDate: adjFromDate, toDate: adjToDate, search: adjSearch }).toString();
  let [{ farmers }, { vegetables }, { transporters }, staffRes, pendingData, historyData, adjData] = await Promise.all([
    api.get('/api/farmers?active=1'),
    api.get('/api/vegetables'),
    api.get('/api/transporters?active=1').catch(() => ({ transporters: [] })),
    api.get('/api/users/active-names').catch(() => ({ users: [] })),
    api.get('/api/stock/pending'),
    api.get(`/api/aawak?${histQs}`),
    api.get(`/api/stock/adjustments?${adjQs}`)
  ]);
  const staffUsers = staffRes.users || [];

  const activeVegs = (vegetables || []).filter(v => v.active);
  const canAdjust = ctx.user?.role === 'admin' || ctx.user?.permissions?.stock_adj;

  container.innerHTML = `
    <div class="tabs no-print" style="margin-bottom:16px;">
      <button class="tab-btn ${currentTab === 'entry' ? 'active' : ''}" data-tab="entry">🚚 Aawak Entry (Arrival)</button>
      <button class="tab-btn ${currentTab === 'history' ? 'active' : ''}" data-tab="history">📋 Aawak History (${(historyData.entries || []).length})</button>
      <button class="tab-btn ${currentTab === 'pending' ? 'active' : ''}" id="awkPendingTabBtn" data-tab="pending">📦 Pending Stock (${(pendingData.pending_lots || []).length})</button>
      <button class="tab-btn ${currentTab === 'adjust' ? 'active' : ''}" data-tab="adjust">⚠️ Stock Adjustment</button>
    </div>
    <div id="aawak-tab-body"></div>
  `;

  async function refreshPendingLive() {
    try {
      pendingData = await api.get('/api/stock/pending');
      const tabBtn = container.querySelector('#awkPendingTabBtn');
      if (tabBtn) tabBtn.textContent = `📦 Pending Stock (${(pendingData.pending_lots || []).length})`;
    } catch (_) {}
  }

  const bodyEl = container.querySelector('#aawak-tab-body');
  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      currentTab = btn.dataset.tab;
      container.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      if (currentTab === 'pending' || currentTab === 'adjust') {
        await refreshPendingLive();
      }
      renderCurrentTab();
    });
  });

  function renderCurrentTab() {
    if (currentTab === 'entry') renderEntryTab();
    else if (currentTab === 'history') renderHistoryTab();
    else if (currentTab === 'pending') renderPendingTab();
    else renderAdjustTab();
  }

  function renderEntryTab() {
    const isEdit = Boolean(editAawak);
    let rows = isEdit
      ? [
          ...(editAawak.items || []).map(it => ({
            id: it.id,
            farmer_id: it.farmer_id,
            farmer_name: it.farmer_name,
            vegetable_id: it.vegetable_id,
            vegetable_name: it.vegetable_name,
            bags: it.bags,
            rent_per_bag: it.rent_per_bag,
            total_amount: it.total_amount
          })),
          ...Array.from({ length: 3 }, () => ({
            id: null, farmer_id: '', farmer_name: '', vegetable_id: '', vegetable_name: '', bags: '', rent_per_bag: '', total_amount: ''
          }))
        ]
      : Array.from({ length: 6 }, () => ({
          id: null, farmer_id: '', farmer_name: '', vegetable_id: '', vegetable_name: '', bags: '', rent_per_bag: '', total_amount: ''
        }));

    bodyEl.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">${isEdit ? `✏️ Edit Aawak (${esc(editAawak.aawak_no)})` : '🚚 Aawak Book (Arrival Stock Entry)'}</div>
            <div class="shortcut-bar" style="margin-top:4px;">
              <span><span class="kbd-badge">Alt+S</span> / <span class="kbd-badge">Ctrl+Enter</span> ${isEdit ? 'Update Aawak' : 'Save Aawak'}</span>
              <span><span class="kbd-badge">Alt+A</span> / <span class="kbd-badge">F2</span> Add 5 Rows</span>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${isEdit ? `<button type="button" class="btn btn-secondary btn-sm" id="awk-cancel-edit">Cancel Edit</button>` : ''}
            ${(!isEdit && ctx.firm?.mobile_sync_enabled) ? `<button type="button" class="btn btn-secondary btn-sm" id="awk-import-staff-btn">📥 Import Staff Aawak</button>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" id="awk-add-rows">+ Add 5 Rows (F2)</button>
            <button type="button" class="btn btn-primary btn-sm" id="awk-save-btn">${isEdit ? '💾 Update Aawak (Alt+S)' : '💾 Save Aawak (Alt+S)'}</button>
          </div>
        </div>
        <div class="card-body">
          <div class="form-grid" style="margin-bottom:14px;">
            <div class="form-group">
              <label>Arrival Date</label>
              <input type="date" id="awk-date" value="${isEdit ? editAawak.aawak_date : todayISO()}" />
            </div>
            <div class="form-group ac-wrap">
              <label>Driver / Transporter Name</label>
              <input type="text" id="awk-driver" value="${esc(isEdit ? editAawak.driver_name : '')}" placeholder="Search or enter driver name" autocomplete="off" />
            </div>
            <div class="form-group">
              <label>Vehicle Number (Optional)</label>
              <input type="text" id="awk-vehicle" value="${esc(isEdit ? editAawak.vehicle_no : '')}" placeholder="e.g. MH-12-AB-1234" style="text-transform:uppercase;" />
            </div>
            <div class="form-group">
              <label>Rent Paid By (Optional)</label>
              <select id="awk-rent-paid-by">
                <option value="">-- Not Paid / Credit --</option>
                ${Array.from(new Set([
                  ...staffUsers.map(u => u.full_name || u.username).filter(Boolean),
                  ...(isEdit && editAawak.rent_paid_by ? [editAawak.rent_paid_by] : [])
                ])).map(n => `<option value="${esc(n)}" ${(isEdit && editAawak.rent_paid_by === n) ? 'selected' : ''}>${esc(n)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table entry-table">
              <thead>
                <tr>
                  <th style="width:4%;">#</th>
                  <th style="width:27%;">Farmer Name</th>
                  <th style="width:23%;">Vegetable</th>
                  <th class="num" style="width:11%;">Bags</th>
                  <th class="num" style="width:13%;">Rent / Bag (₹)</th>
                  <th class="num" style="width:16%;">Total Amount (₹)</th>
                  <th style="width:6%;"></th>
                </tr>
              </thead>
              <tbody id="awk-tbody"></tbody>
              <tfoot>
                <tr style="background:#f8fafc;font-weight:700;">
                  <td colspan="3" style="text-align:right;">Totals</td>
                  <td class="num" id="awk-tot-bags">0</td>
                  <td></td>
                  <td class="num" id="awk-tot-amt">₹ 0.00</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    `;

    const tbody = bodyEl.querySelector('#awk-tbody');
    const driverInput = bodyEl.querySelector('#awk-driver');
    const vehicleInput = bodyEl.querySelector('#awk-vehicle');
    if (driverInput) {
      attachAutocomplete(
        driverInput,
        () => (transporters || []).map(t => ({ id: t.id, label: t.name, sub: t.vehicle_no || t.mobile_no, vehicle_no: t.vehicle_no })),
        (item) => {
          driverInput.value = item.label;
          if (item.vehicle_no && !vehicleInput.value.trim()) {
            vehicleInput.value = item.vehicle_no;
          }
        }
      );
    }

    function recalcTotals() {
      let tb = 0;
      let ta = 0;
      rows.forEach((r) => {
        tb += Number(r.bags) || 0;
        ta += Number(r.total_amount) || 0;
      });
      bodyEl.querySelector('#awk-tot-bags').textContent = tb;
      bodyEl.querySelector('#awk-tot-amt').textContent = '₹ ' + fmtNum(ta, 2);
    }

    function paintRows() {
      tbody.innerHTML = rows.map((r, idx) => `
        <tr data-idx="${idx}">
          <td style="text-align:center;color:var(--text-secondary);">${idx + 1}</td>
          <td class="ac-wrap"><input type="text" class="awk-farmer" value="${esc(r.farmer_name)}" placeholder="Search farmer..." autocomplete="off" /></td>
          <td class="ac-wrap"><input type="text" class="awk-veg" value="${esc(r.vegetable_name)}" placeholder="Search vegetable..." autocomplete="off" /></td>
          <td><input type="number" class="awk-bags num" min="0" step="1" value="${esc(r.bags)}" placeholder="0" /></td>
          <td><input type="number" class="awk-rent num" min="0" step="0.01" value="${esc(r.rent_per_bag)}" placeholder="0.00" /></td>
          <td><input type="number" class="awk-total num" min="0" step="0.01" value="${esc(r.total_amount)}" placeholder="0.00" /></td>
          <td style="text-align:center;"><button type="button" class="btn-clear-row awk-del" title="Clear row">✕</button></td>
        </tr>
      `).join('');

      tbody.querySelectorAll('tr').forEach((tr, idx) => {
        const fInput = tr.querySelector('.awk-farmer');
        const vInput = tr.querySelector('.awk-veg');
        const bInput = tr.querySelector('.awk-bags');
        const rInput = tr.querySelector('.awk-rent');
        const tInput = tr.querySelector('.awk-total');

        attachAutocomplete(
          fInput,
          () => farmers.map(f => ({ id: f.id, label: f.name, sub: f.village || f.mobile_no })),
          (item) => {
            rows[idx].farmer_id = item.id;
            rows[idx].farmer_name = item.label;
            vInput.focus();
          }
        );

        fInput.addEventListener('input', () => {
          const val = fInput.value.trim();
          rows[idx].farmer_name = fInput.value;
          const match = farmers.find(f => f.name.toLowerCase() === val.toLowerCase());
          rows[idx].farmer_id = match ? match.id : null;
        });

        attachAutocomplete(
          vInput,
          () => activeVegs.map(v => ({ id: v.id, label: v.name, sub: v.unit })),
          (item) => {
            rows[idx].vegetable_id = item.id;
            rows[idx].vegetable_name = item.label;
            bInput.focus();
          }
        );

        vInput.addEventListener('input', () => {
          const val = vInput.value.trim();
          rows[idx].vegetable_name = vInput.value;
          const match = activeVegs.find(v => v.name.toLowerCase() === val.toLowerCase());
          rows[idx].vegetable_id = match ? match.id : null;
        });

        const updateRowTotal = () => {
          const cleanBags = bInput.value.replace(/[^\d]/g, '');
          if (bInput.value !== cleanBags) bInput.value = cleanBags;
          const b = Number(cleanBags) || 0;
          const rent = Number(rInput.value) || 0;
          rows[idx].bags = cleanBags;
          rows[idx].rent_per_bag = rInput.value;
          const tot = Math.round(b * rent * 100) / 100;
          rows[idx].total_amount = tot ? String(tot) : '';
          tInput.value = rows[idx].total_amount;
          recalcTotals();
        };

        bInput.addEventListener('input', updateRowTotal);
        rInput.addEventListener('input', updateRowTotal);
        tInput.addEventListener('input', () => {
          rows[idx].total_amount = tInput.value;
          recalcTotals();
        });

        tr.querySelector('.awk-del').addEventListener('click', () => {
          rows[idx] = { farmer_id: '', farmer_name: '', vegetable_id: '', vegetable_name: '', bags: '', rent_per_bag: '', total_amount: '' };
          paintRows();
          recalcTotals();
        });
      });
    }

    async function saveAawak() {
      const candidateItems = rows.filter((r) => (r.farmer_id || (r.farmer_name && r.farmer_name.trim())) && (r.vegetable_id || (r.vegetable_name && r.vegetable_name.trim())) && Number(r.bags) > 0);
      if (!candidateItems.length) {
        return toast('Enter at least one valid row with Farmer, Vegetable & Bags > 0', 'error');
      }
      try {
        // Auto-create new Farmers & Vegetables in Masters (same as Transaction Entry)
        const created = [];
        for (const r of candidateItems) {
          const fName = (r.farmer_name || '').trim();
          if (!r.farmer_id && fName) {
            const existing = farmers.find(f => f.name.toLowerCase() === fName.toLowerCase());
            if (existing) {
              r.farmer_id = existing.id;
              r.farmer_name = existing.name;
            } else {
              const fRes = await api.post('/api/farmers', { name: fName });
              farmers.push(fRes.farmer);
              r.farmer_id = fRes.farmer.id;
              r.farmer_name = fRes.farmer.name;
              created.push(`Farmer "${fRes.farmer.name}"`);
            }
          }
          const vName = (r.vegetable_name || '').trim();
          if (!r.vegetable_id && vName) {
            const existing = activeVegs.find(v => v.name.toLowerCase() === vName.toLowerCase()) || vegetables.find(v => v.name.toLowerCase() === vName.toLowerCase());
            if (existing) {
              r.vegetable_id = existing.id;
              r.vegetable_name = existing.name;
            } else {
              const vRes = await api.post('/api/vegetables', { name: vName, unit: 'Qty', rate_divisor: 1 });
              vegetables.push(vRes.vegetable);
              activeVegs.push(vRes.vegetable);
              r.vegetable_id = vRes.vegetable.id;
              r.vegetable_name = vRes.vegetable.name;
              created.push(`Vegetable "${vRes.vegetable.name}"`);
            }
          }
        }
        if (created.length > 0) {
          toast(`Added to Masters: ${created.join(', ')}`, 'info');
        }

        const payload = {
          aawak_date: bodyEl.querySelector('#awk-date').value || todayISO(),
          driver_name: bodyEl.querySelector('#awk-driver').value.trim(),
          vehicle_no: bodyEl.querySelector('#awk-vehicle').value.trim().toUpperCase(),
          rent_paid_by: bodyEl.querySelector('#awk-rent-paid-by').value,
          notes: isEdit ? (editAawak.notes || '') : '',
          items: candidateItems.map((it) => ({
            id: it.id || null,
            farmer_id: Number(it.farmer_id),
            vegetable_id: Number(it.vegetable_id),
            bags: Number(it.bags),
            rent_per_bag: Number(it.rent_per_bag) || 0,
            total_amount: Number(it.total_amount) || 0
          }))
        };
        const res = isEdit
          ? await api.put(`/api/aawak/${editAawak.id}`, payload)
          : await api.post('/api/aawak', payload);
        toast(isEdit ? `Updated Aawak ${res.entry.aawak_no}` : `Saved Aawak ${res.entry.aawak_no}`, 'success');
        await renderAawak(container, ctx, 'history');
      } catch (err) {
        toast(err.message, 'error');
      }
    }

    if (isEdit) {
      bodyEl.querySelector('#awk-cancel-edit').addEventListener('click', () => renderAawak(container, ctx, 'history'));
    }

    bodyEl.querySelector('#awk-add-rows').addEventListener('click', () => {
      for (let i = 0; i < 5; i++) {
        rows.push({ farmer_id: '', farmer_name: '', vegetable_id: '', vegetable_name: '', bags: '', rent_per_bag: '', total_amount: '' });
      }
      paintRows();
    });
    bodyEl.querySelector('#awk-save-btn').addEventListener('click', saveAawak);

    const awkImpBtn = bodyEl.querySelector('#awk-import-staff-btn');
    if (awkImpBtn) {
      awkImpBtn.addEventListener('click', async () => {
        function applyAawakPayloadToGrid(obj) {
          const entries = Array.isArray(obj) ? obj : (obj.entries || []);
          let loadedRows = 0;
          for (const e of entries) {
            if (e.aawak_date && bodyEl.querySelector('#awk-date')) {
              bodyEl.querySelector('#awk-date').value = e.aawak_date;
            }
            if (e.driver_name && !driverInput.value.trim()) {
              driverInput.value = e.driver_name;
            }
            if (e.vehicle_no && !vehicleInput.value.trim()) {
              vehicleInput.value = e.vehicle_no;
            }
            if (e.rent_paid_by && bodyEl.querySelector('#awk-rent-paid-by')) {
              const sel = bodyEl.querySelector('#awk-rent-paid-by');
              if (!Array.from(sel.options).some(o => o.value === e.rent_paid_by)) {
                const opt = document.createElement('option');
                opt.value = e.rent_paid_by;
                opt.textContent = e.rent_paid_by;
                sel.appendChild(opt);
              }
              sel.value = e.rent_paid_by;
            }
            for (const it of (e.items || [])) {
              const fName = String(it.farmer_name || '').trim();
              const vName = String(it.vegetable_name || '').trim();
              const bags = Number(it.bags) || 0;
              const rent = Number(it.rent_per_bag) || 0;
              const tot = Number(it.total_amount) || Math.round(bags * rent * 100) / 100;
              const fMatch = farmers.find(f => f.name.toLowerCase() === fName.toLowerCase());
              const vMatch = activeVegs.find(v => v.name.toLowerCase() === vName.toLowerCase()) || vegetables.find(v => v.name.toLowerCase() === vName.toLowerCase());

              let emptyIdx = rows.findIndex(r => !r.farmer_id && !r.farmer_name && !r.vegetable_name && !(Number(r.bags) > 0));
              if (emptyIdx < 0) {
                rows.push({ id: null, farmer_id: '', farmer_name: '', vegetable_id: '', vegetable_name: '', bags: '', rent_per_bag: '', total_amount: '' });
                emptyIdx = rows.length - 1;
              }
              rows[emptyIdx] = {
                id: null,
                farmer_id: fMatch ? fMatch.id : '',
                farmer_name: fMatch ? fMatch.name : fName,
                vegetable_id: vMatch ? vMatch.id : '',
                vegetable_name: vMatch ? vMatch.name : vName,
                bags: bags || '',
                rent_per_bag: rent || '',
                total_amount: tot || '',
              };
              loadedRows++;
            }
          }
          paintRows();
          recalcTotals();
          return loadedRows;
        }

        const [lanInfo, batchRes] = await Promise.all([
          api.get('/api/mobile/lan/info').catch(() => ({ urls: [], lan_sync_pin: '123456' })),
          api.get('/api/mobile/lan/batches?type=aawak').catch(() => ({ batches: [] })),
        ]);

        showModal({
          title: '📥 Import Staff Aawak Data (Wi-Fi LAN or File)',
          wide: true,
          bodyHtml: `
            <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:12.5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <div>
                  <strong>📡 Same Wi-Fi / LAN Server:</strong>
                  ${(lanInfo.urls || []).length ? lanInfo.urls.map(u => `<code>${esc(u)}</code>`).join(' | ') : '<code>http://&lt;PC-IP&gt;:5050</code>'}
                  &nbsp;|&nbsp; <strong>PIN:</strong> <code>${esc(lanInfo.lan_sync_pin || '123456')}</code>
                </div>
                <button type="button" class="btn btn-secondary btn-xs" id="awkLanRefreshBtn">🔄 Refresh LAN Inbox</button>
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:8px;">
              <h4 style="margin:0;">1. Received via Wi-Fi LAN Inbox (Individual Entries)</h4>
              <button type="button" class="btn btn-primary btn-xs" id="awkLanLoadSelectedBtn">📥 Load Selected Entries</button>
            </div>
            <div class="table-wrap" style="max-height:240px;overflow-y:auto;margin-bottom:16px;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width:30px;"><input type="checkbox" id="awkLanSelectAll" style="width:auto;"></th>
                    <th>Aawak No / Time</th>
                    <th>Staff</th>
                    <th>Driver / Vehicle</th>
                    <th>Date</th>
                    <th class="num">Lots / Bags</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody id="awkLanBatchBody"></tbody>
              </table>
            </div>
            <h4 style="margin-bottom:6px;">2. Or Import Exported Aawak File (.json)</h4>
            <div class="form-group">
              <input type="file" id="awkSyncFile" accept=".json,application/json" />
            </div>
            <div id="awkSyncPreview" style="font-size:12.5px;color:#0f172a;margin-top:6px;"></div>
          `,
          footerHtml: `<button class="btn btn-secondary" id="awkImpCancel">Close</button><button class="btn btn-primary" id="awkImpLoad" disabled>Import Selected File</button>`,
          onMount: (close) => {
            let batches = batchRes.batches || [];
            const batchBody = document.getElementById('awkLanBatchBody');

            function renderBatches() {
              const entryRows = [];
              batches.forEach((b) => {
                let parsed = {};
                try { parsed = JSON.parse(b.payload_json || '{}'); } catch (_) {}
                const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
                entries.forEach((entry, eIdx) => {
                  const lots = Array.isArray(entry.items) ? entry.items : [];
                  const totalBags = entry.total_bags ?? lots.reduce((s, it) => s + (Number(it.bags) || 0), 0);
                  entryRows.push({ batch: b, entry, eIdx, lotCount: lots.length, totalBags });
                });
              });

              batchBody.innerHTML = entryRows.length === 0
                ? `<tr><td colspan="8" class="empty-state">No Aawak LAN entries received yet. Push from Staff Mobile App over Wi-Fi.</td></tr>`
                : entryRows.map((row, rIdx) => `
                  <tr>
                    <td><input type="checkbox" class="awk-lan-entry-cb" data-ridx="${rIdx}" ${row.batch.status === 'pending' ? 'checked' : ''} style="width:auto;"></td>
                    <td>
                      <strong>${esc(row.entry.aawak_no || `#${row.eIdx + 1}`)}</strong>
                      <div style="font-size:11px;color:#64748b;">${esc(row.batch.received_at)}</div>
                    </td>
                    <td><strong>${esc(row.entry.staff_name || row.batch.staff_name)}</strong></td>
                    <td>${esc(row.entry.driver_name || '—')}${row.entry.vehicle_no ? ` <small style="color:#64748b;">(${esc(row.entry.vehicle_no)})</small>` : ''}</td>
                    <td>${fmtDate(row.entry.aawak_date || row.batch.export_date)}</td>
                    <td class="num">${row.lotCount} / ${row.totalBags}</td>
                    <td><span class="badge ${row.batch.status === 'pending' ? 'badge-warning' : 'badge-success'}">${esc(row.batch.status)}</span></td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-primary btn-xs awk-lan-load-btn" data-ridx="${rIdx}">Load</button>
                      <button type="button" class="btn btn-danger btn-xs awk-lan-del-btn" data-id="${row.batch.id}" title="Delete entire batch">Del</button>
                    </td>
                  </tr>
                `).join('');

              const selAllCb = document.getElementById('awkLanSelectAll');
              const rowCbs = Array.from(batchBody.querySelectorAll('.awk-lan-entry-cb'));
              if (selAllCb) {
                selAllCb.checked = rowCbs.length > 0 && rowCbs.every(c => c.checked);
                selAllCb.onchange = () => {
                  rowCbs.forEach(c => { c.checked = selAllCb.checked; });
                };
              }

              batchBody.querySelectorAll('.awk-lan-load-btn').forEach(btn => {
                btn.onclick = async () => {
                  const row = entryRows[Number(btn.dataset.ridx)];
                  if (!row) return;
                  const count = applyAawakPayloadToGrid({ entries: [row.entry] });
                  await api.post(`/api/mobile/lan/batches/${row.batch.id}/mark-imported`, {}).catch(() => {});
                  close();
                  toast(`Loaded ${count} row(s) from ${row.entry.aawak_no || 'LAN entry'}!`, 'success');
                };
              });

              const loadSelBtn = document.getElementById('awkLanLoadSelectedBtn');
              if (loadSelBtn) {
                loadSelBtn.onclick = async () => {
                  const selected = rowCbs.filter(c => c.checked).map(c => entryRows[Number(c.dataset.ridx)]).filter(Boolean);
                  if (selected.length === 0) {
                    return toast('Select at least one Aawak entry to load.', 'error');
                  }
                  const count = applyAawakPayloadToGrid({ entries: selected.map(s => s.entry) });
                  const batchIds = [...new Set(selected.map(s => s.batch.id))];
                  await Promise.all(batchIds.map(id => api.post(`/api/mobile/lan/batches/${id}/mark-imported`, {}).catch(() => {})));
                  close();
                  toast(`Loaded ${count} row(s) from ${selected.length} selected Aawak entry(s)!`, 'success');
                };
              }

              batchBody.querySelectorAll('.awk-lan-del-btn').forEach(btn => {
                btn.onclick = async () => {
                  await api.del(`/api/mobile/lan/batches/${btn.dataset.id}`);
                  batches = (await api.get('/api/mobile/lan/batches?type=aawak')).batches || [];
                  renderBatches();
                };
              });
            }
            renderBatches();

            document.getElementById('awkLanRefreshBtn').onclick = async () => {
              batches = (await api.get('/api/mobile/lan/batches?type=aawak')).batches || [];
              renderBatches();
            };

            let parsedJson = null;
            const fileEl = document.getElementById('awkSyncFile');
            const prevEl = document.getElementById('awkSyncPreview');
            const loadBtn = document.getElementById('awkImpLoad');
            document.getElementById('awkImpCancel').onclick = close;

            fileEl.addEventListener('change', async () => {
              const f = fileEl.files[0];
              if (!f) return;
              try {
                const obj = JSON.parse(await f.text());
                const entries = Array.isArray(obj) ? obj : (obj.entries || []);
                const itemCnt = entries.reduce((s, e) => s + (Array.isArray(e.items) ? e.items.length : 0), 0);
                if (!itemCnt) {
                  prevEl.innerHTML = `<span style="color:#dc2626;">No Aawak items found in this file.</span>`;
                  loadBtn.disabled = true;
                } else {
                  parsedJson = obj;
                  prevEl.innerHTML = `<span class="badge badge-success">Ready: ${entries.length} Aawak entry(s), ${itemCnt} item(s)</span>`;
                  loadBtn.disabled = false;
                }
              } catch (err) {
                prevEl.innerHTML = `<span style="color:#dc2626;">Invalid file: ${esc(err.message)}</span>`;
                loadBtn.disabled = true;
              }
            });

            loadBtn.onclick = () => {
              if (!parsedJson) return;
              const count = applyAawakPayloadToGrid(parsedJson);
              close();
              toast(`Imported ${count} Aawak row(s) from file!`, 'success');
            };
          }
        });
      });
    }

    const onKey = (e) => {
      if (!document.body.contains(bodyEl)) {
        window.removeEventListener('keydown', onKey);
        return;
      }
      if ((e.altKey && e.key.toLowerCase() === 's') || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        saveAawak();
      } else if ((e.altKey && e.key.toLowerCase() === 'a') || e.key === 'F2') {
        e.preventDefault();
        bodyEl.querySelector('#awk-add-rows')?.click();
      }
    };
    window.addEventListener('keydown', onKey);

    paintRows();
    recalcTotals();
  }

  function renderHistoryTab() {
    const entries = historyData.entries || [];
    bodyEl.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">📋 Aawak Arrival History (${entries.length})</div>
          <button class="btn btn-primary btn-sm" id="awk-new-btn">+ New Aawak Entry</button>
        </div>
        <div class="card-body">
          <div class="form-grid" style="margin-bottom:14px;">
            <div class="form-group"><label>From Date</label><input type="date" id="awkHistFrom" value="${histFromDate}"></div>
            <div class="form-group"><label>To Date</label><input type="date" id="awkHistTo" value="${histToDate}"></div>
            <div class="form-group"><label>Search Aawak / Driver / Vehicle</label><input type="text" id="awkHistSearch" value="${esc(histSearch)}" placeholder="AWK-... or driver"></div>
            <div class="form-group" style="justify-content:flex-end;">
              <button class="btn btn-secondary" id="awkHistFilterBtn">Apply Filter</button>
            </div>
          </div>
          <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Aawak No</th>
                <th>Date</th>
                <th>Driver Name</th>
                <th>Vehicle No</th>
                <th class="num">Total Bags</th>
                <th class="num">Total Rent (₹)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${entries.length ? entries.map((e) => `
                <tr>
                  <td><strong>${esc(e.aawak_no)}</strong></td>
                  <td>${fmtDate(e.aawak_date)}</td>
                  <td>${esc(e.driver_name || '—')}</td>
                  <td>${esc(e.vehicle_no || '—')}</td>
                  <td class="num">${e.total_bags}</td>
                  <td class="num"><strong>₹ ${fmtNum(e.total_amount, 2)}</strong></td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button class="btn btn-secondary btn-xs awk-view-btn" data-id="${e.id}">🖨 Slip / WhatsApp</button>
                      <button class="btn btn-primary btn-xs awk-edit-entry" data-id="${e.id}">Edit</button>
                      <button class="btn btn-danger btn-xs awk-del-entry" data-id="${e.id}">Delete</button>
                    </div>
                  </td>
                </tr>
              `).join('') : '<tr><td colspan="7" class="empty-state">No Aawak entries recorded yet.</td></tr>'}
            </tbody>
          </table>
          </div>
        </div>
      </div>
    `;

    bodyEl.querySelector('#awkHistFilterBtn').addEventListener('click', async () => {
      histFromDate = bodyEl.querySelector('#awkHistFrom').value;
      histToDate = bodyEl.querySelector('#awkHistTo').value;
      histSearch = bodyEl.querySelector('#awkHistSearch').value.trim();
      const qs = new URLSearchParams({ fromDate: histFromDate, toDate: histToDate, search: histSearch }).toString();
      const fresh = await api.get(`/api/aawak?${qs}`);
      historyData.entries = fresh.entries || [];
      renderHistoryTab();
    });

    bodyEl.querySelector('#awk-new-btn').addEventListener('click', () => {
      container.querySelector('[data-tab="entry"]').click();
    });

    bodyEl.querySelectorAll('.awk-view-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const data = await api.get(`/api/aawak/${btn.dataset.id}`);
        const entry = data.entry;
        showModal({
          title: `Aawak Slip — ${entry.aawak_no}`,
          wide: true,
          bodyHtml: `
            <div class="mandi-bill">
              <div class="mandi-bill-top">
                ${renderMandiBrandHtml(ctx.firm, 'AAWAK (ARRIVAL STOCK) SLIP')}
              </div>
              <div class="mandi-meta-row">
                <div>
                  <div><strong>Aawak No:</strong> ${esc(entry.aawak_no)}</div>
                  <div><strong>Driver:</strong> ${esc(entry.driver_name || '—')} ${entry.vehicle_no ? `| <strong>Vehicle:</strong> ${esc(entry.vehicle_no)}` : ''}</div>
                </div>
                <div style="text-align:right;">
                  <div><strong>Date:</strong> ${fmtDate(entry.aawak_date)}</div>
                </div>
              </div>
              <table class="mandi-table">
                <thead>
                  <tr>
                    <th>SNo</th><th>Farmer</th><th>Vegetable</th><th class="num">Bags</th><th class="num">Sold</th><th class="num">Pending</th><th class="num">Rent/Bag</th><th class="num">Total (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  ${(entry.items || []).map((it, idx) => `
                    <tr class="item-row">
                      <td>${idx + 1}</td>
                      <td><strong>${esc(it.farmer_name)}</strong></td>
                      <td>${esc(it.vegetable_name)}</td>
                      <td class="num">${it.bags}</td>
                      <td class="num">${it.sold_bags || 0}</td>
                      <td class="num"><strong>${it.pending_bags ?? it.bags}</strong></td>
                      <td class="num">${fmtNum(it.rent_per_bag, 2)}</td>
                      <td class="num">${fmtNum(it.total_amount, 2)}</td>
                    </tr>
                  `).join('')}
                  <tr class="total-row">
                    <td colspan="3" style="text-align:right;">Totals</td>
                    <td class="num">${entry.total_bags}</td>
                    <td colspan="3"></td>
                    <td class="num">₹ ${fmtNum(entry.total_amount, 2)}</td>
                  </tr>
                </tbody>
              </table>
              <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1 of 1</span></div>
            </div>
          `,
          footerHtml: `
            <button class="btn btn-success btn-sm" id="awkWaBtn">💬 WhatsApp</button>
            <button class="btn btn-secondary btn-sm" id="awkThBtn">🖨 Thermal (80mm)</button>
            <button class="btn btn-primary btn-sm" id="awkA4Btn">🖨 Print A4</button>
            <button class="btn btn-secondary btn-sm" id="awkCloseBtn">Close</button>
          `,
          onMount: (close) => {
            document.getElementById('awkCloseBtn').onclick = close;
            document.getElementById('awkWaBtn').onclick = () => shareOnWhatsApp('', buildAawakWhatsAppText(ctx.firm, entry));
            document.getElementById('awkThBtn').onclick = () => printThermalReceipt(renderThermalAawakHtml(ctx.firm, entry), ctx.firm, 'aawak');
            document.getElementById('awkA4Btn').onclick = () => printModalReceipt(ctx.firm, 'aawak');
          }
        });
      });
    });

    bodyEl.querySelectorAll('.awk-edit-entry').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const data = await api.get(`/api/aawak/${btn.dataset.id}`);
          await renderAawak(container, ctx, 'entry', data.entry);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    bodyEl.querySelectorAll('.awk-del-entry').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this Aawak entry?')) return;
        try {
          await api.del(`/api/aawak/${btn.dataset.id}`);
          toast('Aawak entry deleted', 'success');
          await renderAawak(container, ctx, 'history');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  function renderPendingTab() {
    const lots = pendingData.pending_lots || [];
    const summary = pendingData.summary || [];
    const draft = getDraftAawakDeductions();
    const hasDraft = draft.totalBags > 0;
    const draftByDatePair = new Map();
    if (hasDraft) {
      for (const l of lots) {
        const dBags = draft.allocatedByLot.get(l.aawak_item_id) || 0;
        if (dBags > 0) {
          const dk = `${l.aawak_date}::${l.farmer_id}::${l.vegetable_id}`;
          draftByDatePair.set(dk, Math.round(((draftByDatePair.get(dk) || 0) + dBags) * 100) / 100);
        }
      }
    }

    bodyEl.innerHTML = `
      ${hasDraft ? `
        <div style="background:#fffbeb;border:1px solid #fcd34d;color:#92400e;border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:13px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <span><strong>📝 Live Sawal Grid Draft Active:</strong> ${draft.totalBags} bag(s) entered/imported in Transaction Entry (deductions confirm permanently when you click Save &amp; Review → Confirm).</span>
        </div>
      ` : ''}
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <div class="card-title">📦 Pending Stock Summary (Farmer + Vegetable)</div>
          <button class="btn btn-secondary btn-xs" id="awkPendingRefreshBtn">🔄 Refresh Live</button>
        </div>
        <div class="card-body table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Arrival Date</th>
                <th>Farmer</th>
                <th>Vegetable</th>
                <th class="num">Arrived Bags</th>
                <th class="num">Sold Bags</th>
                <th class="num">Adjusted Bags</th>
                <th class="num">Pending Bags</th>
                ${hasDraft ? `<th class="num">In Sawal Draft</th><th class="num">Live Balance</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${summary.length ? summary.map((s) => {
                const dk = `${s.aawak_date}::${s.farmer_id}::${s.vegetable_id}`;
                const draftBags = hasDraft ? (draftByDatePair.get(dk) || 0) : 0;
                const liveBal = Math.round((s.pending_bags - draftBags) * 100) / 100;
                return `
                  <tr>
                    <td>${fmtDate(s.aawak_date)}</td>
                    <td><strong>${esc(s.farmer_name)}</strong></td>
                    <td>${esc(s.vegetable_name)}</td>
                    <td class="num">${s.arrived_bags}</td>
                    <td class="num">${s.sold_bags}</td>
                    <td class="num">${s.adjusted_bags}</td>
                    <td class="num"><span class="badge ${s.pending_bags > 0 ? 'badge-warning' : 'badge-success'}">${s.pending_bags}</span></td>
                    ${hasDraft ? `<td class="num">${draftBags || '—'}</td><td class="num"><strong>${liveBal}</strong></td>` : ''}
                  </tr>
                `;
              }).join('') : `<tr><td colspan="${hasDraft ? 9 : 7}" class="empty-state">No pending stock! All arrivals are sold or adjusted.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">🌾 Lot-wise Pending Stock (Connect to Sawal Book)</div>
        </div>
        <div class="card-body table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Aawak No</th>
                <th>Arrival Date</th>
                <th>Driver / Vehicle</th>
                <th>Farmer</th>
                <th>Vegetable</th>
                <th class="num">Arrived</th>
                <th class="num">Sold</th>
                <th class="num">Adj.</th>
                <th class="num">Pending</th>
                ${hasDraft ? `<th class="num">In Draft</th><th class="num">Live</th>` : ''}
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${lots.length ? lots.map((l) => {
                const draftLotBags = hasDraft ? (draft.allocatedByLot.get(l.aawak_item_id) || 0) : 0;
                const liveLotBal = Math.round((l.pending_bags - draftLotBags) * 100) / 100;
                return `
                  <tr>
                    <td><strong>${esc(l.aawak_no)}</strong></td>
                    <td>${fmtDate(l.aawak_date)}</td>
                    <td>${esc(l.driver_name || '—')} ${l.vehicle_no ? `(${esc(l.vehicle_no)})` : ''}</td>
                    <td><strong>${esc(l.farmer_name)}</strong></td>
                    <td>${esc(l.vegetable_name)}</td>
                    <td class="num">${l.arrived_bags}</td>
                    <td class="num">${l.sold_bags}</td>
                    <td class="num">${l.adjusted_bags}</td>
                    <td class="num"><strong style="color:#d97706;">${l.pending_bags}</strong></td>
                    ${hasDraft ? `<td class="num">${draftLotBags || '—'}</td><td class="num"><strong>${liveLotBal}</strong></td>` : ''}
                    <td>
                      <button class="btn btn-primary btn-xs sell-in-sawal"
                        data-item-id="${l.aawak_item_id}"
                        data-farmer-id="${l.farmer_id}"
                        data-farmer-name="${esc(l.farmer_name)}"
                        data-veg-id="${l.vegetable_id}"
                        data-veg-name="${esc(l.vegetable_name)}"
                        data-unit="${esc(l.vegetable_unit || 'Qty')}"
                        data-bags="${liveLotBal > 0 ? liveLotBal : l.pending_bags}"
                        data-rent="${l.rent_per_bag || 0}">Sell in Sawal →</button>
                    </td>
                  </tr>
                `;
              }).join('') : `<tr><td colspan="${hasDraft ? 12 : 10}" class="empty-state">No pending Aawak lots.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    bodyEl.querySelector('#awkPendingRefreshBtn')?.addEventListener('click', async () => {
      await refreshPendingLive();
      renderPendingTab();
      toast('Pending Stock refreshed live', 'info');
    });

    bodyEl.querySelectorAll('.sell-in-sawal').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.__pendingSawalDraft = {
          aawak_item_id: Number(btn.dataset.itemId),
          farmer_id: Number(btn.dataset.farmerId),
          farmer_name: btn.dataset.farmerName,
          vegetable_id: Number(btn.dataset.vegId),
          vegetable_name: btn.dataset.vegName,
          unit: btn.dataset.unit,
          bags: Number(btn.dataset.bags),
          rent_per_bag: Number(btn.dataset.rent) || 0
        };
        if (ctx.navigate) ctx.navigate('txn-entry');
      });
    });
  }

  function renderAdjustTab() {
    const lots = pendingData.pending_lots || [];
    const adjustments = adjData.adjustments || [];

    bodyEl.innerHTML = `
      ${canAdjust ? `
        <div class="card" style="margin-bottom:16px;">
          <div class="card-header">
            <div>
              <div class="card-title">⚠️ Record Stock Adjustment (Damaged / Spoiled)</div>
              <div class="card-subtitle">Enter Damaged / Spoiled Qty directly on any Pending Stock row and click Save</div>
            </div>
            <div class="form-group" style="margin:0;flex-direction:row;align-items:center;gap:8px;">
              <label style="margin:0;">Adj. Date:</label>
              <input type="date" id="adj-date" value="${todayISO()}" style="padding:5px 8px;" />
            </div>
          </div>
          <div class="card-body">
            <div class="table-wrap" style="margin-bottom:16px;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Aawak No</th>
                    <th>Date</th>
                    <th>Farmer</th>
                    <th>Vegetable</th>
                    <th class="num">Pending</th>
                    <th class="num" style="width:110px;">Damaged Qty</th>
                    <th style="width:155px;">Reason</th>
                    <th style="width:150px;">Notes</th>
                    <th style="width:75px;"></th>
                  </tr>
                </thead>
                <tbody>
                  ${lots.length ? lots.map((l, idx) => `
                    <tr data-lot-idx="${idx}">
                      <td><strong>${esc(l.aawak_no)}</strong></td>
                      <td>${fmtDate(l.aawak_date)}</td>
                      <td><strong>${esc(l.farmer_name)}</strong></td>
                      <td>${esc(l.vegetable_name)}</td>
                      <td class="num"><span class="badge badge-warning">${l.pending_bags}</span></td>
                      <td class="num"><input type="number" class="lot-adj-bags num" min="0.01" max="${l.pending_bags}" step="1" placeholder="0" style="width:90px;padding:4px 6px;" /></td>
                      <td>
                        <select class="lot-adj-reason" style="padding:4px 6px;font-size:12px;">
                          <option value="Spoiled">Spoiled / Rotten</option>
                          <option value="Damaged">Damaged in Transit</option>
                          <option value="Weight Loss">Weight Loss</option>
                          <option value="Returned">Returned to Farmer</option>
                          <option value="Other">Other</option>
                        </select>
                      </td>
                      <td><input type="text" class="lot-adj-notes" placeholder="Note..." style="padding:4px 6px;font-size:12px;" /></td>
                      <td><button type="button" class="btn btn-primary btn-xs lot-adj-save" data-idx="${idx}">Save</button></td>
                    </tr>
                  `).join('') : '<tr><td colspan="9" class="empty-state">No pending Aawak lots available.</td></tr>'}
                </tbody>
              </table>
            </div>

            <details style="border-top:1px solid var(--border);padding-top:12px;">
              <summary style="cursor:pointer;font-weight:600;font-size:13px;color:var(--text-secondary);">+ Direct Adjustment (Without Aawak Lot)</summary>
              <div class="form-grid" style="margin-top:12px;">
                <div class="form-group">
                  <label>Farmer</label>
                  <select id="adj-farmer">
                    <option value="">-- Select Farmer --</option>
                    ${farmers.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label>Vegetable</label>
                  <select id="adj-veg">
                    <option value="">-- Select Vegetable --</option>
                    ${activeVegs.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label>Damaged / Spoiled Bags</label>
                  <input type="number" id="adj-bags" min="1" step="1" placeholder="e.g. 2" />
                </div>
                <div class="form-group">
                  <label>Reason</label>
                  <select id="adj-reason">
                    <option value="Spoiled">Spoiled / Rotten</option>
                    <option value="Damaged">Damaged in Transit</option>
                    <option value="Weight Loss">Weight Loss / Shrinkage</option>
                    <option value="Returned">Returned to Farmer</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div class="form-group" style="grid-column:span 2;">
                  <label>Notes</label>
                  <input type="text" id="adj-notes" placeholder="Optional explanation" />
                </div>
              </div>
              <div style="margin-top:8px;">
                <button class="btn btn-primary btn-sm" id="adj-save-btn">Save Direct Adjustment</button>
              </div>
            </details>
          </div>
        </div>
      ` : '<div class="card" style="margin-bottom:16px;"><div class="card-body">You have view-only access to stock adjustments.</div></div>'}

      <div class="card">
        <div class="card-header"><div class="card-title">Stock Adjustment History (${adjustments.length})</div></div>
        <div class="card-body">
          <div class="form-grid" style="margin-bottom:14px;">
            <div class="form-group"><label>From Date</label><input type="date" id="adjHistFrom" value="${adjFromDate}"></div>
            <div class="form-group"><label>To Date</label><input type="date" id="adjHistTo" value="${adjToDate}"></div>
            <div class="form-group"><label>Search Farmer / Veg / Aawak</label><input type="text" id="adjHistSearch" value="${esc(adjSearch)}" placeholder="Search..."></div>
            <div class="form-group" style="justify-content:flex-end;">
              <button class="btn btn-secondary" id="adjHistFilterBtn">Apply Filter</button>
            </div>
          </div>
          <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th><th>Aawak Ref</th><th>Farmer</th><th>Vegetable</th><th class="num">Bags</th><th>Reason</th><th>Notes</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${adjustments.length ? adjustments.map((a, idx) => `
                <tr>
                  <td>${fmtDate(a.adj_date)}</td>
                  <td>${esc(a.aawak_no || 'Direct')}</td>
                  <td><strong>${esc(a.farmer_name)}</strong></td>
                  <td>${esc(a.vegetable_name)}</td>
                  <td class="num"><span class="badge badge-danger">-${a.bags}</span></td>
                  <td>${esc(a.reason)}</td>
                  <td>${esc(a.notes || '—')}</td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button class="btn btn-secondary btn-xs adj-rec-btn" data-idx="${idx}">🖨 Receipt</button>
                      ${canAdjust ? `<button class="btn btn-primary btn-xs adj-edit-btn" data-idx="${idx}">Edit</button><button class="btn btn-danger btn-xs adj-del-btn" data-id="${a.id}">Del</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('') : '<tr><td colspan="8" class="empty-state">No stock adjustments in this date range.</td></tr>'}
            </tbody>
          </table>
          </div>
        </div>
      </div>
    `;

    bodyEl.querySelector('#adjHistFilterBtn').addEventListener('click', async () => {
      adjFromDate = bodyEl.querySelector('#adjHistFrom').value;
      adjToDate = bodyEl.querySelector('#adjHistTo').value;
      adjSearch = bodyEl.querySelector('#adjHistSearch').value.trim();
      const qs = new URLSearchParams({ fromDate: adjFromDate, toDate: adjToDate, search: adjSearch }).toString();
      const fresh = await api.get(`/api/stock/adjustments?${qs}`);
      adjData.adjustments = fresh.adjustments || [];
      renderAdjustTab();
    });

    if (canAdjust) {
      bodyEl.querySelectorAll('.lot-adj-save').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.dataset.idx);
          const lot = lots[idx];
          const tr = btn.closest('tr');
          const bags = Number(tr.querySelector('.lot-adj-bags').value);
          if (!(bags > 0)) return toast('Enter positive Damaged Qty', 'error');
          try {
            await api.post('/api/stock/adjustments', {
              adj_date: bodyEl.querySelector('#adj-date').value || todayISO(),
              aawak_item_id: lot.aawak_item_id,
              farmer_id: lot.farmer_id,
              vegetable_id: lot.vegetable_id,
              bags,
              reason: tr.querySelector('.lot-adj-reason').value,
              notes: tr.querySelector('.lot-adj-notes').value.trim(),
            });
            toast(`Saved adjustment (-${bags} bags) for ${lot.farmer_name}`, 'success');
            await renderAawak(container, ctx, 'adjust');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });

      bodyEl.querySelectorAll('.adj-edit-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const a = adjustments[Number(btn.dataset.idx)];
          if (!a) return;
          showModal({
            title: `Edit Stock Adjustment — ${a.farmer_name} (${a.vegetable_name})`,
            bodyHtml: `
              <div class="form-grid">
                <div class="form-group"><label>Date</label><input type="date" id="eaDate" value="${a.adj_date}"></div>
                <div class="form-group"><label>Damaged / Adjusted Bags (0 to delete)</label><input type="number" id="eaBags" min="0" step="1" value="${a.bags}"></div>
              </div>
              <div class="form-grid">
                <div class="form-group"><label>Reason</label>
                  <select id="eaReason">
                    ${['Spoiled', 'Damaged', 'Weight Loss', 'Returned', 'Other'].map(r => `<option value="${r}" ${a.reason === r ? 'selected' : ''}>${r}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group"><label>Notes</label><input type="text" id="eaNotes" value="${esc(a.notes || '')}"></div>
              </div>
            `,
            footerHtml: `<button class="btn btn-secondary" id="eaCancel">Cancel</button><button class="btn btn-primary" id="eaSave">Update</button>`,
            onMount: (close) => {
              document.getElementById('eaCancel').onclick = close;
              document.getElementById('eaSave').onclick = async () => {
                try {
                  const res = await api.put(`/api/stock/adjustments/${a.id}`, {
                    adj_date: document.getElementById('eaDate').value,
                    bags: Number(document.getElementById('eaBags').value),
                    reason: document.getElementById('eaReason').value,
                    notes: document.getElementById('eaNotes').value.trim(),
                  });
                  toast(res.deleted ? 'Stock adjustment deleted' : 'Stock adjustment updated', 'success');
                  close();
                  await renderAawak(container, ctx, 'adjust');
                } catch (err) {
                  toast(err.message, 'error');
                }
              };
            },
          });
        });
      });

      bodyEl.querySelectorAll('.adj-del-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this stock adjustment?')) return;
          try {
            await api.del(`/api/stock/adjustments/${btn.dataset.id}`);
            toast('Stock adjustment deleted', 'success');
            await renderAawak(container, ctx, 'adjust');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    }

    bodyEl.querySelectorAll('.adj-rec-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = adjustments[Number(btn.dataset.idx)];
        if (!a) return;
        const thermalHtml = `
          <div class="thermal-receipt">
            <div class="tr-center tr-bold" style="font-size:13px;">${esc(ctx.firm?.firm_name || 'VEGETABLE MERCHANT')}</div>
            <div class="tr-center tr-bold">STOCK ADJUSTMENT RECEIPT</div>
            <div class="tr-hr"></div>
            <div class="tr-row"><span>Date: ${fmtDate(a.adj_date)}</span><span>Ref: ${esc(a.aawak_no || 'Direct')}</span></div>
            <div class="tr-bold">Farmer: ${esc(a.farmer_name)}</div>
            <div class="tr-hr"></div>
            <div class="tr-row"><span>Vegetable:</span><span>${esc(a.vegetable_name)}</span></div>
            <div class="tr-row tr-bold"><span>Adjusted Bags:</span><span>-${a.bags}</span></div>
            <div class="tr-row"><span>Reason:</span><span>${esc(a.reason)}</span></div>
            ${a.notes ? `<div>Notes: ${esc(a.notes)}</div>` : ''}
            <div class="tr-hr"></div>
            <div class="tr-center" style="font-size:10px;">${COMPANY_ATTRIBUTION}</div>
          </div>
        `;
        const waFooter = getWhatsAppFooter(ctx.firm);
        const waLines = [
          `*${ctx.firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
          `STOCK ADJUSTMENT | ${fmtDate(a.adj_date)}`,
          `Farmer: *${a.farmer_name}* | Ref: ${a.aawak_no || 'Direct'}`,
          `Vegetable: *${a.vegetable_name}* | Adjusted: *-${a.bags} bags*`,
          `Reason: ${a.reason}${a.notes ? ` (${a.notes})` : ''}`,
        ];
        if (waFooter) waLines.push('', `_${waFooter}_`);
        const waMsg = waLines.join('\n');

        showModal({
          title: `Stock Adjustment Receipt — ${a.farmer_name}`,
          wide: true,
          bodyHtml: `
            <div class="mandi-bill">
              <div class="mandi-bill-top">
                <div class="mandi-bill-logo-wrap"><img src="${ctx.firm?.logo_data || '/logo.svg'}" class="mandi-bill-logo" alt="Logo"></div>
                ${renderMandiBrandHtml(ctx.firm, 'FARMER STOCK ADJUSTMENT RECEIPT (DAMAGED / SPOILED)')}
                <div style="width:72px;text-align:right;font-size:11.5px;font-weight:600;">Farmer Copy</div>
              </div>
              <div class="mandi-meta-row">
                <div>
                  <div style="font-size:15px;font-weight:800;">Farmer: ${esc(a.farmer_name)}</div>
                  <div style="font-size:11.5px;color:#475569;">${a.farmer_village ? esc(a.farmer_village) + ' | ' : ''}Mob: ${esc(a.farmer_mobile || '—')}</div>
                </div>
                <div style="text-align:right;">
                  <div><strong>Date: ${fmtDate(a.adj_date)}</strong></div>
                  <div>Ref: ${esc(a.aawak_no || 'Direct')}</div>
                </div>
              </div>
              <table class="mandi-table">
                <thead>
                  <tr><th>SNo</th><th>Vegetable</th><th>Reason</th><th class="num">Adjusted Bags</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  <tr class="item-row">
                    <td>1</td>
                    <td><strong>${esc(a.vegetable_name)}</strong></td>
                    <td>${esc(a.reason)}</td>
                    <td class="num"><strong style="color:#dc2626;">-${a.bags}</strong></td>
                    <td>${esc(a.notes || '—')}</td>
                  </tr>
                </tbody>
              </table>
              <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1 of 1</span></div>
            </div>
          `,
          footerHtml: `
            <button class="btn btn-success btn-sm" id="adjWaBtn">💬 WhatsApp</button>
            <button class="btn btn-secondary btn-sm" id="adjThBtn">🖨 Thermal (80mm)</button>
            <button class="btn btn-primary btn-sm" id="adjA4Btn">🖨 Print A4</button>
            <button class="btn btn-secondary btn-sm" id="adjCloseBtn">Close</button>
          `,
          onMount: (close) => {
            document.getElementById('adjCloseBtn').onclick = close;
            document.getElementById('adjWaBtn').onclick = () => shareOnWhatsApp(a.farmer_mobile || '', waMsg);
            document.getElementById('adjThBtn').onclick = () => printThermalReceipt(thermalHtml, ctx.firm, 'farmer');
            document.getElementById('adjA4Btn').onclick = () => printModalReceipt(ctx.firm, 'farmer');
          }
        });
      });
    });

    if (canAdjust) {
      const fSel = bodyEl.querySelector('#adj-farmer');
      const vSel = bodyEl.querySelector('#adj-veg');

      bodyEl.querySelector('#adj-save-btn').addEventListener('click', async () => {
        const farmer_id = Number(fSel.value);
        const vegetable_id = Number(vSel.value);
        const bags = Number(bodyEl.querySelector('#adj-bags').value);
        if (!farmer_id || !vegetable_id || !(bags > 0)) {
          return toast('Select Farmer, Vegetable and positive Bags', 'error');
        }
        try {
          await api.post('/api/stock/adjustments', {
            adj_date: bodyEl.querySelector('#adj-date').value || todayISO(),
            aawak_item_id: null,
            farmer_id,
            vegetable_id,
            bags,
            reason: bodyEl.querySelector('#adj-reason').value,
            notes: bodyEl.querySelector('#adj-notes').value.trim()
          });
          toast('Stock adjustment saved', 'success');
          await renderAawak(container, ctx, 'adjust');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  }

  renderCurrentTab();
}
