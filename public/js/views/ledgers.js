import { api, fmtINR, fmtNum, fmtDate, todayISO, esc, toast, showModal, attachAutocomplete, hasPerm, shareOnWhatsApp, getWhatsAppFooter, applyGlobalPrintStyles, getFirmPrintConfig, renderMandiBrandHtml, COMPANY_ATTRIBUTION } from '../api.js';

export async function renderLedgers(container, { user, firm }) {
  let activeTab = 'farmers';
  let search = '';
  let staffUsers = [];
  try {
    const uRes = await api.get('/api/users/active-names');
    staffUsers = uRes.users || [];
  } catch (_) {}

  function printLedgerStatement(pageSize) {
    const ledgerCfg = getFirmPrintConfig(firm, 'ledger');
    const sz = pageSize === 'A5' ? 'A5' : 'A4';
    applyGlobalPrintStyles(firm, {
      ...ledgerCfg,
      pageSize: sz,
      orientation: 'portrait',
      margin: ledgerCfg.margin || (sz === 'A5' ? '6mm' : '8mm'),
      adaptivePrint: false,
    }, 'ledger');
    document.body.classList.add('printing-modal');
    const restore = () => {
      document.body.classList.remove('printing-modal');
      applyGlobalPrintStyles(firm);
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-modal');
      applyGlobalPrintStyles(firm);
    }, 500);
  }

  function openLedgerSummaryPrintModal(title, subtitle, headersHtml, rowsHtml, totalRowHtml, count) {
    if (count === 0) {
      return toast('All accounts in this ledger have zero closing balance.', 'info');
    }
    const ls = getFirmPrintConfig(firm, 'ledger').pageSize === 'A5' ? 'A5' : 'A4';
    showModal({
      title: `🖨 ${title}`,
      wide: true,
      bodyHtml: `
        <div class="mandi-bill">
          <div class="mandi-bill-top">
            <div class="mandi-bill-logo-wrap"><img src="${firm?.logo_data || '/logo.svg'}" class="mandi-bill-logo" alt="Logo"></div>
            ${renderMandiBrandHtml(firm, title.toUpperCase())}
            <div style="width:90px;text-align:right;font-size:11.5px;font-weight:600;">${fmtDate(todayISO())}</div>
          </div>
          <div class="mandi-meta-row">
            <div><strong>${esc(subtitle)}</strong></div>
            <div><strong>Non-Zero Accounts: ${count}</strong></div>
          </div>
          <table class="mandi-table compact-a4-table">
            <thead><tr>${headersHtml}</tr></thead>
            <tbody>
              ${rowsHtml}
              <tr class="total-row">${totalRowHtml}</tr>
            </tbody>
          </table>
          <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1</span></div>
        </div>
      `,
      footerHtml: `<button class="btn btn-secondary" id="lsSumClose">Close</button><select id="lsSumSize" style="width:auto;padding:6px 10px;"><option value="A4" ${ls === 'A4' ? 'selected' : ''}>A4 Portrait</option><option value="A5" ${ls === 'A5' ? 'selected' : ''}>A5 Portrait</option></select><button class="btn btn-primary" id="lsSumPrint">Print</button>`,
      onMount: (close) => {
        document.getElementById('lsSumClose').onclick = close;
        document.getElementById('lsSumPrint').onclick = () => {
          printLedgerStatement(document.getElementById('lsSumSize')?.value || 'A4');
        };
      },
    });
  }

  function sevenDaysAgoISO() {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  }

  function buildPersonOptions(defaultName) {
    const names = new Set(staffUsers.map(u => u.full_name || u.username).filter(Boolean));
    if (defaultName) names.add(defaultName);
    return [
      `<option value="">-- Optional / Unspecified --</option>`,
      ...Array.from(names).map(n => `<option value="${esc(n)}" ${n === defaultName ? 'selected' : ''}>${esc(n)}</option>`)
    ].join('');
  }

  async function render() {
    container.innerHTML = `
      <div class="tabs no-print">
        <button class="tab-btn ${activeTab === 'farmers' ? 'active' : ''}" data-tab="farmers">Farmer Account Ledger</button>
        <button class="tab-btn ${activeTab === 'buyers' ? 'active' : ''}" data-tab="buyers">Buyer Account Ledger</button>
        <button class="tab-btn ${activeTab === 'transporters' ? 'active' : ''}" data-tab="transporters">Transporter Ledger</button>
        <button class="tab-btn ${activeTab === 'staff' ? 'active' : ''}" data-tab="staff">Staff Ledger</button>
      </div>
      <div id="ledgerBody"></div>
    `;
    container.querySelectorAll('.tab-btn').forEach(b => {
      b.onclick = () => { activeTab = b.dataset.tab; search = ''; render(); };
    });
    const body = document.getElementById('ledgerBody');
    if (activeTab === 'farmers') await renderFarmerLedger(body);
    else if (activeTab === 'buyers') await renderBuyerLedger(body);
    else if (activeTab === 'transporters') await renderTransporterLedger(body);
    else await renderStaffLedger(body);
  }

  async function renderFarmerLedger(body) {
    const [{ ledgers }, { farmers }] = await Promise.all([
      api.get(`/api/ledgers/farmers?search=${encodeURIComponent(search)}`),
      api.get('/api/farmers?active=1'),
    ]);

    const totals = ledgers.reduce((acc, r) => {
      acc.open += r.opening_balance;
      acc.net += r.net_purchase_value;
      acc.adv += r.advances;
      acc.paid += r.payment_paid;
      acc.close += r.closing_balance;
      return acc;
    }, { open: 0, net: 0, adv: 0, paid: 0, close: 0 });

    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Farmer Account Ledger</div>
            <div class="card-subtitle">Closing = Opening + Net Purchase Value (after Hamali & Transport) − Advances − Payment Paid</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input type="text" id="fLedgerSearch" value="${esc(search)}" placeholder="Search farmer..." style="width:180px;">
            <button class="btn btn-secondary" id="printFarmerSummaryBtn">🖨 Print Summary</button>
            ${hasPerm(user, 'ledger_edit') ? `<button class="btn btn-secondary" id="editFarmerPayBtn">✎ Edit Payments</button>` : ''}
            <button class="btn btn-secondary" id="bulkFarmerPayBtn">⚡ Bulk Pay / Advance</button>
            <button class="btn btn-primary" id="recFarmerPayBtn">+ Pay Farmer / Advance</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Farmer Name</th>
                <th>Mobile</th>
                <th class="num">Opening Bal</th>
                <th class="num">Net Purchase Value</th>
                <th class="num">Advances</th>
                <th class="num">Payment Paid</th>
                <th class="num">Closing Balance</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${ledgers.map(r => `
                <tr>
                  <td><strong>${esc(r.name)}</strong></td>
                  <td>${esc(r.mobile_no || '—')}</td>
                  <td class="num">${fmtINR(r.opening_balance)}</td>
                  <td class="num">${fmtINR(r.net_purchase_value)}</td>
                  <td class="num">${fmtINR(r.advances)}</td>
                  <td class="num">${fmtINR(r.payment_paid)}</td>
                  <td class="num"><strong>${fmtINR(r.closing_balance)}</strong></td>
                  <td><button class="btn btn-secondary btn-sm stmt-btn" data-id="${r.id}">Statement</button></td>
                </tr>
              `).join('')}
              <tr style="background:#f8fafc;font-weight:700;">
                <td colspan="2">TOTAL (${ledgers.length} Farmers)</td>
                <td class="num">${fmtINR(totals.open)}</td>
                <td class="num">${fmtINR(totals.net)}</td>
                <td class="num">${fmtINR(totals.adv)}</td>
                <td class="num">${fmtINR(totals.paid)}</td>
                <td class="num">${fmtINR(totals.close)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('fLedgerSearch').addEventListener('change', (e) => {
      search = e.target.value.trim();
      renderFarmerLedger(body);
    });

    document.getElementById('printFarmerSummaryBtn').onclick = () => {
      const nonZero = ledgers.filter(r => Math.abs(Number(r.closing_balance) || 0) > 0.009);
      const t = nonZero.reduce((a, r) => {
        a.open += r.opening_balance; a.net += r.net_purchase_value; a.adv += r.advances; a.paid += r.payment_paid; a.close += r.closing_balance;
        return a;
      }, { open: 0, net: 0, adv: 0, paid: 0, close: 0 });
      openLedgerSummaryPrintModal(
        'Farmer Account Ledger Summary',
        'Farmers with Non-Zero Closing Balance',
        '<th>Farmer Name</th><th>Mobile</th><th class="num">Opening Bal</th><th class="num">Net Purchase</th><th class="num">Advances</th><th class="num">Paid</th><th class="num">Closing Bal</th>',
        nonZero.map(r => `<tr class="item-row"><td><strong>${esc(r.name)}</strong></td><td>${esc(r.mobile_no || '—')}</td><td class="num">${fmtNum(r.opening_balance, 2)}</td><td class="num">${fmtNum(r.net_purchase_value, 2)}</td><td class="num">${fmtNum(r.advances, 2)}</td><td class="num">${fmtNum(r.payment_paid, 2)}</td><td class="num"><strong>${fmtNum(r.closing_balance, 2)}</strong></td></tr>`).join(''),
        `<td colspan="2" style="text-align:right;">TOTAL</td><td class="num">${fmtNum(t.open, 2)}</td><td class="num">${fmtNum(t.net, 2)}</td><td class="num">${fmtNum(t.adv, 2)}</td><td class="num">${fmtNum(t.paid, 2)}</td><td class="num">${fmtNum(t.close, 2)}</td>`,
        nonZero.length
      );
    };

    const editFarmerPayBtn = document.getElementById('editFarmerPayBtn');
    if (editFarmerPayBtn) {
      editFarmerPayBtn.onclick = async () => {
        let fromDate = sevenDaysAgoISO();
        let toDate = todayISO();
        const openEditor = async () => {
          const qs = new URLSearchParams();
          if (fromDate) qs.set('fromDate', fromDate);
          if (toDate) qs.set('toDate', toDate);
          const { payments } = await api.get(`/api/payments/farmers?${qs.toString()}`);
          showModal({
            title: 'Edit / Delete Farmer Payments & Advances',
            wide: true,
            bodyHtml: `
              <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">From Date</label><input type="date" id="epFrom" value="${fromDate}"></div>
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">To Date</label><input type="date" id="epTo" value="${toDate}"></div>
                <button class="btn btn-primary btn-sm" id="epFilterBtn">Filter</button>
                <button class="btn btn-secondary btn-sm" id="epAllBtn">Show All</button>
              </div>
              <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
                <table class="data-table">
                  <thead><tr><th>Date</th><th>Farmer</th><th>Type</th><th>Amount (₹)</th><th>Mode</th><th>Notes</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${payments.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:#64748b;">No payments recorded in selected date range.</td></tr>` :
                      payments.map(p => `
                        <tr data-pid="${p.id}">
                          <td><input type="date" class="ep-date" value="${p.payment_date}" style="padding:4px 6px;"></td>
                          <td><strong>${esc(p.farmer_name)}</strong></td>
                          <td>
                            <select class="ep-type" style="padding:4px 6px;">
                              <option value="payment" ${p.payment_type === 'payment' ? 'selected' : ''}>Payment</option>
                              <option value="advance" ${p.payment_type === 'advance' ? 'selected' : ''}>Advance</option>
                            </select>
                          </td>
                          <td><input type="number" step="0.01" class="ep-amt" value="${p.amount}" style="width:100px;padding:4px 6px;"></td>
                          <td>
                            <select class="ep-mode" style="padding:4px 6px;">
                              ${['Cash', 'UPI', 'Bank Transfer', 'Cheque'].map(m => `<option ${p.mode === m ? 'selected' : ''}>${m}</option>`).join('')}
                            </select>
                          </td>
                          <td><input type="text" class="ep-notes" value="${esc(p.notes || '')}" style="padding:4px 6px;"></td>
                          <td style="white-space:nowrap;">
                            <button class="btn btn-primary btn-sm ep-save">Save</button>
                            <button class="btn btn-danger btn-sm ep-del">Del</button>
                          </td>
                        </tr>
                      `).join('')}
                  </tbody>
                </table>
              </div>
            `,
            footerHtml: `<button class="btn btn-secondary" id="epClose">Close</button>`,
            onMount: (close) => {
              document.getElementById('epFilterBtn').onclick = () => {
                fromDate = document.getElementById('epFrom').value;
                toDate = document.getElementById('epTo').value;
                close();
                openEditor();
              };
              document.getElementById('epAllBtn').onclick = () => {
                fromDate = '';
                toDate = '';
                close();
                openEditor();
              };
              document.getElementById('epClose').onclick = () => { close(); renderFarmerLedger(body); };
              document.querySelectorAll('.ep-save').forEach(b => {
                b.onclick = async () => {
                  const tr = b.closest('tr');
                  try {
                    await api.put(`/api/payments/farmers/${tr.dataset.pid}`, {
                      payment_date: tr.querySelector('.ep-date').value,
                      payment_type: tr.querySelector('.ep-type').value,
                      amount: Number(tr.querySelector('.ep-amt').value),
                      mode: tr.querySelector('.ep-mode').value,
                      notes: tr.querySelector('.ep-notes').value.trim(),
                    });
                    toast('Farmer payment updated', 'success');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                };
              });
              document.querySelectorAll('.ep-del').forEach(b => {
                b.onclick = async () => {
                  if (!confirm('Delete this farmer payment entry?')) return;
                  const tr = b.closest('tr');
                  await api.del(`/api/payments/farmers/${tr.dataset.pid}`);
                  toast('Payment deleted', 'success');
                  openEditor();
                };
              });
            },
          });
        };
        await openEditor();
      };
    }

    document.getElementById('bulkFarmerPayBtn').onclick = () => {
      showModal({
        title: 'Bulk Farmer Payment / Advance Entry',
        wide: true,
        bodyHtml: `
          <div class="form-grid" style="margin-bottom:12px;">
            <div class="form-group"><label>Payment Date</label><input id="bfDate" type="date" value="${todayISO()}"></div>
            <div class="form-group"><label>Default Mode</label>
              <select id="bfDefMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option></select>
            </div>
          </div>
          <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
            <table class="data-table">
              <thead><tr><th>Farmer</th><th class="num">Current Balance</th><th>Type</th><th style="width:130px;">Amount (₹)</th><th>Mode</th><th>Notes</th></tr></thead>
              <tbody id="bfBody">
                ${ledgers.filter(l => l.active).map(l => `
                  <tr data-fid="${l.id}">
                    <td><strong>${esc(l.name)}</strong></td>
                    <td class="num">${fmtINR(l.closing_balance)}</td>
                    <td>
                      <select class="bf-type" style="padding:5px 7px;">
                        <option value="payment">Payment</option>
                        <option value="advance">Advance</option>
                      </select>
                    </td>
                    <td><input type="number" step="0.01" class="bf-amt" placeholder="0" style="width:115px;padding:5px 8px;"></td>
                    <td>
                      <select class="bf-mode" style="padding:5px 7px;">
                        <option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option>
                      </select>
                    </td>
                    <td><input type="text" class="bf-notes" placeholder="Optional" style="padding:5px 8px;"></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="bfCancel">Cancel</button><button class="btn btn-success" id="bfSave">Save All Payments</button>`,
        onMount: (close) => {
          document.getElementById('bfCancel').onclick = close;
          document.getElementById('bfDefMode').onchange = (e) => {
            document.querySelectorAll('.bf-mode').forEach(sel => { sel.value = e.target.value; });
          };
          document.getElementById('bfSave').onclick = async () => {
            const items = Array.from(document.querySelectorAll('#bfBody tr')).map(tr => ({
              farmer_id: Number(tr.dataset.fid),
              payment_type: tr.querySelector('.bf-type').value,
              amount: Number(tr.querySelector('.bf-amt').value) || 0,
              mode: tr.querySelector('.bf-mode').value,
              notes: tr.querySelector('.bf-notes').value.trim(),
            })).filter(it => it.amount > 0);
            try {
              const res = await api.post('/api/payments/farmers/bulk', {
                payment_date: document.getElementById('bfDate').value,
                items,
              });
              toast(`Saved ${res.count} farmer payment(s)`, 'success');
              close();
              renderFarmerLedger(body);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('recFarmerPayBtn').onclick = () => {
      let selectedFId = null;
      showModal({
        title: 'Record Farmer Payment / Advance',
        bodyHtml: `
          <div class="form-group ac-wrap"><label>Farmer (Autosearch) *</label><input id="fpFarmer" placeholder="Search farmer..." autocomplete="off"></div>
          <div class="form-grid">
            <div class="form-group"><label>Date</label><input id="fpDate" type="date" value="${todayISO()}"></div>
            <div class="form-group"><label>Type</label>
              <select id="fpType">
                <option value="payment">Payment Paid</option>
                <option value="advance">Advance Given</option>
              </select>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Amount (₹) *</label><input id="fpAmt" type="number" step="0.01"></div>
            <div class="form-group"><label>Mode</label>
              <select id="fpMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option></select>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Paid By (Optional)</label>
              <select id="fpHandledBy">${buildPersonOptions(user?.full_name || '')}</select>
            </div>
            <div class="form-group"><label>Reference / Notes</label><input id="fpNotes" placeholder="Optional note"></div>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="fpCancel">Cancel</button><button class="btn btn-success" id="fpSave">Save Payment</button>`,
        onMount: (close) => {
          attachAutocomplete(document.getElementById('fpFarmer'), () => farmers.map(f => ({ id: f.id, label: f.name, sub: f.mobile_no })), it => { selectedFId = it.id; });
          document.getElementById('fpCancel').onclick = close;
          document.getElementById('fpSave').onclick = async () => {
            try {
              await api.post('/api/payments/farmers', {
                farmer_id: selectedFId,
                payment_date: document.getElementById('fpDate').value,
                payment_type: document.getElementById('fpType').value,
                amount: Number(document.getElementById('fpAmt').value),
                mode: document.getElementById('fpMode').value,
                handled_by: document.getElementById('fpHandledBy').value,
                notes: document.getElementById('fpNotes').value.trim(),
              });
              toast('Farmer payment recorded', 'success');
              close();
              renderFarmerLedger(body);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    body.querySelectorAll('.stmt-btn').forEach(btn => {
      btn.onclick = async () => {
        const farmerId = btn.dataset.id;
        let fromDate = todayISO().slice(0, 8) + '01';
        let toDate = todayISO();

        const loadFarmerStmt = async () => {
          const qs = new URLSearchParams({ fromDate, toDate }).toString();
          const stmt = await api.get(`/api/ledgers/farmers/${farmerId}/statement?${qs}`);
          const totGross = stmt.entries.reduce((s, e) => s + (e.gross_purchase || 0), 0);
          const totHam = stmt.entries.reduce((s, e) => s + (e.hamali || 0), 0);
          const totTrans = stmt.entries.reduce((s, e) => s + (e.transport || 0), 0);
          const totNet = stmt.entries.reduce((s, e) => s + (e.net_payable || 0), 0);
          const totPaid = stmt.entries.reduce((s, e) => s + (e.paid_adv || 0), 0);
          showModal({
            title: `Farmer Statement — ${stmt.farmer.name}`,
            wide: true,
            bodyHtml: `
              <div class="form-grid no-print" style="margin-bottom:12px;">
                <div class="form-group"><label>From Date</label><input type="date" id="fsFrom" value="${fromDate}"></div>
                <div class="form-group"><label>To Date</label><input type="date" id="fsTo" value="${toDate}"></div>
                <div class="form-group" style="justify-content:flex-end;"><button class="btn btn-primary" id="fsLoadBtn">Apply Range</button></div>
              </div>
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
                      <div class="cat">FARMER ACCOUNT LEDGER STATEMENT</div>
                    </div>
                  </div>
                  <div style="width:72px;"></div>
                </div>
                <div class="mandi-meta-row">
                  <div>
                    <div style="font-size:14.5px;font-weight:800;">Farmer: ${esc(stmt.farmer.name)}</div>
                    <div style="font-size:11.5px;color:#475569;">Mob: ${esc(stmt.farmer.mobile_no || '—')} | Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}</div>
                  </div>
                  <div style="text-align:right;">
                    <div><strong>Opening Bal: ${fmtNum(stmt.brought_forward, 2)}</strong></div>
                    <div style="font-size:11.5px;color:#475569;">Printed: ${fmtDate(todayISO())}</div>
                  </div>
                </div>
                <table class="mandi-table compact-a4-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th class="num">Opening Bal</th>
                      <th class="num">Gross Purchase</th>
                      <th class="num">Hamali</th>
                      <th class="num">Transport</th>
                      <th class="num">Net Payable</th>
                      <th class="num">Paid / Adv (-)</th>
                      <th class="num">Balance</th>
                      <th class="no-print-col">Particulars</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${stmt.entries.map(e => `
                      <tr class="item-row">
                        <td style="white-space:nowrap;">${fmtDate(e.date)}</td>
                        <td class="num">${fmtNum(e.opening_bal, 2)}</td>
                        <td class="num">${fmtNum(e.gross_purchase, 2)}</td>
                        <td class="num">${fmtNum(e.hamali, 2)}</td>
                        <td class="num">${fmtNum(e.transport, 2)}</td>
                        <td class="num">${fmtNum(e.net_payable, 2)}</td>
                        <td class="num">${fmtNum(e.paid_adv, 2)}</td>
                        <td class="num"><strong>${fmtNum(e.balance, 2)}</strong></td>
                        <td class="no-print-col" style="font-size:11.5px;color:#475569;">${esc(e.description || '—')}</td>
                      </tr>
                    `).join('')}
                    <tr class="total-row">
                      <td>TOTAL</td>
                      <td class="num">${fmtNum(stmt.brought_forward, 2)}</td>
                      <td class="num">${fmtNum(totGross, 2)}</td>
                      <td class="num">${fmtNum(totHam, 2)}</td>
                      <td class="num">${fmtNum(totTrans, 2)}</td>
                      <td class="num">${fmtNum(totNet, 2)}</td>
                      <td class="num">${fmtNum(totPaid, 2)}</td>
                      <td class="num">${fmtNum(stmt.closing_balance, 2)}</td>
                      <td class="no-print-col"></td>
                    </tr>
                  </tbody>
                </table>
                <div class="mandi-summary-grid">
                  <div class="mandi-summary-box">
                    <span>Opening Balance</span><strong>${fmtNum(stmt.brought_forward, 2)}</strong>
                    <span>Total Net Payable</span><strong>${fmtNum(totNet, 2)}</strong>
                    <span>Total Paid / Adv</span><strong>${fmtNum(totPaid, 2)}</strong>
                  </div>
                  <div class="mandi-summary-box" style="align-content:center;">
                    <span style="font-size:13.5px;font-weight:700;color:#059669;">Closing Balance Payable</span>
                    <strong style="font-size:16px;color:#059669;">₹ ${fmtNum(stmt.closing_balance, 2)}</strong>
                  </div>
                </div>
                <div class="mandi-bill-footer">
                  <span>${COMPANY_ATTRIBUTION}</span>
                  <span>Page # 1</span>
                </div>
              </div>
            `,
            footerHtml: (() => { const ls = getFirmPrintConfig(firm, 'ledger').pageSize === 'A5' ? 'A5' : 'A4'; return `<button class="btn btn-success" id="stWaBtn">💬 WhatsApp</button><button class="btn btn-secondary" id="stClose">Close</button><select id="stPrintSize" style="width:auto;padding:6px 10px;"><option value="A4" ${ls === 'A4' ? 'selected' : ''}>A4 Portrait</option><option value="A5" ${ls === 'A5' ? 'selected' : ''}>A5 Portrait</option></select><button class="btn btn-primary" id="stPrintBtn">Print</button>`; })(),
            onMount: (close) => {
              document.getElementById('stClose').onclick = close;
              document.getElementById('stWaBtn').onclick = () => {
                const msg = [
                  `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
                  `*FARMER LEDGER STATEMENT*`,
                  `Farmer: *${stmt.farmer.name}*`,
                  `Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}`,
                  `--------------------------------`,
                  `Gross Purchase: ₹${fmtNum(totGross, 2)}`,
                  `Hamali: ₹${fmtNum(totHam, 2)} | Transport: ₹${fmtNum(totTrans, 2)}`,
                  `Net Payable: ₹${fmtNum(totNet, 2)}`,
                  `Paid / Adv: ₹${fmtNum(totPaid, 2)}`,
                  `*Closing Balance Payable: ₹${fmtNum(stmt.closing_balance, 2)}*`,
                  ...(getWhatsAppFooter(firm) ? ['', `_${getWhatsAppFooter(firm)}_`] : [])
                ].join('\n');
                shareOnWhatsApp(stmt.farmer.mobile_no, msg);
              };
              document.getElementById('fsLoadBtn').onclick = () => {
                fromDate = document.getElementById('fsFrom').value;
                toDate = document.getElementById('fsTo').value;
                loadFarmerStmt();
              };
              document.getElementById('stPrintBtn').onclick = () => {
                printLedgerStatement(document.getElementById('stPrintSize')?.value || 'A4');
              };
            },
          });
        };
        await loadFarmerStmt();
      };
    });
  }

  async function renderBuyerLedger(body) {
    const [{ ledgers }, { buyers }] = await Promise.all([
      api.get(`/api/ledgers/buyers?search=${encodeURIComponent(search)}`),
      api.get('/api/buyers?active=1'),
    ]);

    const totals = ledgers.reduce((acc, r) => {
      acc.open += r.opening_balance;
      acc.woc += r.receipt_without_commission;
      acc.comm += r.total_commission_cash;
      acc.wc += r.sale_with_commission;
      acc.rec += r.amount_received;
      acc.close += r.closing_balance;
      return acc;
    }, { open: 0, woc: 0, comm: 0, wc: 0, rec: 0, close: 0 });

    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Buyer Account Ledger</div>
            <div class="card-subtitle">Closing = Opening + Sale (With Commission) − Amount Received</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input type="text" id="bLedgerSearch" value="${esc(search)}" placeholder="Search buyer..." style="width:180px;">
            <button class="btn btn-secondary" id="printBuyerSummaryBtn">🖨 Print Summary</button>
            ${hasPerm(user, 'ledger_edit') ? `<button class="btn btn-secondary" id="editBuyerPayBtn">✎ Edit Receipts</button>` : ''}
            <button class="btn btn-secondary" id="bulkBuyerPayBtn">⚡ Bulk Receive From Buyers</button>
            <button class="btn btn-success" id="recBuyerPayBtn">+ Receive From Buyer</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Buyer Name</th>
                <th>Mobile</th>
                <th class="num">Opening Bal</th>
                <th class="num">Sale (w/o Comm)</th>
                <th class="num">Commission</th>
                <th class="num">Sale (With Comm)</th>
                <th class="num">Amount Received</th>
                <th class="num">Closing Balance</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${ledgers.map(r => `
                <tr>
                  <td><strong>${esc(r.name)}</strong></td>
                  <td>${esc(r.mobile_no || '—')}</td>
                  <td class="num">${fmtINR(r.opening_balance)}</td>
                  <td class="num">${fmtINR(r.receipt_without_commission)}</td>
                  <td class="num">${fmtINR(r.total_commission_cash)}</td>
                  <td class="num">${fmtINR(r.sale_with_commission)}</td>
                  <td class="num">${fmtINR(r.amount_received)}</td>
                  <td class="num"><strong>${fmtINR(r.closing_balance)}</strong></td>
                  <td><button class="btn btn-secondary btn-sm b-stmt-btn" data-id="${r.id}">Statement</button></td>
                </tr>
              `).join('')}
              <tr style="background:#f8fafc;font-weight:700;">
                <td colspan="2">TOTAL (${ledgers.length} Buyers)</td>
                <td class="num">${fmtINR(totals.open)}</td>
                <td class="num">${fmtINR(totals.woc)}</td>
                <td class="num">${fmtINR(totals.comm)}</td>
                <td class="num">${fmtINR(totals.wc)}</td>
                <td class="num">${fmtINR(totals.rec)}</td>
                <td class="num">${fmtINR(totals.close)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('bLedgerSearch').addEventListener('change', (e) => {
      search = e.target.value.trim();
      renderBuyerLedger(body);
    });

    document.getElementById('printBuyerSummaryBtn').onclick = () => {
      const nonZero = ledgers.filter(r => Math.abs(Number(r.closing_balance) || 0) > 0.009);
      const t = nonZero.reduce((a, r) => {
        a.open += r.opening_balance; a.woc += r.receipt_without_commission; a.comm += r.total_commission_cash; a.wc += r.sale_with_commission; a.rec += r.amount_received; a.close += r.closing_balance;
        return a;
      }, { open: 0, woc: 0, comm: 0, wc: 0, rec: 0, close: 0 });
      openLedgerSummaryPrintModal(
        'Buyer Account Ledger Summary',
        'Buyers with Non-Zero Closing Balance',
        '<th>Buyer Name</th><th>Mobile</th><th class="num">Opening Bal</th><th class="num">Sale (w/o Comm)</th><th class="num">Comm</th><th class="num">Sale (With Comm)</th><th class="num">Received</th><th class="num">Closing Bal</th>',
        nonZero.map(r => `<tr class="item-row"><td><strong>${esc(r.name)}</strong></td><td>${esc(r.mobile_no || '—')}</td><td class="num">${fmtNum(r.opening_balance, 2)}</td><td class="num">${fmtNum(r.receipt_without_commission, 2)}</td><td class="num">${fmtNum(r.total_commission_cash, 2)}</td><td class="num">${fmtNum(r.sale_with_commission, 2)}</td><td class="num">${fmtNum(r.amount_received, 2)}</td><td class="num"><strong>${fmtNum(r.closing_balance, 2)}</strong></td></tr>`).join(''),
        `<td colspan="2" style="text-align:right;">TOTAL</td><td class="num">${fmtNum(t.open, 2)}</td><td class="num">${fmtNum(t.woc, 2)}</td><td class="num">${fmtNum(t.comm, 2)}</td><td class="num">${fmtNum(t.wc, 2)}</td><td class="num">${fmtNum(t.rec, 2)}</td><td class="num">${fmtNum(t.close, 2)}</td>`,
        nonZero.length
      );
    };

    const editBuyerPayBtn = document.getElementById('editBuyerPayBtn');
    if (editBuyerPayBtn) {
      editBuyerPayBtn.onclick = async () => {
        let fromDate = sevenDaysAgoISO();
        let toDate = todayISO();
        const openEditor = async () => {
          const qs = new URLSearchParams();
          if (fromDate) qs.set('fromDate', fromDate);
          if (toDate) qs.set('toDate', toDate);
          const { payments } = await api.get(`/api/payments/buyers?${qs.toString()}`);
          showModal({
            title: 'Edit / Delete Buyer Receipts',
            wide: true,
            bodyHtml: `
              <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">From Date</label><input type="date" id="ebFrom" value="${fromDate}"></div>
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">To Date</label><input type="date" id="ebTo" value="${toDate}"></div>
                <button class="btn btn-primary btn-sm" id="ebFilterBtn">Filter</button>
                <button class="btn btn-secondary btn-sm" id="ebAllBtn">Show All</button>
              </div>
              <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
                <table class="data-table">
                  <thead><tr><th>Date</th><th>Buyer</th><th>Amount (₹)</th><th>Mode</th><th>Notes</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${payments.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:#64748b;">No buyer receipts recorded in selected date range.</td></tr>` :
                      payments.map(p => `
                        <tr data-pid="${p.id}">
                          <td><input type="date" class="eb-date" value="${p.payment_date}" style="padding:4px 6px;"></td>
                          <td><strong>${esc(p.buyer_name)}</strong></td>
                          <td><input type="number" step="0.01" class="eb-amt" value="${p.amount}" style="width:110px;padding:4px 6px;"></td>
                          <td>
                            <select class="eb-mode" style="padding:4px 6px;">
                              ${['Cash', 'UPI', 'Bank Transfer', 'Cheque'].map(m => `<option ${p.mode === m ? 'selected' : ''}>${m}</option>`).join('')}
                            </select>
                          </td>
                          <td><input type="text" class="eb-notes" value="${esc(p.notes || '')}" style="padding:4px 6px;"></td>
                          <td style="white-space:nowrap;">
                            <button class="btn btn-primary btn-sm eb-save">Save</button>
                            <button class="btn btn-danger btn-sm eb-del">Del</button>
                          </td>
                        </tr>
                      `).join('')}
                  </tbody>
                </table>
              </div>
            `,
            footerHtml: `<button class="btn btn-secondary" id="ebClose">Close</button>`,
            onMount: (close) => {
              document.getElementById('ebFilterBtn').onclick = () => {
                fromDate = document.getElementById('ebFrom').value;
                toDate = document.getElementById('ebTo').value;
                close();
                openEditor();
              };
              document.getElementById('ebAllBtn').onclick = () => {
                fromDate = '';
                toDate = '';
                close();
                openEditor();
              };
              document.getElementById('ebClose').onclick = () => { close(); renderBuyerLedger(body); };
              document.querySelectorAll('.eb-save').forEach(b => {
                b.onclick = async () => {
                  const tr = b.closest('tr');
                  try {
                    await api.put(`/api/payments/buyers/${tr.dataset.pid}`, {
                      payment_date: tr.querySelector('.eb-date').value,
                      amount: Number(tr.querySelector('.eb-amt').value),
                      mode: tr.querySelector('.eb-mode').value,
                      notes: tr.querySelector('.eb-notes').value.trim(),
                    });
                    toast('Buyer receipt updated', 'success');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                };
              });
              document.querySelectorAll('.eb-del').forEach(b => {
                b.onclick = async () => {
                  if (!confirm('Delete this buyer receipt entry?')) return;
                  const tr = b.closest('tr');
                  await api.del(`/api/payments/buyers/${tr.dataset.pid}`);
                  toast('Receipt deleted', 'success');
                  openEditor();
                };
              });
            },
          });
        };
        await openEditor();
      };
    }

    document.getElementById('bulkBuyerPayBtn').onclick = () => {
      showModal({
        title: 'Bulk Buyer Payment Received Entry',
        wide: true,
        bodyHtml: `
          <div class="form-grid" style="margin-bottom:12px;">
            <div class="form-group"><label>Receipt Date</label><input id="bbDate" type="date" value="${todayISO()}"></div>
            <div class="form-group"><label>Default Mode</label>
              <select id="bbDefMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option></select>
            </div>
          </div>
          <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
            <table class="data-table">
              <thead><tr><th>Buyer</th><th class="num">Current Balance</th><th style="width:140px;">Amount Received (₹)</th><th>Mode</th><th>Notes</th></tr></thead>
              <tbody id="bbBody">
                ${ledgers.filter(l => l.active && l.name.toLowerCase() !== 'cash business').map(l => `
                  <tr data-bid="${l.id}">
                    <td><strong>${esc(l.name)}</strong></td>
                    <td class="num">${fmtINR(l.closing_balance)}</td>
                    <td><input type="number" step="0.01" class="bb-amt" placeholder="0" style="width:125px;padding:5px 8px;"></td>
                    <td>
                      <select class="bb-mode" style="padding:5px 7px;">
                        <option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option>
                      </select>
                    </td>
                    <td><input type="text" class="bb-notes" placeholder="Optional" style="padding:5px 8px;"></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="bbCancel">Cancel</button><button class="btn btn-success" id="bbSave">Save All Receipts</button>`,
        onMount: (close) => {
          document.getElementById('bbCancel').onclick = close;
          document.getElementById('bbDefMode').onchange = (e) => {
            document.querySelectorAll('.bb-mode').forEach(sel => { sel.value = e.target.value; });
          };
          document.getElementById('bbSave').onclick = async () => {
            const items = Array.from(document.querySelectorAll('#bbBody tr')).map(tr => ({
              buyer_id: Number(tr.dataset.bid),
              amount: Number(tr.querySelector('.bb-amt').value) || 0,
              mode: tr.querySelector('.bb-mode').value,
              notes: tr.querySelector('.bb-notes').value.trim(),
            })).filter(it => it.amount > 0);
            try {
              const res = await api.post('/api/payments/buyers/bulk', {
                payment_date: document.getElementById('bbDate').value,
                items,
              });
              toast(`Saved ${res.count} buyer receipt(s)`, 'success');
              close();
              renderBuyerLedger(body);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    document.getElementById('recBuyerPayBtn').onclick = () => {
      let selectedBId = null;
      showModal({
        title: 'Record Amount Received From Buyer',
        bodyHtml: `
          <div class="form-group ac-wrap"><label>Buyer (Autosearch) *</label><input id="bpBuyer" placeholder="Search buyer..." autocomplete="off"></div>
          <div class="form-grid">
            <div class="form-group"><label>Date</label><input id="bpDate" type="date" value="${todayISO()}"></div>
            <div class="form-group"><label>Amount Received (₹) *</label><input id="bpAmt" type="number" step="0.01"></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Mode</label>
              <select id="bpMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option></select>
            </div>
            <div class="form-group"><label>Collected By (Optional)</label>
              <select id="bpHandledBy">${buildPersonOptions(user?.full_name || '')}</select>
            </div>
          </div>
          <div class="form-group"><label>Reference / Notes</label><input id="bpNotes" placeholder="Optional note"></div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="bpCancel">Cancel</button><button class="btn btn-success" id="bpSave">Save Receipt</button>`,
        onMount: (close) => {
          attachAutocomplete(document.getElementById('bpBuyer'), () => buyers.map(b => ({ id: b.id, label: b.name, sub: b.mobile_no })), it => { selectedBId = it.id; });
          document.getElementById('bpCancel').onclick = close;
          document.getElementById('bpSave').onclick = async () => {
            try {
              await api.post('/api/payments/buyers', {
                buyer_id: selectedBId,
                payment_date: document.getElementById('bpDate').value,
                amount: Number(document.getElementById('bpAmt').value),
                mode: document.getElementById('bpMode').value,
                handled_by: document.getElementById('bpHandledBy').value,
                notes: document.getElementById('bpNotes').value.trim(),
              });
              toast('Buyer receipt recorded', 'success');
              close();
              renderBuyerLedger(body);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    body.querySelectorAll('.b-stmt-btn').forEach(btn => {
      btn.onclick = async () => {
        const buyerId = btn.dataset.id;
        let fromDate = todayISO().slice(0, 8) + '01';
        let toDate = todayISO();

        const loadBuyerStmt = async () => {
          const qs = new URLSearchParams({ fromDate, toDate }).toString();
          const stmt = await api.get(`/api/ledgers/buyers/${buyerId}/statement?${qs}`);
          const totWo = stmt.entries.reduce((s, e) => s + (e.sale_wo_comm || 0), 0);
          const totComm = stmt.entries.reduce((s, e) => s + (e.commission || 0), 0);
          const totWc = stmt.entries.reduce((s, e) => s + (e.sale_with_comm || 0), 0);
          const totRec = stmt.entries.reduce((s, e) => s + (e.amount_received || 0), 0);
          showModal({
            title: `Buyer Statement — ${stmt.buyer.name}`,
            wide: true,
            bodyHtml: `
              <div class="form-grid no-print" style="margin-bottom:12px;">
                <div class="form-group"><label>From Date</label><input type="date" id="bsFrom" value="${fromDate}"></div>
                <div class="form-group"><label>To Date</label><input type="date" id="bsTo" value="${toDate}"></div>
                <div class="form-group" style="justify-content:flex-end;"><button class="btn btn-primary" id="bsLoadBtn">Apply Range</button></div>
              </div>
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
                      <div class="cat">BUYER ACCOUNT LEDGER STATEMENT</div>
                    </div>
                  </div>
                  <div style="width:72px;"></div>
                </div>
                <div class="mandi-meta-row">
                  <div>
                    <div style="font-size:14.5px;font-weight:800;">Buyer: ${esc(stmt.buyer.name)}</div>
                    <div style="font-size:11.5px;color:#475569;">Mob: ${esc(stmt.buyer.mobile_no || '—')} | Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}</div>
                  </div>
                  <div style="text-align:right;">
                    <div><strong>Opening Bal: ${fmtNum(stmt.brought_forward, 2)}</strong></div>
                    <div style="font-size:11.5px;color:#475569;">Printed: ${fmtDate(todayISO())}</div>
                  </div>
                </div>
                <table class="mandi-table compact-a4-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th class="num">Opening Bal</th>
                      <th class="num">Sale (w/o Comm)</th>
                      <th class="num">Commission</th>
                      <th class="num">Sale (With Comm)</th>
                      <th class="num">Amount Received</th>
                      <th class="num">Closing Balance</th>
                      <th class="no-print-col">Particulars</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${stmt.entries.map(e => `
                      <tr class="item-row">
                        <td style="white-space:nowrap;">${fmtDate(e.date)}</td>
                        <td class="num">${fmtNum(e.opening_bal, 2)}</td>
                        <td class="num">${fmtNum(e.sale_wo_comm, 2)}</td>
                        <td class="num">${fmtNum(e.commission, 2)}</td>
                        <td class="num">${fmtNum(e.sale_with_comm, 2)}</td>
                        <td class="num">${fmtNum(e.amount_received, 2)}</td>
                        <td class="num"><strong>${fmtNum(e.closing_balance, 2)}</strong></td>
                        <td class="no-print-col" style="font-size:11.5px;color:#475569;">${esc(e.description || '—')}</td>
                      </tr>
                    `).join('')}
                    <tr class="total-row">
                      <td>TOTAL</td>
                      <td class="num">${fmtNum(stmt.brought_forward, 2)}</td>
                      <td class="num">${fmtNum(totWo, 2)}</td>
                      <td class="num">${fmtNum(totComm, 2)}</td>
                      <td class="num">${fmtNum(totWc, 2)}</td>
                      <td class="num">${fmtNum(totRec, 2)}</td>
                      <td class="num">${fmtNum(stmt.closing_balance, 2)}</td>
                      <td class="no-print-col"></td>
                    </tr>
                  </tbody>
                </table>
                <div class="mandi-summary-grid">
                  <div class="mandi-summary-box">
                    <span>Opening Balance</span><strong>${fmtNum(stmt.brought_forward, 2)}</strong>
                    <span>Total Sale (With Comm)</span><strong>${fmtNum(totWc, 2)}</strong>
                    <span>Total Received</span><strong>${fmtNum(totRec, 2)}</strong>
                  </div>
                  <div class="mandi-summary-box" style="align-content:center;">
                    <span style="font-size:13.5px;font-weight:700;color:#059669;">Closing Balance Receivable</span>
                    <strong style="font-size:16px;color:#059669;">₹ ${fmtNum(stmt.closing_balance, 2)}</strong>
                  </div>
                </div>
                <div class="mandi-bill-footer">
                  <span>${COMPANY_ATTRIBUTION}</span>
                  <span>Page # 1</span>
                </div>
              </div>
            `,
            footerHtml: (() => { const ls = getFirmPrintConfig(firm, 'ledger').pageSize === 'A5' ? 'A5' : 'A4'; return `<button class="btn btn-success" id="bstWaBtn">💬 WhatsApp</button><button class="btn btn-secondary" id="bstClose">Close</button><select id="bstPrintSize" style="width:auto;padding:6px 10px;"><option value="A4" ${ls === 'A4' ? 'selected' : ''}>A4 Portrait</option><option value="A5" ${ls === 'A5' ? 'selected' : ''}>A5 Portrait</option></select><button class="btn btn-primary" id="bstPrintBtn">Print</button>`; })(),
            onMount: (close) => {
              document.getElementById('bstClose').onclick = close;
              document.getElementById('bstWaBtn').onclick = () => {
                const msg = [
                  `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
                  `*BUYER LEDGER STATEMENT*`,
                  `Buyer: *${stmt.buyer.name}*`,
                  `Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}`,
                  `--------------------------------`,
                  `Sale (w/o Comm): ₹${fmtNum(totWo, 2)}`,
                  `Commission: ₹${fmtNum(totComm, 2)}`,
                  `Sale (With Comm): ₹${fmtNum(totWc, 2)}`,
                  `Amount Received: ₹${fmtNum(totRec, 2)}`,
                  `*Closing Balance Receivable: ₹${fmtNum(stmt.closing_balance, 2)}*`,
                  ...(getWhatsAppFooter(firm) ? ['', `_${getWhatsAppFooter(firm)}_`] : [])
                ].join('\n');
                shareOnWhatsApp(stmt.buyer.mobile_no, msg);
              };
              document.getElementById('bsLoadBtn').onclick = () => {
                fromDate = document.getElementById('bsFrom').value;
                toDate = document.getElementById('bsTo').value;
                loadBuyerStmt();
              };
              document.getElementById('bstPrintBtn').onclick = () => {
                printLedgerStatement(document.getElementById('bstPrintSize')?.value || 'A4');
              };
            },
          });
        };
        await loadBuyerStmt();
      };
    });
  }

  async function renderStaffLedger(body) {
    const { ledgers } = await api.get(`/api/ledgers/staff?search=${encodeURIComponent(search)}`);
    const totals = ledgers.reduce((acc, s) => {
      acc.collected += s.total_collected;
      acc.float += s.cash_float_given;
      acc.paid += s.paid_to_farmers;
      acc.paidTr += s.paid_to_transporters || 0;
      acc.handover += s.handed_over;
      acc.net += s.net_cash_in_hand;
      return acc;
    }, { collected: 0, float: 0, paid: 0, paidTr: 0, handover: 0, net: 0 });

    body.innerHTML = `
      <div class="metrics-grid">
        <div class="metric-card"><div class="metric-label">Total Cash Collected</div><div class="metric-value">${fmtINR(totals.collected)}</div><div class="metric-sub">Buyers + Cash Business</div></div>
        <div class="metric-card"><div class="metric-label">Paid (Farmers + Transporters)</div><div class="metric-value">${fmtINR(totals.paid + totals.paidTr)}</div><div class="metric-sub">Farmers: ${fmtINR(totals.paid)} | Transp: ${fmtINR(totals.paidTr)}</div></div>
        <div class="metric-card green"><div class="metric-label">Handed Over to Firm</div><div class="metric-value">${fmtINR(totals.handover)}</div></div>
        <div class="metric-card orange"><div class="metric-label">Net Cash With Staff</div><div class="metric-value">${fmtINR(totals.net)}</div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Staff Cash Ledger</div>
            <div class="card-subtitle">Tracks Cash Business sales, Buyer collections, Farmer &amp; Transporter payouts &amp; Cash Handovers per Staff</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-secondary" id="printStaffSummaryBtn">🖨 Print Summary</button>
            ${hasPerm(user, 'ledger_edit') ? `<button class="btn btn-secondary" id="editStaffSettleBtn">✎ Edit Handovers / Float</button>` : ''}
            <button class="btn btn-success" id="recStaffSettleBtn">+ Record Staff Handover / Float</button>
          </div>
        </div>

        <div style="display:flex;gap:10px;margin-bottom:14px;">
          <input type="text" id="slSearch" value="${esc(search)}" placeholder="Search staff name..." style="max-width:300px;">
          <button class="btn btn-secondary" id="slSearchBtn">Search</button>
        </div>

        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Staff Name</th>
                <th class="num">Cash Biz Sale</th>
                <th class="num">Buyer Receipts</th>
                <th class="num">Cash Float Given</th>
                <th class="num">Paid to Farmers</th>
                <th class="num">Paid to Transporters</th>
                <th class="num">Handed Over</th>
                <th class="num">Net Cash in Hand</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${ledgers.length === 0 ? `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:24px;">No staff ledger activity found.</td></tr>` :
                ledgers.map(s => `
                  <tr>
                    <td><strong>${esc(s.staff_name)}</strong></td>
                    <td class="num">${fmtINR(s.cash_business_collected)}</td>
                    <td class="num">${fmtINR(s.buyer_receipts_collected)}</td>
                    <td class="num">${fmtINR(s.cash_float_given)}</td>
                    <td class="num">${fmtINR(s.paid_to_farmers)}</td>
                    <td class="num">${fmtINR(s.paid_to_transporters || 0)}</td>
                    <td class="num">${fmtINR(s.handed_over)}</td>
                    <td class="num"><strong style="color:${s.net_cash_in_hand > 0 ? '#d97706' : '#059669'};">${fmtINR(s.net_cash_in_hand)}</strong></td>
                    <td><button class="btn btn-secondary btn-sm st-stmt-btn" data-name="${esc(s.staff_name)}">Statement</button></td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const editStaffBtn = document.getElementById('editStaffSettleBtn');
    if (editStaffBtn) {
      editStaffBtn.onclick = async () => {
        let fromDate = sevenDaysAgoISO();
        let toDate = todayISO();
        const openStaffEditor = async () => {
          const qs = new URLSearchParams();
          if (fromDate) qs.set('fromDate', fromDate);
          if (toDate) qs.set('toDate', toDate);
          const { settlements } = await api.get(`/api/ledgers/staff/settlements?${qs.toString()}`);
          showModal({
            title: 'Edit / Delete Staff Handovers & Float',
            wide: true,
            bodyHtml: `
              <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">From Date</label><input type="date" id="ssFrom" value="${fromDate}"></div>
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">To Date</label><input type="date" id="ssTo" value="${toDate}"></div>
                <button class="btn btn-primary btn-sm" id="ssFilterBtn">Filter</button>
                <button class="btn btn-secondary btn-sm" id="ssAllBtn">Show All</button>
              </div>
              <div style="max-height:400px;overflow-y:auto;">
                <table class="data-table">
                  <thead><tr><th>Date</th><th>Staff</th><th>Type</th><th>Mode</th><th class="num">Amount</th><th>Notes</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${settlements.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:20px;">No staff settlements recorded in selected date range.</td></tr>` :
                    settlements.map((s, idx) => `
                      <tr>
                        <td>${fmtDate(s.settlement_date)}</td>
                        <td><strong>${esc(s.staff_name)}</strong></td>
                        <td>${s.entry_type === 'advance_to_staff' ? 'Cash Float' : 'Handover'}</td>
                        <td>${esc(s.mode)}</td>
                        <td class="num"><strong>${fmtINR(s.amount)}</strong></td>
                        <td>${esc(s.notes || '—')}</td>
                        <td>
                          <button class="btn btn-secondary btn-xs ss-edit-row" data-idx="${idx}">Edit</button>
                          <button class="btn btn-danger btn-xs ss-del-row" data-id="${s.id}">Del</button>
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          `,
          footerHtml: `<button class="btn btn-secondary" id="ssListClose">Close</button>`,
          onMount: (close) => {
            document.getElementById('ssFilterBtn').onclick = () => {
              fromDate = document.getElementById('ssFrom').value;
              toDate = document.getElementById('ssTo').value;
              close();
              openStaffEditor();
            };
            document.getElementById('ssAllBtn').onclick = () => {
              fromDate = '';
              toDate = '';
              close();
              openStaffEditor();
            };
            document.getElementById('ssListClose').onclick = close;
            document.querySelectorAll('.ss-edit-row').forEach(eb => {
              eb.onclick = () => {
                const s = settlements[Number(eb.dataset.idx)];
                close();
                showModal({
                  title: `Edit Staff Settlement — ${s.staff_name}`,
                  bodyHtml: `
                    <div class="form-grid">
                      <div class="form-group"><label>Date</label><input id="essDate" type="date" value="${s.settlement_date}"></div>
                      <div class="form-group"><label>Type</label>
                        <select id="essType">
                          <option value="handover" ${s.entry_type === 'handover' ? 'selected' : ''}>Cash Handover (-)</option>
                          <option value="advance_to_staff" ${s.entry_type === 'advance_to_staff' ? 'selected' : ''}>Cash Float (+)</option>
                        </select>
                      </div>
                    </div>
                    <div class="form-grid">
                      <div class="form-group"><label>Amount (₹) *</label><input id="essAmt" type="number" step="0.01" value="${s.amount}"></div>
                      <div class="form-group"><label>Mode</label>
                        <select id="essMode">${['Cash', 'UPI', 'Bank Transfer'].map(m => `<option ${s.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
                      </div>
                    </div>
                    <div class="form-group"><label>Notes</label><input id="essNotes" value="${esc(s.notes || '')}"></div>
                  `,
                  footerHtml: `<button class="btn btn-secondary" id="essCancel">Cancel</button><button class="btn btn-primary" id="essSave">Update</button>`,
                  onMount: (c2) => {
                    document.getElementById('essCancel').onclick = c2;
                    document.getElementById('essSave').onclick = async () => {
                      try {
                        await api.put(`/api/ledgers/staff/settlement/${s.id}`, {
                          settlement_date: document.getElementById('essDate').value,
                          entry_type: document.getElementById('essType').value,
                          amount: Number(document.getElementById('essAmt').value),
                          mode: document.getElementById('essMode').value,
                          notes: document.getElementById('essNotes').value.trim(),
                        });
                        toast('Staff settlement updated', 'success');
                        c2();
                        renderStaffLedger(body);
                      } catch (err) { toast(err.message, 'error'); }
                    };
                  },
                });
              };
            });
            document.querySelectorAll('.ss-del-row').forEach(dbtn => {
              dbtn.onclick = async () => {
                if (!confirm('Delete this staff settlement?')) return;
                await api.del(`/api/ledgers/staff/settlement/${dbtn.dataset.id}`);
                toast('Deleted', 'success');
                close();
                renderStaffLedger(body);
              };
            });
          },
        });
        };
        await openStaffEditor();
      };
    }

    document.getElementById('slSearchBtn').onclick = () => {
      search = document.getElementById('slSearch').value.trim();
      renderStaffLedger(body);
    };

    document.getElementById('printStaffSummaryBtn').onclick = () => {
      const nonZero = ledgers.filter(s => Math.abs(Number(s.net_cash_in_hand) || 0) > 0.009);
      const t = nonZero.reduce((a, s) => {
        a.cb += s.cash_business_collected; a.br += s.buyer_receipts_collected; a.fl += s.cash_float_given; a.pf += s.paid_to_farmers; a.pt += (s.paid_to_transporters || 0); a.ho += s.handed_over; a.net += s.net_cash_in_hand;
        return a;
      }, { cb: 0, br: 0, fl: 0, pf: 0, pt: 0, ho: 0, net: 0 });
      openLedgerSummaryPrintModal(
        'Staff Cash Ledger Summary',
        'Staff with Non-Zero Net Cash in Hand',
        '<th>Staff Name</th><th class="num">Cash Biz</th><th class="num">Buyer Rec</th><th class="num">Float</th><th class="num">Paid Farmers</th><th class="num">Paid Transp</th><th class="num">Handover</th><th class="num">Net Cash</th>',
        nonZero.map(s => `<tr class="item-row"><td><strong>${esc(s.staff_name)}</strong></td><td class="num">${fmtNum(s.cash_business_collected, 2)}</td><td class="num">${fmtNum(s.buyer_receipts_collected, 2)}</td><td class="num">${fmtNum(s.cash_float_given, 2)}</td><td class="num">${fmtNum(s.paid_to_farmers, 2)}</td><td class="num">${fmtNum(s.paid_to_transporters || 0, 2)}</td><td class="num">${fmtNum(s.handed_over, 2)}</td><td class="num"><strong>${fmtNum(s.net_cash_in_hand, 2)}</strong></td></tr>`).join(''),
        `<td style="text-align:right;">TOTAL</td><td class="num">${fmtNum(t.cb, 2)}</td><td class="num">${fmtNum(t.br, 2)}</td><td class="num">${fmtNum(t.fl, 2)}</td><td class="num">${fmtNum(t.pf, 2)}</td><td class="num">${fmtNum(t.pt, 2)}</td><td class="num">${fmtNum(t.ho, 2)}</td><td class="num">${fmtNum(t.net, 2)}</td>`,
        nonZero.length
      );
    };

    document.getElementById('recStaffSettleBtn').onclick = () => {
      const staffNames = Array.from(new Set([
        ...staffUsers.map(u => u.full_name || u.username).filter(Boolean),
        ...ledgers.map(l => l.staff_name).filter(Boolean)
      ]));
      showModal({
        title: 'Record Staff Cash Handover / Float',
        bodyHtml: `
          <div class="form-grid">
            <div class="form-group"><label>Staff Name *</label>
              <select id="ssName">
                ${staffNames.map(n => `<option value="${esc(n)}" ${n === (user?.full_name || '') ? 'selected' : ''}>${esc(n)}</option>`).join('')}
                <option value="__custom__">-- Other / Type Name --</option>
              </select>
              <input id="ssNameCustom" placeholder="Type staff name..." style="display:none;margin-top:6px;">
            </div>
            <div class="form-group"><label>Date</label><input id="ssDate" type="date" value="${todayISO()}"></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Entry Type</label>
              <select id="ssType">
                <option value="handover">Cash Handover to Firm / Owner (-)</option>
                <option value="advance_to_staff">Cash Float Given to Staff (+)</option>
              </select>
            </div>
            <div class="form-group"><label>Amount (₹) *</label><input id="ssAmt" type="number" step="0.01"></div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Mode</label>
              <select id="ssMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option></select>
            </div>
            <div class="form-group"><label>Notes</label><input id="ssNotes" placeholder="Optional note"></div>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="ssCancel">Cancel</button><button class="btn btn-success" id="ssSave">Save Entry</button>`,
        onMount: (close) => {
          const sel = document.getElementById('ssName');
          const cus = document.getElementById('ssNameCustom');
          sel.addEventListener('change', () => {
            cus.style.display = sel.value === '__custom__' ? 'block' : 'none';
          });
          document.getElementById('ssCancel').onclick = close;
          document.getElementById('ssSave').onclick = async () => {
            const staff_name = sel.value === '__custom__' ? cus.value.trim() : sel.value.trim();
            try {
              await api.post('/api/ledgers/staff/settlement', {
                settlement_date: document.getElementById('ssDate').value,
                staff_name,
                entry_type: document.getElementById('ssType').value,
                amount: Number(document.getElementById('ssAmt').value),
                mode: document.getElementById('ssMode').value,
                notes: document.getElementById('ssNotes').value.trim(),
              });
              toast('Staff settlement recorded', 'success');
              close();
              renderStaffLedger(body);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    body.querySelectorAll('.st-stmt-btn').forEach(btn => {
      btn.onclick = async () => {
        const staffName = btn.dataset.name;
        let fromDate = todayISO().slice(0, 8) + '01';
        let toDate = todayISO();

        const loadStaffStmt = async () => {
          const qs = new URLSearchParams({ staffName, fromDate, toDate }).toString();
          const stmt = await api.get(`/api/ledgers/staff/statement?${qs}`);
          const totIn = stmt.entries.reduce((s, e) => s + (e.cash_in || 0), 0);
          const totOut = stmt.entries.reduce((s, e) => s + (e.cash_out || 0), 0);
          showModal({
            title: `Staff Cash Statement — ${stmt.staff_name}`,
            wide: true,
            bodyHtml: `
              <div class="form-grid no-print" style="margin-bottom:12px;">
                <div class="form-group"><label>From Date</label><input type="date" id="stsFrom" value="${fromDate}"></div>
                <div class="form-group"><label>To Date</label><input type="date" id="stsTo" value="${toDate}"></div>
                <div class="form-group" style="justify-content:flex-end;"><button class="btn btn-primary" id="stsLoadBtn">Apply Range</button></div>
              </div>
              <div class="mandi-bill">
                <div class="mandi-bill-top">
                  <div class="mandi-bill-brand">
                    <div>
                      <h2>${esc(firm?.firm_name || 'STAFF CASH LEDGER STATEMENT')}</h2>
                      <div class="cat">STAFF CASH LEDGER STATEMENT (${fmtDate(fromDate)} to ${fmtDate(toDate)})</div>
                    </div>
                  </div>
                </div>
                <div class="mandi-meta-row">
                  <div><strong>Staff: ${esc(stmt.staff_name)}</strong></div>
                  <div><strong>Opening Balance: ₹ ${fmtNum(stmt.opening_balance, 2)}</strong></div>
                </div>
                <table class="mandi-table compact-a4-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Particulars</th>
                      <th class="num">Cash In (+)</th>
                      <th class="num">Cash Out (-)</th>
                      <th class="num">Balance</th>
                      ${hasPerm(user, 'ledger_edit') ? '<th class="no-print"></th>' : ''}
                    </tr>
                  </thead>
                  <tbody>
                    ${stmt.entries.length === 0 ? `<tr><td colspan="${hasPerm(user, 'ledger_edit') ? 7 : 6}" style="text-align:center;padding:16px;">No entries in this date range.</td></tr>` :
                      stmt.entries.map(e => `
                        <tr class="item-row">
                          <td>${fmtDate(e.date)}</td>
                          <td>${esc(e.type)}</td>
                          <td>${esc(e.particulars)}</td>
                          <td class="num">${e.cash_in ? fmtNum(e.cash_in, 2) : '—'}</td>
                          <td class="num">${e.cash_out ? fmtNum(e.cash_out, 2) : '—'}</td>
                          <td class="num"><strong>${fmtNum(e.balance, 2)}</strong></td>
                          ${hasPerm(user, 'ledger_edit') ? `<td class="no-print">${e.settlement_id ? `<button class="btn btn-danger btn-xs sts-del-btn" data-sid="${e.settlement_id}">Del</button>` : ''}</td>` : ''}
                        </tr>
                      `).join('')}
                    <tr class="total-row">
                      <td colspan="3">TOTAL</td>
                      <td class="num">${fmtNum(totIn, 2)}</td>
                      <td class="num">${fmtNum(totOut, 2)}</td>
                      <td class="num">₹ ${fmtNum(stmt.closing_balance, 2)}</td>
                      ${hasPerm(user, 'ledger_edit') ? '<td class="no-print"></td>' : ''}
                    </tr>
                  </tbody>
                </table>
                <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1</span></div>
              </div>
            `,
            footerHtml: (() => { const ls = getFirmPrintConfig(firm, 'ledger').pageSize === 'A5' ? 'A5' : 'A4'; return `<button class="btn btn-success" id="stsWaBtn">💬 WhatsApp</button><button class="btn btn-secondary" id="stsClose">Close</button><select id="stsPrintSize" style="width:auto;padding:6px 10px;"><option value="A4" ${ls === 'A4' ? 'selected' : ''}>A4 Portrait</option><option value="A5" ${ls === 'A5' ? 'selected' : ''}>A5 Portrait</option></select><button class="btn btn-primary" id="stsPrintBtn">Print</button>`; })(),
            onMount: (close) => {
              document.getElementById('stsClose').onclick = close;
              document.getElementById('stsLoadBtn').onclick = () => {
                fromDate = document.getElementById('stsFrom').value;
                toDate = document.getElementById('stsTo').value;
                loadStaffStmt();
              };
              document.getElementById('stsWaBtn').onclick = () => {
                const msg = [
                  `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
                  `*STAFF CASH STATEMENT*`,
                  `Staff: *${stmt.staff_name}*`,
                  `Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}`,
                  `--------------------------------`,
                  `Opening Balance: ₹${fmtNum(stmt.opening_balance, 2)}`,
                  `Cash In (+): ₹${fmtNum(totIn, 2)}`,
                  `Cash Out (-): ₹${fmtNum(totOut, 2)}`,
                  `*Closing Cash in Hand: ₹${fmtNum(stmt.closing_balance, 2)}*`,
                  ...(getWhatsAppFooter(firm) ? ['', `_${getWhatsAppFooter(firm)}_`] : [])
                ].join('\n');
                shareOnWhatsApp('', msg);
              };
              document.getElementById('stsPrintBtn').onclick = () => {
                printLedgerStatement(document.getElementById('stsPrintSize')?.value || 'A4');
              };
              document.querySelectorAll('.sts-del-btn').forEach(dbtn => {
                dbtn.onclick = async () => {
                  if (!confirm('Delete this staff settlement entry?')) return;
                  await api.del(`/api/ledgers/staff/settlement/${dbtn.dataset.sid}`);
                  toast('Deleted', 'success');
                  await loadStaffStmt();
                  renderStaffLedger(body);
                };
              });
            },
          });
        };
        await loadStaffStmt();
      };
    });
  }

  async function renderTransporterLedger(body) {
    const { ledgers } = await api.get(`/api/ledgers/transporters?search=${encodeURIComponent(search)}`);
    const totals = ledgers.reduce((acc, r) => {
      acc.open += r.opening_balance;
      acc.freight += r.total_freight;
      acc.paid += r.total_paid;
      acc.close += r.closing_balance;
      return acc;
    }, { open: 0, freight: 0, paid: 0, close: 0 });

    body.innerHTML = `
      <div class="metrics-grid">
        <div class="metric-card"><div class="metric-label">Opening Balance</div><div class="metric-value">${fmtINR(totals.open)}</div></div>
        <div class="metric-card"><div class="metric-label">Total Aawak Freight</div><div class="metric-value">${fmtINR(totals.freight)}</div><div class="metric-sub">From Aawak Arrivals</div></div>
        <div class="metric-card green"><div class="metric-label">Total Paid / Adv</div><div class="metric-value">${fmtINR(totals.paid)}</div></div>
        <div class="metric-card orange"><div class="metric-label">Net Transporter Payable</div><div class="metric-value">${fmtINR(totals.close)}</div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Transporter / Driver Ledger</div>
            <div class="card-subtitle">Auto-calculated from Aawak Entry (Driver Name &amp; Rent Total) minus Payments / Advances</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-secondary" id="printTransporterSummaryBtn">🖨 Print Summary</button>
            ${hasPerm(user, 'ledger_edit') ? `<button class="btn btn-secondary" id="editTrPayBtn">✎ Edit Payments</button>` : ''}
            <button class="btn btn-success" id="recTrPayBtn">+ Record Transporter Payment</button>
          </div>
        </div>

        <div style="display:flex;gap:10px;margin-bottom:14px;">
          <input type="text" id="trSearch" value="${esc(search)}" placeholder="Search driver / vehicle..." style="max-width:300px;">
          <button class="btn btn-secondary" id="trSearchBtn">Search</button>
        </div>

        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Transporter / Driver</th>
                <th>Mobile</th>
                <th>Vehicle No</th>
                <th class="num">Trips</th>
                <th class="num">Opening Bal</th>
                <th class="num">Aawak Freight</th>
                <th class="num">Paid / Adv</th>
                <th class="num">Net Payable</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${ledgers.length === 0 ? `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:24px;">No transporters found. Add in Master Data or record an Aawak entry with Driver Name.</td></tr>` :
                ledgers.map(r => `
                  <tr>
                    <td><strong>${esc(r.name)}</strong></td>
                    <td>${esc(r.mobile_no || '—')}</td>
                    <td>${esc(r.vehicle_no || '—')}</td>
                    <td class="num">${r.trip_count}</td>
                    <td class="num">${fmtINR(r.opening_balance)}</td>
                    <td class="num">${fmtINR(r.total_freight)}</td>
                    <td class="num">${fmtINR(r.total_paid)}</td>
                    <td class="num"><strong style="color:${r.closing_balance > 0 ? '#d97706' : '#059669'};">${fmtINR(r.closing_balance)}</strong></td>
                    <td><button class="btn btn-secondary btn-sm tr-stmt-btn" data-id="${r.id}">Statement</button></td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('trSearchBtn').onclick = () => {
      search = document.getElementById('trSearch').value.trim();
      renderTransporterLedger(body);
    };

    document.getElementById('printTransporterSummaryBtn').onclick = () => {
      const nonZero = ledgers.filter(r => Math.abs(Number(r.closing_balance) || 0) > 0.009);
      const t = nonZero.reduce((a, r) => {
        a.open += r.opening_balance; a.fr += r.total_freight; a.paid += r.total_paid; a.close += r.closing_balance;
        return a;
      }, { open: 0, fr: 0, paid: 0, close: 0 });
      openLedgerSummaryPrintModal(
        'Transporter Ledger Summary',
        'Transporters with Non-Zero Closing Balance',
        '<th>Transporter</th><th>Mobile</th><th>Vehicle</th><th class="num">Opening Bal</th><th class="num">Freight</th><th class="num">Paid</th><th class="num">Net Payable</th>',
        nonZero.map(r => `<tr class="item-row"><td><strong>${esc(r.name)}</strong></td><td>${esc(r.mobile_no || '—')}</td><td>${esc(r.vehicle_no || '—')}</td><td class="num">${fmtNum(r.opening_balance, 2)}</td><td class="num">${fmtNum(r.total_freight, 2)}</td><td class="num">${fmtNum(r.total_paid, 2)}</td><td class="num"><strong>${fmtNum(r.closing_balance, 2)}</strong></td></tr>`).join(''),
        `<td colspan="3" style="text-align:right;">TOTAL</td><td class="num">${fmtNum(t.open, 2)}</td><td class="num">${fmtNum(t.fr, 2)}</td><td class="num">${fmtNum(t.paid, 2)}</td><td class="num">${fmtNum(t.close, 2)}</td>`,
        nonZero.length
      );
    };

    const editTrBtn = document.getElementById('editTrPayBtn');
    if (editTrBtn) {
      editTrBtn.onclick = async () => {
        let fromDate = sevenDaysAgoISO();
        let toDate = todayISO();
        const openTrEditor = async () => {
          const qs = new URLSearchParams();
          if (fromDate) qs.set('fromDate', fromDate);
          if (toDate) qs.set('toDate', toDate);
          const { payments } = await api.get(`/api/payments/transporters?${qs.toString()}`);
          showModal({
            title: 'Edit / Delete Transporter Payments',
            wide: true,
            bodyHtml: `
              <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">From Date</label><input type="date" id="tpFrom" value="${fromDate}"></div>
                <div class="form-group" style="margin:0;"><label style="font-size:12px;">To Date</label><input type="date" id="tpTo" value="${toDate}"></div>
                <button class="btn btn-primary btn-sm" id="tpFilterBtn">Filter</button>
                <button class="btn btn-secondary btn-sm" id="tpAllBtn">Show All</button>
              </div>
              <div style="max-height:400px;overflow-y:auto;">
                <table class="data-table">
                  <thead><tr><th>Date</th><th>Transporter</th><th>Type</th><th>Mode</th><th>Paid By</th><th class="num">Amount</th><th>Notes</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${payments.length === 0 ? `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:20px;">No transporter payments recorded in selected date range.</td></tr>` :
                    payments.map((p, idx) => `
                      <tr>
                        <td>${fmtDate(p.payment_date)}</td>
                        <td><strong>${esc(p.transporter_name)}</strong></td>
                        <td>${p.payment_type === 'advance' ? 'Advance' : 'Payment'}</td>
                        <td>${esc(p.mode)}</td>
                        <td>${esc(p.handled_by || '—')}</td>
                        <td class="num"><strong>${fmtINR(p.amount)}</strong></td>
                        <td>${esc(p.notes || '—')}</td>
                        <td>
                          <button class="btn btn-secondary btn-xs tp-edit-row" data-idx="${idx}">Edit</button>
                          <button class="btn btn-danger btn-xs tp-del-row" data-id="${p.id}">Del</button>
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          `,
          footerHtml: `<button class="btn btn-secondary" id="tpListClose">Close</button>`,
          onMount: (close) => {
            document.getElementById('tpFilterBtn').onclick = () => {
              fromDate = document.getElementById('tpFrom').value;
              toDate = document.getElementById('tpTo').value;
              close();
              openTrEditor();
            };
            document.getElementById('tpAllBtn').onclick = () => {
              fromDate = '';
              toDate = '';
              close();
              openTrEditor();
            };
            document.getElementById('tpListClose').onclick = close;
            document.querySelectorAll('.tp-edit-row').forEach(eb => {
              eb.onclick = () => {
                const p = payments[Number(eb.dataset.idx)];
                close();
                showModal({
                  title: `Edit Transporter Payment — ${p.transporter_name}`,
                  bodyHtml: `
                    <div class="form-grid">
                      <div class="form-group"><label>Date</label><input id="etpDate" type="date" value="${p.payment_date}"></div>
                      <div class="form-group"><label>Type</label>
                        <select id="etpType">
                          <option value="payment" ${p.payment_type === 'payment' ? 'selected' : ''}>Payment Paid</option>
                          <option value="advance" ${p.payment_type === 'advance' ? 'selected' : ''}>Advance Given</option>
                        </select>
                      </div>
                    </div>
                    <div class="form-grid">
                      <div class="form-group"><label>Amount (₹) *</label><input id="etpAmt" type="number" step="0.01" value="${p.amount}"></div>
                      <div class="form-group"><label>Mode</label>
                        <select id="etpMode">${['Cash', 'UPI', 'Bank Transfer', 'Cheque'].map(m => `<option ${p.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
                      </div>
                    </div>
                    <div class="form-grid">
                      <div class="form-group"><label>Paid By (Optional)</label><select id="etpHandledBy">${buildPersonOptions(p.handled_by || '')}</select></div>
                      <div class="form-group"><label>Notes</label><input id="etpNotes" value="${esc(p.notes || '')}"></div>
                    </div>
                  `,
                  footerHtml: `<button class="btn btn-secondary" id="etpCancel">Cancel</button><button class="btn btn-primary" id="etpSave">Update</button>`,
                  onMount: (c2) => {
                    document.getElementById('etpCancel').onclick = c2;
                    document.getElementById('etpSave').onclick = async () => {
                      try {
                        await api.put(`/api/payments/transporters/${p.id}`, {
                          payment_date: document.getElementById('etpDate').value,
                          payment_type: document.getElementById('etpType').value,
                          amount: Number(document.getElementById('etpAmt').value),
                          mode: document.getElementById('etpMode').value,
                          handled_by: document.getElementById('etpHandledBy').value,
                          notes: document.getElementById('etpNotes').value.trim(),
                        });
                        toast('Transporter payment updated', 'success');
                        c2();
                        renderTransporterLedger(body);
                      } catch (err) { toast(err.message, 'error'); }
                    };
                  },
                });
              };
            });
            document.querySelectorAll('.tp-del-row').forEach(dbtn => {
              dbtn.onclick = async () => {
                if (!confirm('Delete this transporter payment?')) return;
                await api.del(`/api/payments/transporters/${dbtn.dataset.id}`);
                toast('Deleted', 'success');
                close();
                renderTransporterLedger(body);
              };
            });
          },
        });
        };
        await openTrEditor();
      };
    }

    document.getElementById('recTrPayBtn').onclick = () => {
      let selectedTrId = null;
      showModal({
        title: 'Record Transporter Payment / Advance',
        bodyHtml: `
          <div class="form-group ac-wrap"><label>Transporter / Driver (Autosearch) *</label><input id="tpDriver" placeholder="Search driver..." autocomplete="off"></div>
          <div class="form-grid">
            <div class="form-group"><label>Date</label><input id="tpDate" type="date" value="${todayISO()}"></div>
            <div class="form-group"><label>Type</label>
              <select id="tpType">
                <option value="payment">Payment Paid</option>
                <option value="advance">Advance Given</option>
              </select>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Amount (₹) *</label><input id="tpAmt" type="number" step="0.01"></div>
            <div class="form-group"><label>Mode</label>
              <select id="tpMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option></select>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Paid By (Optional)</label>
              <select id="tpHandledBy">${buildPersonOptions(user?.full_name || '')}</select>
            </div>
            <div class="form-group"><label>Reference / Notes</label><input id="tpNotes" placeholder="Optional note"></div>
          </div>
        `,
        footerHtml: `<button class="btn btn-secondary" id="tpCancel">Cancel</button><button class="btn btn-success" id="tpSave">Save Payment</button>`,
        onMount: (close) => {
          attachAutocomplete(document.getElementById('tpDriver'), () => ledgers.map(t => ({ id: t.id, label: t.name, sub: t.vehicle_no || t.mobile_no })), it => { selectedTrId = it.id; });
          document.getElementById('tpCancel').onclick = close;
          document.getElementById('tpSave').onclick = async () => {
            try {
              await api.post('/api/payments/transporters', {
                transporter_id: selectedTrId,
                payment_date: document.getElementById('tpDate').value,
                payment_type: document.getElementById('tpType').value,
                amount: Number(document.getElementById('tpAmt').value),
                mode: document.getElementById('tpMode').value,
                handled_by: document.getElementById('tpHandledBy').value,
                notes: document.getElementById('tpNotes').value.trim(),
              });
              toast('Transporter payment recorded', 'success');
              close();
              renderTransporterLedger(body);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    body.querySelectorAll('.tr-stmt-btn').forEach(btn => {
      btn.onclick = async () => {
        const trId = btn.dataset.id;
        let fromDate = todayISO().slice(0, 8) + '01';
        let toDate = todayISO();

        const loadTrStmt = async () => {
          const qs = new URLSearchParams({ fromDate, toDate }).toString();
          const stmt = await api.get(`/api/ledgers/transporters/${trId}/statement?${qs}`);
          const totFreight = stmt.entries.reduce((s, e) => s + (e.freight_payable || 0), 0);
          const totPaid = stmt.entries.reduce((s, e) => s + (e.paid_adv || 0), 0);
          showModal({
            title: `Transporter Statement — ${stmt.transporter.name}`,
            wide: true,
            bodyHtml: `
              <div class="form-grid no-print" style="margin-bottom:12px;">
                <div class="form-group"><label>From Date</label><input type="date" id="trsFrom" value="${fromDate}"></div>
                <div class="form-group"><label>To Date</label><input type="date" id="trsTo" value="${toDate}"></div>
                <div class="form-group" style="justify-content:flex-end;"><button class="btn btn-primary" id="trsLoadBtn">Apply Range</button></div>
              </div>
              <div class="mandi-bill">
                <div class="mandi-bill-top">
                  <div class="mandi-bill-brand">
                    <div>
                      <h2>${esc(firm?.firm_name || 'TRANSPORTER LEDGER STATEMENT')}</h2>
                      <div class="cat">TRANSPORTER / DRIVER LEDGER STATEMENT (${fmtDate(fromDate)} to ${fmtDate(toDate)})</div>
                    </div>
                  </div>
                </div>
                <div class="mandi-meta-row">
                  <div>
                    <strong>Transporter: ${esc(stmt.transporter.name)}</strong>
                    ${stmt.transporter.vehicle_no ? ` | Vehicle: ${esc(stmt.transporter.vehicle_no)}` : ''}
                  </div>
                  <div><strong>Opening Balance: ₹ ${fmtNum(stmt.opening_balance, 2)}</strong></div>
                </div>
                <table class="mandi-table compact-a4-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Particulars</th>
                      <th class="num">Freight Payable (+)</th>
                      <th class="num">Paid / Adv (-)</th>
                      <th class="num">Balance</th>
                      ${hasPerm(user, 'ledger_edit') ? '<th class="no-print"></th>' : ''}
                    </tr>
                  </thead>
                  <tbody>
                    ${stmt.entries.length === 0 ? `<tr><td colspan="${hasPerm(user, 'ledger_edit') ? 7 : 6}" style="text-align:center;padding:16px;">No entries in this date range.</td></tr>` :
                      stmt.entries.map(e => `
                        <tr class="item-row">
                          <td>${fmtDate(e.date)}</td>
                          <td>${esc(e.type)}</td>
                          <td>${esc(e.particulars)}</td>
                          <td class="num">${e.freight_payable ? fmtNum(e.freight_payable, 2) : '—'}</td>
                          <td class="num">${e.paid_adv ? fmtNum(e.paid_adv, 2) : '—'}</td>
                          <td class="num"><strong>${fmtNum(e.balance, 2)}</strong></td>
                          ${hasPerm(user, 'ledger_edit') ? `<td class="no-print">${e.payment_id ? `<button class="btn btn-primary btn-xs trs-edit-btn" data-pid="${e.payment_id}">Edit</button> <button class="btn btn-danger btn-xs trs-del-btn" data-pid="${e.payment_id}">Del</button>` : ''}</td>` : ''}
                        </tr>
                      `).join('')}
                    <tr class="total-row">
                      <td colspan="3">TOTAL</td>
                      <td class="num">${fmtNum(totFreight, 2)}</td>
                      <td class="num">${fmtNum(totPaid, 2)}</td>
                      <td class="num">₹ ${fmtNum(stmt.closing_balance, 2)}</td>
                      ${hasPerm(user, 'ledger_edit') ? '<td class="no-print"></td>' : ''}
                    </tr>
                  </tbody>
                </table>
                <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1</span></div>
              </div>
            `,
            footerHtml: (() => { const ls = getFirmPrintConfig(firm, 'ledger').pageSize === 'A5' ? 'A5' : 'A4'; return `<button class="btn btn-success" id="trsWaBtn">💬 WhatsApp</button><button class="btn btn-secondary" id="trsClose">Close</button><select id="trsPrintSize" style="width:auto;padding:6px 10px;"><option value="A4" ${ls === 'A4' ? 'selected' : ''}>A4 Portrait</option><option value="A5" ${ls === 'A5' ? 'selected' : ''}>A5 Portrait</option></select><button class="btn btn-primary" id="trsPrintBtn">Print</button>`; })(),
            onMount: (close) => {
              document.getElementById('trsClose').onclick = close;
              document.getElementById('trsLoadBtn').onclick = () => {
                fromDate = document.getElementById('trsFrom').value;
                toDate = document.getElementById('trsTo').value;
                loadTrStmt();
              };
              document.getElementById('trsWaBtn').onclick = () => {
                const msg = [
                  `*${firm?.firm_name || 'VEGETABLE COMMISSION AGENT'}*`,
                  `*TRANSPORTER LEDGER STATEMENT*`,
                  `Driver / Transporter: *${stmt.transporter.name}*`,
                  `Period: ${fmtDate(fromDate)} to ${fmtDate(toDate)}`,
                  `--------------------------------`,
                  `Opening Balance: ₹${fmtNum(stmt.opening_balance, 2)}`,
                  `Aawak Freight (+): ₹${fmtNum(totFreight, 2)}`,
                  `Paid / Adv (-): ₹${fmtNum(totPaid, 2)}`,
                  `*Closing Balance Payable: ₹${fmtNum(stmt.closing_balance, 2)}*`,
                  ...(getWhatsAppFooter(firm) ? ['', `_${getWhatsAppFooter(firm)}_`] : [])
                ].join('\n');
                shareOnWhatsApp(stmt.transporter.mobile_no || '', msg);
              };
              document.getElementById('trsPrintBtn').onclick = () => {
                printLedgerStatement(document.getElementById('trsPrintSize')?.value || 'A4');
              };
              document.querySelectorAll('.trs-edit-btn').forEach(ebtn => {
                ebtn.onclick = async () => {
                  const { payments } = await api.get('/api/payments/transporters');
                  const p = payments.find(x => x.id === Number(ebtn.dataset.pid));
                  if (!p) return;
                  close();
                  showModal({
                    title: `Edit Transporter Payment — ${stmt.transporter.name}`,
                    bodyHtml: `
                      <div class="form-grid">
                        <div class="form-group"><label>Date</label><input id="etpDate" type="date" value="${p.payment_date}"></div>
                        <div class="form-group"><label>Amount (₹) *</label><input id="etpAmt" type="number" step="0.01" value="${p.amount}"></div>
                      </div>
                      <div class="form-grid">
                        <div class="form-group"><label>Mode</label>
                          <select id="etpMode">${['Cash', 'UPI', 'Bank Transfer', 'Cheque'].map(m => `<option ${p.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
                        </div>
                        <div class="form-group"><label>Paid By</label><select id="etpHandledBy">${buildPersonOptions(p.handled_by || '')}</select></div>
                      </div>
                      <div class="form-group"><label>Notes</label><input id="etpNotes" value="${esc(p.notes || '')}"></div>
                    `,
                    footerHtml: `<button class="btn btn-secondary" id="etpCancel">Cancel</button><button class="btn btn-primary" id="etpSave">Update</button>`,
                    onMount: (c2) => {
                      document.getElementById('etpCancel').onclick = c2;
                      document.getElementById('etpSave').onclick = async () => {
                        try {
                          await api.put(`/api/payments/transporters/${p.id}`, {
                            payment_date: document.getElementById('etpDate').value,
                            amount: Number(document.getElementById('etpAmt').value),
                            mode: document.getElementById('etpMode').value,
                            handled_by: document.getElementById('etpHandledBy').value,
                            notes: document.getElementById('etpNotes').value.trim(),
                          });
                          toast('Updated', 'success');
                          c2();
                          await loadTrStmt();
                          renderTransporterLedger(body);
                        } catch (err) { toast(err.message, 'error'); }
                      };
                    },
                  });
                };
              });
              document.querySelectorAll('.trs-del-btn').forEach(dbtn => {
                dbtn.onclick = async () => {
                  if (!confirm('Delete this transporter payment?')) return;
                  await api.del(`/api/payments/transporters/${dbtn.dataset.pid}`);
                  toast('Deleted', 'success');
                  await loadTrStmt();
                  renderTransporterLedger(body);
                };
              });
            },
          });
        };
        await loadTrStmt();
      };
    });
  }

  await render();
}
