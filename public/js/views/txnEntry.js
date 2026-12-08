import { api, fmtINR, fmtNum, fmtDate, round2, todayISO, esc, toast, showModal, attachAutocomplete, COMPANY_ATTRIBUTION } from '../api.js';

function parseQtyExpr(raw) {
  const s = String(raw ?? '').trim().replace(/×/g, '*').replace(/\s+/g, '');
  if (!s) return 0;
  if (s.includes('+') || s.includes('*')) {
    return s.split('+').reduce((sum, part) => {
      if (!part) return sum;
      const prod = part.split('*').reduce((p, m) => {
        if (!m) return p;
        const n = Number(m);
        return p * (Number.isFinite(n) && n >= 0 ? n : 0);
      }, 1);
      return sum + prod;
    }, 0);
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function countBagsFromQtyExpr(raw) {
  const s = String(raw ?? '').trim().replace(/×/g, '*').replace(/\s+/g, '');
  if (!s || (!s.includes('+') && !s.includes('*'))) return 0;
  const parts = s.split('+').filter(Boolean);
  let bags = 0;
  for (const part of parts) {
    if (part.includes('*')) {
      const factors = part.split('*').filter(Boolean).map(Number);
      if (factors.length >= 2 && factors.every(n => Number.isFinite(n) && n > 0)) {
        // Use trailing multiplier count (e.g. 20*3 -> 3)
        bags += Math.round(factors[factors.length - 1]);
      }
    } else {
      const n = Number(part);
      if (Number.isFinite(n) && n > 0) bags += 1;
    }
  }
  return bags > 0 ? bags : 0;
}

// Persist unsaved New Transaction draft across tab navigation
let draftEntry = null;
let cachedPendingLotsForDraft = [];

function pairKey(farmerName, vegName) {
  return `${String(farmerName || '').trim().toLowerCase()}::${String(vegName || '').trim().toLowerCase()}`;
}

export function computeLiveAawakAllocations(rows, lots, existingTxn = null, txnDate = '') {
  const savedByLot = new Map();
  if (existingTxn && existingTxn.items) {
    for (const it of existingTxn.items) {
      const allocs = Array.isArray(it.aawak_allocations) && it.aawak_allocations.length
        ? it.aawak_allocations
        : (it.aawak_item_id ? [{ aawak_item_id: it.aawak_item_id, bags: Number(it.bags) || 0 }] : []);
      for (const al of allocs) {
        if (al.aawak_item_id && Number(al.bags) > 0) {
          savedByLot.set(al.aawak_item_id, round2((savedByLot.get(al.aawak_item_id) || 0) + Number(al.bags)));
        }
      }
    }
  }

  // Sort FIFO: earliest aawak_date, earliest entry_seq, lowest aawak_item_id
  const fifoLots = [...(lots || [])]
    .map(l => ({
      ...l,
      sim_pending: round2((Number(l.pending_bags) || 0) + (savedByLot.get(l.aawak_item_id) || 0)),
    }))
    .filter(l => l.sim_pending > 0)
    .sort((a, b) =>
      String(a.aawak_date || '').localeCompare(String(b.aawak_date || '')) ||
      ((Number(a.entry_seq) || 0) - (Number(b.entry_seq) || 0)) ||
      ((Number(a.aawak_item_id) || 0) - (Number(b.aawak_item_id) || 0))
    );

  const byId = new Map(fifoLots.map(l => [l.aawak_item_id, l]));
  const totalInitialByPair = new Map();
  for (const l of fifoLots) {
    const k = pairKey(l.farmer_name, l.vegetable_name);
    totalInitialByPair.set(k, round2((totalInitialByPair.get(k) || 0) + l.sim_pending));
  }

  const remainingByPairNow = () => {
    const m = new Map();
    for (const l of fifoLots) {
      if (l.sim_pending > 0) {
        const k = pairKey(l.farmer_name, l.vegetable_name);
        m.set(k, round2((m.get(k) || 0) + l.sim_pending));
      }
    }
    return m;
  };

  const rowResults = rows.map(() => ({
    availBefore: 0,
    totalAvailForPair: 0,
    enteredBags: 0,
    allocatedBags: 0,
    shortageBags: 0,
    isWarn: false,
    allocs: [],
    estRent: 0,
  }));

  const deductFifo = (r, res, startRem) => {
    let rem = startRem;
    const f = String(r.farmer_name || '').trim().toLowerCase();
    const v = String(r.vegetable_name || '').trim().toLowerCase();
    const sType = String(r.stock_type || '').toLowerCase();
    const matching = fifoLots.filter(l =>
      l.sim_pending > 0 &&
      String(l.farmer_name || '').trim().toLowerCase() === f &&
      String(l.vegetable_name || '').trim().toLowerCase() === v
    );
    let ordered = matching;
    if (txnDate && sType === 'shillak') {
      ordered = [
        ...matching.filter(l => String(l.aawak_date || '') < txnDate),
        ...matching.filter(l => String(l.aawak_date || '') >= txnDate),
      ];
    } else if (txnDate && sType === 'fresh') {
      ordered = [
        ...matching.filter(l => String(l.aawak_date || '') >= txnDate),
        ...matching.filter(l => String(l.aawak_date || '') < txnDate),
      ];
    }
    for (const l of ordered) {
      if (rem <= 0) break;
      const take = round2(Math.min(rem, l.sim_pending));
      if (take > 0) {
        l.sim_pending = round2(l.sim_pending - take);
        rem = round2(rem - take);
        res.allocatedBags = round2(res.allocatedBags + take);
        res.allocs.push({ aawak_item_id: l.aawak_item_id, bags: take, rent_per_bag: Number(l.rent_per_bag) || 0 });
        res.estRent = round2(res.estRent + round2(take * (Number(l.rent_per_bag) || 0)));
      }
    }
    return rem;
  };

  // Pass 1: Explicit aawak_item_id rows
  rows.forEach((r, idx) => {
    const f = String(r.farmer_name || '').trim();
    const v = String(r.vegetable_name || '').trim();
    const entered = round2(Number(r.bags) || 0);
    if (!f || !v || !r.aawak_item_id || entered <= 0) return;
    const k = pairKey(f, v);
    const totalInit = totalInitialByPair.get(k) || 0;
    const availMap = remainingByPairNow();
    const availBefore = availMap.get(k) || 0;
    const res = rowResults[idx];
    res.totalAvailForPair = totalInit;
    res.availBefore = availBefore;
    res.enteredBags = entered;

    let rem = entered;
    const expLot = byId.get(r.aawak_item_id);
    if (expLot && expLot.sim_pending > 0) {
      const take = round2(Math.min(rem, expLot.sim_pending));
      expLot.sim_pending = round2(expLot.sim_pending - take);
      rem = round2(rem - take);
      res.allocatedBags = round2(res.allocatedBags + take);
      res.allocs.push({ aawak_item_id: expLot.aawak_item_id, bags: take, rent_per_bag: Number(expLot.rent_per_bag) || 0 });
      res.estRent = round2(res.estRent + round2(take * (Number(expLot.rent_per_bag) || 0)));
    }
    if (rem > 0) rem = deductFifo(r, res, rem);
    res.shortageBags = rem;
  });

  // Pass 2: Entered or imported rows without explicit aawak_item_id (FIFO match)
  rows.forEach((r, idx) => {
    const f = String(r.farmer_name || '').trim();
    const v = String(r.vegetable_name || '').trim();
    const entered = round2(Number(r.bags) || 0);
    const hasQtyOrBags = entered > 0 || parseQtyExpr(r.qty) > 0;
    if (!f || !v || !hasQtyOrBags || r.aawak_item_id) return;
    const k = pairKey(f, v);
    const totalInit = totalInitialByPair.get(k) || 0;
    const availMap = remainingByPairNow();
    const availBefore = availMap.get(k) || 0;
    const res = rowResults[idx];
    res.totalAvailForPair = totalInit;
    res.availBefore = availBefore;
    res.enteredBags = entered;

    if (entered > 0) {
      res.shortageBags = deductFifo(r, res, entered);
    }
  });

  // Mark warnings & summarize pairs + per-lot draft deductions
  const gridByPair = new Map();
  const allocatedByLot = new Map();
  const allocatedByPair = new Map();

  rows.forEach((r, idx) => {
    const f = String(r.farmer_name || '').trim();
    const v = String(r.vegetable_name || '').trim();
    const entered = round2(Number(r.bags) || 0);
    const hasQtyOrBags = entered > 0 || parseQtyExpr(r.qty) > 0;
    if (!f || !v || !hasQtyOrBags) return;
    const k = pairKey(f, v);
    const prev = gridByPair.get(k) || {
      key: k,
      farmer_name: f,
      vegetable_name: v,
      pending: totalInitialByPair.get(k) || 0,
      entered: 0,
      allocated: 0,
    };
    prev.entered = round2(prev.entered + entered);
    prev.allocated = round2(prev.allocated + rowResults[idx].allocatedBags);
    gridByPair.set(k, prev);

    for (const al of rowResults[idx].allocs) {
      allocatedByLot.set(al.aawak_item_id, round2((allocatedByLot.get(al.aawak_item_id) || 0) + al.bags));
      allocatedByPair.set(k, round2((allocatedByPair.get(k) || 0) + al.bags));
    }
  });

  rows.forEach((r, idx) => {
    const f = String(r.farmer_name || '').trim();
    const v = String(r.vegetable_name || '').trim();
    const entered = round2(Number(r.bags) || 0);
    const hasQtyOrBags = entered > 0 || parseQtyExpr(r.qty) > 0;
    if (!f || !v || !hasQtyOrBags) return;
    const res = rowResults[idx];
    const k = pairKey(f, v);
    res.totalAvailForPair = totalInitialByPair.get(k) || 0;
    const pairInfo = gridByPair.get(k);
    res.totalEnteredForPair = pairInfo ? pairInfo.entered : entered;
    res.isWarn = res.totalAvailForPair <= 0 || entered > res.availBefore;
  });

  return { rowResults, fifoLots, gridByPair, allocatedByLot, allocatedByPair };
}

export function getDraftAawakDeductions() {
  if (!draftEntry || !Array.isArray(draftEntry.rows)) {
    return { totalBags: 0, allocatedByLot: new Map(), allocatedByPair: new Map(), gridByPair: new Map() };
  }
  const sim = computeLiveAawakAllocations(draftEntry.rows, cachedPendingLotsForDraft, null);
  let totalBags = 0;
  sim.gridByPair.forEach(p => { totalBags = round2(totalBags + p.entered); });
  return { totalBags, allocatedByLot: sim.allocatedByLot, allocatedByPair: sim.allocatedByPair, gridByPair: sim.gridByPair };
}

export async function renderTxnEntry(container, { firm, editTxnId = null, navigate, user }) {
  const [{ farmers }, { buyers }, { vegetables }, { hamali_rates }, staffRes, pendingRes] = await Promise.all([
    api.get('/api/farmers?active=1'),
    api.get('/api/buyers?active=1'),
    api.get('/api/vegetables'),
    api.get('/api/hamali'),
    api.get('/api/users/active-names').catch(() => ({ users: [] })),
    api.get('/api/stock/pending').catch(() => ({ lots: [], pending_lots: [] })),
  ]);
  let allAawakLots = pendingRes.lots || pendingRes.pending_lots || [];
  cachedPendingLotsForDraft = allAawakLots;
  const pendingStockByPair = new Map();
  function rebuildPendingByPair() {
    pendingStockByPair.clear();
    for (const l of allAawakLots) {
      if ((Number(l.pending_bags) || 0) > 0) {
        const k = pairKey(l.farmer_name, l.vegetable_name);
        pendingStockByPair.set(k, round2((pendingStockByPair.get(k) || 0) + (Number(l.pending_bags) || 0)));
      }
    }
  }
  rebuildPendingByPair();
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
          ${firm?.mobile_sync_enabled ? `<button class="btn btn-secondary btn-sm" id="importStaffBtn" title="Import JSON/CSV exported from Staff Mobile App">📥 Import Staff Data</button>` : ''}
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
          <input type="number" min="0" step="0.1" id="defaultCommInput" value="${defaultCommPct}">
        </div>
        <div class="form-group">
          <label>Notes (Optional)</label>
          <input type="text" id="txnNotes" placeholder="Lot / vehicle / remark" value="${esc(existingTxn?.notes || (useDraft ? draftEntry.notes : '') || '')}">
        </div>
      </div>
    </div>

    <div class="txn-grid-wrap">
      <div class="aawak-live-bar" id="aawakLiveCheckBar" style="display:none;"></div>
      <table class="entry-table" id="entryTable">
        <thead>
          <tr>
            <th class="sl-col" style="width:2.5%;">Sl</th>
            <th style="width:11.5%;">Farmer Name</th>
            <th style="width:11%;">Vegetable</th>
            <th style="width:18%;">Qty</th>
            <th style="width:4.5%;">Bags</th>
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
    updateStockWarnings();
  }

  function updateStockWarnings() {
    if (!tbody) return;
    cachedPendingLotsForDraft = allAawakLots;
    const curTxnDate = document.getElementById('txnDate')?.value || initialDate;
    const sim = computeLiveAawakAllocations(rowsState, allAawakLots, existingTxn, curTxnDate);

    rowsState.forEach((r, idx) => {
      const tr = tbody.children[idx];
      if (!tr) return;
      const f = (r.farmer_name || '').trim();
      const v = (r.vegetable_name || '').trim();
      const hasQtyOrBags = (Number(r.bags) || 0) > 0 || parseQtyExpr(r.qty) > 0;
      const info = sim.rowResults[idx];
      if (f && v && hasQtyOrBags && info) {
        tr.classList.toggle('row-stock-warn', info.isWarn);
        if (info.totalAvailForPair <= 0) {
          tr.title = `Not found in Aawak Stock Book (${f} - ${v}) | Available: 0 bags, Entered: ${info.enteredBags} bags`;
        } else if (info.isWarn) {
          tr.title = `Exceeds Aawak pending stock (${f} - ${v}) | Available: ${info.availBefore} bags (Aawak Total: ${info.totalAvailForPair}), Entered: ${info.enteredBags} bags (Grid Total: ${info.totalEnteredForPair})`;
        } else {
          tr.title = '';
        }
      } else {
        tr.classList.remove('row-stock-warn');
        tr.title = '';
      }
    });

    const bar = document.getElementById('aawakLiveCheckBar');
    if (bar) {
      const visiblePairs = Array.from(sim.gridByPair.values()).filter((p) => {
        const rem = round2(p.pending - p.entered);
        return !(p.pending > 0 && rem === 0);
      });
      if (!visiblePairs.length) {
        bar.style.display = 'none';
        bar.innerHTML = '';
      } else {
        bar.style.display = 'flex';
        bar.innerHTML = `
          <span style="font-weight:700;color:#334155;">📦 Live Aawak Stock:</span>
          ${visiblePairs.map((p) => {
            const rem = round2(p.pending - p.entered);
            const isBad = p.pending <= 0 || rem < 0;
            return `<span class="${isBad ? 'aawak-pill-warn' : 'aawak-pill-ok'}" title="Aawak Pending: ${p.pending} | Grid Entered: ${p.entered} | Live Balance: ${rem}">${esc(p.farmer_name)} • ${esc(p.vegetable_name)}: Avail ${p.pending} − ${p.entered} = ${rem >= 0 ? rem : `Short ${Math.abs(rem)}`}</span>`;
          }).join('')}
        `;
      }
    }
    return sim;
  }

  async function refreshPendingStock(showToastMsg = false) {
    try {
      const fresh = await api.get('/api/stock/pending');
      allAawakLots = fresh.lots || fresh.pending_lots || [];
      cachedPendingLotsForDraft = allAawakLots;
      rebuildPendingByPair();
      updateStockWarnings();
      if (showToastMsg) toast('Aawak Stock Book refreshed live', 'info');
    } catch (_) {}
  }

  function appendRows(startIdx, count) {
    for (let i = startIdx; i < startIdx + count; i++) {
      const r = rowsState[i];
      const tr = document.createElement('tr');
      const unitNorm = r.unit === 'Lump' ? 'Khandit' : r.unit;
      const bagsWhole = (r.bags !== '' && r.bags !== null && r.bags !== undefined) ? String(Math.round(Number(r.bags) || 0) || (r.bags === '0' || r.bags === 0 ? '0' : '')) : '';
      tr.innerHTML = `
        <td class="sl-col">${i + 1}</td>
        <td class="ac-wrap"><input type="text" class="in-farmer" placeholder="Farmer..." value="${esc(r.farmer_name)}" autocomplete="off"></td>
        <td class="ac-wrap"><input type="text" class="in-veg" placeholder="Vegetable..." value="${esc(r.vegetable_name)}" autocomplete="off"></td>
        <td>
          <div style="display:flex;align-items:center;gap:2px;">
            <input type="text" class="in-qty" style="min-width:0;flex:1;" value="${esc(r.qty)}">
            <select class="in-unit" style="padding:5px 2px;font-size:12px;width:62px;flex-shrink:0;">
              <option value="Qty" ${(!unitNorm || unitNorm === 'Qty') ? 'selected' : ''}>Qty</option>
              <option value="Kg" ${unitNorm === 'Kg' ? 'selected' : ''}>Kg</option>
              <option value="Khandit" ${unitNorm === 'Khandit' ? 'selected' : ''}>Khandit</option>
              <option value="Dozen" ${unitNorm === 'Dozen' ? 'selected' : ''}>Dozen</option>
            </select>
          </div>
        </td>
        <td><input type="number" min="0" step="1" class="in-bags" value="${esc(bagsWhole)}"></td>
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
          if (r.farmer_id !== item.id) {
            r.aawak_item_id = null;
            r.aawak_rent_per_bag = 0;
          }
          r.farmer_id = item.id;
          r.farmer_name = item.label;
          if (!r.buyer_id && !r.buyer_name && defaultBuyer) {
            r.buyer_id = defaultBuyer.id;
            r.buyer_name = defaultBuyer.label;
            buyerIn.value = defaultBuyer.label;
          }
          updateStockWarnings();
          saveDraft();
          vegIn.focus();
        }
      );

      farmerIn.addEventListener('input', () => {
        const val = farmerIn.value.trim();
        r.farmer_name = farmerIn.value;
        const match = farmers.find(f => f.name.toLowerCase() === val.toLowerCase());
        const newFid = match ? match.id : null;
        if (r.farmer_id !== newFid) {
          r.aawak_item_id = null;
          r.aawak_rent_per_bag = 0;
        }
        r.farmer_id = newFid;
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
          if (r.vegetable_id !== v.id) {
            r.aawak_item_id = null;
            r.aawak_rent_per_bag = 0;
          }
          r.vegetable_id = v.id;
          r.vegetable_name = v.name;
          r.unit = v.unit;
          r.rate_divisor = v.rate_divisor;
          unitSel.value = v.unit;
          maybeCopyFarmerFromAbove(i);
          recomputeRow(i, tr);
          qtyIn.focus();
        }
      );

      vegIn.addEventListener('input', () => {
        const val = vegIn.value.trim();
        r.vegetable_name = vegIn.value;
        const match = activeVegs.find(v => v.name.toLowerCase() === val.toLowerCase());
        const newVid = match ? match.id : null;
        if (r.vegetable_id !== newVid) {
          r.aawak_item_id = null;
          r.aawak_rent_per_bag = 0;
        }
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
        if (u === 'Khandit' && (!qtyIn.value || Number(qtyIn.value) <= 0)) {
          qtyIn.value = '1';
          r.qty = '1';
        }
        recomputeRow(i, tr);
      });

      bagsIn.addEventListener('focus', () => {
        if (bagsIn.value && bagsIn.value.includes('.')) {
          const whole = String(Math.round(Number(bagsIn.value) || 0));
          bagsIn.value = whole;
          r.bags = whole;
        }
      });

      bagsIn.addEventListener('input', () => {
        const clean = bagsIn.value.replace(/[^\d]/g, '');
        if (bagsIn.value !== clean) bagsIn.value = clean;
        r.bags = clean;
        r._manualBags = clean !== '';
        maybeCopyFarmerFromAbove(i);
        recomputeRow(i, tr);
      });

      qtyIn.addEventListener('focus', () => {
        const raw = qtyIn.value.trim();
        if (/^\d+\.0+$/.test(raw)) {
          const whole = String(Math.round(Number(raw)));
          qtyIn.value = whole;
          r.qty = whole;
        }
      });

      qtyIn.addEventListener('input', () => {
        r.qty = qtyIn.value;
        const autoBags = countBagsFromQtyExpr(r.qty);
        if (autoBags > 0 && !r._manualBags) {
          r.bags = String(autoBags);
          bagsIn.value = String(autoBags);
        }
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

      tr.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
        const t = e.target;
        if (!t || !t.matches('input, select')) return;
        e.preventDefault();
        const colClasses = ['in-farmer', 'in-veg', 'in-qty', 'in-unit', 'in-bags', 'in-rate', 'in-buyer', 'in-buyer-rate', 'in-comm', 'in-staff'];
        const cls = colClasses.find(c => t.classList.contains(c)) || 'in-farmer';
        let nextTr = tr.nextElementSibling;
        if (!nextTr) {
          document.getElementById('addRowsBtn')?.click();
          nextTr = tr.nextElementSibling;
        }
        if (nextTr) {
          const targetEl = nextTr.querySelector(`.${cls}`) || nextTr.querySelector('.in-farmer');
          if (targetEl) targetEl.focus();
        }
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
        aawak_item_id: null, aawak_rent_per_bag: 0,
        farmer_id: null, farmer_name: '',
        buyer_id: defaultBuyer ? defaultBuyer.id : null, buyer_name: defaultBuyer ? defaultBuyer.label : '',
        vegetable_id: null, vegetable_name: '',
        unit: '', rate_divisor: 1, bags: '', qty: '', rate: '', buyer_rate: '',
        amount: 0, buyer_amount: 0, commission_pct: defComm, commission_amount: 0, total_amount: 0, staff_name: '',
      });
    }
    appendRows(start, 10);
    saveDraft();
  };

  const importBtn = document.getElementById('importStaffBtn');
  if (importBtn) importBtn.onclick = async () => {
    function splitCsvLine(line) {
      const out = [];
      let cur = '';
      let inQuotes = false;
      for (let ci = 0; ci < line.length; ci++) {
        const ch = line[ci];
        if (ch === '"') {
          if (inQuotes && line[ci + 1] === '"') { cur += '"'; ci++; }
          else inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    }

    function parseMobilePayloadToRows(obj) {
      const parsed = [];
      const bills = Array.isArray(obj) ? obj : (obj.bills || []);
      for (const b of bills) {
        const staffName = String(b.staff_name || obj.staff_name || '').trim();
        const isCash = String(b.payment_mode || '').toLowerCase() === 'cash';
        const buyerName = isCash ? 'Cash Business' : String(b.buyer_name || '').trim();
        for (const it of (b.items || [])) {
          const mobileBuyerRate = Number(it.buyer_rate ?? it.b_rate ?? it.rate) || 0;
          const farmerRate = Number(it.farmer_rate) || mobileBuyerRate;
          const sType = ['shillak', 'fresh'].includes(String(it.stock_type || '').toLowerCase()) ? String(it.stock_type).toLowerCase() : '';
          parsed.push({
            bill_date: b.bill_date || obj.export_date || '',
            farmer_name: String(it.farmer_name || '').trim(),
            vegetable_name: String(it.vegetable_name || '').trim(),
            bags: Number(it.bags) || 0,
            qty: String(it.qty_expr || it.qty || ''),
            unit: it.unit || 'Kg',
            rate_divisor: Number(it.rate_divisor) || (it.unit === 'Kg' ? 10 : 1),
            rate: farmerRate,
            buyer_rate: mobileBuyerRate,
            buyer_name: buyerName,
            is_cash: isCash,
            staff_name: isCash ? staffName : '',
            stock_type: sType,
          });
        }
      }
      return parsed;
    }

    async function applyParsedRowsToGrid(parsedRows) {
      await refreshPendingStock(false);
      const commInputEl = document.getElementById('defaultCommInput');
      const defComm = (commInputEl && commInputEl.value !== '') ? Math.max(0, Number(commInputEl.value)) : 8;
      let count = 0;
      for (const item of parsedRows) {
        let idx = rowsState.findIndex(r => !r.farmer_id && !r.farmer_name && !r.vegetable_name);
        if (idx < 0) {
          document.getElementById('addRowsBtn').click();
          idx = rowsState.findIndex(r => !r.farmer_id && !r.farmer_name && !r.vegetable_name);
        }
        if (idx >= 0) {
          const r = rowsState[idx];
          const fMatch = farmers.find(f => f.name.toLowerCase() === item.farmer_name.toLowerCase());
          const bMatch = buyers.find(b => b.name.toLowerCase() === item.buyer_name.toLowerCase());
          const vMatch = activeVegs.find(v => v.name.toLowerCase() === item.vegetable_name.toLowerCase());

          r.aawak_item_id = null;
          r.aawak_rent_per_bag = 0;
          r.stock_type = item.stock_type || '';
          r.farmer_id = fMatch ? fMatch.id : null;
          r.farmer_name = fMatch ? fMatch.name : item.farmer_name;
          r.buyer_id = bMatch ? bMatch.id : null;
          r.buyer_name = bMatch ? bMatch.name : item.buyer_name;
          r.vegetable_id = vMatch ? vMatch.id : null;
          r.vegetable_name = vMatch ? vMatch.name : item.vegetable_name;
          r.unit = item.unit || (vMatch ? vMatch.unit : 'Kg');
          r.rate_divisor = vMatch ? vMatch.rate_divisor : (item.rate_divisor || (r.unit === 'Kg' ? 10 : 1));
          r.bags = item.bags || '';
          r.qty = item.qty || '';
          r.rate = item.rate || '';
          r.buyer_rate = item.buyer_rate || '';
          r.commission_pct = defComm;
          r.staff_name = item.is_cash ? (item.staff_name || defaultStaffName || '') : '';

          const tr = tbody.children[idx];
          if (tr) {
            const slTd = tr.querySelector('.sl-col');
            if (slTd) {
              slTd.innerHTML = r.stock_type === 'shillak'
                ? `${idx + 1}<div style="font-size:9px;font-weight:800;color:#b45309;background:#fef3c7;border-radius:3px;padding:1px 2px;margin-top:2px;">SHL</div>`
                : `${idx + 1}`;
            }
            tr.querySelector('.in-farmer').value = r.farmer_name;
            tr.querySelector('.in-veg').value = r.vegetable_name;
            tr.querySelector('.in-bags').value = r.bags;
            tr.querySelector('.in-qty').value = r.qty;
            tr.querySelector('.in-unit').value = r.unit;
            tr.querySelector('.in-rate').value = r.rate;
            tr.querySelector('.in-buyer-rate').value = r.buyer_rate;
            tr.querySelector('.in-buyer').value = r.buyer_name;
            const staffSel = tr.querySelector('.in-staff');
            if (staffSel) {
              if (r.staff_name && !Array.from(staffSel.options).some(o => o.value === r.staff_name)) {
                const opt = document.createElement('option');
                opt.value = r.staff_name;
                opt.textContent = r.staff_name;
                staffSel.appendChild(opt);
              }
              staffSel.value = r.staff_name;
            }
            recomputeRow(idx, tr);
          }
          count++;
        }
      }
      updateFooterTotals();
      saveDraft();
      return count;
    }

    const [lanInfo, batchRes] = await Promise.all([
      api.get('/api/mobile/lan/info').catch(() => ({ urls: [], lan_sync_pin: '123456' })),
      api.get('/api/mobile/lan/batches').catch(() => ({ batches: [] })),
    ]);

    showModal({
      title: '📥 Import Staff Mobile Data (Wi-Fi LAN or File)',
      wide: true,
      bodyHtml: `
        <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:12.5px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div>
              <strong>📡 Same Wi-Fi / LAN Server:</strong>
              ${(lanInfo.urls || []).length ? lanInfo.urls.map(u => `<code>${esc(u)}</code>`).join(' | ') : '<code>http://&lt;PC-IP&gt;:5050</code>'}
              &nbsp;|&nbsp; <strong>PIN:</strong> <code>${esc(lanInfo.lan_sync_pin || '123456')}</code>
            </div>
            <button type="button" class="btn btn-secondary btn-xs" id="lanRefreshBtn">🔄 Refresh LAN Inbox</button>
          </div>
        </div>

        <h4 style="margin-bottom:6px;">1. Received via Wi-Fi LAN Inbox</h4>
        <div class="table-wrap" style="max-height:200px;overflow-y:auto;margin-bottom:16px;">
          <table class="data-table">
            <thead>
              <tr><th>Received At</th><th>Staff</th><th>Bill Date</th><th class="num">Bills</th><th class="num">Items</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody id="lanBatchBody"></tbody>
          </table>
        </div>

        <h4 style="margin-bottom:6px;">2. Or Import Exported File (.json / .csv)</h4>
        <div class="form-group">
          <input type="file" id="staffSyncFile" accept=".json,.csv,application/json,text/csv" />
        </div>
        <div id="staffSyncPreview" style="font-size:12.5px;color:#0f172a;margin-top:6px;"></div>
      `,
      footerHtml: `<button class="btn btn-secondary" id="stImpCancel">Close</button><button class="btn btn-primary" id="stImpLoad" disabled>Import Selected File</button>`,
      onMount: (close) => {
        let batches = batchRes.batches || [];
        const batchBody = document.getElementById('lanBatchBody');

        function renderBatches() {
          batchBody.innerHTML = batches.length === 0
            ? `<tr><td colspan="7" class="empty-state">No LAN sync batches received yet. Push from Staff Mobile App over Wi-Fi.</td></tr>`
            : batches.map((b, idx) => `
              <tr>
                <td>${esc(b.received_at)}</td>
                <td><strong>${esc(b.staff_name)}</strong></td>
                <td>${fmtDate(b.export_date)}</td>
                <td class="num">${b.bill_count}</td>
                <td class="num">${b.item_count}</td>
                <td><span class="badge ${b.status === 'pending' ? 'badge-warning' : 'badge-success'}">${esc(b.status)}</span></td>
                <td>
                  <button type="button" class="btn btn-primary btn-xs lan-load-btn" data-idx="${idx}">Load into Grid</button>
                  <button type="button" class="btn btn-danger btn-xs lan-del-btn" data-id="${b.id}">Del</button>
                </td>
              </tr>
            `).join('');

          batchBody.querySelectorAll('.lan-load-btn').forEach(btn => {
            btn.onclick = async () => {
              const b = batches[Number(btn.dataset.idx)];
              const obj = JSON.parse(b.payload_json);
              const parsed = parseMobilePayloadToRows(obj);
              const count = await applyParsedRowsToGrid(parsed);
              await api.post(`/api/mobile/lan/batches/${b.id}/mark-imported`, {}).catch(() => {});
              close();
              toast(`Loaded ${count} row(s) from ${b.staff_name} via LAN (B.Rate populated)! Red rows indicate missing or excess Aawak stock.`, 'info');
            };
          });
          batchBody.querySelectorAll('.lan-del-btn').forEach(btn => {
            btn.onclick = async () => {
              await api.del(`/api/mobile/lan/batches/${btn.dataset.id}`);
              const fresh = await api.get('/api/mobile/lan/batches');
              batches = fresh.batches || [];
              renderBatches();
            };
          });
        }
        renderBatches();

        document.getElementById('lanRefreshBtn').onclick = async () => {
          const fresh = await api.get('/api/mobile/lan/batches');
          batches = fresh.batches || [];
          renderBatches();
        };

        let parsedRows = [];
        const fileEl = document.getElementById('staffSyncFile');
        const prevEl = document.getElementById('staffSyncPreview');
        const loadBtn = document.getElementById('stImpLoad');
        document.getElementById('stImpCancel').onclick = close;

        fileEl.addEventListener('change', async () => {
          const f = fileEl.files[0];
          if (!f) return;
          try {
            const text = await f.text();
            parsedRows = [];
            if (f.name.toLowerCase().endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
              parsedRows = parseMobilePayloadToRows(JSON.parse(text));
            } else {
              const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
              if (lines.length > 1) {
                const headers = splitCsvLine(lines[0]).map(h => h.toLowerCase());
                for (let li = 1; li < lines.length; li++) {
                  const cols = splitCsvLine(lines[li]);
                  const rec = {};
                  headers.forEach((h, hi) => { rec[h] = cols[hi] || ''; });
                  const isCash = String(rec.payment_mode || '').toLowerCase() === 'cash';
                  parsedRows.push({
                    bill_date: rec.bill_date || '',
                    farmer_name: rec.farmer_name || '',
                    vegetable_name: rec.vegetable_name || '',
                    bags: Number(rec.bags) || 0,
                    qty: rec.qty_expr || rec.qty || '',
                    unit: rec.unit || 'Kg',
                    rate_divisor: Number(rec.rate_divisor) || (rec.unit === 'Kg' ? 10 : 1),
                    rate: Number(rec.farmer_rate) || Number(rec.buyer_rate || rec.b_rate || rec.rate) || 0,
                    buyer_rate: Number(rec.buyer_rate || rec.b_rate || rec.rate) || 0,
                    buyer_name: isCash ? 'Cash Business' : (rec.buyer_name || ''),
                    is_cash: isCash,
                    staff_name: isCash ? (rec.staff_name || '') : '',
                    stock_type: ['shillak', 'fresh'].includes(String(rec.stock_type || '').toLowerCase()) ? String(rec.stock_type).toLowerCase() : '',
                  });
                }
              }
            }
            if (!parsedRows.length) {
              prevEl.innerHTML = `<span style="color:#dc2626;">No valid item rows found in this file.</span>`;
              loadBtn.disabled = true;
            } else {
              prevEl.innerHTML = `<span class="badge badge-success">Ready: ${parsedRows.length} item row(s) found</span>`;
              loadBtn.disabled = false;
            }
          } catch (err) {
            prevEl.innerHTML = `<span style="color:#dc2626;">Invalid file: ${esc(err.message)}</span>`;
            loadBtn.disabled = true;
          }
        });

        loadBtn.onclick = async () => {
          if (!parsedRows.length) return;
          const count = await applyParsedRowsToGrid(parsedRows);
          close();
          toast(`Imported ${count} row(s) from file (B.Rate populated)! Red rows indicate missing or excess Aawak stock.`, 'info');
        };
      },
    });
  };

  document.getElementById('loadAawakBtn').onclick = async () => {
    try {
      const data = await api.get('/api/stock/pending');
      allAawakLots = data.lots || data.pending_lots || [];
      cachedPendingLotsForDraft = allAawakLots;
      rebuildPendingByPair();
      const sim = updateStockWarnings();

      const remainingMap = new Map(sim.fifoLots.map(l => [l.aawak_item_id, l.sim_pending]));
      const lots = (data.pending_lots || []).map(l => ({
        ...l,
        pending_bags: remainingMap.has(l.aawak_item_id) ? remainingMap.get(l.aawak_item_id) : l.pending_bags,
      })).filter(l => l.pending_bags > 0);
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
      r.buyer_id || (r.buyer_name && r.buyer_name.trim()) ||
      Number(r.bags) > 0 ||
      parseQtyExpr(r.qty) > 0 || Number(r.rate) > 0 || Number(r.buyer_rate) > 0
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
      const effBuyerId = r.buyer_id || (defaultBuyer && defaultBuyer.id) || null;
      if (effBuyerId) {
        r.buyer_id = effBuyerId;
        r.buyer_name = r.buyer_name || (defaultBuyer && defaultBuyer.label) || '';
      }
    }

    saveDraft();

    // V2: Refresh Aawak pending lots & compute live FIFO transport estimate for Review modal
    await refreshPendingStock(false);
    const liveSim = computeLiveAawakAllocations(rowsState, allAawakLots, existingTxn, txnDate);
    const aawakRentMap = new Map();
    for (const l of allAawakLots) {
      aawakRentMap.set(l.aawak_item_id, Number(l.rent_per_bag) || 0);
    }

    const buyerSummary = new Map();
    const farmerTotals = new Map();
    for (const r of filled) {
      const bKey = r.buyer_id || 'pending';
      const bPrev = buyerSummary.get(bKey) || { buyer_name: r.buyer_name || 'Pending Buyer', gross: 0, comm: 0, total: 0, rows: 0 };
      bPrev.gross = round2(bPrev.gross + (r.buyer_amount || r.amount));
      bPrev.comm = round2(bPrev.comm + r.commission_amount);
      bPrev.total = round2(bPrev.total + r.total_amount);
      bPrev.rows += 1;
      buyerSummary.set(bKey, bPrev);

      if (r.farmer_id) {
        const hasExistingDed = existingDedMap.has(r.farmer_id);
        const exDed = hasExistingDed ? existingDedMap.get(r.farmer_id) : null;
        const fPrev = farmerTotals.get(r.farmer_id) || {
          farmer_id: r.farmer_id,
          farmer_name: r.farmer_name,
          gross: 0,
          hamali: 0,
          transport: exDed ? (exDed.transport_amount || 0) : 0,
          advance: exDed ? (exDed.advance_amount || 0) : 0,
          advance_paid_by: exDed ? (exDed.advance_paid_by || '') : '',
        };
        fPrev.gross = round2(fPrev.gross + r.amount);
        fPrev.hamali = round2(fPrev.hamali + calcRowHamali(r.vegetable_id, r.bags, parseQtyExpr(r.qty)));
        if (!hasExistingDed) {
          const rowIdx = rowsState.indexOf(r);
          const simRow = rowIdx >= 0 ? liveSim.rowResults[rowIdx] : null;
          if (simRow && simRow.estRent > 0) {
            fPrev.transport = round2(fPrev.transport + simRow.estRent);
          } else if (r.aawak_item_id) {
            const rentPerBag = Number(r.aawak_rent_per_bag) || aawakRentMap.get(r.aawak_item_id) || 0;
            fPrev.transport = round2(fPrev.transport + round2((Number(r.bags) || 0) * rentPerBag));
          }
        }
        farmerTotals.set(r.farmer_id, fPrev);
      }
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

        <h4 style="margin-bottom:6px;">Farmer-wise Deductions (Hamali, Transport &amp; Advance)</h4>
        <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Farmer</th>
              <th class="num">Gross Sale</th>
              <th style="width:105px;">Hamali (₹)</th>
              <th style="width:105px;">Transport (₹)</th>
              <th style="width:105px;">Advance (₹)</th>
              <th style="width:140px;">Paid By</th>
              <th class="num">Net Payable</th>
            </tr>
          </thead>
          <tbody id="reviewFarmerBody">
            ${farmerList.map((f, idx) => `
              <tr data-fid="${f.farmer_id}" data-idx="${idx}">
                <td><strong>${esc(f.farmer_name)}</strong></td>
                <td class="num">${fmtINR(f.gross)}</td>
                <td><input type="number" step="0.01" class="rev-hamali" value="${f.hamali}" style="width:95px;padding:5px 7px;"></td>
                <td><input type="number" step="0.01" class="rev-transport" value="${f.transport}" style="width:95px;padding:5px 7px;"></td>
                <td><input type="number" min="0" step="0.01" class="rev-advance" value="${f.advance || 0}" style="width:95px;padding:5px 7px;"></td>
                <td>
                  <select class="rev-paid-by" style="width:130px;padding:5px 6px;">
                    <option value="">-- Select Staff --</option>
                    ${Array.from(new Set([...staffOptions, ...(f.advance_paid_by ? [f.advance_paid_by] : [])])).map(n => `<option value="${esc(n)}" ${f.advance_paid_by === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}
                  </select>
                </td>
                <td class="num rev-net" style="font-weight:700;">${fmtINR(f.gross - f.hamali - f.transport - (f.advance || 0))}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        </div>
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
          const aIn = tr.querySelector('.rev-advance');
          const netCell = tr.querySelector('.rev-net');
          const upd = () => {
            const net = round2(f.gross - (Number(hIn.value) || 0) - (Number(tIn.value) || 0) - (Number(aIn.value) || 0));
            netCell.textContent = fmtINR(net);
          };
          hIn.addEventListener('input', upd);
          tIn.addEventListener('input', upd);
          aIn.addEventListener('input', upd);
        });

        document.getElementById('revConfirm').onclick = async () => {
          const rowsRev = Array.from(tbodyRev.querySelectorAll('tr'));
          const farmerDeductions = rowsRev.map(tr => ({
            farmer_id: Number(tr.dataset.fid),
            hamali_amount: Number(tr.querySelector('.rev-hamali').value) || 0,
            transport_amount: Number(tr.querySelector('.rev-transport').value) || 0,
            advance_amount: Number(tr.querySelector('.rev-advance').value) || 0,
            advance_paid_by: tr.querySelector('.rev-paid-by').value.trim(),
          }));

          const commEl = document.getElementById('defaultCommInput');
          const payload = {
            txn_date: txnDate,
            buyer_id: defaultBuyer ? defaultBuyer.id : filled[0].buyer_id,
            commission_pct: (commEl && commEl.value !== '') ? Math.max(0, Number(commEl.value)) : 8,
            notes: document.getElementById('txnNotes').value.trim(),
            items: filled.map(r => ({
              aawak_item_id: r.aawak_item_id || null,
              farmer_id: r.farmer_id,
              buyer_id: r.buyer_id,
              vegetable_id: r.vegetable_id,
              bags: Number(r.bags) || 0,
              qty: parseQtyExpr(r.qty),
              qty_expr: /[+*×]/.test(String(r.qty || '')) ? String(r.qty).trim().replace(/×/g, '*') : '',
              unit: r.unit || 'Qty',
              rate_divisor: Number(r.rate_divisor) || 1,
              rate: Number(r.rate) || 0,
              buyer_rate: (r.buyer_rate !== '' && Number(r.buyer_rate) > 0) ? Number(r.buyer_rate) : null,
              commission_pct: r.commission_pct !== '' ? Math.max(0, Number(r.commission_pct)) : undefined,
              staff_name: r.staff_name || '',
              stock_type: r.stock_type || '',
            })),
            farmer_deductions: farmerDeductions,
          };

          try {
            const res = existingTxn
              ? await api.put(`/api/transactions/${existingTxn.id}`, payload)
              : await api.post('/api/transactions', payload);
            close();
            if (!existingTxn) {
              draftEntry = null;
              cachedPendingLotsForDraft = [];
            }
            toast(existingTxn ? `Updated ${res.transaction.txn_no}! (Aawak stock deduction confirmed)` : `Saved ${res.transaction.txn_no} successfully! (Aawak stock deducted)`, 'success');
            navigate('txn-history');
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      },
    });
  };
}
