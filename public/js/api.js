export const api = {
  async request(method, url, body = null) {
    const opts = { method, headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/bootstrap') {
      window.dispatchEvent(new CustomEvent('mandi:session-expired'));
    }
    if (!res.ok) {
      throw new Error((data && data.error) || `Request failed (${res.status})`);
    }
    return data;
  },
  get: (url) => api.request('GET', url),
  post: (url, body) => api.request('POST', url, body),
  put: (url, body) => api.request('PUT', url, body),
  del: (url) => api.request('DELETE', url),
};

export function fmtINR(val) {
  const n = Number(val) || 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtNum(val, decimals = 2) {
  return (Number(val) || 0).toFixed(decimals);
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!d) return iso;
  return `${d}/${m}/${y}`;
}

export function weekdayName(iso) {
  if (!iso) return '';
  const dt = new Date(iso + 'T00:00:00');
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-US', { weekday: 'long' });
}

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function hasPerm(user, key) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Boolean(user.permissions && user.permissions[key]);
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const COMPANY_ATTRIBUTION = 'Software Developed by Cmech Droid Tech Solution - Mob no: 9591157740';

export function renderMandiBuyerReceiptHtml(firm, r) {
  const billNo = r.txn_no || (r.txn_nos && r.txn_nos.join(', ')) || '—';
  const dateStr = fmtDate(r.date || r.txn_date);
  const dayStr = weekdayName(r.date || r.txn_date);
  const commPct = r.commission_pct ?? firm?.default_commission_pct ?? 8;
  const opBal = r.op_balance ?? r.buyer_op_balance ?? 0;
  const receiptsAmt = r.receipts_amount ?? r.buyer_receipts ?? 0;
  const lastDate = r.last_tr_date || r.buyer_last_tr_date || '';
  const netBal = r.net_balance ?? r.buyer_net_balance ?? round2(opBal + r.grand_total - receiptsAmt);

  return `
    <div class="mandi-bill">
      <div class="mandi-bill-top">
        <div class="mandi-bill-logo-wrap">
          <img src="${firm?.logo_data || '/logo.svg'}" class="mandi-bill-logo" alt="Logo">
        </div>
        <div class="mandi-bill-brand">
          <div>
            <h2>${esc(firm?.firm_name || 'WHOLESALE VEGETABLE MERCHANT')}</h2>
            ${firm?.address ? `<div class="sub">${esc(firm.address)}</div>` : ''}
            ${firm?.mobile_no ? `<div class="sub">Phone: ${esc(firm.mobile_no)}</div>` : ''}
            <div class="cat">WHOLESALE VEGETABLE MERCHANT</div>
          </div>
        </div>
        <div style="width:72px;text-align:right;font-size:11.5px;font-weight:600;">Original</div>
      </div>

      <div class="mandi-meta-row">
        <div>
          <div><strong style="color:#b91c1c;">Bill No : ${esc(billNo)}</strong></div>
          <div style="font-size:15px;font-weight:800;margin-top:2px;">${esc(r.buyer_name)}</div>
          ${r.buyer_mobile ? `<div style="font-size:11.5px;color:#475569;">Mob: ${esc(r.buyer_mobile)}</div>` : ''}
        </div>
        <div style="text-align:right;">
          <div><strong>Date : ${dateStr}</strong></div>
          ${dayStr ? `<div style="font-size:12px;">[${dayStr}]</div>` : ''}
        </div>
      </div>

      <table class="mandi-table">
        <thead>
          <tr>
            <th style="width:36px;">SNo</th>
            <th>Name of the Vegetable</th>
            <th class="num" style="width:65px;">Bags</th>
            <th class="num" style="width:85px;">Qty</th>
            <th class="num" style="width:80px;">Rate</th>
            <th style="width:65px;">Per</th>
            <th class="num" style="width:105px;">Amt</th>
          </tr>
        </thead>
        <tbody>
          ${r.items.map((it, idx) => `
            <tr class="item-row">
              <td>${idx + 1}</td>
              <td><strong>${esc(it.vegetable_name)}</strong></td>
              <td class="num">${it.bags}</td>
              <td class="num">${fmtNum(it.qty, 3)}</td>
              <td class="num">${fmtNum(it.rate, 2)}</td>
              <td>${it.rate_divisor === 10 ? '10 Kgs' : (it.rate_divisor > 1 ? `${it.rate_divisor} Kgs` : '1 No')}</td>
              <td class="num">${fmtNum(it.amount, 2)}</td>
            </tr>
          `).join('')}
          ${r.items.length < 5 ? `<tr class="spacer-row"><td colspan="7"></td></tr>` : ''}
          <tr class="total-row">
            <td colspan="2" style="text-align:right;">Gross Total</td>
            <td class="num">${r.total_bags}</td>
            <td class="num">${fmtNum(r.total_qty, 3)}</td>
            <td></td>
            <td></td>
            <td class="num">${fmtNum(r.gross_amount, 2)}</td>
          </tr>
        </tbody>
      </table>

      <div class="mandi-summary-grid">
        <div class="mandi-summary-box">
          <span>Op. Balance</span><strong>${fmtNum(opBal, 2)}</strong>
          <span>Bill Amount</span><strong>${fmtNum(r.grand_total, 2)}</strong>
          <span>Receipts</span><strong>${fmtNum(receiptsAmt, 2)}</strong>
          <span>Last Tr. Date</span><span>${lastDate ? fmtDate(lastDate) : '—'}</span>
        </div>
        <div class="mandi-summary-box">
          <span>Sale (w/o Comm)</span><strong>${fmtNum(r.gross_amount, 2)}</strong>
          <span>COMMISSION ${commPct}%</span><strong>${fmtNum(r.total_commission, 2)}</strong>
          <span style="color:#059669;font-weight:700;">Net Balance</span><strong style="color:#059669;font-size:14px;">${fmtNum(netBal, 2)}</strong>
        </div>
      </div>

      <div class="mandi-bill-footer">
        <span>${COMPANY_ATTRIBUTION}</span>
        <span>Page # 1 of 1</span>
      </div>
    </div>
  `;
}

export function renderMandiFarmerReceiptHtml(firm, r) {
  const dateStr = fmtDate(r.date);
  const dayStr = weekdayName(r.date);
  return `
    <div class="mandi-bill">
      <div class="mandi-bill-top">
        <div class="mandi-bill-logo-wrap">
          <img src="${firm?.logo_data || '/logo.svg'}" class="mandi-bill-logo" alt="Logo">
        </div>
        <div class="mandi-bill-brand">
          <div>
            <h2>${esc(firm?.firm_name || 'WHOLESALE VEGETABLE MERCHANT')}</h2>
            ${firm?.address ? `<div class="sub">${esc(firm.address)}</div>` : ''}
            ${firm?.mobile_no ? `<div class="sub">Phone: ${esc(firm.mobile_no)}</div>` : ''}
            <div class="cat">FARMER DAILY PATTI / RECEIPT</div>
          </div>
        </div>
        <div style="width:72px;text-align:right;font-size:11.5px;font-weight:600;">Farmer Copy</div>
      </div>

      <div class="mandi-meta-row">
        <div>
          <div style="font-size:15px;font-weight:800;">Farmer: ${esc(r.farmer_name)}</div>
          <div style="font-size:11.5px;color:#475569;">${r.farmer_village ? esc(r.farmer_village) + ' | ' : ''}Mob: ${esc(r.farmer_mobile || '—')}</div>
        </div>
        <div style="text-align:right;">
          <div><strong>Date : ${dateStr}</strong></div>
          ${dayStr ? `<div style="font-size:12px;">[${dayStr}]</div>` : ''}
        </div>
      </div>

      <table class="mandi-table">
        <thead>
          <tr>
            <th style="width:36px;">SNo</th>
            <th>Name of the Vegetable</th>
            <th style="width:125px;">Bill Ref</th>
            <th class="num" style="width:60px;">Bags</th>
            <th class="num" style="width:80px;">Qty</th>
            <th class="num" style="width:75px;">Rate</th>
            <th class="num" style="width:95px;">Amt</th>
          </tr>
        </thead>
        <tbody>
          ${r.items.map((it, idx) => `
            <tr class="item-row">
              <td>${idx + 1}</td>
              <td><strong>${esc(it.vegetable_name)}</strong>${it.qty_expr ? ` <span style="font-weight:600;">(${esc(it.qty_expr)})</span>` : ''}</td>
              <td><small style="color:#64748b;">${esc(it.txn_no)}</small></td>
              <td class="num">${it.bags}</td>
              <td class="num">${fmtNum(it.qty, 3)}</td>
              <td class="num">${fmtNum(it.rate, 2)}</td>
              <td class="num">${fmtNum(it.amount, 2)}</td>
            </tr>
          `).join('')}
          <tr class="total-row">
            <td colspan="3" style="text-align:right;">Gross Sale Total</td>
            <td class="num">${r.total_bags}</td>
            <td class="num">${fmtNum(r.total_qty, 3)}</td>
            <td></td>
            <td class="num">${fmtNum(r.gross_amount, 2)}</td>
          </tr>
        </tbody>
      </table>

      <div class="mandi-summary-grid">
        <div class="mandi-summary-box">
          <span>Gross Sale Value</span><strong>${fmtNum(r.gross_amount, 2)}</strong>
          <span>Less: Hamali Charges</span><strong>- ${fmtNum(r.hamali_amount, 2)}</strong>
          <span>Less: Transport Charges</span><strong>- ${fmtNum(r.transport_amount, 2)}</strong>
          <span>Less: Advances Given</span><strong>- ${fmtNum(r.advances_given ?? 0, 2)}</strong>
          <span>Payments Paid</span><span>${fmtNum(r.payments_paid ?? 0, 2)}</span>
        </div>
        <div class="mandi-summary-box" style="align-content:center;">
          <span style="font-size:14px;font-weight:700;color:#059669;">Today's Net Payable</span>
          <strong style="font-size:18px;color:#059669;">₹ ${fmtNum(r.net_payable, 2)}</strong>
        </div>
      </div>

      <div class="mandi-bill-footer">
        <span>${COMPANY_ATTRIBUTION}</span>
        <span>Page # 1 of 1</span>
      </div>
    </div>
  `;
}

export function toast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

export function showModal({ title, bodyHtml, footerHtml = '', wide = false, onMount = null }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="modalBackdrop">
      <div class="modal-box" style="${wide ? 'max-width:920px;' : ''}">
        <div class="modal-header">
          <h3>${esc(title)}</h3>
          <button class="btn btn-secondary btn-sm" id="modalCloseBtn">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;
  const close = () => { root.innerHTML = ''; };
  document.getElementById('modalCloseBtn').onclick = close;
  document.getElementById('modalBackdrop').onclick = (e) => {
    if (e.target.id === 'modalBackdrop') close();
  };
  if (onMount) onMount(close);
  return close;
}

export function attachAutocomplete(inputEl, itemsFn, onSelect) {
  const wrap = inputEl.parentElement;
  let listEl = wrap.querySelector('.ac-list');
  if (!listEl) {
    listEl = document.createElement('div');
    listEl.className = 'ac-list';
    wrap.appendChild(listEl);
  }
  let activeIdx = -1;
  let currentMatches = [];

  function renderList(query) {
    const q = (query || '').trim().toLowerCase();
    const items = itemsFn();
    currentMatches = q
      ? items.filter(it => it.label.toLowerCase().includes(q) || (it.sub && it.sub.toLowerCase().includes(q)))
      : items;
    currentMatches = currentMatches.slice(0, 25);
    activeIdx = currentMatches.length > 0 ? 0 : -1;

    if (currentMatches.length === 0) {
      listEl.innerHTML = `<div class="ac-item" style="color:#94a3b8;">No match found</div>`;
    } else {
      listEl.innerHTML = currentMatches.map((it, idx) => `
        <div class="ac-item ${idx === activeIdx ? 'active' : ''}" data-idx="${idx}">
          <span>${esc(it.label)}</span>
          ${it.sub ? `<small>${esc(it.sub)}</small>` : ''}
        </div>
      `).join('');
    }
    listEl.classList.add('open');

    listEl.querySelectorAll('.ac-item[data-idx]').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const item = currentMatches[Number(el.dataset.idx)];
        if (item) selectItem(item);
      });
    });
  }

  function selectItem(item) {
    inputEl.value = item.label;
    inputEl.dataset.selectedId = item.id;
    listEl.classList.remove('open');
    onSelect(item);
  }

  inputEl.addEventListener('focus', () => renderList(inputEl.value));
  inputEl.addEventListener('input', () => {
    delete inputEl.dataset.selectedId;
    renderList(inputEl.value);
  });
  inputEl.addEventListener('blur', () => {
    setTimeout(() => listEl.classList.remove('open'), 150);
  });
  inputEl.addEventListener('keydown', (e) => {
    if (!listEl.classList.contains('open')) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentMatches.length) {
        activeIdx = (activeIdx + 1) % currentMatches.length;
        updateHighlight();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentMatches.length) {
        activeIdx = (activeIdx - 1 + currentMatches.length) % currentMatches.length;
        updateHighlight();
      }
    } else if (e.key === 'Enter' && activeIdx >= 0 && currentMatches[activeIdx]) {
      e.preventDefault();
      selectItem(currentMatches[activeIdx]);
    } else if (e.key === 'Escape') {
      listEl.classList.remove('open');
    }
  });

  function updateHighlight() {
    listEl.querySelectorAll('.ac-item[data-idx]').forEach((el, idx) => {
      el.classList.toggle('active', idx === activeIdx);
    });
  }
}

export function getFirmPrintConfig(firm) {
  const f = firm || {};
  const validSizes = ['A4', 'A5', 'A6', 'A7', '4x6', '5x7', '80mm', '57mm', 'custom'];
  const pageSize = validSizes.includes(f.print_page_size) ? f.print_page_size : 'A4';
  const orientation = f.print_orientation === 'landscape' ? 'landscape' : 'portrait';
  const isThermal = pageSize === '80mm' || pageSize === '57mm';
  const defaultMargin = isThermal ? '2mm' : ((pageSize === 'A7' || pageSize === 'A6' || pageSize === '4x6') ? '4mm' : (pageSize === 'A5' || pageSize === '5x7') ? '6mm' : '8mm');
  return {
    pageSize,
    orientation,
    isThermal,
    margin: f.print_margin || defaultMargin,
    fontScale: Number(f.print_font_scale) || 100,
    showLogo: f.print_show_logo !== undefined ? Boolean(f.print_show_logo) : true,
    defaultPrinterName: f.default_printer_name || '',
    customWidthMm: Number(f.print_custom_width_mm) || 210,
    customHeightMm: Number(f.print_custom_height_mm) || 297,
  };
}

function getSheetDimensionsMm(cfg) {
  const map = {
    A4: [210, 297],
    A5: [148, 210],
    A6: [105, 148],
    A7: [74, 105],
    '4x6': [101.6, 152.4],
    '5x7': [127, 177.8],
    custom: [Number(cfg.customWidthMm) || 210, Number(cfg.customHeightMm) || 297],
  };
  const [w, h] = map[cfg.pageSize] || map.A4;
  return cfg.orientation === 'landscape' ? { widthMm: Math.max(w, h), heightMm: Math.min(w, h) } : { widthMm: w, heightMm: h };
}

export function ensureLedgerSpacersForPrint() {
  document.querySelectorAll('table.mandi-table').forEach((tbl) => {
    const tbody = tbl.querySelector('tbody');
    if (!tbody || tbody.querySelector('tr.spacer-row')) return;
    const ths = tbl.querySelectorAll('thead tr:first-child th');
    const colCount = ths.length || (tbody.querySelector('tr')?.children.length || 5);
    const tr = document.createElement('tr');
    tr.className = 'spacer-row auto-ledger-spacer';
    for (let i = 0; i < colCount; i++) {
      tr.appendChild(document.createElement('td'));
    }
    const totalRow = tbody.querySelector('tr.total-row');
    if (totalRow) tbody.insertBefore(tr, totalRow);
    else tbody.appendChild(tr);
  });
}

export function applyGlobalPrintStyles(firm, overrideCfg = null) {
  const cfg = { ...getFirmPrintConfig(firm), ...(overrideCfg || {}) };
  cfg.isThermal = cfg.pageSize === '80mm' || cfg.pageSize === '57mm';
  let styleEl = document.getElementById('globalPrintPageStyle');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'globalPrintPageStyle';
    document.head.appendChild(styleEl);
  }
  const scale = Math.max(0.6, Math.min(1.5, (Number(cfg.fontScale) || 100) / 100));
  const marginNumMm = parseFloat(cfg.margin) || 0;
  const dims = getSheetDimensionsMm(cfg);
  let sizeCss;
  if (cfg.isThermal) {
    sizeCss = `${cfg.pageSize} auto`;
  } else if (cfg.pageSize === '4x6') {
    sizeCss = cfg.orientation === 'landscape' ? '6in 4in' : '4in 6in';
  } else if (cfg.pageSize === '5x7') {
    sizeCss = cfg.orientation === 'landscape' ? '7in 5in' : '5in 7in';
  } else if (cfg.pageSize === 'custom') {
    sizeCss = `${dims.widthMm}mm ${dims.heightMm}mm`;
  } else {
    sizeCss = `${cfg.pageSize} ${cfg.orientation}`;
  }
  const printableHeightMm = Math.max(40, Math.round((dims.heightMm - marginNumMm * 2 - 4) * 10) / 10);

  let layoutCss = '';
  if (cfg.pageSize === '57mm') {
    layoutCss = `
      .mandi-bill-wrap { display: block !important; min-height: 0 !important; }
      .mandi-bill { display: block !important; min-height: 0 !important; height: auto !important; width: 52mm !important; max-width: 52mm !important; border: none !important; padding: 1.5mm 0.5mm !important; font-family: 'Courier New', monospace !important; font-size: ${Math.round(9 * scale)}px !important; }
      .mandi-bill-top { padding-bottom: 4px !important; margin-bottom: 4px !important; }
      .mandi-bill-logo-wrap { display: none !important; }
      .mandi-bill-brand h2 { font-size: ${Math.round(11 * scale)}px !important; }
      .mandi-bill-brand .sub, .mandi-bill-brand .cat { font-size: ${Math.round(8.5 * scale)}px !important; }
      .mandi-meta-row { flex-direction: column !important; gap: 2px !important; font-size: ${Math.round(8.5 * scale)}px !important; margin-bottom: 4px !important; }
      .mandi-table th, .mandi-table td { padding: 1.5px 2px !important; font-size: ${Math.round(8.5 * scale)}px !important; }
      .mandi-table tr.spacer-row { display: none !important; }
      .mandi-summary-grid { grid-template-columns: 1fr !important; margin-top: 0 !important; }
      .mandi-summary-box:first-child { border-right: none !important; border-bottom: 1px solid #1e293b !important; }
      .mandi-summary-box { font-size: ${Math.round(8.5 * scale)}px !important; padding: 3px 4px !important; }
      .mandi-terms, .mandi-bill-footer { font-size: ${Math.round(7.5 * scale)}px !important; }
      .thermal-receipt { width: 53mm !important; max-width: 53mm !important; font-size: ${Math.round(10 * scale)}px !important; }
    `;
  } else if (cfg.pageSize === '80mm') {
    layoutCss = `
      .mandi-bill-wrap { display: block !important; min-height: 0 !important; }
      .mandi-bill { display: block !important; min-height: 0 !important; height: auto !important; width: 74mm !important; max-width: 74mm !important; border: none !important; padding: 2mm 1mm !important; font-family: 'Courier New', monospace !important; font-size: ${Math.round(10.5 * scale)}px !important; }
      .mandi-bill-top { padding-bottom: 4px !important; margin-bottom: 5px !important; }
      .mandi-bill-logo-wrap { display: ${cfg.showLogo ? 'flex' : 'none'} !important; width: 32px !important; }
      .mandi-bill-logo { width: 28px !important; height: 28px !important; }
      .mandi-bill-brand h2 { font-size: ${Math.round(13 * scale)}px !important; }
      .mandi-bill-brand .sub, .mandi-bill-brand .cat { font-size: ${Math.round(9.5 * scale)}px !important; }
      .mandi-meta-row { flex-direction: column !important; gap: 2px !important; font-size: ${Math.round(10 * scale)}px !important; margin-bottom: 5px !important; }
      .mandi-table th, .mandi-table td { padding: 2px 3px !important; font-size: ${Math.round(9.5 * scale)}px !important; }
      .mandi-table tr.spacer-row { display: none !important; }
      .mandi-summary-grid { grid-template-columns: 1fr !important; margin-top: 0 !important; }
      .mandi-summary-box:first-child { border-right: none !important; border-bottom: 1px solid #1e293b !important; }
      .mandi-summary-box { font-size: ${Math.round(10 * scale)}px !important; padding: 4px 6px !important; }
      .mandi-terms, .mandi-bill-footer { font-size: ${Math.round(8.5 * scale)}px !important; }
      .thermal-receipt { width: 76mm !important; max-width: 76mm !important; font-size: ${Math.round(11.5 * scale)}px !important; }
    `;
  } else {
    // Sheet sizes: A4, A5, A6, A7, 4x6, 5x7, and Custom — expand vertically to fill full printable sheet height with ledger grid lines
    const isSmall = cfg.pageSize === 'A7' || cfg.pageSize === 'A6' || cfg.pageSize === '4x6' || (cfg.pageSize === 'custom' && dims.widthMm < 120);
    const isMedium = cfg.pageSize === 'A5' || cfg.pageSize === '5x7' || (cfg.pageSize === 'custom' && dims.widthMm >= 120 && dims.widthMm < 185);
    const baseFont = cfg.pageSize === 'A7' ? 9 : ((cfg.pageSize === 'A6' || cfg.pageSize === '4x6') ? 10.5 : (isMedium ? 12 : 14));
    const headFont = cfg.pageSize === 'A7' ? 12 : ((cfg.pageSize === 'A6' || cfg.pageSize === '4x6') ? 14.5 : (isMedium ? 17 : 21));
    const padCell = cfg.pageSize === 'A7' ? '2px 4px' : ((cfg.pageSize === 'A6' || cfg.pageSize === '4x6') ? '3px 5px' : (isMedium ? '4px 6px' : '6px 8px'));
    const padBill = cfg.pageSize === 'A7' ? '6px 8px' : ((cfg.pageSize === 'A6' || cfg.pageSize === '4x6') ? '8px 10px' : (isMedium ? '12px 14px' : '16px 20px'));
    const logoSize = cfg.pageSize === 'A7' ? 26 : ((cfg.pageSize === 'A6' || cfg.pageSize === '4x6') ? 34 : (isMedium ? 44 : 56));
    const twoColSummary = (!isSmall || cfg.orientation === 'landscape') ? '1fr 1fr' : '1fr';

    layoutCss = `
      .mandi-bill-wrap {
        display: flex !important;
        flex-direction: column !important;
        min-height: ${printableHeightMm}mm !important;
      }
      .mandi-bill {
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        flex: 1 1 auto !important;
        width: 100% !important;
        min-height: ${printableHeightMm}mm !important;
        box-sizing: border-box !important;
        padding: ${padBill} !important;
        margin: 0 !important;
        font-size: ${Math.round(baseFont * scale)}px !important;
      }
      .mandi-bill-top, .mandi-meta-row, .mandi-summary-grid, .mandi-terms, .mandi-bill-footer { flex: 0 0 auto !important; }
      .mandi-bill-logo-wrap { display: ${cfg.showLogo ? 'flex' : 'none'} !important; width: ${logoSize + 10}px !important; }
      .mandi-bill-logo { width: ${logoSize}px !important; height: ${logoSize}px !important; }
      .mandi-bill-brand h2 { font-size: ${Math.round(headFont * scale)}px !important; }
      .mandi-bill-brand .sub, .mandi-bill-brand .cat { font-size: ${Math.round((baseFont - 1) * scale)}px !important; }
      .mandi-meta-row { font-size: ${Math.round(baseFont * scale)}px !important; margin-bottom: ${isSmall ? 5 : 10}px !important; }
      .mandi-table {
        flex: 1 1 auto !important;
        width: 100% !important;
        height: 100% !important;
        border-collapse: collapse !important;
      }
      .mandi-table th, .mandi-table td { padding: ${padCell} !important; font-size: ${Math.round((baseFont - 0.5) * scale)}px !important; }
      .mandi-table thead tr, .mandi-table tr.item-row, .mandi-table tr.total-row { height: 1px !important; }
      .mandi-table tr.spacer-row { height: 100% !important; }
      .mandi-table tr.spacer-row td { height: auto !important; padding-top: 0 !important; padding-bottom: 0 !important; }
      .mandi-summary-grid { margin-top: 0 !important; grid-template-columns: ${twoColSummary} !important; }
      .mandi-summary-box { font-size: ${Math.round((baseFont - 0.5) * scale)}px !important; padding: ${padCell} !important; }
      .mandi-terms, .mandi-bill-footer { font-size: ${Math.round(Math.max(8, baseFont - 2) * scale)}px !important; }
    `;
  }

  styleEl.textContent = `
    @media print {
      @page { size: ${sizeCss}; margin: ${cfg.margin}; }
      ${layoutCss}
    }
  `;
  return cfg;
}

export function printModalReceipt(firm = null) {
  if (firm) applyGlobalPrintStyles(firm);
  ensureLedgerSpacersForPrint();
  document.body.classList.add('printing-modal');
  const cleanup = () => {
    document.body.classList.remove('printing-modal');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 70);
  setTimeout(() => document.body.classList.remove('printing-modal'), 2000);
}

export function printThermalReceipt(innerHtml, firm = null) {
  const cfg = getFirmPrintConfig(firm);
  const thermalSize = cfg.pageSize === '57mm' ? '57mm' : '80mm';
  applyGlobalPrintStyles({ ...(firm || {}), print_page_size: thermalSize, print_margin: '2mm' });
  let host = document.getElementById('thermal-print-area');
  if (!host) {
    host = document.createElement('div');
    host.id = 'thermal-print-area';
    document.body.appendChild(host);
  }
  host.innerHTML = innerHtml;
  document.body.classList.add('printing-thermal');
  const cleanup = () => {
    document.body.classList.remove('printing-thermal');
    host.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
    if (firm) applyGlobalPrintStyles(firm);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 80);
}

export function shareOnWhatsApp(mobile, text) {
  const digits = String(mobile || '').replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const encoded = encodeURIComponent(text);
  const url = phone
    ? `https://wa.me/${phone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win && navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      toast('WhatsApp text copied to clipboard', 'info');
    });
  }
}

export function getWhatsAppFooter(firm) {
  if (firm && firm.whatsapp_footer !== undefined) {
    return String(firm.whatsapp_footer).trim();
  }
  return COMPANY_ATTRIBUTION;
}

export function buildBuyerWhatsAppText(firm, r) {
  const opBal = r.op_balance ?? r.buyer_op_balance ?? r.opening_balance ?? 0;
  const billAmt = r.total_with_commission ?? r.grand_total ?? 0;
  const commAmt = r.total_commission ?? r.commission_amount ?? 0;
  const commPct = r.commission_pct ?? firm?.default_commission_pct ?? 8;
  const receiptsAmt = r.receipts_amount ?? r.buyer_receipts ?? r.paid_today ?? 0;
  const netBal = r.net_balance ?? r.buyer_net_balance ?? round2(opBal + billAmt - receiptsAmt);
  const footer = getWhatsAppFooter(firm);
  const lines = [
    `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
    `BUYER BILL | ${fmtDate(r.date || r.txn_date)}`,
    `Buyer: *${r.buyer_name}*`,
    `----------------`,
    ...r.items.map((it, i) => `${i + 1}. ${it.vegetable_name}: ${it.bags}bg, ${fmtNum(it.qty, 2)} ${it.unit || it.vegetable_unit || 'kg'} × ₹${fmtNum(it.buyer_rate || it.rate, 2)} = *₹${fmtNum(it.buyer_amount ?? it.amount, 2)}*`),
    `----------------`,
    `Bags: ${r.total_bags} | Qty: ${fmtNum(r.total_qty, 2)}`,
    `Sale: ₹${fmtNum(r.gross_amount, 2)} | Comm (${fmtNum(commPct, 1)}%): ₹${fmtNum(commAmt, 2)}`,
    `*Net Bill: ₹${fmtNum(billAmt, 2)}*`,
    `Op Bal: ₹${fmtNum(opBal, 2)} | Recd: ₹${fmtNum(receiptsAmt, 2)}`,
    `*Net Balance: ₹${fmtNum(netBal, 2)}*`,
  ];
  if (footer) {
    lines.push('', `_${footer}_`);
  }
  return lines.join('\n');
}

export function buildFarmerWhatsAppText(firm, r) {
  const footer = getWhatsAppFooter(firm);
  const lines = [
    `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
    `FARMER PATTI | ${fmtDate(r.date)}`,
    `Farmer: *${r.farmer_name}*`,
    `----------------`,
    ...r.items.map((it, i) => `${i + 1}. ${it.vegetable_name}${it.qty_expr ? ` (${it.qty_expr})` : ''}: ${it.bags}bg, ${fmtNum(it.qty, 2)} × ₹${fmtNum(it.rate, 2)} = *₹${fmtNum(it.amount, 2)}*`),
    `----------------`,
    `Gross: ₹${fmtNum(r.gross_amount, 2)}`,
    `Hamali: -₹${fmtNum(r.hamali_amount, 2)} | Transp: -₹${fmtNum(r.transport_amount, 2)}`,
    `Adv: -₹${fmtNum(r.advances_given ?? 0, 2)} | Paid: ₹${fmtNum(r.payments_paid ?? 0, 2)}`,
    `*Today's Net Payable: ₹${fmtNum(r.net_payable, 2)}*`,
  ];
  if (footer) {
    lines.push('', `_${footer}_`);
  }
  return lines.join('\n');
}

export function buildAawakWhatsAppText(firm, entry) {
  const footer = getWhatsAppFooter(firm);
  const lines = [
    `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
    `AAWAK SLIP | *${entry.aawak_no}* | ${fmtDate(entry.aawak_date)}`,
    `Driver: ${entry.driver_name || '—'}${entry.vehicle_no ? ` (${entry.vehicle_no})` : ''}`,
    `----------------`,
    ...(entry.items || []).map((it, i) => `${i + 1}. ${it.farmer_name} - ${it.vegetable_name}: ${it.bags}bg @ ₹${fmtNum(it.rent_per_bag, 2)} = ₹${fmtNum(it.total_amount, 2)}`),
    `----------------`,
    `Total Bags: *${entry.total_bags}* | Total Rent: *₹${fmtNum(entry.total_amount, 2)}*`,
  ];
  if (footer) {
    lines.push('', `_${footer}_`);
  }
  return lines.join('\n');
}

export function renderThermalBuyerReceiptHtml(firm, r) {
  const opBal = r.op_balance ?? r.buyer_op_balance ?? r.opening_balance ?? 0;
  const billAmt = r.total_with_commission ?? r.grand_total ?? 0;
  const commAmt = r.total_commission ?? r.commission_amount ?? 0;
  const commPct = r.commission_pct ?? firm?.default_commission_pct ?? 8;
  const receiptsAmt = r.receipts_amount ?? r.buyer_receipts ?? r.paid_today ?? 0;
  const netBal = r.net_balance ?? r.buyer_net_balance ?? round2(opBal + billAmt - receiptsAmt);
  return `
    <div class="thermal-receipt">
      <div class="tr-center tr-bold" style="font-size:13px;">${esc(firm?.firm_name || 'VEGETABLE MERCHANT')}</div>
      ${firm?.mobile_no ? `<div class="tr-center">Ph: ${esc(firm.mobile_no)}</div>` : ''}
      <div class="tr-center tr-bold">BUYER BILL / RECEIPT</div>
      <div class="tr-hr"></div>
      <div class="tr-row"><span>Date: ${fmtDate(r.date || r.txn_date)}</span><span>Mob: ${esc(r.buyer_mobile || '-')}</span></div>
      <div class="tr-bold">Buyer: ${esc(r.buyer_name)}</div>
      <table>
        <thead><tr><th>Item</th><th class="num">Bg</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amt</th></tr></thead>
        <tbody>
          ${r.items.map((it) => `<tr><td>${esc(it.vegetable_name)}</td><td class="num">${it.bags}</td><td class="num">${fmtNum(it.qty, 2)}</td><td class="num">${fmtNum(it.buyer_rate || it.rate, 0)}</td><td class="num">${fmtNum(it.buyer_amount ?? it.amount, 2)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><td>Total</td><td class="num">${r.total_bags}</td><td class="num">${fmtNum(r.total_qty, 2)}</td><td></td><td class="num">${fmtNum(r.gross_amount, 2)}</td></tr></tfoot>
      </table>
      <div class="tr-row"><span>Comm (${fmtNum(commPct, 1)}%):</span><span>${fmtNum(commAmt, 2)}</span></div>
      <div class="tr-row tr-bold"><span>Net Bill Amt:</span><span>${fmtNum(billAmt, 2)}</span></div>
      <div class="tr-hr"></div>
      <div class="tr-row"><span>Op. Bal:</span><span>${fmtNum(opBal, 2)}</span></div>
      <div class="tr-row"><span>Bill Amt:</span><span>${fmtNum(billAmt, 2)}</span></div>
      <div class="tr-row"><span>Receipts:</span><span>${fmtNum(receiptsAmt, 2)}</span></div>
      <div class="tr-row tr-bold"><span>Net Bal:</span><span>${fmtNum(netBal, 2)}</span></div>
      <div class="tr-hr"></div>
      <div class="tr-center" style="font-size:10px;">${COMPANY_ATTRIBUTION}</div>
    </div>
  `;
}

export function renderThermalFarmerReceiptHtml(firm, r) {
  return `
    <div class="thermal-receipt">
      <div class="tr-center tr-bold" style="font-size:13px;">${esc(firm?.firm_name || 'VEGETABLE MERCHANT')}</div>
      ${firm?.mobile_no ? `<div class="tr-center">Ph: ${esc(firm.mobile_no)}</div>` : ''}
      <div class="tr-center tr-bold">FARMER DAILY PATTI</div>
      <div class="tr-hr"></div>
      <div class="tr-row"><span>Date: ${fmtDate(r.date)}</span><span>Mob: ${esc(r.farmer_mobile || '-')}</span></div>
      <div class="tr-bold">Farmer: ${esc(r.farmer_name)}</div>
      <table>
        <thead><tr><th>Item</th><th class="num">Bg</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amt</th></tr></thead>
        <tbody>
          ${r.items.map((it) => `<tr><td>${esc(it.vegetable_name)}${it.qty_expr ? `<br><small>(${esc(it.qty_expr)})</small>` : ''}</td><td class="num">${it.bags}</td><td class="num">${fmtNum(it.qty, 2)}</td><td class="num">${fmtNum(it.rate, 0)}</td><td class="num">${fmtNum(it.amount, 2)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><td>Gross</td><td class="num">${r.total_bags}</td><td class="num">${fmtNum(r.total_qty, 2)}</td><td></td><td class="num">${fmtNum(r.gross_amount, 2)}</td></tr></tfoot>
      </table>
      <div class="tr-row"><span>Less Hamali:</span><span>-${fmtNum(r.hamali_amount, 2)}</span></div>
      <div class="tr-row"><span>Less Transport:</span><span>-${fmtNum(r.transport_amount, 2)}</span></div>
      <div class="tr-row"><span>Less Advances:</span><span>-${fmtNum(r.advances_given ?? 0, 2)}</span></div>
      <div class="tr-row"><span>Payments Paid:</span><span>${fmtNum(r.payments_paid ?? 0, 2)}</span></div>
      <div class="tr-hr"></div>
      <div class="tr-row tr-bold" style="font-size:12.5px;"><span>Net Payable:</span><span>Rs.${fmtNum(r.net_payable, 2)}</span></div>
      <div class="tr-hr"></div>
      <div class="tr-center" style="font-size:10px;">${COMPANY_ATTRIBUTION}</div>
    </div>
  `;
}

export function renderThermalAawakHtml(firm, entry) {
  return `
    <div class="thermal-receipt">
      <div class="tr-center tr-bold" style="font-size:13px;">${esc(firm?.firm_name || 'VEGETABLE MERCHANT')}</div>
      <div class="tr-center tr-bold">AAWAK ARRIVAL SLIP</div>
      <div class="tr-hr"></div>
      <div class="tr-row"><span>No: ${esc(entry.aawak_no)}</span><span>Dt: ${fmtDate(entry.aawak_date)}</span></div>
      <div>Driver: ${esc(entry.driver_name || '-')} ${entry.vehicle_no ? `(${esc(entry.vehicle_no)})` : ''}</div>
      <table>
        <thead><tr><th>Farmer / Veg</th><th class="num">Bg</th><th class="num">Rent</th><th class="num">Amt</th></tr></thead>
        <tbody>
          ${(entry.items || []).map((it) => `<tr><td>${esc(it.farmer_name)}<br><small>${esc(it.vegetable_name)}</small></td><td class="num">${it.bags}</td><td class="num">${fmtNum(it.rent_per_bag, 0)}</td><td class="num">${fmtNum(it.total_amount, 2)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><td>Total</td><td class="num">${entry.total_bags}</td><td></td><td class="num">${fmtNum(entry.total_amount, 2)}</td></tr></tfoot>
      </table>
      <div class="tr-hr"></div>
      <div class="tr-center" style="font-size:10px;">${COMPANY_ATTRIBUTION}</div>
    </div>
  `;
}
