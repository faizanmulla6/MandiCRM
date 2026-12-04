import { api, fmtINR, fmtDate, todayISO, esc, hasPerm } from '../api.js';

export async function renderDashboard(container, { user, navigate }) {
  const today = todayISO();
  const data = await api.get(`/api/dashboard?date=${today}`);

  const cards = [
    {
      route: 'aawak',
      perm: 'aawak',
      color: 'amber',
      title: '1. Aawak Book & Stock',
      desc: 'Arrival stock register (Driver, Vehicle, Bags, Rent), Pending Stock & Damaged/Spoiled Stock Adjustments.',
      icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4',
    },
    {
      route: 'txn-entry',
      perm: 'txn_entry',
      color: 'indigo',
      title: '2. Transactions Entry (Sawal)',
      desc: '30-row fast auction billing with Aawak lot linking, Farmer/Buyer/Veg autosearch & keyboard shortcuts.',
      icon: 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z',
    },
    {
      route: 'txn-history',
      perm: 'txn_edit',
      color: 'emerald',
      title: '3. Transactions History & Edit',
      desc: 'Search past entries by date, buyer, or Transaction ID. Edit items, deductions, or reprint bills anytime.',
      icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2',
    },
    {
      route: 'reports',
      perm: 'reports',
      color: 'amber',
      title: '4. Reports & Receipts',
      desc: 'Daily Farmer & Buyer receipts, Transaction bills, and Farmer-wise cumulative net purchase value reports.',
      icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
    },
    {
      route: 'ledgers',
      perm: 'ledgers',
      color: 'purple',
      title: '5. Account Ledger (Farmers, Buyers & Staff)',
      desc: 'Maintain Opening Balance, Advances, Payments Paid/Received, Staff Cash Ledger & Closing Balances.',
      icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    },
    {
      route: 'masters',
      perm: 'masters',
      color: 'rose',
      title: '6. Master Data',
      desc: 'Manage Farmers, Buyers, Vegetables (Qty / 10Kg rate rules), Hamali item-wise charges, CSV import & Users.',
      icon: 'M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10',
    },
    {
      route: 'accounts',
      perm: 'accounts',
      color: 'slate',
      title: '7. My Accounts & Settings',
      desc: 'Monthly Commission Earned, Firm Cashbook, Firm Details, and Database Backup / Restore.',
      icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z',
    },
  ].filter(c => hasPerm(user, c.perm));

  const showSummary = hasPerm(user, 'dashboard_summary') && !data.restricted;

  container.innerHTML = `
    ${showSummary ? `
    <div class="metrics-grid">
      <div class="metric-card">
        <div class="metric-label">Today's Gross Sales (${fmtDate(today)})</div>
        <div class="metric-value">${fmtINR(data.today_gross)}</div>
        <div class="metric-sub">${data.today_txn_count} transaction(s) today</div>
      </div>
      <div class="metric-card green">
        <div class="metric-label">Today's Commission</div>
        <div class="metric-value">${fmtINR(data.today_commission)}</div>
        <div class="metric-sub">Applied on Buyer receipts</div>
      </div>
      <div class="metric-card orange">
        <div class="metric-label">Total Farmer Payable</div>
        <div class="metric-value">${fmtINR(data.total_farmer_payable)}</div>
        <div class="metric-sub">Across ${data.farmer_count} active farmers</div>
      </div>
      <div class="metric-card purple">
        <div class="metric-label">Total Buyer Receivable</div>
        <div class="metric-value">${fmtINR(data.total_buyer_receivable)}</div>
        <div class="metric-sub">Across ${data.buyer_count} active buyers</div>
      </div>
    </div>
    ` : ''}

    <div class="dash-cards-grid">
      ${cards.map(c => `
        <button class="dash-card" data-route="${c.route}">
          <div class="dash-card-icon ${c.color}">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${c.icon}"/>
            </svg>
          </div>
          <div>
            <h3>${c.title}</h3>
            <p>${c.desc}</p>
          </div>
        </button>
      `).join('')}
    </div>

    ${showSummary ? `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Recent Transactions</div>
          <div class="card-subtitle">Latest mandi entries</div>
        </div>
        ${hasPerm(user, 'txn_entry') ? `<button class="btn btn-primary btn-sm" id="dashNewTxnBtn">+ New Transaction</button>` : ''}
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Txn ID</th>
              <th>Date</th>
              <th>Buyer</th>
              <th class="num">Gross (Ledger)</th>
              <th class="num">Commission</th>
              <th class="num">Buyer Receipt Total</th>
            </tr>
          </thead>
          <tbody>
            ${data.recent_txns.length === 0 ? `
              <tr><td colspan="6" style="text-align:center;color:#64748b;padding:24px;">No transactions recorded yet. Click "Transactions Entry" to start.</td></tr>
            ` : data.recent_txns.map(t => `
              <tr>
                <td><strong>${esc(t.txn_no)}</strong></td>
                <td>${fmtDate(t.txn_date)}</td>
                <td>${esc(t.buyer_name)}</td>
                <td class="num">${fmtINR(t.gross_amount)}</td>
                <td class="num">${fmtINR(t.total_commission)}</td>
                <td class="num"><strong>${fmtINR(t.grand_total)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
    ` : ''}
  `;

  container.querySelectorAll('.dash-card').forEach(btn => {
    btn.onclick = () => navigate(btn.dataset.route);
  });
  const newBtn = document.getElementById('dashNewTxnBtn');
  if (newBtn) newBtn.onclick = () => navigate('txn-entry');
}
