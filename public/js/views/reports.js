import {
  api, fmtINR, fmtDate, todayISO, esc, toast,
  renderMandiBuyerReceiptHtml, renderMandiFarmerReceiptHtml,
  printThermalReceipt, shareOnWhatsApp, sharePdfOnWhatsApp, buildBuyerWhatsAppText, buildFarmerWhatsAppText,
  renderThermalBuyerReceiptHtml, renderThermalFarmerReceiptHtml,
  getFirmPrintConfig, parsePrintProfiles, applyGlobalPrintStyles, ensureLedgerSpacersForPrint,
  COMPANY_ATTRIBUTION
} from '../api.js';

function getPrintSettings(firm, docType = null) {
  const base = getFirmPrintConfig(firm, docType);
  return {
    pageSize: base.pageSize,
    orientation: base.orientation,
    margin: base.margin,
    fontScale: String(base.fontScale || 100),
    showLogo: base.showLogo,
    customWidthMm: base.customWidthMm,
    customHeightMm: base.customHeightMm,
    adaptivePrint: Boolean(base.adaptivePrint),
  };
}

function savePrintSettings(_cfg) {
  // Default print setup is now stored in firm_settings (Accounts / Settings tab)
}

function applyPrintSettingsAndPrint(cfg, wrapSelector = '.mandi-bill-wrap') {
  applyGlobalPrintStyles(null, {
    pageSize: cfg.pageSize,
    orientation: cfg.orientation,
    margin: cfg.margin,
    fontScale: Number(cfg.fontScale || 100),
    showLogo: cfg.showLogo,
    customWidthMm: cfg.customWidthMm,
    customHeightMm: cfg.customHeightMm,
    adaptivePrint: Boolean(cfg.adaptivePrint),
  });
  ensureLedgerSpacersForPrint({ adaptivePrint: Boolean(cfg.adaptivePrint), pageSize: cfg.pageSize, orientation: cfg.orientation, customWidthMm: cfg.customWidthMm, customHeightMm: cfg.customHeightMm });

  // Ensure one bill per page for all selected bills except the last selected one
  const wraps = Array.from(document.querySelectorAll(wrapSelector));
  wraps.forEach(w => w.classList.remove('page-break'));
  const visibleWraps = wraps.filter(w => !w.classList.contains('print-skip'));
  for (let i = 0; i < visibleWraps.length - 1; i++) {
    visibleWraps[i].classList.add('page-break');
  }

  window.print();
}

function renderPrinterSettingsBar(cfg) {
  return `
    <div class="card no-print" style="padding:12px 16px;margin-bottom:14px;background:#f8fafc;">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div style="font-size:12.5px;font-weight:700;color:#334155;">Printer &amp; Page Settings (Default from Settings)</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;">
            Page Size:
            <select id="psPageSize" style="width:auto;padding:4px 8px;font-size:12px;">
              <option value="A4" ${cfg.pageSize === 'A4' ? 'selected' : ''}>A4</option>
              <option value="A5" ${cfg.pageSize === 'A5' ? 'selected' : ''}>A5</option>
              <option value="A6" ${cfg.pageSize === 'A6' ? 'selected' : ''}>A6</option>
              <option value="A7" ${cfg.pageSize === 'A7' ? 'selected' : ''}>A7</option>
              <option value="4x6" ${cfg.pageSize === '4x6' ? 'selected' : ''}>4 × 6 in</option>
              <option value="5x7" ${cfg.pageSize === '5x7' ? 'selected' : ''}>5 × 7 in</option>
              <option value="80mm" ${cfg.pageSize === '80mm' ? 'selected' : ''}>80mm Thermal</option>
              <option value="57mm" ${cfg.pageSize === '57mm' ? 'selected' : ''}>57mm Thermal</option>
              <option value="custom" ${cfg.pageSize === 'custom' ? 'selected' : ''}>Custom (${cfg.customWidthMm}×${cfg.customHeightMm}mm)</option>
            </select>
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;">
            Orientation:
            <select id="psOrientation" style="width:auto;padding:4px 8px;font-size:12px;">
              <option value="portrait" ${cfg.orientation === 'portrait' ? 'selected' : ''}>Portrait</option>
              <option value="landscape" ${cfg.orientation === 'landscape' ? 'selected' : ''}>Landscape</option>
            </select>
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;">
            Margins:
            <select id="psMargin" style="width:auto;padding:4px 8px;font-size:12px;">
              <option value="12mm" ${cfg.margin === '12mm' ? 'selected' : ''}>12mm</option>
              <option value="8mm" ${cfg.margin === '8mm' ? 'selected' : ''}>8mm</option>
              <option value="6mm" ${cfg.margin === '6mm' ? 'selected' : ''}>6mm</option>
              <option value="4mm" ${cfg.margin === '4mm' ? 'selected' : ''}>4mm</option>
              <option value="2mm" ${cfg.margin === '2mm' ? 'selected' : ''}>2mm</option>
            </select>
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;">
            Text Size:
            <select id="psFontScale" style="width:auto;padding:4px 8px;font-size:12px;">
              <option value="120" ${cfg.fontScale === '120' ? 'selected' : ''}>120%</option>
              <option value="110" ${cfg.fontScale === '110' ? 'selected' : ''}>110%</option>
              <option value="100" ${cfg.fontScale === '100' ? 'selected' : ''}>100%</option>
              <option value="90" ${cfg.fontScale === '90' ? 'selected' : ''}>90%</option>
              <option value="80" ${cfg.fontScale === '80' ? 'selected' : ''}>80%</option>
            </select>
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;">
            <input type="checkbox" id="psShowLogo" ${cfg.showLogo ? 'checked' : ''} style="width:auto;">
            Show Logo
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;" title="Auto-reduce text size & row height on 5x7, 4x6, A6, etc. to fit maximum entries on one page">
            <input type="checkbox" id="psAdaptivePrint" ${cfg.adaptivePrint ? 'checked' : ''} style="width:auto;">
            Adaptive Print
          </label>
          <button type="button" class="btn btn-secondary btn-xs" id="psSaveDocDefaultBtn" title="Save these print settings as default for this receipt type">💾 Save Default</button>
        </div>
      </div>
    </div>
  `;
}

function bindPrinterSettingsEvents(cfg, onPageSizeChange = null) {
  const upd = () => {
    const prevSize = cfg.pageSize;
    cfg.pageSize = document.getElementById('psPageSize').value;
    cfg.orientation = document.getElementById('psOrientation').value;
    cfg.margin = document.getElementById('psMargin').value;
    cfg.fontScale = document.getElementById('psFontScale').value;
    cfg.showLogo = document.getElementById('psShowLogo').checked;
    const adEl = document.getElementById('psAdaptivePrint');
    if (adEl) cfg.adaptivePrint = adEl.checked;
    savePrintSettings(cfg);
    if (onPageSizeChange && prevSize !== cfg.pageSize) {
      onPageSizeChange(cfg.pageSize);
    }
  };
  ['psPageSize', 'psOrientation', 'psMargin', 'psFontScale', 'psShowLogo', 'psAdaptivePrint'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', upd);
  });
}

export async function renderReports(container, { firm }) {
  let activeTab = 'farmer-day';
  let dayFromDate = todayISO();
  let dayToDate = todayISO();
  let fromDate = todayISO().slice(0, 8) + '01';
  let toDate = todayISO();
  let selFarmerId = '';
  let selBuyerId = '';

  const [{ farmers }, { buyers }] = await Promise.all([
    api.get('/api/farmers'),
    api.get('/api/buyers'),
  ]);

  async function render() {
    container.innerHTML = `
      <div class="tabs no-print">
        <button class="tab-btn ${activeTab === 'farmer-day' ? 'active' : ''}" data-tab="farmer-day">Farmer Day Receipts</button>
        <button class="tab-btn ${activeTab === 'buyer-day' ? 'active' : ''}" data-tab="buyer-day">Buyer Day Receipts</button>
        <button class="tab-btn ${activeTab === 'txn-list' ? 'active' : ''}" data-tab="txn-list">Total Transaction Receipts</button>
        <button class="tab-btn ${activeTab === 'farmer-cum' ? 'active' : ''}" data-tab="farmer-cum">Farmer Cumulative Net Purchase</button>
        <button class="tab-btn ${activeTab === 'buyer-cum' ? 'active' : ''}" data-tab="buyer-cum">Buyer Cumulative Sales</button>
        <button class="tab-btn ${activeTab === 'veg-sum' ? 'active' : ''}" data-tab="veg-sum">Vegetable-wise Summary</button>
      </div>
      <div id="repBody"></div>
    `;
    container.querySelectorAll('.tab-btn').forEach(b => {
      b.onclick = () => { activeTab = b.dataset.tab; render(); };
    });

    const body = document.getElementById('repBody');
    if (activeTab === 'farmer-day') await renderFarmerDay(body);
    else if (activeTab === 'buyer-day') await renderBuyerDay(body);
    else if (activeTab === 'txn-list') await renderTxnReceipts(body);
    else if (activeTab === 'farmer-cum') await renderFarmerCumulative(body);
    else if (activeTab === 'buyer-cum') await renderBuyerCumulative(body);
    else if (activeTab === 'veg-sum') await renderVegSummary(body);
  }

  async function renderFarmerDay(body) {
    const qs = new URLSearchParams({ fromDate: dayFromDate, toDate: dayToDate, farmerId: selFarmerId }).toString();
    const { receipts } = await api.get(`/api/reports/farmer-day?${qs}`);
    const cfg = getPrintSettings(firm, 'farmer');

    body.innerHTML = `
      <div class="card no-print">
        <div class="form-grid">
          <div class="form-group"><label>From Date</label><input type="date" id="fdFromDate" value="${dayFromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="fdToDate" value="${dayToDate}"></div>
          <div class="form-group"><label>Farmer (Optional)</label>
            <select id="fdFarmer">
              <option value="">All Farmers</option>
              ${farmers.map(f => `<option value="${f.id}" ${selFarmerId === String(f.id) ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button class="btn btn-primary" id="fdLoad">Generate</button>
            <button class="btn btn-success" id="fdPrintBtn">Print Selected</button>
          </div>
        </div>
      </div>

      ${renderPrinterSettingsBar(cfg)}

      ${receipts.length === 0 ? `<div class="card"><p style="color:#64748b;">No farmer sales found for ${fmtDate(dayFromDate)}${dayFromDate !== dayToDate ? ' to ' + fmtDate(dayToDate) : ''}.</p></div>` : `
        <div class="card no-print" style="padding:12px 16px;margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
            <strong style="font-size:13px;">Select Farmers to Print (<span id="fdSelCount">${receipts.length}</span> of ${receipts.length})</strong>
            <label style="font-size:12.5px;display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
              <input type="checkbox" id="fdSelectAll" checked style="width:auto;"> Select / Deselect All
            </label>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${receipts.map((r, idx) => `
              <label style="display:inline-flex;align-items:center;gap:6px;background:#f1f5f9;padding:5px 10px;border-radius:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" class="fd-party-cb" data-idx="${idx}" checked style="width:auto;">
                <span>${esc(r.farmer_name)}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <div id="fdReceiptsList">
          ${receipts.map((r, idx) => `
            <div class="mandi-bill-wrap" data-idx="${idx}">
              <div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                <button class="btn btn-success btn-xs fd-wa-btn" data-idx="${idx}">💬 WhatsApp Patti</button>
                <button class="btn btn-primary btn-xs fd-wa-pdf-btn" data-idx="${idx}">📄 WhatsApp PDF</button>
                <button class="btn btn-secondary btn-xs fd-th-btn" data-idx="${idx}">🖨 Thermal (${cfg.pageSize === '57mm' ? '57mm' : '80mm'})</button>
              </div>
              ${renderMandiFarmerReceiptHtml({ ...firm, print_page_size: cfg.pageSize }, r)}
            </div>
          `).join('')}
        </div>
      `}
    `;

    bindPrinterSettingsEvents(cfg, () => {
      const listEl = document.getElementById('fdReceiptsList');
      if (!listEl) return;
      listEl.innerHTML = receipts.map((r, idx) => `
        <div class="mandi-bill-wrap" data-idx="${idx}">
          <div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <button class="btn btn-success btn-xs fd-wa-btn" data-idx="${idx}">💬 WhatsApp Patti</button>
            <button class="btn btn-primary btn-xs fd-wa-pdf-btn" data-idx="${idx}">📄 WhatsApp PDF</button>
            <button class="btn btn-secondary btn-xs fd-th-btn" data-idx="${idx}">🖨 Thermal (${cfg.pageSize === '57mm' ? '57mm' : '80mm'})</button>
          </div>
          ${renderMandiFarmerReceiptHtml({ ...firm, print_page_size: cfg.pageSize }, r)}
        </div>
      `).join('');
      bindFarmerRowButtons();
      syncFarmerSelection();
    });

    const saveFdDefBtn = document.getElementById('psSaveDocDefaultBtn');
    if (saveFdDefBtn) {
      saveFdDefBtn.onclick = async () => {
        try {
          const profiles = parsePrintProfiles(firm);
          profiles.farmer = { ...cfg, fontScale: Number(cfg.fontScale || 100) };
          const res = await api.put('/api/settings/firm', {
            firm_name: firm.firm_name, proprietor_name: firm.proprietor_name, mobile_no: firm.mobile_no,
            address: firm.address, gst_or_license_no: firm.gst_or_license_no, default_commission_pct: firm.default_commission_pct,
            print_profiles_json: profiles,
          });
          Object.assign(firm, res.firm);
          toast(`Saved Farmer Patti default: ${cfg.pageSize} (${cfg.orientation})`, 'success');
        } catch (err) { toast(err.message, 'error'); }
      };
    }

    document.getElementById('fdLoad').onclick = () => {
      dayFromDate = document.getElementById('fdFromDate').value || todayISO();
      dayToDate = document.getElementById('fdToDate').value || dayFromDate;
      selFarmerId = document.getElementById('fdFarmer').value;
      renderFarmerDay(body);
    };

    const cbs = Array.from(body.querySelectorAll('.fd-party-cb'));
    const selAll = document.getElementById('fdSelectAll');
    const countEl = document.getElementById('fdSelCount');

    function syncFarmerSelection() {
      let count = 0;
      cbs.forEach(cb => {
        const wrap = body.querySelector(`.mandi-bill-wrap[data-idx="${cb.dataset.idx}"]`);
        if (wrap) wrap.classList.toggle('print-skip', !cb.checked);
        if (cb.checked) count++;
      });
      if (countEl) countEl.textContent = count;
      if (selAll) selAll.checked = count === cbs.length && cbs.length > 0;
    }

    cbs.forEach(cb => cb.addEventListener('change', syncFarmerSelection));
    if (selAll) {
      selAll.addEventListener('change', () => {
        cbs.forEach(cb => { cb.checked = selAll.checked; });
        syncFarmerSelection();
      });
    }

    document.getElementById('fdPrintBtn').onclick = () => {
      const anyChecked = cbs.some(cb => cb.checked);
      if (receipts.length === 0 || !anyChecked) {
        return toast('Please select at least one Farmer receipt to print.', 'error');
      }
      applyPrintSettingsAndPrint(cfg, '#fdReceiptsList .mandi-bill-wrap');
    };

    function bindFarmerRowButtons() {
      body.querySelectorAll('.fd-wa-btn').forEach(btn => {
        btn.onclick = () => {
          const r = receipts[Number(btn.dataset.idx)];
          if (r) shareOnWhatsApp(r.farmer_mobile, buildFarmerWhatsAppText(firm, r));
        };
      });
      body.querySelectorAll('.fd-wa-pdf-btn').forEach(btn => {
        btn.onclick = async () => {
          const r = receipts[Number(btn.dataset.idx)];
          if (!r) return;
          try {
            const effFirm = { ...firm, print_page_size: cfg.pageSize };
            applyGlobalPrintStyles(effFirm, cfg);
            const html = renderMandiFarmerReceiptHtml(effFirm, r);
            await sharePdfOnWhatsApp(r.farmer_mobile, `${r.farmer_name}_Patti_${r.date}.pdf`, html, effFirm, buildFarmerWhatsAppText(firm, r));
          } catch (err) { toast(err.message, 'error'); }
        };
      });
      body.querySelectorAll('.fd-th-btn').forEach(btn => {
        btn.onclick = () => {
          const r = receipts[Number(btn.dataset.idx)];
          const effFirm = { ...firm, print_page_size: cfg.pageSize === '57mm' ? '57mm' : '80mm' };
          if (r) printThermalReceipt(renderThermalFarmerReceiptHtml(effFirm, r), effFirm);
        };
      });
    }
    bindFarmerRowButtons();
  }

  async function renderBuyerDay(body) {
    const qs = new URLSearchParams({ fromDate: dayFromDate, toDate: dayToDate, buyerId: selBuyerId }).toString();
    const { receipts } = await api.get(`/api/reports/buyer-day?${qs}`);
    const cfg = getPrintSettings(firm, 'buyer');

    body.innerHTML = `
      <div class="card no-print">
        <div class="form-grid">
          <div class="form-group"><label>From Date</label><input type="date" id="bdFromDate" value="${dayFromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="bdToDate" value="${dayToDate}"></div>
          <div class="form-group"><label>Buyer (Optional)</label>
            <select id="bdBuyer">
              <option value="">All Buyers</option>
              ${buyers.map(b => `<option value="${b.id}" ${selBuyerId === String(b.id) ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button class="btn btn-primary" id="bdLoad">Generate</button>
            <button class="btn btn-success" id="bdPrintBtn">Print Selected</button>
          </div>
        </div>
      </div>

      ${renderPrinterSettingsBar(cfg)}

      ${receipts.length === 0 ? `<div class="card"><p style="color:#64748b;">No buyer bills found for ${fmtDate(dayFromDate)}${dayFromDate !== dayToDate ? ' to ' + fmtDate(dayToDate) : ''}.</p></div>` : `
        <div class="card no-print" style="padding:12px 16px;margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
            <strong style="font-size:13px;">Select Buyers to Print (<span id="bdSelCount">${receipts.length}</span> of ${receipts.length})</strong>
            <label style="font-size:12.5px;display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
              <input type="checkbox" id="bdSelectAll" checked style="width:auto;"> Select / Deselect All
            </label>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${receipts.map((r, idx) => `
              <label style="display:inline-flex;align-items:center;gap:6px;background:#f1f5f9;padding:5px 10px;border-radius:8px;font-size:12.5px;cursor:pointer;">
                <input type="checkbox" class="bd-party-cb" data-idx="${idx}" checked style="width:auto;">
                <span>${esc(r.buyer_name)}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <div id="bdReceiptsList">
          ${receipts.map((r, idx) => `
            <div class="mandi-bill-wrap" data-idx="${idx}">
              <div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                <button class="btn btn-success btn-xs bd-wa-btn" data-idx="${idx}">💬 WhatsApp Bill</button>
                <button class="btn btn-primary btn-xs bd-wa-pdf-btn" data-idx="${idx}">📄 WhatsApp PDF</button>
                <button class="btn btn-secondary btn-xs bd-th-btn" data-idx="${idx}">🖨 Thermal (${cfg.pageSize === '57mm' ? '57mm' : '80mm'})</button>
              </div>
              ${renderMandiBuyerReceiptHtml({ ...firm, print_page_size: cfg.pageSize }, r)}
            </div>
          `).join('')}
        </div>
      `}
    `;

    bindPrinterSettingsEvents(cfg, () => {
      const listEl = document.getElementById('bdReceiptsList');
      if (!listEl) return;
      listEl.innerHTML = receipts.map((r, idx) => `
        <div class="mandi-bill-wrap" data-idx="${idx}">
          <div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <button class="btn btn-success btn-xs bd-wa-btn" data-idx="${idx}">💬 WhatsApp Bill</button>
            <button class="btn btn-primary btn-xs bd-wa-pdf-btn" data-idx="${idx}">📄 WhatsApp PDF</button>
            <button class="btn btn-secondary btn-xs bd-th-btn" data-idx="${idx}">🖨 Thermal (${cfg.pageSize === '57mm' ? '57mm' : '80mm'})</button>
          </div>
          ${renderMandiBuyerReceiptHtml({ ...firm, print_page_size: cfg.pageSize }, r)}
        </div>
      `).join('');
      bindBuyerRowButtons();
      syncBuyerSelection();
    });

    const saveBdDefBtn = document.getElementById('psSaveDocDefaultBtn');
    if (saveBdDefBtn) {
      saveBdDefBtn.onclick = async () => {
        try {
          const profiles = parsePrintProfiles(firm);
          profiles.buyer = { ...cfg, fontScale: Number(cfg.fontScale || 100) };
          const res = await api.put('/api/settings/firm', {
            firm_name: firm.firm_name, proprietor_name: firm.proprietor_name, mobile_no: firm.mobile_no,
            address: firm.address, gst_or_license_no: firm.gst_or_license_no, default_commission_pct: firm.default_commission_pct,
            print_profiles_json: profiles,
          });
          Object.assign(firm, res.firm);
          toast(`Saved Buyer Bill default: ${cfg.pageSize} (${cfg.orientation})`, 'success');
        } catch (err) { toast(err.message, 'error'); }
      };
    }

    document.getElementById('bdLoad').onclick = () => {
      dayFromDate = document.getElementById('bdFromDate').value || todayISO();
      dayToDate = document.getElementById('bdToDate').value || dayFromDate;
      selBuyerId = document.getElementById('bdBuyer').value;
      renderBuyerDay(body);
    };

    const cbs = Array.from(body.querySelectorAll('.bd-party-cb'));
    const selAll = document.getElementById('bdSelectAll');
    const countEl = document.getElementById('bdSelCount');

    function syncBuyerSelection() {
      let count = 0;
      cbs.forEach(cb => {
        const wrap = body.querySelector(`.mandi-bill-wrap[data-idx="${cb.dataset.idx}"]`);
        if (wrap) wrap.classList.toggle('print-skip', !cb.checked);
        if (cb.checked) count++;
      });
      if (countEl) countEl.textContent = count;
      if (selAll) selAll.checked = count === cbs.length && cbs.length > 0;
    }

    cbs.forEach(cb => cb.addEventListener('change', syncBuyerSelection));
    if (selAll) {
      selAll.addEventListener('change', () => {
        cbs.forEach(cb => { cb.checked = selAll.checked; });
        syncBuyerSelection();
      });
    }

    document.getElementById('bdPrintBtn').onclick = () => {
      const anyChecked = cbs.some(cb => cb.checked);
      if (receipts.length === 0 || !anyChecked) {
        return toast('Please select at least one Buyer receipt to print.', 'error');
      }
      applyPrintSettingsAndPrint(cfg, '#bdReceiptsList .mandi-bill-wrap');
    };

    function bindBuyerRowButtons() {
      body.querySelectorAll('.bd-wa-btn').forEach(btn => {
        btn.onclick = () => {
          const r = receipts[Number(btn.dataset.idx)];
          if (r) shareOnWhatsApp(r.buyer_mobile, buildBuyerWhatsAppText(firm, r));
        };
      });
      body.querySelectorAll('.bd-wa-pdf-btn').forEach(btn => {
        btn.onclick = async () => {
          const r = receipts[Number(btn.dataset.idx)];
          if (!r) return;
          try {
            const effFirm = { ...firm, print_page_size: cfg.pageSize };
            applyGlobalPrintStyles(effFirm, cfg);
            const html = renderMandiBuyerReceiptHtml(effFirm, r);
            await sharePdfOnWhatsApp(r.buyer_mobile, `${r.buyer_name}_Bill_${r.date || r.txn_date}.pdf`, html, effFirm, buildBuyerWhatsAppText(firm, r));
          } catch (err) { toast(err.message, 'error'); }
        };
      });
      body.querySelectorAll('.bd-th-btn').forEach(btn => {
        btn.onclick = () => {
          const r = receipts[Number(btn.dataset.idx)];
          const effFirm = { ...firm, print_page_size: cfg.pageSize === '57mm' ? '57mm' : '80mm' };
          if (r) printThermalReceipt(renderThermalBuyerReceiptHtml(effFirm, r), effFirm);
        };
      });
    }
    bindBuyerRowButtons();
  }

  async function renderTxnReceipts(body) {
    const qs = new URLSearchParams({ fromDate, toDate }).toString();
    const { transactions } = await api.get(`/api/transactions?${qs}`);
    const sums = transactions.reduce((a, t) => {
      a.gross += t.gross_amount;
      a.comm += t.total_commission;
      a.grand += t.grand_total;
      a.hamali += t.total_hamali;
      a.trans += t.total_transport;
      a.net += t.net_farmer_payable;
      return a;
    }, { gross: 0, comm: 0, grand: 0, hamali: 0, trans: 0, net: 0 });

    body.innerHTML = `
      <div class="card no-print">
        <div class="form-grid">
          <div class="form-group"><label>From Date</label><input type="date" id="trFrom" value="${fromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="trTo" value="${toDate}"></div>
          <div class="form-group" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button class="btn btn-primary" id="trLoad">Load Report</button>
            <button class="btn btn-secondary" onclick="window.print()">Print</button>
          </div>
        </div>
      </div>
      <div class="receipt-sheet">
        <div class="receipt-header">
          <h2>${esc(firm?.firm_name || 'Total Transaction Receipts')}</h2>
          <div>Transactions Summary: ${fmtDate(fromDate)} to ${fmtDate(toDate)}</div>
        </div>
        <table class="data-table">
          <thead><tr><th>Txn ID</th><th>Date</th><th>Buyer</th><th class="num">Gross</th><th class="num">Commission</th><th class="num">Buyer Total</th><th class="num">Hamali</th><th class="num">Transport</th><th class="num">Net Farmer Payable</th></tr></thead>
          <tbody>
            ${transactions.map(t => `
              <tr>
                <td><strong>${esc(t.txn_no)}</strong></td>
                <td>${fmtDate(t.txn_date)}</td>
                <td>${esc(t.buyer_name)}</td>
                <td class="num">${fmtINR(t.gross_amount)}</td>
                <td class="num">${fmtINR(t.total_commission)}</td>
                <td class="num">${fmtINR(t.grand_total)}</td>
                <td class="num">${fmtINR(t.total_hamali)}</td>
                <td class="num">${fmtINR(t.total_transport)}</td>
                <td class="num"><strong>${fmtINR(t.net_farmer_payable)}</strong></td>
              </tr>
            `).join('')}
            <tr style="background:#f8fafc;font-weight:700;">
              <td colspan="3">TOTAL (${transactions.length} Transactions)</td>
              <td class="num">${fmtINR(sums.gross)}</td>
              <td class="num">${fmtINR(sums.comm)}</td>
              <td class="num">${fmtINR(sums.grand)}</td>
              <td class="num">${fmtINR(sums.hamali)}</td>
              <td class="num">${fmtINR(sums.trans)}</td>
              <td class="num">${fmtINR(sums.net)}</td>
            </tr>
          </tbody>
        </table>
        <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1 of 1</span></div>
      </div>
    `;
    document.getElementById('trLoad').onclick = () => {
      fromDate = document.getElementById('trFrom').value;
      toDate = document.getElementById('trTo').value;
      renderTxnReceipts(body);
    };
  }

  async function renderFarmerCumulative(body) {
    const qs = new URLSearchParams({ fromDate, toDate }).toString();
    const { rows } = await api.get(`/api/reports/farmer-cumulative?${qs}`);
    const sums = rows.reduce((a, r) => {
      a.bags += r.total_bags;
      a.gross += r.gross_sales;
      a.ham += r.total_hamali;
      a.tr += r.total_transport;
      a.net += r.net_payable;
      a.adv += r.advances;
      a.paid += r.payments_paid;
      a.bal += r.period_balance;
      return a;
    }, { bags: 0, gross: 0, ham: 0, tr: 0, net: 0, adv: 0, paid: 0, bal: 0 });

    body.innerHTML = `
      <div class="card no-print">
        <div class="form-grid">
          <div class="form-group"><label>From Date</label><input type="date" id="fcFrom" value="${fromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="fcTo" value="${toDate}"></div>
          <div class="form-group" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button class="btn btn-primary" id="fcLoad">Generate</button>
            <button class="btn btn-secondary" onclick="window.print()">Print</button>
          </div>
        </div>
      </div>
      <div class="receipt-sheet">
        <div class="receipt-header">
          <h2>${esc(firm?.firm_name || 'Farmer Cumulative Net Purchase Value')}</h2>
          <div>Farmer-wise Cumulative Net Payable Report (${fmtDate(fromDate)} to ${fmtDate(toDate)})</div>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>Farmer Name</th><th>Mobile</th><th class="num">Bags</th><th class="num">Gross Sale</th><th class="num">Hamali</th><th class="num">Transport</th><th class="num">Net Purchase Value</th><th class="num">Advances</th><th class="num">Paid</th><th class="num">Period Net Balance</th></tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td><strong>${esc(r.farmer_name)}</strong></td>
                <td>${esc(r.mobile_no || '—')}</td>
                <td class="num">${r.total_bags}</td>
                <td class="num">${fmtINR(r.gross_sales)}</td>
                <td class="num">${fmtINR(r.total_hamali)}</td>
                <td class="num">${fmtINR(r.total_transport)}</td>
                <td class="num"><strong>${fmtINR(r.net_payable)}</strong></td>
                <td class="num">${fmtINR(r.advances)}</td>
                <td class="num">${fmtINR(r.payments_paid)}</td>
                <td class="num"><strong>${fmtINR(r.period_balance)}</strong></td>
              </tr>
            `).join('')}
            <tr style="background:#f8fafc;font-weight:700;">
              <td colspan="2">TOTAL</td>
              <td class="num">${sums.bags}</td>
              <td class="num">${fmtINR(sums.gross)}</td>
              <td class="num">${fmtINR(sums.ham)}</td>
              <td class="num">${fmtINR(sums.tr)}</td>
              <td class="num">${fmtINR(sums.net)}</td>
              <td class="num">${fmtINR(sums.adv)}</td>
              <td class="num">${fmtINR(sums.paid)}</td>
              <td class="num">${fmtINR(sums.bal)}</td>
            </tr>
          </tbody>
        </table>
        <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1 of 1</span></div>
      </div>
    `;
    document.getElementById('fcLoad').onclick = () => {
      fromDate = document.getElementById('fcFrom').value;
      toDate = document.getElementById('fcTo').value;
      renderFarmerCumulative(body);
    };
  }

  async function renderBuyerCumulative(body) {
    const qs = new URLSearchParams({ fromDate, toDate }).toString();
    const { rows } = await api.get(`/api/reports/buyer-cumulative?${qs}`);
    const sums = rows.reduce((a, r) => {
      a.bags += r.total_bags;
      a.woc += r.sale_without_comm;
      a.comm += r.commission_amount;
      a.wc += r.sale_with_comm;
      a.rec += r.amount_received;
      a.bal += r.period_balance;
      return a;
    }, { bags: 0, woc: 0, comm: 0, wc: 0, rec: 0, bal: 0 });

    body.innerHTML = `
      <div class="card no-print">
        <div class="form-grid">
          <div class="form-group"><label>From Date</label><input type="date" id="bcFrom" value="${fromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="bcTo" value="${toDate}"></div>
          <div class="form-group" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button class="btn btn-primary" id="bcLoad">Generate</button>
            <button class="btn btn-secondary" onclick="window.print()">Print</button>
          </div>
        </div>
      </div>
      <div class="receipt-sheet">
        <div class="receipt-header">
          <h2>${esc(firm?.firm_name || 'Buyer Cumulative Sales Value')}</h2>
          <div>Buyer-wise Cumulative Sales Report (${fmtDate(fromDate)} to ${fmtDate(toDate)})</div>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>Buyer Name</th><th>Mobile</th><th class="num">Bags</th><th class="num">Sale (w/o Comm)</th><th class="num">Commission</th><th class="num">Sale (With Comm)</th><th class="num">Amount Received</th><th class="num">Period Net Balance</th></tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td><strong>${esc(r.buyer_name)}</strong></td>
                <td>${esc(r.mobile_no || '—')}</td>
                <td class="num">${r.total_bags}</td>
                <td class="num">${fmtINR(r.sale_without_comm)}</td>
                <td class="num">${fmtINR(r.commission_amount)}</td>
                <td class="num"><strong>${fmtINR(r.sale_with_comm)}</strong></td>
                <td class="num">${fmtINR(r.amount_received)}</td>
                <td class="num"><strong>${fmtINR(r.period_balance)}</strong></td>
              </tr>
            `).join('')}
            <tr style="background:#f8fafc;font-weight:700;">
              <td colspan="2">TOTAL</td>
              <td class="num">${sums.bags}</td>
              <td class="num">${fmtINR(sums.woc)}</td>
              <td class="num">${fmtINR(sums.comm)}</td>
              <td class="num">${fmtINR(sums.wc)}</td>
              <td class="num">${fmtINR(sums.rec)}</td>
              <td class="num">${fmtINR(sums.bal)}</td>
            </tr>
          </tbody>
        </table>
        <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1 of 1</span></div>
      </div>
    `;
    document.getElementById('bcLoad').onclick = () => {
      fromDate = document.getElementById('bcFrom').value;
      toDate = document.getElementById('bcTo').value;
      renderBuyerCumulative(body);
    };
  }

  async function renderVegSummary(body) {
    const qs = new URLSearchParams({ fromDate, toDate }).toString();
    const { rows } = await api.get(`/api/reports/vegetable-summary?${qs}`);

    body.innerHTML = `
      <div class="card no-print">
        <div class="form-grid">
          <div class="form-group"><label>From Date</label><input type="date" id="vsFrom" value="${fromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="vsTo" value="${toDate}"></div>
          <div class="form-group" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button class="btn btn-primary" id="vsLoad">Generate</button>
            <button class="btn btn-secondary" onclick="window.print()">Print</button>
          </div>
        </div>
      </div>
      <div class="receipt-sheet">
        <div class="receipt-header">
          <h2>${esc(firm?.firm_name || 'Vegetable-wise Sales Summary')}</h2>
          <div>Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}</div>
        </div>
        <table class="data-table">
          <thead><tr><th>Vegetable</th><th>Unit</th><th class="num">Lots</th><th class="num">Total Bags</th><th class="num">Total Qty</th><th class="num">Gross Sales</th><th class="num">Commission</th><th class="num">Hamali</th></tr></thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td><strong>${esc(r.vegetable_name)}</strong></td>
                <td>${esc(r.unit)}</td>
                <td class="num">${r.lot_count}</td>
                <td class="num">${r.total_bags}</td>
                <td class="num">${r.total_qty}</td>
                <td class="num"><strong>${fmtINR(r.gross_amount)}</strong></td>
                <td class="num">${fmtINR(r.commission_amount)}</td>
                <td class="num">${fmtINR(r.hamali_amount)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1 of 1</span></div>
      </div>
    `;
    document.getElementById('vsLoad').onclick = () => {
      fromDate = document.getElementById('vsFrom').value;
      toDate = document.getElementById('vsTo').value;
      renderVegSummary(body);
    };
  }

  await render();
}
