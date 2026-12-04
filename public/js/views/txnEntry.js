import { api, fmtINR, fmtNum, fmtDate, round2, todayISO, esc, toast, showModal, attachAutocomplete, COMPANY_ATTRIBUTION } from '../api.js';

function parseQtyExpr(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  if (s.includes('+')) {
    return s.split('+').reduce((sum, p) => {
      const n = Number(p.trim());
      return sum + (Number.isFinite(n) && n >= 0 ? n : 0);
    }, 0);
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

// Persist unsaved New Transaction draft across tab navigation
let draftEntry = null;

export async function renderTxnEntry(container, { firm, editTxnId = null, navigate, user }) {
  const [{ farmers }, { buyers }, { vegetables }, { hamali_rates }, staffRes] = await Promise.all([
    api.get('/api/farmers?active=1'),
    api.get('/api/buyers?active=1'),
    api.get('/api/vegetables'),
    api.get('/api/hamali'),
    api.get('/api/users/active-names').catch(() => ({ users: [] })),
  ]);
  const staffUsers = staffRes.users || [];
  const defaultStaffName = user?.full_name || user?.username || '';
  const staffOptions = Array.from(new Set([
    ...staffUsers.map(u => u.full_name || u.username).filter(Boolean),
    ...(defaultStaffName ? [defaultStaffName] : []),
  ]));

  const activeVegs = vegetables.filter(v => v.active);
  const vegMap = new Map(vegetables.map(v => [v.id, v]));

  const defaultHamali = hamali_rates.find(h => h.vegetable_id === null) || { charge_type: 'per_bag', rate: 0 };
  const vegHamaliMap = new Map(hamali_rates.filter(h => h.vegetable_id !== null).map(h => [h.vegetable_id, h]));

  function calcRowHamali(vegId, bags, qty) {
    const rule = vegHamaliMap.get(vegId) || defaultHamali;
    if (!rule || !rule.rate) return 0;
    const r = Number(rule.rate) || 0;
    if (rule.charge_type === 'per_bag') return round2((Number(bags) || 0) * r);
    if (rule.charge_type === 'per_qty') return round2((Number(qty) || 0) * r);
    if (rule.charge_type === 'per_10kg') return round2(((Number(qty) || 0) / 10) * r);
    if (rule.charge_type === 'fixed') return round2(r);
    return 0;
  }

  let existingTxn = null;
  if (editTxnId) {
    const res = await api.get(`/api/transactions/${editTxnId}`);
    existingTxn = res.transaction;
  }

  const useDraft = !existingTxn && draftEntry;
  const initialDate = existingTxn ? existingTxn.txn_date : (useDraft ? draftEntry.txn_date : todayISO());
  const nextPreview = existingTxn ? { txnNo: existingTxn.txn_no } : await api.get(`/api/transactions/next-number?date=${initialDate}`);
  const defaultCommPct = existingTxn
    ? existingTxn.commission_pct
    : (useDraft ? draftEntry.commission_pct : (firm?.default_commission_pct ?? 8));

  const rowCount = useDraft
    ? Math.max(30, draftEntry.rows.length)
    : Math.max(30, existingTxn ? existingTxn.items.length + 5 : 30);

  const rowsState = Array.from({ length: rowCount }, (_, i) => {
    if (useDraft && draftEntry.rows[i]) {
      return { ...draftEntry.rows[i] };
    }
    const item = existingTxn && existingTxn.items[i];
    if (item) {
      return {
        aawak_item_id: item.aawak_item_id || null,
        farmer_id: item.farmer_id,
        farmer_name: item.farmer_name,
        buyer_id: item.buyer_id || existingTxn.buyer_id,
        buyer_name: item.buyer_name || existingTxn.buyer_name,
        vegetable_id: item.vegetable_id,
        vegetable_name: item.vegetable_name,
        unit: item.vegetable_unit,
        rate_divisor: item.rate_divisor,
        bags: item.bags,
        qty: item.qty_expr || item.qty,
        rate: item.rate,
        buyer_rate: item.buyer_rate || '',
        amount: item.amount,
        buyer_amount: item.buyer_amount || item.amount,
        commission_pct: item.commission_pct,
        commission_amount: item.commission_amount,
        total_amount: item.total_amount,
        staff_name: item.staff_name || '',
      };
    }
    return {
      aawak_item_id: null,
      aawak_rent_per_bag: 0,
      farmer_id: null, farmer_name: '',
      buyer_id: null, buyer_name: '',
      vegetable_id: null, vegetable_name: '',
      unit: '', rate_divisor: 1,
      bags: '', qty: '', rate: '', buyer_rate: '',
      amount: 0, buyer_amount: 0, commission_pct: defaultCommPct,
      commission_amount: 0, total_amount: 0,
      staff_name: '',
    };
  });

  // V2: If navigated from Pending Stock ("Sell in Sawal"), pre-fill first empty row
  if (!existingTxn && window.__pendingSawalDraft) {
    const d = window.__pendingSawalDraft;
    window.__pendingSawalDraft = null;
    const targetIdx = rowsState.findIndex(r => !r.farmer_id && !r.farmer_name && !r.vegetable_name);
    if (targetIdx >= 0) {
      const veg = vegMap.get(d.vegetable_id);
      rowsState[targetIdx].aawak_item_id = d.aawak_item_id;
      rowsState[targetIdx].aawak_rent_per_bag = Number(d.rent_per_bag) || 0;
      rowsState[targetIdx].farmer_id = d.farmer_id;
      rowsState[targetIdx].farmer_name = d.farmer_name;
      rowsState[targetIdx].vegetable_id = d.vegetable_id;
      rowsState[targetIdx].vegetable_name = d.vegetable_name;
      rowsState[targetIdx].unit = veg ? veg.unit : (d.unit || 'Qty');
      rowsState[targetIdx].rate_divisor = veg ? veg.rate_divisor : 1;
      rowsState[targetIdx].bags = d.bags;
    }
  }

  const existingDedMap = new Map();
  if (existingTxn && existingTxn.farmer_deductions) {
    for (const d of existingTxn.farmer_deductions) {
      existingDedMap.set(d.farmer_id, d);
    }
  }

  let defaultBuyer = existingTxn
    ? { id: existingTxn.buyer_id, label: existingTxn.buyer_name }
    : (useDraft ? draftEntry.defaultBuyer : null);

  function saveDraft() {
    if (existingTxn) return;
    const txnDateEl = document.getElementById('txnDate');
    const defBuyerEl = document.getElementById('defaultBuyerInput');
    const defCommEl = document.getElementById('defaultCommInput');
    const notesEl = document.getElementById('txnNotes');
    draftEntry = {
      txn_date: txnDateEl ? txnDateEl.value : initialDate,
      defaultBuyer: defaultBuyer ? { ...defaultBuyer } : null,
      defaultBuyerText: defBuyerEl ? defBuyerEl.value : '',
      commission_pct: defCommEl ? defCommEl.value : defaultCommPct,
      notes: notesEl ? notesEl.value : '',
      rows: rowsState.map(r => ({ ...r })),
    };
  }

  container.innerHTML = `
    <div class="card" style="padding:16px 18px;margin-bottom:14px;">
      <div class="card-header" style="margin-bottom:10px;">
        <div>
          <div class="card-title">${existingTxn ? `Edit Transaction (${esc(existingTxn.txn_no)})` : 'New Transaction Entry'}</div>
          <div class="card-subtitle">Type Farmer, Vegetable &amp; Buyer (new names auto-save to Masters on Save &amp; Review). Kg items auto-calculate per 10 Kg.</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span class="badge badge-indigo" id="txnIdBadge" style="font-size:13px;padding:5px 12px;">${esc(nextPreview.txnNo)}</span>
          <button class="btn btn-secondary btn-sm" id="loadAawakBtn" title="Alt+L">📦 Load Pending Aawak</button>
          ${existingTxn ? `<button class="btn btn-secondary btn-sm" id="cancelEditBtn">Cancel Edit</button>` : ''}
        </div>
      </div>

      <div class="form-grid">
        <div class="form-group">
          <label>Transaction Date *</label>
          <input type="date" id="txnDate" value="${initialDate}">
        </div>
        <div class="form-group ac-wrap">
          <label>Default Buyer (Optional Quick-Fill)</label>
          <input type="text" id="defaultBuyerInput" placeholder="Select or type to auto-fill..." value="${esc(existingTxn?.buyer_name || (useDraft ? draftEntry.defaultBuyerText : '') || '')}" autocomplete="off">
        </div>
        <div class="form-group">
          <label>Default Commission (%)</label>
          <input type="number" step="0.1" id="defaultCommInput" value="${defaultCommPct}">
        </div>
        <div class="form-group">
          <label>Notes (Optional)</label>
          <input type="text" id="txnNotes" placeholder="Lot / vehicle / remark" value="${esc(existingTxn?.notes || (useDraft ? draftEntry.notes : '') || '')}">
        </div>
      </div>
    </div>

    <div class="txn-grid-wrap">
      <table class="entry-table" id="entryTable">
        <thead>
          <tr>
            <th class="sl-col" style="width:2.5%;">Sl</th>
            <th style="width:11.5%;">Farmer Name</th>
            <th style="width:11%;">Vegetable</th>
            <th style="width:4.5%;">Bags</th>
            <th style="width:18%;">Qty</th>
            <th style="width:6.5%;">Rate (₹)</th>
            <th style="width:7%;" class="num">Amount</th>
            <th style="width:11.5%;">Buyer Name</th>
            <th style="width:6%;">B.Rate</th>
            <th style="width:4.5%;">Comm%</th>
            <th style="width:7%;" class="num">Total</th>
            <th style="width:7.5%;">Recd By</th>
            <th style="width:2.5%;"></th>
          </tr>
        </thead>
        <tbody id="entryTbody"></tbody>
      </table>
      <div style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <button class="btn btn-secondary btn-sm" id="addRowsBtn">+ Add 10 More Rows (F2)</button>
        <div class="shortcut-bar">
          <span><span class="kbd-badge">Alt+L</span> Load Aawak</span>
          <span><span class="kbd-badge">Alt+S</span> / <span class="kbd-badge">Ctrl+Enter</span> Save &amp; Review</span>
          <span><span class="kbd-badge">F2</span> +10 Rows</span>
        </div>
      </div>
    </div>

    <div class="txn-fixed-footer">
      <div class="footer-stats">
        <div><div class="footer-stat-label">Rows</div><div class="footer-stat-val" id="ftRows">0</div></div>
        <div><div class="footer-stat-label">Bags</div><div class="footer-stat-val" id="ftBags">0</div></div>
        <div><div class="footer-stat-label">Gross Amount</div><div class="footer-stat-val" id="ftGross">₹0.00</div></div>
        <div><div class="footer-stat-label">Commission</div><div class="footer-stat-val" id="ftComm">₹0.00</div></div>
        <div><div class="footer-stat-label">Auto Hamali</div><div class="footer-stat-val" id="ftHamali">₹0.00</div></div>
        <div><div class="footer-stat-label">Buyer Total</div><div class="footer-stat-val accent" id="ftTotal">₹0.00</div></div>
      </div>
      <div style="display:flex;gap:10px;">
        <button class="btn btn-secondary" id="clearGridBtn">Clear</button>
        <button class="btn btn-success" id="saveReviewBtn">Save &amp; Review →</button>
      </div>
    </div>
  `;

  const defaultBuyerInput = document.getElementById('defaultBuyerInput');
  attachAutocomplete(
    defaultBuyerInput,
    () => buyers.map(b => ({ id: b.id, label: b.name, sub: b.mobile_no || b.address })),
    (item) => {
      defaultBuyer = item;
      rowsState.forEach((r, idx) => {
        if (!r.buyer_id && !r.buyer_name) {
          r.buyer_id = item.id;
          r.buyer_name = item.label;
          if (item.label.trim().toLowerCase() === 'cash business' && !r.staff_name && defaultStaffName) {
            r.staff_name = defaultStaffName;
          }
          const tr = tbody.children[idx];
          if (tr) {
            tr.querySelector('.in-buyer').value = item.label;
            if (r.staff_name) tr.querySelector('.in-staff').value = r.staff_name;
          }
        }
      });
      saveDraft();
    }
  );
  defaultBuyerInput.addEventListener('input', () => {
    const val = defaultBuyerInput.value.trim();
    const match = buyers.find(b => b.name.toLowerCase() === val.toLowerCase());
    defaultBuyer = match ? { id: match.id, label: match.name } : (val ? { id: null, label: val } : null);
    saveDraft();
  });

  document.getElementById('txnDate').addEventListener('change', async (e) => {
    if (!existingTxn) {
      const p = await api.get(`/api/transactions/next-number?date=${e.target.value}`);
      document.getElementById('txnIdBadge').textContent = p.txnNo;
      saveDraft();
    }
  });
  document.getElementById('txnNotes').addEventListener('input', saveDraft);

  if (existingTxn) {
    document.getElementById('cancelEditBtn').onclick = () => navigate('txn-history');
  }

  const tbody = document.getElementById('entryTbody');

  function rowHasOtherDetails(r) {
    return Boolean(
      (r.vegetable_name && r.vegetable_name.trim()) ||
      r.vegetable_id ||
      (r.buyer_name && r.buyer_name.trim()) ||
      r.buyer_id ||
      Number(r.bags) > 0 ||
      Number(r.qty) > 0 ||
      Number(r.rate) > 0
    );
  }

  function maybeCopyFarmerFromAbove(idx) {
    const r = rowsState[idx];
    if (!r || (r.farmer_name && r.farmer_name.trim()) || r.farmer_id) return;
    if (!rowHasOtherDetails(r)) return;
    for (let j = idx - 1; j >= 0; j--) {
      const prev = rowsState[j];
      if (prev && ((prev.farmer_name && prev.farmer_name.trim()) || prev.farmer_id)) {
        r.farmer_id = prev.farmer_id;
        r.farmer_name = prev.farmer_name;
        const tr = tbody.children[idx];
        if (tr) tr.querySelector('.in-farmer').value = prev.farmer_name;
        break;
      }
    }
  }

  function recomputeRow(idx, tr) {
    const r = rowsState[idx];
    const qty = parseQtyExpr(r.qty);
    const rate = Number(r.rate) || 0;
    const hasBuyerRate = r.buyer_rate !== '' && r.buyer_rate !== null && Number(r.buyer_rate) > 0;
    const effBuyerRate = hasBuyerRate ? Number(r.buyer_rate) : rate;
    const divisor = Number(r.rate_divisor) || 1;
    const commPct = r.commission_pct !== '' && r.commission_pct !== null ? Number(r.commission_pct) : (Number(document.getElementById('defaultCommInput').value) || 0);

    r.amount = round2((qty / divisor) * rate);
    r.buyer_amount = round2((qty / divisor) * effBuyerRate);
    r.commission_amount = round2(r.buyer_amount * (commPct / 100));
    r.total_amount = round2(r.buyer_amount + r.commission_amount);

    const amtCell = tr.querySelector('.cell-amount');
    if (hasBuyerRate && r.buyer_amount !== r.amount) {
      amtCell.innerHTML = `${fmtINR(r.buyer_amount)}<div style="font-size:10px;color:#64748b;">F: ${fmtINR(r.amount)}</div>`;
    } else {
      amtCell.textContent = r.buyer_amount ? fmtINR(r.buyer_amount) : '—';
    }
    tr.querySelector('.cell-total').textContent = r.total_amount ? fmtINR(r.total_amount) : '—';
    updateFooterTotals();
    saveDraft();
  }

  function updateFooterTotals() {
    let activeRows = 0, bags = 0, gross = 0, comm = 0, total = 0, hamali = 0;
    for (const r of rowsState) {
      if (r.farmer_id || r.farmer_name || r.vegetable_id || r.vegetable_name || parseQtyExpr(r.qty) > 0) {
        activeRows++;
        bags += Number(r.bags) || 0;
        gross += r.buyer_amount || r.amount || 0;
        comm += r.commission_amount || 0;
        total += r.total_amount || 0;
        if (r.vegetable_id) {
          hamali += calcRowHamali(r.vegetable_id, r.bags, parseQtyExpr(r.qty));
        }
      }
    }
    document.getElementById('ftRows').textContent = activeRows;
    document.getElementById('ftBags').textContent = round2(bags);
    document.getElementById('ftGross').textContent = fmtINR(gross);
    document.getElementById('ftComm').textContent = fmtINR(comm);
    document.getElementById('ftHamali').textContent = fmtINR(hamali);
    document.getElementById('ftTotal').textContent = fmtINR(total);
  }

  function appendRows(startIdx, count) {
    for (let i = startIdx; i < startIdx + count; i++) {
      const r = rowsState[i];
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="sl-col">${i + 1}</td>
        <td class="ac-wrap"><input type="text" class="in-farmer" placeholder="Farmer..." value="${esc(r.farmer_name)}" autocomplete="off"></td>
        <td class="ac-wrap"><input type="text" class="in-veg" placeholder="Vegetable..." value="${esc(r.vegetable_name)}" autocomplete="off"></td>
        <td><input type="number" min="0" step="1" class="in-bags" value="${r.bags}"></td>
        <td>
          <div style="display:flex;align-items:center;gap:2px;">
            <input type="text" class="in-qty" style="min-width:0;flex:1;" value="${esc(r.qty)}">
            <select class="in-unit" style="padding:5px 2px;font-size:12px;width:50px;flex-shrink:0;">
              <option value="Qty" ${(!r.unit || r.unit === 'Qty') ? 'selected' : ''}>Qty</option>
              <option value="Kg" ${r.unit === 'Kg' ? 'selected' : ''}>Kg</option>
              <option value="Lump" ${r.unit === 'Lump' ? 'selected' : ''}>Lump</option>
            </select>
          </div>
        </td>
        <td><input type="number" step="0.01" class="in-rate" value="${r.rate}"></td>
        <td class="num cell-amount" style="font-size:13px;">${(r.buyer_amount || r.amount) ? fmtINR(r.buyer_amount || r.amount) : '—'}</td>
        <td class="ac-wrap"><input type="text" class="in-buyer" placeholder="Buyer..." value="${esc(r.buyer_name)}" autocomplete="off"></td>
        <td><input type="number" step="0.01" class="in-buyer-rate" placeholder="Opt" value="${r.buyer_rate}"></td>
        <td><input type="number" step="0.1" class="in-comm" value="${r.commission_pct}"></td>
        <td class="num cell-total" style="font-weight:700;font-size:13px;">${r.total_amount ? fmtINR(r.total_amount) : '—'}</td>
        <td>
          <select class="in-staff" title="Staff who received money (Cash Business & others)">
            <option value="">--</option>
            ${staffOptions.map(n => `<option value="${esc(n)}" ${r.staff_name === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}
          </select>
        </td>
        <td style="text-align:center;"><button type="button" class="btn-clear-row in-clear" title="Clear this row">✕</button></td>
      `;
      tbody.appendChild(tr);

      const farmerIn = tr.querySelector('.in-farmer');
      const buyerIn = tr.querySelector('.in-buyer');
      const buyerRateIn = tr.querySelector('.in-buyer-rate');
      const vegIn = tr.querySelector('.in-veg');
      const bagsIn = tr.querySelector('.in-bags');
      const qtyIn = tr.querySelector('.in-qty');
      const rateIn = tr.querySelector('.in-rate');
      const commIn = tr.querySelector('.in-comm');
      const unitSel = tr.querySelector('.in-unit');
      const staffSel = tr.querySelector('.in-staff');
      const clearBtn = tr.querySelector('.in-clear');

      const syncCashStaffDefault = () => {
        if ((r.buyer_name || '').trim().toLowerCase() === 'cash business' && !r.staff_name && defaultStaffName) {
          r.staff_name = defaultStaffName;
          staffSel.value = defaultStaffName;
        }
      };

      staffSel.addEventListener('change', () => {
        r.staff_name = staffSel.value;
        saveDraft();
      });

      clearBtn.addEventListener('click', () => {
        const defComm = document.getElementById('defaultCommInput').value;
        Object.assign(r, {
          aawak_item_id: null, aawak_rent_per_bag: 0,
          farmer_id: null, farmer_name: '',
          buyer_id: null, buyer_name: '',
          vegetable_id: null, vegetable_name: '',
          unit: '', rate_divisor: 1,
          bags: '', qty: '', rate: '', buyer_rate: '',
          amount: 0, buyer_amount: 0, commission_pct: defComm,
          commission_amount: 0, total_amount: 0, staff_name: '',
        });
        farmerIn.value = '';
        vegIn.value = '';
        bagsIn.value = '';
        qtyIn.value = '';
        unitSel.value = 'Qty';
        rateIn.value = '';
        buyerIn.value = '';
        buyerRateIn.value = '';
        commIn.value = defComm;
        staffSel.value = '';
        tr.querySelector('.cell-amount').textContent = '—';
        tr.querySelector('.cell-total').textContent = '—';
        updateFooterTotals();
        saveDraft();
      });

      attachAutocomplete(
        farmerIn,
        () => farmers.map(f => ({ id: f.id, label: f.name, sub: f.village || f.mobile_no })),
        (item) => {
          r.farmer_id = item.id;
          r.farmer_name = item.label;
          if (!r.buyer_id && !r.buyer_name && defaultBuyer) {
            r.buyer_id = defaultBuyer.id;
            r.buyer_name = defaultBuyer.label;
            buyerIn.value = defaultBuyer.label;
          }
          saveDraft();
          vegIn.focus();
        }
      );

      farmerIn.addEventListener('input', () => {
        const val = farmerIn.value.trim();
        r.farmer_name = farmerIn.value;
        const match = farmers.find(f => f.name.toLowerCase() === val.toLowerCase());
        r.farmer_id = match ? match.id : null;
        if (val && !r.buyer_id && !r.buyer_name && defaultBuyer) {
          r.buyer_id = defaultBuyer.id;
          r.buyer_name = defaultBuyer.label;
          buyerIn.value = defaultBuyer.label;
        }
        updateFooterTotals();
        saveDraft();
      });

      attachAutocomplete(
        buyerIn,
        () => buyers.map(b => ({ id: b.id, label: b.name, sub: b.mobile_no || b.address })),
        (item) => {
          r.buyer_id = item.id;
          r.buyer_name = item.label;
          syncCashStaffDefault();
          maybeCopyFarmerFromAbove(i);
          saveDraft();
        }
      );

      buyerIn.addEventListener('input', () => {
        const val = buyerIn.value.trim();
        r.buyer_name = buyerIn.value;
        const match = buyers.find(b => b.name.toLowerCase() === val.toLowerCase());
        r.buyer_id = match ? match.id : null;
        syncCashStaffDefault();
        maybeCopyFarmerFromAbove(i);
        saveDraft();
      });

      attachAutocomplete(
        vegIn,
        () => activeVegs.map(v => ({ id: v.id, label: v.name, sub: v.unit === 'Kg' ? `Kg (per ${v.rate_divisor}Kg)` : 'Qty' })),
        (item) => {
          const v = vegMap.get(item.id);
          r.vegetable_id = v.id;
          r.vegetable_name = v.name;
          r.unit = v.unit;
          r.rate_divisor = v.rate_divisor;
          unitSel.value = v.unit;
          maybeCopyFarmerFromAbove(i);
          recomputeRow(i, tr);
          bagsIn.focus();
        }
      );

      vegIn.addEventListener('input', () => {
        const val = vegIn.value.trim();
        r.vegetable_name = vegIn.value;
        const match = activeVegs.find(v => v.name.toLowerCase() === val.toLowerCase());
        if (match) {
          r.vegetable_id = match.id;
          r.unit = match.unit;
          r.rate_divisor = match.rate_divisor;
          unitSel.value = match.unit;
        } else {
          r.vegetable_id = null;
          r.unit = val ? 'Qty' : '';
          r.rate_divisor = 1;
          unitSel.value = 'Qty';
        }
        maybeCopyFarmerFromAbove(i);
        recomputeRow(i, tr);
      });

      unitSel.addEventListener('change', () => {
        const u = unitSel.value;
        r.unit = u;
        r.rate_divisor = u === 'Kg' ? 10 : 1;
        if (u === 'Lump' && (!qtyIn.value || Number(qtyIn.value) <= 0)) {
          qtyIn.value = '1';
          r.qty = '1';
        }
        recomputeRow(i, tr);
      });

      bagsIn.addEventListener('input', () => {
        r.bags = bagsIn.value;
        maybeCopyFarmerFromAbove(i);
        recomputeRow(i, tr);
      });
      qtyIn.addEventListener('input', () => {
        r.qty = qtyIn.value;
        maybeCopyFarmerFromAbove(i);
        recomputeRow(i, tr);
      });
      rateIn.addEventListener('input', () => {
        r.rate = rateIn.value;
        maybeCopyFarmerFromAbove(i);
        recomputeRow(i, tr);
      });
      buyerRateIn.addEventListener('input', () => {
        r.buyer_rate = buyerRateIn.value;
        recomputeRow(i, tr);
      });
      commIn.addEventListener('input', () => {
        r.commission_pct = commIn.value;
        recomputeRow(i, tr);
      });
    }
  }

  appendRows(0, rowsState.length);
  updateFooterTotals();

  document.getElementById('defaultCommInput').addEventListener('change', (e) => {
    const val = e.target.value;
    rowsState.forEach((r, idx) => {
      if (!r.farmer_id && !r.farmer_name && !r.vegetable_id && !r.vegetable_name) {
        r.commission_pct = val;
        const tr = tbody.children[idx];
        if (tr) tr.querySelector('.in-comm').value = val;
      }
    });
    saveDraft();
  });

  document.getElementById('addRowsBtn').onclick = () => {
    const start = rowsState.length;
    const defComm = document.getElementById('defaultCommInput').value;
    for (let i = 0; i < 10; i++) {
      rowsState.push({
        farmer_id: null, farmer_name: '',
        buyer_id: defaultBuyer ? defaultBuyer.id : null, buyer_name: defaultBuyer ? defaultBuyer.label : '',
        vegetable_id: null, vegetable_name: '',
        unit: '', rate_divisor: 1, bags: '', qty: '', rate: '',
        amount: 0, commission_pct: defComm, commission_amount: 0, total_amount: 0,
      });
    }
    appendRows(start, 10);
    saveDraft();
  };

  document.getElementById('loadAawakBtn').onclick = async () => {
    try {
      const data = await api.get('/api/stock/pending');
      const savedByLot = new Map();
      if (existingTxn && existingTxn.items) {
        for (const it of existingTxn.items) {
          if (it.aawak_item_id) {
            savedByLot.set(it.aawak_item_id, round2((savedByLot.get(it.aawak_item_id) || 0) + (Number(it.bags) || 0)));
          }
        }
      }
      const inGridByLot = new Map();
      for (const r of rowsState) {
        if (r.aawak_item_id && (Number(r.bags) || 0) > 0) {
          inGridByLot.set(r.aawak_item_id, round2((inGridByLot.get(r.aawak_item_id) || 0) + (Number(r.bags) || 0)));
        }
      }
      const lots = (data.pending_lots || []).map(l => {
        const draftDelta = round2((inGridByLot.get(l.aawak_item_id) || 0) - (savedByLot.get(l.aawak_item_id) || 0));
        const livePending = round2(l.pending_bags - Math.max(0, draftDelta));
        return { ...l, pending_bags: livePending };
      }).filter(l => l.pending_bags > 0);
      if (!lots.length) return toast('No pending Aawak stock available.', 'info');
      showModal({
        title: '📦 Load Pending Aawak Stock into Sawal',
        wide: true,
        bodyHtml: `
          <div class="form-grid" style="margin-bottom:10px;">
            <div class="form-group" style="grid-column:span 2;">
              <label>Search (Farmer / Vegetable / Aawak No / Driver / Vehicle)</label>
              <input type="text" id="awkPickSearch" placeholder="Type to filter lots..." autocomplete="off" />
            </div>
            <div class="form-group">
              <label>Arrival Date Filter (Optional)</label>
              <input type="date" id="awkPickDate" />
            </div>
            <div class="form-group" style="justify-content:flex-end;">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:18px;">
                <input type="checkbox" id="awkPickUseBuyer" ${defaultBuyer ? 'checked' : ''} style="width:auto;" />
                <span>Auto-fill Default Buyer${defaultBuyer ? ` (${esc(defaultBuyer.label)})` : ''}</span>
              </label>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:12.5px;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
              <input type="checkbox" id="awkPickAll" style="width:auto;" /> Select / Deselect Visible
            </label>
            <span id="awkPickSummary" style="color:#0f172a;font-weight:600;">Selected: 0 lot(s) | Bags: 0 | Est. Transport: ₹0.00</span>
          </div>
          <div class="table-wrap" style="max-height:360px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:32px;"></th>
                  <th>Aawak No</th>
                  <th>Date</th>
                  <th>Driver / Vehicle</th>
                  <th>Farmer</th>
                  <th>Vegetable</th>
                  <th class="num">Rent/Bag</th>
                  <th class="num">Pending</th>
                  <th class="num" style="width:95px;">Load Bags</th>
                </tr>
              </thead>
              <tbody id="awkPickBody"></tbody>
            </table>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="awkPickCancel">Cancel</button><button class="btn btn-primary" id="awkPickLoad">Load Selected</button>`,
        onMount: (close) => {
          const searchEl = document.getElementById('awkPickSearch');
          const dateEl = document.getElementById('awkPickDate');
          const allEl = document.getElementById('awkPickAll');
          const tbodyPick = document.getElementById('awkPickBody');
          const summaryEl = document.getElementById('awkPickSummary');

          // Track selected state and custom bags across filter changes
          const selectedSet = new Set();
          const loadBagsMap = new Map(lots.map((l, i) => [i, l.pending_bags]));

          function updateSummary() {
            let cnt = 0, totBags = 0, totRent = 0;
            selectedSet.forEach((idx) => {
              const l = lots[idx];
              const b = Number(loadBagsMap.get(idx)) || 0;
              cnt++;
              totBags += b;
              totRent += b * (Number(l.rent_per_bag) || 0);
            });
            summaryEl.textContent = `Selected: ${cnt} lot(s) | Bags: ${round2(totBags)} | Est. Transport: ${fmtINR(round2(totRent))}`;
          }

          function renderRows() {
            const q = searchEl.value.trim().toLowerCase();
            const dt = dateEl.value;
            const filtered = lots.map((l, idx) => ({ l, idx })).filter(({ l }) => {
              if (dt && l.aawak_date !== dt) return false;
              if (!q) return true;
              return (
                (l.farmer_name || '').toLowerCase().includes(q) ||
                (l.vegetable_name || '').toLowerCase().includes(q) ||
                (l.aawak_no || '').toLowerCase().includes(q) ||
                (l.driver_name || '').toLowerCase().includes(q) ||
                (l.vehicle_no || '').toLowerCase().includes(q)
              );
            });
            tbodyPick.innerHTML = filtered.length ? filtered.map(({ l, idx }) => `
              <tr>
                <td><input type="checkbox" class="awk-pick-cb" data-idx="${idx}" ${selectedSet.has(idx) ? 'checked' : ''} /></td>
                <td><strong>${esc(l.aawak_no)}</strong></td>
                <td>${fmtDate(l.aawak_date)}</td>
                <td>${esc(l.driver_name || '—')}${l.vehicle_no ? ` <small style="color:#64748b;">(${esc(l.vehicle_no)})</small>` : ''}</td>
                <td><strong>${esc(l.farmer_name)}</strong></td>
                <td>${esc(l.vegetable_name)}</td>
                <td class="num">₹${fmtNum(l.rent_per_bag || 0, 2)}</td>
                <td class="num"><strong>${l.pending_bags}</strong></td>
                <td class="num">
                  <input type="number" class="awk-pick-bags num" data-idx="${idx}" min="0.01" max="${l.pending_bags}" step="1" value="${loadBagsMap.get(idx)}" style="width:76px;padding:3px 6px;" />
                </td>
              </tr>
            `).join('') : `<tr><td colspan="9" class="empty-state">No matching Aawak lots.</td></tr>`;

            tbodyPick.querySelectorAll('.awk-pick-cb').forEach((cb) => {
              cb.addEventListener('change', () => {
                const idx = Number(cb.dataset.idx);
                if (cb.checked) selectedSet.add(idx);
                else selectedSet.delete(idx);
                updateSummary();
              });
            });
            tbodyPick.querySelectorAll('.awk-pick-bags').forEach((inp) => {
              inp.addEventListener('input', () => {
                const idx = Number(inp.dataset.idx);
                loadBagsMap.set(idx, Number(inp.value) || 0);
                if (Number(inp.value) > 0) selectedSet.add(idx);
                const cb = tbodyPick.querySelector(`.awk-pick-cb[data-idx="${idx}"]`);
                if (cb) cb.checked = selectedSet.has(idx);
                updateSummary();
              });
            });
            allEl.checked = filtered.length > 0 && filtered.every(({ idx }) => selectedSet.has(idx));
            updateSummary();
          }

          allEl.addEventListener('change', () => {
            tbodyPick.querySelectorAll('.awk-pick-cb').forEach((cb) => {
              const idx = Number(cb.dataset.idx);
              cb.checked = allEl.checked;
              if (allEl.checked) selectedSet.add(idx);
              else selectedSet.delete(idx);
            });
            updateSummary();
          });
          searchEl.addEventListener('input', renderRows);
          dateEl.addEventListener('change', renderRows);
          renderRows();

          document.getElementById('awkPickCancel').onclick = close;
          document.getElementById('awkPickLoad').onclick = () => {
            const picked = Array.from(selectedSet).map((idx) => ({
              lot: lots[idx],
              bagsToLoad: Number(loadBagsMap.get(idx)) || lots[idx].pending_bags
            }));
            if (!picked.length) return toast('Select at least one lot.', 'error');
            const applyDefBuyer = document.getElementById('awkPickUseBuyer').checked;
            let loaded = 0;
            for (const { lot: l, bagsToLoad } of picked) {
              let emptyIdx = rowsState.findIndex(r => !r.farmer_id && !r.farmer_name && !r.vegetable_name);
              if (emptyIdx < 0) {
                document.getElementById('addRowsBtn').click();
                emptyIdx = rowsState.findIndex(r => !r.farmer_id && !r.farmer_name && !r.vegetable_name);
              }
              if (emptyIdx >= 0) {
                const veg = vegMap.get(l.vegetable_id);
                const r = rowsState[emptyIdx];
                r.aawak_item_id = l.aawak_item_id;
                r.aawak_rent_per_bag = Number(l.rent_per_bag) || 0;
                r.farmer_id = l.farmer_id;
                r.farmer_name = l.farmer_name;
                r.vegetable_id = l.vegetable_id;
                r.vegetable_name = l.vegetable_name;
                r.unit = veg ? veg.unit : (l.vegetable_unit || 'Qty');
                r.rate_divisor = veg ? veg.rate_divisor : 1;
                r.bags = bagsToLoad;
                if (applyDefBuyer && defaultBuyer && !r.buyer_id && !r.buyer_name) {
                  r.buyer_id = defaultBuyer.id;
                  r.buyer_name = defaultBuyer.label;
                }
                const tr = tbody.children[emptyIdx];
                if (tr) {
                  tr.querySelector('.in-farmer').value = r.farmer_name;
                  tr.querySelector('.in-veg').value = r.vegetable_name;
                  tr.querySelector('.in-unit').value = r.unit;
                  tr.querySelector('.in-bags').value = r.bags;
                  if (r.buyer_name) tr.querySelector('.in-buyer').value = r.buyer_name;
                }
                loaded++;
              }
            }
            updateFooterTotals();
            saveDraft();
            close();
            toast(`Loaded ${loaded} Aawak lot(s) into Sawal`, 'success');
          };
        }
      });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const onSawalKey = (e) => {
    if (!document.getElementById('entryTable')) {
      window.removeEventListener('keydown', onSawalKey);
      return;
    }
    if ((e.altKey && e.key.toLowerCase() === 's') || (e.ctrlKey && e.key === 'Enter')) {
      e.preventDefault();
      document.getElementById('saveReviewBtn')?.click();
    } else if (e.altKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      document.getElementById('loadAawakBtn')?.click();
    } else if ((e.altKey && e.key.toLowerCase() === 'a') || e.key === 'F2') {
      e.preventDefault();
      document.getElementById('addRowsBtn')?.click();
    }
  };
  window.addEventListener('keydown', onSawalKey);

  document.getElementById('clearGridBtn').onclick = () => {
    if (confirm('Clear all rows in this entry?')) {
      draftEntry = null;
      navigate('txn-entry');
    }
  };

  async function ensureMastersForRows(filled) {
    const created = [];

    // Ensure defaultBuyer if typed but not yet in masters
    if (defaultBuyer && !defaultBuyer.id && defaultBuyer.label) {
      const existing = buyers.find(b => b.name.toLowerCase() === defaultBuyer.label.trim().toLowerCase());
      if (existing) {
        defaultBuyer.id = existing.id;
      } else {
        const res = await api.post('/api/buyers', { name: defaultBuyer.label.trim() });
        buyers.push(res.buyer);
        defaultBuyer.id = res.buyer.id;
        defaultBuyer.label = res.buyer.name;
        created.push(`Buyer "${res.buyer.name}"`);
      }
    }

    for (const r of filled) {
      const fName = (r.farmer_name || '').trim();
      if (!r.farmer_id && fName) {
        const existing = farmers.find(f => f.name.toLowerCase() === fName.toLowerCase());
        if (existing) {
          r.farmer_id = existing.id;
          r.farmer_name = existing.name;
        } else {
          const res = await api.post('/api/farmers', { name: fName });
          farmers.push(res.farmer);
          r.farmer_id = res.farmer.id;
          r.farmer_name = res.farmer.name;
          created.push(`Farmer "${res.farmer.name}"`);
        }
      }

      const bName = (r.buyer_name || '').trim();
      if (!r.buyer_id && bName) {
        const existing = buyers.find(b => b.name.toLowerCase() === bName.toLowerCase());
        if (existing) {
          r.buyer_id = existing.id;
          r.buyer_name = existing.name;
        } else {
          const res = await api.post('/api/buyers', { name: bName });
          buyers.push(res.buyer);
          r.buyer_id = res.buyer.id;
          r.buyer_name = res.buyer.name;
          created.push(`Buyer "${res.buyer.name}"`);
        }
      }

      const vName = (r.vegetable_name || '').trim();
      if (!r.vegetable_id && vName) {
        const existing = vegetables.find(v => v.name.toLowerCase() === vName.toLowerCase());
        if (existing) {
          r.vegetable_id = existing.id;
          r.vegetable_name = existing.name;
          r.unit = existing.unit;
          r.rate_divisor = existing.rate_divisor;
        } else {
          const res = await api.post('/api/vegetables', { name: vName, unit: 'Qty', rate_divisor: 1 });
          vegetables.push(res.vegetable);
          activeVegs.push(res.vegetable);
          vegMap.set(res.vegetable.id, res.vegetable);
          r.vegetable_id = res.vegetable.id;
          r.vegetable_name = res.vegetable.name;
          r.unit = res.vegetable.unit;
          r.rate_divisor = res.vegetable.rate_divisor;
          created.push(`Vegetable "${res.vegetable.name}"`);
        }
      }
    }

    if (created.length > 0) {
      toast(`Added to Masters: ${created.join(', ')}`, 'info');
    }
  }

  document.getElementById('saveReviewBtn').onclick = async () => {
    const txnDate = document.getElementById('txnDate').value;

    // Auto-copy farmer name from row above for any row with details filled and empty farmer
    rowsState.forEach((_, idx) => maybeCopyFarmerFromAbove(idx));

    const filled = rowsState.filter(r =>
      r.farmer_id || (r.farmer_name && r.farmer_name.trim()) ||
      r.vegetable_id || (r.vegetable_name && r.vegetable_name.trim()) ||
      Number(r.qty) > 0 || Number(r.rate) > 0
    );
    if (filled.length === 0) {
      return toast('Please enter at least one item row.', 'error');
    }

    try {
      await ensureMastersForRows(filled);
    } catch (err) {
      return toast(`Master creation failed: ${err.message}`, 'error');
    }

    for (let i = 0; i < filled.length; i++) {
      const r = filled[i];
      if (!r.farmer_id) return toast(`Please enter a Farmer name on row with ${r.vegetable_name || 'data'}.`, 'error');
      const effBuyerId = r.buyer_id || (defaultBuyer && defaultBuyer.id);
      if (!effBuyerId) return toast(`Please enter a Buyer name for ${r.farmer_name} (${r.vegetable_name || 'row'}).`, 'error');
      r.buyer_id = effBuyerId;
      r.buyer_name = r.buyer_name || (defaultBuyer && defaultBuyer.label) || '';
      if (!r.vegetable_id) return toast(`Please enter a Vegetable name for ${r.farmer_name}.`, 'error');
      if (!(parseQtyExpr(r.qty) > 0)) return toast(`Quantity must be > 0 for ${r.farmer_name} - ${r.vegetable_name}.`, 'error');
      if ((r.buyer_name || '').trim().toLowerCase() === 'cash business' && !(r.staff_name && r.staff_name.trim())) {
        return toast(`"Recd By" staff is mandatory for Cash Business (${r.farmer_name} - ${r.vegetable_name}).`, 'error');
      }
    }

    saveDraft();

    // V2: Lookup Aawak rent_per_bag for any Aawak-linked rows missing cached rent
    const aawakRentMap = new Map();
    if (filled.some(r => r.aawak_item_id && !(Number(r.aawak_rent_per_bag) > 0))) {
      try {
        const pend = await api.get('/api/stock/pending');
        for (const l of (pend.lots || [])) {
          aawakRentMap.set(l.aawak_item_id, Number(l.rent_per_bag) || 0);
        }
      } catch (_) {}
    }

    const buyerSummary = new Map();
    const farmerTotals = new Map();
    for (const r of filled) {
      const bPrev = buyerSummary.get(r.buyer_id) || { buyer_name: r.buyer_name, gross: 0, comm: 0, total: 0, rows: 0 };
      bPrev.gross = round2(bPrev.gross + (r.buyer_amount || r.amount));
      bPrev.comm = round2(bPrev.comm + r.commission_amount);
      bPrev.total = round2(bPrev.total + r.total_amount);
      bPrev.rows += 1;
      buyerSummary.set(r.buyer_id, bPrev);

      const hasExistingDed = existingDedMap.has(r.farmer_id);
      const fPrev = farmerTotals.get(r.farmer_id) || {
        farmer_id: r.farmer_id,
        farmer_name: r.farmer_name,
        gross: 0,
        hamali: 0,
        transport: hasExistingDed ? (existingDedMap.get(r.farmer_id)?.transport_amount || 0) : 0,
      };
      fPrev.gross = round2(fPrev.gross + r.amount);
      fPrev.hamali = round2(fPrev.hamali + calcRowHamali(r.vegetable_id, r.bags, parseQtyExpr(r.qty)));
      if (!hasExistingDed && r.aawak_item_id) {
        const rentPerBag = Number(r.aawak_rent_per_bag) || aawakRentMap.get(r.aawak_item_id) || 0;
        fPrev.transport = round2(fPrev.transport + round2((Number(r.bags) || 0) * rentPerBag));
      }
      farmerTotals.set(r.farmer_id, fPrev);
    }

    const farmerList = Array.from(farmerTotals.values());
    const buyerList = Array.from(buyerSummary.values());
    const cashBizBuyer = buyerList.find(b => (b.buyer_name || '').trim().toLowerCase() === 'cash business');
    const cashStaffBreakdown = new Map();
    for (const r of filled) {
      if ((r.buyer_name || '').trim().toLowerCase() === 'cash business') {
        const sName = (r.staff_name || '').trim() || 'Unspecified';
        cashStaffBreakdown.set(sName, round2((cashStaffBreakdown.get(sName) || 0) + (Number(r.total_amount) || 0)));
      }
    }

    showModal({
      title: `Review & Submit — ${document.getElementById('txnIdBadge').textContent} (${txnDate})`,
      wide: true,
      bodyHtml: `
        ${cashBizBuyer ? `
          <div style="background:#ecfdf5;border:1.5px solid #10b981;border-radius:10px;padding:10px 14px;margin-bottom:14px;">
            <div style="font-weight:700;color:#065f46;font-size:13.5px;margin-bottom:4px;">💵 Cash Business — Staff Received Summary</div>
            <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;color:#047857;">
              ${Array.from(cashStaffBreakdown.entries()).map(([sName, amt]) => `
                <span><strong>${esc(sName)}:</strong> ${fmtINR(amt)}</span>
              `).join('')}
              <span style="margin-left:auto;">Total Cash Sale: <strong>${fmtINR(cashBizBuyer.total)}</strong></span>
            </div>
          </div>
        ` : ''}
        <h4 style="margin-bottom:6px;">Buyer Bills Summary</h4>
        <table class="data-table" style="margin-bottom:16px;">
          <thead><tr><th>Buyer</th><th class="num">Items</th><th class="num">Sale (w/o Comm)</th><th class="num">Commission</th><th class="num">Receipt Total</th></tr></thead>
          <tbody>
            ${buyerList.map(b => `
              <tr>
                <td><strong>${esc(b.buyer_name)}</strong></td>
                <td class="num">${b.rows}</td>
                <td class="num">${fmtINR(b.gross)}</td>
                <td class="num">${fmtINR(b.comm)}</td>
                <td class="num"><strong>${fmtINR(b.total)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <h4 style="margin-bottom:6px;">Farmer-wise Deductions (Hamali &amp; Transport)</h4>
        <table class="data-table">
          <thead>
            <tr>
              <th>Farmer</th>
              <th class="num">Gross Sale</th>
              <th style="width:130px;">Hamali (₹)</th>
              <th style="width:130px;">Transport (₹)</th>
              <th class="num">Net Payable</th>
            </tr>
          </thead>
          <tbody id="reviewFarmerBody">
            ${farmerList.map((f, idx) => `
              <tr data-fid="${f.farmer_id}" data-idx="${idx}">
                <td><strong>${esc(f.farmer_name)}</strong></td>
                <td class="num">${fmtINR(f.gross)}</td>
                <td><input type="number" step="0.01" class="rev-hamali" value="${f.hamali}" style="width:110px;padding:5px 8px;"></td>
                <td><input type="number" step="0.01" class="rev-transport" value="${f.transport}" style="width:110px;padding:5px 8px;"></td>
                <td class="num rev-net" style="font-weight:700;">${fmtINR(f.gross - f.hamali - f.transport)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `,
      footerHtml: `
        <button class="btn btn-secondary" id="revBack">Back to Edit</button>
        <button class="btn btn-success" id="revConfirm">${existingTxn ? 'Update Transaction' : 'Confirm & Submit'}</button>
      `,
      onMount: (close) => {
        document.getElementById('revBack').onclick = close;
        const tbodyRev = document.getElementById('reviewFarmerBody');
        tbodyRev.querySelectorAll('tr').forEach(tr => {
          const f = farmerList[Number(tr.dataset.idx)];
          const hIn = tr.querySelector('.rev-hamali');
          const tIn = tr.querySelector('.rev-transport');
          const netCell = tr.querySelector('.rev-net');
          const upd = () => {
            const net = round2(f.gross - (Number(hIn.value) || 0) - (Number(tIn.value) || 0));
            netCell.textContent = fmtINR(net);
          };
          hIn.addEventListener('input', upd);
          tIn.addEventListener('input', upd);
        });

        document.getElementById('revConfirm').onclick = async () => {
          const farmerDeductions = Array.from(tbodyRev.querySelectorAll('tr')).map(tr => ({
            farmer_id: Number(tr.dataset.fid),
            hamali_amount: Number(tr.querySelector('.rev-hamali').value) || 0,
            transport_amount: Number(tr.querySelector('.rev-transport').value) || 0,
          }));

          const payload = {
            txn_date: txnDate,
            buyer_id: defaultBuyer ? defaultBuyer.id : filled[0].buyer_id,
            commission_pct: Number(document.getElementById('defaultCommInput').value) || 8,
            notes: document.getElementById('txnNotes').value.trim(),
            items: filled.map(r => ({
              aawak_item_id: r.aawak_item_id || null,
              farmer_id: r.farmer_id,
              buyer_id: r.buyer_id,
              vegetable_id: r.vegetable_id,
              bags: Number(r.bags) || 0,
              qty: parseQtyExpr(r.qty),
              qty_expr: String(r.qty || '').includes('+') ? String(r.qty).trim() : '',
              unit: r.unit || 'Qty',
              rate_divisor: Number(r.rate_divisor) || 1,
              rate: Number(r.rate) || 0,
              buyer_rate: (r.buyer_rate !== '' && Number(r.buyer_rate) > 0) ? Number(r.buyer_rate) : null,
              commission_pct: r.commission_pct !== '' ? Number(r.commission_pct) : undefined,
              staff_name: r.staff_name || '',
            })),
            farmer_deductions: farmerDeductions,
          };

          try {
            const res = existingTxn
              ? await api.put(`/api/transactions/${existingTxn.id}`, payload)
              : await api.post('/api/transactions', payload);
            close();
            if (!existingTxn) draftEntry = null;
            toast(existingTxn ? `Updated ${res.transaction.txn_no}!` : `Saved ${res.transaction.txn_no} successfully!`, 'success');
            navigate('txn-history');
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      },
    });
  };
}
