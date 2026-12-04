import {
  api, fmtINR, fmtNum, fmtDate, round2, todayISO, esc, toast, showModal,
  renderMandiBuyerReceiptHtml, printThermalReceipt, shareOnWhatsApp,
  buildBuyerWhatsAppText, renderThermalBuyerReceiptHtml, COMPANY_ATTRIBUTION
} from '../api.js';

export async function renderTxnHistory(container, { firm, navigate }) {
  let fromDate = todayISO().slice(0, 8) + '01';
  let toDate = todayISO();
  let search = '';

  async function loadAndRender() {
    const qs = new URLSearchParams({ fromDate, toDate, search }).toString();
    const { transactions } = await api.get(`/api/transactions?${qs}`);

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Transactions History & Edit</div>
            <div class="card-subtitle">View, edit, print receipts, or delete recorded transactions</div>
          </div>
          <button class="btn btn-primary" id="newTxnFromHist">+ New Transaction</button>
        </div>

        <div class="form-grid" style="margin-bottom:16px;">
          <div class="form-group"><label>From Date</label><input type="date" id="hFrom" value="${fromDate}"></div>
          <div class="form-group"><label>To Date</label><input type="date" id="hTo" value="${toDate}"></div>
          <div class="form-group"><label>Search Txn ID or Buyer</label><input type="text" id="hSearch" value="${esc(search)}" placeholder="TXN-... or buyer name"></div>
          <div class="form-group" style="justify-content:flex-end;">
            <button class="btn btn-secondary" id="hFilterBtn">Apply Filter</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Transaction ID</th>
                <th>Date</th>
                <th>Buyer</th>
                <th class="num">Items</th>
                <th class="num">Bags</th>
                <th class="num">Gross (Ledger)</th>
                <th class="num">Commission</th>
                <th class="num">Buyer Total</th>
                <th class="num">Net Farmer Payable</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${transactions.length === 0 ? `
                <tr><td colspan="10" style="text-align:center;padding:24px;color:#64748b;">No transactions found.</td></tr>
              ` : transactions.map(t => `
                <tr>
                  <td><strong>${esc(t.txn_no)}</strong></td>
                  <td>${fmtDate(t.txn_date)}</td>
                  <td>${esc(t.buyer_name)}</td>
                  <td class="num">${t.item_count}</td>
                  <td class="num">${t.total_bags}</td>
                  <td class="num">${fmtINR(t.gross_amount)}</td>
                  <td class="num">${fmtINR(t.total_commission)}</td>
                  <td class="num"><strong>${fmtINR(t.grand_total)}</strong></td>
                  <td class="num">${fmtINR(t.net_farmer_payable)}</td>
                  <td style="white-space:nowrap;">
                    <button class="btn btn-secondary btn-sm view-btn" data-id="${t.id}">Receipt</button>
                    <button class="btn btn-secondary btn-sm entry-rep-btn" data-id="${t.id}">Entry Report</button>
                    <button class="btn btn-primary btn-sm edit-btn" data-id="${t.id}">Edit</button>
                    <button class="btn btn-danger btn-sm del-btn" data-id="${t.id}" data-no="${esc(t.txn_no)}">Del</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('newTxnFromHist').onclick = () => navigate('txn-entry');
    document.getElementById('hFilterBtn').onclick = () => {
      fromDate = document.getElementById('hFrom').value;
      toDate = document.getElementById('hTo').value;
      search = document.getElementById('hSearch').value.trim();
      loadAndRender();
    };

    container.querySelectorAll('.edit-btn').forEach(btn => {
      btn.onclick = () => navigate('txn-entry', { editTxnId: Number(btn.dataset.id) });
    });

    container.querySelectorAll('.del-btn').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm(`Delete transaction ${btn.dataset.no}? This updates all ledgers automatically.`)) return;
        await api.del(`/api/transactions/${btn.dataset.id}`);
        toast('Transaction deleted', 'success');
        loadAndRender();
      };
    });

    container.querySelectorAll('.view-btn').forEach(btn => {
      btn.onclick = async () => {
        const { transaction: t } = await api.get(`/api/transactions/${btn.dataset.id}`);
        showModal({
          title: `Transaction Receipt — ${t.txn_no}`,
          wide: true,
          bodyHtml: renderMandiBuyerReceiptHtml(firm, t),
          footerHtml: `
            <button class="btn btn-success" id="mWaRec">💬 WhatsApp</button>
            <button class="btn btn-secondary" id="mThRec">🖨 Thermal (80mm)</button>
            <button class="btn btn-secondary" id="mClose">Close</button>
            <button class="btn btn-primary" id="mPrintRec">Print A4</button>
          `,
          onMount: (close) => {
            document.getElementById('mClose').onclick = close;
            document.getElementById('mWaRec').onclick = () => shareOnWhatsApp(t.buyer_mobile, buildBuyerWhatsAppText(firm, t));
            document.getElementById('mThRec').onclick = () => printThermalReceipt(renderThermalBuyerReceiptHtml(firm, t));
            document.getElementById('mPrintRec').onclick = () => {
              document.body.classList.add('printing-modal');
              window.print();
              setTimeout(() => document.body.classList.remove('printing-modal'), 300);
            };
          },
        });
      };
    });

    container.querySelectorAll('.entry-rep-btn').forEach(btn => {
      btn.onclick = async () => {
        const { transaction: t } = await api.get(`/api/transactions/${btn.dataset.id}`);
        let totBags = 0, totAmt = 0, totComm = 0, totGrand = 0;
        const rowsHtml = t.items.map((it, idx) => {
          const origAmt = round2(it.amount);
          const origComm = round2(origAmt * ((Number(it.commission_pct) || 0) / 100));
          const origTotal = round2(origAmt + origComm);
          totBags = round2(totBags + (Number(it.bags) || 0));
          totAmt = round2(totAmt + origAmt);
          totComm = round2(totComm + origComm);
          totGrand = round2(totGrand + origTotal);
          return `
            <tr class="item-row">
              <td>${idx + 1}</td>
              <td>${esc(it.farmer_name)}</td>
              <td>${esc(it.vegetable_name)}</td>
              <td class="num">${it.bags}</td>
              <td class="num">${fmtNum(it.qty, 3)} ${esc(it.vegetable_unit)}</td>
              <td class="num">${fmtNum(it.rate, 2)}</td>
              <td class="num">${fmtNum(origAmt, 2)}</td>
              <td>${esc(it.buyer_name)}</td>
              <td class="num">${fmtNum(origComm, 2)} (${it.commission_pct}%)</td>
              <td class="num"><strong>${fmtNum(origTotal, 2)}</strong></td>
            </tr>
          `;
        }).join('');

        showModal({
          title: `Transaction Entry Report — ${t.txn_no}`,
          wide: true,
          bodyHtml: `
            <div class="mandi-bill">
              <div class="mandi-bill-top">
                <div class="mandi-bill-logo-wrap"><img src="${firm?.logo_data || '/logo.svg'}" class="mandi-bill-logo" alt="Logo"></div>
                <div class="mandi-bill-brand">
                  <div>
                    <h2>${esc(firm?.firm_name || 'WHOLESALE VEGETABLE MERCHANT')}</h2>
                    ${firm?.address ? `<div class="sub">${esc(firm.address)}</div>` : ''}
                    ${firm?.mobile_no ? `<div class="sub">Phone: ${esc(firm.mobile_no)}</div>` : ''}
                    <div class="cat">TRANSACTION ENTRY REPORT</div>
                  </div>
                </div>
                <div style="width:72px;text-align:right;font-size:11.5px;">${fmtDate(t.txn_date)}</div>
              </div>
              <div class="mandi-meta-row">
                <div><strong>Txn ID: ${esc(t.txn_no)}</strong></div>
                <div><strong>Items: ${t.items.length}</strong></div>
              </div>
              <table class="mandi-table compact-a4-table">
                <thead>
                  <tr>
                    <th>Sl</th><th>Farmer</th><th>Vegetable</th><th class="num">Bags</th><th class="num">Qty / Unit</th><th class="num">Rate</th><th class="num">Amount</th><th>Buyer</th><th class="num">Comm</th><th class="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHtml}
                  <tr class="total-row">
                    <td colspan="3">TOTAL</td>
                    <td class="num">${totBags}</td>
                    <td colspan="2"></td>
                    <td class="num">${fmtNum(totAmt, 2)}</td>
                    <td></td>
                    <td class="num">${fmtNum(totComm, 2)}</td>
                    <td class="num">${fmtNum(totGrand, 2)}</td>
                  </tr>
                </tbody>
              </table>
              <div class="mandi-bill-footer"><span>${COMPANY_ATTRIBUTION}</span><span>Page # 1</span></div>
            </div>
          `,
          footerHtml: `<button class="btn btn-secondary" id="erClose">Close</button><button class="btn btn-primary" id="erPrint">Print A4</button>`,
          onMount: (close) => {
            document.getElementById('erClose').onclick = close;
            document.getElementById('erPrint').onclick = () => {
              document.body.classList.add('printing-modal');
              window.print();
              setTimeout(() => document.body.classList.remove('printing-modal'), 300);
            };
          },
        });
      };
    });
  }

  await loadAndRender();
}
