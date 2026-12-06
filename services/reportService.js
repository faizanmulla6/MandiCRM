const { round2 } = require('../utils');

function getDashboardStats(db, todayDate) {
  const todayTx = db.prepare(`
    SELECT
      COUNT(*) AS txn_count,
      COALESCE(SUM(gross_amount), 0) AS today_gross,
      COALESCE(SUM(total_commission), 0) AS today_commission,
      COALESCE(SUM(net_farmer_payable), 0) AS today_farmer_payable
    FROM transactions
    WHERE txn_date = ?
  `).get(todayDate);

  const farmerCount = db.prepare('SELECT COUNT(*) AS cnt FROM farmers WHERE active = 1').get().cnt;
  const buyerCount = db.prepare('SELECT COUNT(*) AS cnt FROM buyers WHERE active = 1').get().cnt;
  const vegCount = db.prepare('SELECT COUNT(*) AS cnt FROM vegetables WHERE active = 1').get().cnt;

  const recentTxns = db.prepare(`
    SELECT t.id, t.txn_no, t.txn_date, t.gross_amount, t.total_commission, t.grand_total,
           b.name AS buyer_name
    FROM transactions t
    JOIN buyers b ON b.id = t.buyer_id
    ORDER BY t.txn_date DESC, t.entry_seq DESC
    LIMIT 8
  `).all();

  return {
    today_txn_count: todayTx.txn_count,
    today_gross: round2(todayTx.today_gross),
    today_commission: round2(todayTx.today_commission),
    today_farmer_payable: round2(todayTx.today_farmer_payable),
    farmer_count: farmerCount,
    buyer_count: buyerCount,
    veg_count: vegCount,
    recent_txns: recentTxns,
  };
}

function getFarmerDayReceipts(db, dateOrRange, farmerId = null) {
  const fromDate = typeof dateOrRange === 'object' ? (dateOrRange.fromDate || dateOrRange.date) : dateOrRange;
  const toDate = typeof dateOrRange === 'object' ? (dateOrRange.toDate || fromDate) : dateOrRange;
  const where = ['t.txn_date >= ?', 't.txn_date <= ?'];
  const params = [fromDate, toDate];
  if (farmerId) {
    where.push('ti.farmer_id = ?');
    params.push(Number(farmerId));
  }

  const items = db.prepare(`
    SELECT
      ti.*,
      t.txn_no,
      t.txn_date,
      b.name AS buyer_name,
      f.name AS farmer_name,
      f.mobile_no AS farmer_mobile,
      f.village AS farmer_village,
      f.opening_balance AS farmer_opening_balance,
      v.name AS vegetable_name,
      COALESCE(NULLIF(ti.unit, ''), v.unit) AS vegetable_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN buyers b ON b.id = t.buyer_id
    JOIN farmers f ON f.id = ti.farmer_id
    JOIN vegetables v ON v.id = ti.vegetable_id
    WHERE ${where.join(' AND ')}
    ORDER BY f.name COLLATE NOCASE ASC, t.entry_seq ASC, ti.sl_no ASC
  `).all(...params);

  const dedWhere = ['t.txn_date >= ?', 't.txn_date <= ?'];
  const dedParams = [fromDate, toDate];
  if (farmerId) {
    dedWhere.push('tfd.farmer_id = ?');
    dedParams.push(Number(farmerId));
  }
  const dedRows = db.prepare(`
    SELECT tfd.farmer_id, SUM(tfd.hamali_amount) AS hamali, SUM(tfd.transport_amount) AS transport
    FROM transaction_farmer_deductions tfd
    JOIN transactions t ON t.id = tfd.transaction_id
    WHERE ${dedWhere.join(' AND ')}
    GROUP BY tfd.farmer_id
  `).all(...dedParams);
  const dedMap = new Map(dedRows.map(d => [d.farmer_id, d]));

  const grouped = new Map();
  for (const it of items) {
    if (!grouped.has(it.farmer_id)) {
      const ded = dedMap.get(it.farmer_id) || { hamali: 0, transport: 0 };

      const priorGross = db.prepare(`
        SELECT COALESCE(SUM(ti2.amount), 0) AS s, MAX(t2.txn_date) AS last_date
        FROM transaction_items ti2
        JOIN transactions t2 ON t2.id = ti2.transaction_id
        WHERE ti2.farmer_id = ? AND t2.txn_date < ?
      `).get(it.farmer_id, fromDate);
      const priorDed = db.prepare(`
        SELECT COALESCE(SUM(tfd2.hamali_amount + tfd2.transport_amount), 0) AS d
        FROM transaction_farmer_deductions tfd2
        JOIN transactions t2 ON t2.id = tfd2.transaction_id
        WHERE tfd2.farmer_id = ? AND t2.txn_date < ?
      `).get(it.farmer_id, fromDate);
      const priorPay = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) AS p
        FROM farmer_payments WHERE farmer_id = ? AND payment_date < ?
      `).get(it.farmer_id, fromDate);
      const todayPay = db.prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN payment_type = 'advance' THEN amount ELSE 0 END), 0) AS adv,
          COALESCE(SUM(CASE WHEN payment_type = 'payment' THEN amount ELSE 0 END), 0) AS paid
        FROM farmer_payments WHERE farmer_id = ? AND payment_date >= ? AND payment_date <= ?
      `).get(it.farmer_id, fromDate, toDate);

      const opBalance = round2((it.farmer_opening_balance || 0) + (priorGross?.s || 0) - (priorDed?.d || 0) - (priorPay?.p || 0));

      grouped.set(it.farmer_id, {
        farmer_id: it.farmer_id,
        farmer_name: it.farmer_name,
        farmer_mobile: it.farmer_mobile,
        farmer_village: it.farmer_village,
        date: fromDate,
        from_date: fromDate,
        to_date: toDate,
        op_balance: opBalance,
        advances_given: round2(todayPay?.adv || 0),
        payments_paid: round2(todayPay?.paid || 0),
        last_tr_date: priorGross?.last_date || '',
        items: [],
        total_bags: 0,
        total_qty: 0,
        gross_amount: 0,
        hamali_amount: round2(ded.hamali),
        transport_amount: round2(ded.transport),
        net_payable: 0,
        closing_balance: opBalance,
      });
    }
    const g = grouped.get(it.farmer_id);
    // Consolidate entries for same farmer, vegetable, rate, divisor, and unit on the same day
    const key = `${it.vegetable_id}|${it.rate}|${it.rate_divisor}|${it.vegetable_unit}`;
    if (!g._consolidated) g._consolidated = new Map();
    if (!g._consolidated.has(key)) {
      const consolidatedItem = { ...it, txn_nos: [it.txn_no] };
      g._consolidated.set(key, consolidatedItem);
      g.items.push(consolidatedItem);
    } else {
      const existing = g._consolidated.get(key);
      const prevExpr = existing.qty_expr || String(existing.qty);
      const nextExpr = it.qty_expr || String(it.qty);
      existing.qty_expr = `${prevExpr}+${nextExpr}`;
      existing.bags = round2(existing.bags + it.bags);
      existing.qty = round2(existing.qty + it.qty);
      existing.amount = round2(existing.amount + it.amount);
      if (!existing.txn_nos.includes(it.txn_no)) {
        existing.txn_nos.push(it.txn_no);
        existing.txn_no = existing.txn_nos.join(', ');
      }
    }
    g.total_bags = round2(g.total_bags + it.bags);
    g.total_qty = round2(g.total_qty + it.qty);
    g.gross_amount = round2(g.gross_amount + it.amount);
  }

  const receipts = [];
  for (const g of grouped.values()) {
    delete g._consolidated;
    // Deduct Hamali, Transport, and today's Advances (do NOT deduct Payments Paid)
    g.net_payable = round2(g.gross_amount - g.hamali_amount - g.transport_amount - g.advances_given);
    g.closing_balance = round2(g.op_balance + (g.gross_amount - g.hamali_amount - g.transport_amount) - g.advances_given - g.payments_paid);
    receipts.push(g);
  }
  return receipts;
}

function getBuyerDayReceipts(db, dateOrRange, buyerId = null) {
  const fromDate = typeof dateOrRange === 'object' ? (dateOrRange.fromDate || dateOrRange.date) : dateOrRange;
  const toDate = typeof dateOrRange === 'object' ? (dateOrRange.toDate || fromDate) : dateOrRange;
  const where = ['t.txn_date >= ?', 't.txn_date <= ?'];
  const params = [fromDate, toDate];
  if (buyerId) {
    where.push('COALESCE(ti.buyer_id, t.buyer_id) = ?');
    params.push(Number(buyerId));
  }

  const rows = db.prepare(`
    SELECT
      ti.*,
      COALESCE(NULLIF(ti.buyer_rate, 0), ti.rate) AS eff_rate,
      COALESCE(NULLIF(ti.buyer_amount, 0), ti.amount) AS eff_amount,
      COALESCE(ti.buyer_id, t.buyer_id) AS eff_buyer_id,
      t.txn_no,
      t.txn_date,
      t.commission_pct AS txn_comm_pct,
      b.name AS buyer_name,
      b.mobile_no AS buyer_mobile,
      b.address AS buyer_address,
      b.opening_balance AS buyer_opening_balance,
      v.name AS vegetable_name,
      COALESCE(NULLIF(ti.unit, ''), v.unit) AS vegetable_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN buyers b ON b.id = COALESCE(ti.buyer_id, t.buyer_id)
    JOIN vegetables v ON v.id = ti.vegetable_id
    WHERE ${where.join(' AND ')}
    ORDER BY b.name COLLATE NOCASE ASC, t.entry_seq ASC, ti.sl_no ASC
  `).all(...params);

  const grouped = new Map();
  for (const it of rows) {
    const bId = it.eff_buyer_id;
    if (!grouped.has(bId)) {
      const priorSales = db.prepare(`
        SELECT COALESCE(SUM(ti2.total_amount), 0) AS s, MAX(t2.txn_date) AS last_date
        FROM transaction_items ti2
        JOIN transactions t2 ON t2.id = ti2.transaction_id
        WHERE COALESCE(ti2.buyer_id, t2.buyer_id) = ? AND t2.txn_date < ?
      `).get(bId, fromDate);
      const totalReceipts = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) AS r FROM buyer_payments WHERE buyer_id = ? AND payment_date <= ?
      `).get(bId, toDate);
      const opBal = round2((it.buyer_opening_balance || 0) + (priorSales?.s || 0));
      const recAmt = round2(totalReceipts?.r || 0);

      grouped.set(bId, {
        buyer_id: bId,
        buyer_name: it.buyer_name,
        buyer_mobile: it.buyer_mobile,
        buyer_address: it.buyer_address,
        date: fromDate,
        from_date: fromDate,
        to_date: toDate,
        commission_pct: it.txn_comm_pct,
        op_balance: opBal,
        receipts_amount: recAmt,
        last_tr_date: priorSales?.last_date || '',
        txn_nos: [],
        items: [],
        _consolidated: new Map(),
        total_bags: 0,
        total_qty: 0,
        gross_amount: 0,
        total_commission: 0,
        grand_total: 0,
        net_balance: opBal,
      });
    }
    const g = grouped.get(bId);
    if (!g.txn_nos.includes(it.txn_no)) g.txn_nos.push(it.txn_no);

    // Consolidate entries for same buyer, vegetable, unit, and rate (irrespective of farmer)
    const key = `${it.vegetable_id}|${it.eff_rate}|${it.rate_divisor}|${it.vegetable_unit}`;
    if (!g._consolidated.has(key)) {
      const cItem = { ...it, rate: it.eff_rate, amount: it.eff_amount };
      g._consolidated.set(key, cItem);
      g.items.push(cItem);
    } else {
      const existing = g._consolidated.get(key);
      existing.bags = round2(existing.bags + it.bags);
      existing.qty = round2(existing.qty + it.qty);
      existing.amount = round2(existing.amount + it.eff_amount);
      existing.commission_amount = round2(existing.commission_amount + it.commission_amount);
      existing.total_amount = round2(existing.total_amount + it.total_amount);
    }

    g.total_bags = round2(g.total_bags + it.bags);
    g.total_qty = round2(g.total_qty + it.qty);
    g.gross_amount = round2(g.gross_amount + it.eff_amount);
    g.total_commission = round2(g.total_commission + it.commission_amount);
    g.grand_total = round2(g.grand_total + it.total_amount);
    g.net_balance = round2(g.op_balance + g.grand_total - g.receipts_amount);
  }

  return Array.from(grouped.values()).map(g => {
    delete g._consolidated;
    return g;
  });
}

function getFarmerCumulativeReport(db, { fromDate = '', toDate = '' } = {}) {
  const dateFilterTx = [];
  const paramsTx = [];
  if (fromDate) { dateFilterTx.push('t.txn_date >= ?'); paramsTx.push(fromDate); }
  if (toDate) { dateFilterTx.push('t.txn_date <= ?'); paramsTx.push(toDate); }
  const txWhere = dateFilterTx.length ? `WHERE ${dateFilterTx.join(' AND ')}` : '';

  const payFilter = [];
  const paramsPay = [];
  if (fromDate) { payFilter.push('payment_date >= ?'); paramsPay.push(fromDate); }
  if (toDate) { payFilter.push('payment_date <= ?'); paramsPay.push(toDate); }
  const payWhere = payFilter.length ? `WHERE ${payFilter.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT
      f.id AS farmer_id,
      f.name AS farmer_name,
      f.mobile_no,
      COALESCE(s.bags, 0) AS total_bags,
      COALESCE(s.gross_sales, 0) AS gross_sales,
      COALESCE(d.hamali, 0) AS total_hamali,
      COALESCE(d.transport, 0) AS total_transport,
      COALESCE(p.advances, 0) AS advances,
      COALESCE(p.payments, 0) AS payments_paid
    FROM farmers f
    LEFT JOIN (
      SELECT ti.farmer_id, SUM(ti.bags) AS bags, SUM(ti.amount) AS gross_sales
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      ${txWhere}
      GROUP BY ti.farmer_id
    ) s ON s.farmer_id = f.id
    LEFT JOIN (
      SELECT tfd.farmer_id, SUM(tfd.hamali_amount) AS hamali, SUM(tfd.transport_amount) AS transport
      FROM transaction_farmer_deductions tfd
      JOIN transactions t ON t.id = tfd.transaction_id
      ${txWhere}
      GROUP BY tfd.farmer_id
    ) d ON d.farmer_id = f.id
    LEFT JOIN (
      SELECT farmer_id,
        SUM(CASE WHEN payment_type = 'advance' THEN amount ELSE 0 END) AS advances,
        SUM(CASE WHEN payment_type = 'payment' THEN amount ELSE 0 END) AS payments
      FROM farmer_payments
      ${payWhere}
      GROUP BY farmer_id
    ) p ON p.farmer_id = f.id
    WHERE f.active = 1 OR s.gross_sales > 0 OR p.advances > 0 OR p.payments > 0
    ORDER BY f.name COLLATE NOCASE ASC
  `).all(...paramsTx, ...paramsTx, ...paramsPay);

  return rows.map(r => {
    const netPayable = round2(r.gross_sales - r.total_hamali - r.total_transport);
    return {
      ...r,
      total_bags: round2(r.total_bags),
      gross_sales: round2(r.gross_sales),
      total_hamali: round2(r.total_hamali),
      total_transport: round2(r.total_transport),
      net_payable: netPayable,
      advances: round2(r.advances),
      payments_paid: round2(r.payments_paid),
      period_balance: round2(netPayable - r.advances - r.payments_paid),
    };
  });
}

function getBuyerCumulativeReport(db, { fromDate = '', toDate = '' } = {}) {
  const dateFilterTx = [];
  const paramsTx = [];
  if (fromDate) { dateFilterTx.push('t.txn_date >= ?'); paramsTx.push(fromDate); }
  if (toDate) { dateFilterTx.push('t.txn_date <= ?'); paramsTx.push(toDate); }
  const txWhere = dateFilterTx.length ? `WHERE ${dateFilterTx.join(' AND ')}` : '';

  const payFilter = [];
  const paramsPay = [];
  if (fromDate) { payFilter.push('payment_date >= ?'); paramsPay.push(fromDate); }
  if (toDate) { payFilter.push('payment_date <= ?'); paramsPay.push(toDate); }
  const payWhere = payFilter.length ? `WHERE ${payFilter.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT
      b.id AS buyer_id,
      b.name AS buyer_name,
      b.mobile_no,
      COALESCE(s.bags, 0) AS total_bags,
      COALESCE(s.sale_without_comm, 0) AS sale_without_comm,
      COALESCE(s.commission_amount, 0) AS commission_amount,
      COALESCE(p.amount_received, 0) AS amount_received
    FROM buyers b
    LEFT JOIN (
      SELECT
        COALESCE(ti.buyer_id, t.buyer_id) AS buyer_id,
        SUM(ti.bags) AS bags,
        SUM(COALESCE(NULLIF(ti.buyer_amount, 0), ti.amount)) AS sale_without_comm,
        SUM(ti.commission_amount) AS commission_amount
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      ${txWhere}
      GROUP BY COALESCE(ti.buyer_id, t.buyer_id)
    ) s ON s.buyer_id = b.id
    LEFT JOIN (
      SELECT buyer_id, SUM(amount) AS amount_received
      FROM buyer_payments
      ${payWhere}
      GROUP BY buyer_id
    ) p ON p.buyer_id = b.id
    WHERE b.active = 1 OR s.sale_without_comm > 0 OR p.amount_received > 0
    ORDER BY b.name COLLATE NOCASE ASC
  `).all(...paramsTx, ...paramsPay);

  return rows.map(r => {
    const saleWithoutComm = round2(r.sale_without_comm);
    const comm = round2(r.commission_amount);
    const saleWithComm = round2(saleWithoutComm + comm);
    const received = round2(r.amount_received);
    return {
      ...r,
      total_bags: round2(r.total_bags),
      sale_without_comm: saleWithoutComm,
      commission_amount: comm,
      sale_with_comm: saleWithComm,
      amount_received: received,
      period_balance: round2(saleWithComm - received),
    };
  });
}

function getVegetableSummaryReport(db, { fromDate = '', toDate = '' } = {}) {
  const where = [];
  const params = [];
  if (fromDate) { where.push('t.txn_date >= ?'); params.push(fromDate); }
  if (toDate) { where.push('t.txn_date <= ?'); params.push(toDate); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  return db.prepare(`
    SELECT
      v.id AS vegetable_id,
      v.name AS vegetable_name,
      v.unit,
      COUNT(ti.id) AS lot_count,
      ROUND(COALESCE(SUM(ti.bags), 0), 2) AS total_bags,
      ROUND(COALESCE(SUM(ti.qty), 0), 2) AS total_qty,
      ROUND(COALESCE(SUM(ti.amount), 0), 2) AS gross_amount,
      ROUND(COALESCE(SUM(ti.commission_amount), 0), 2) AS commission_amount,
      ROUND(COALESCE(SUM(ti.hamali_amount), 0), 2) AS hamali_amount
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN vegetables v ON v.id = ti.vegetable_id
    ${whereSql}
    GROUP BY v.id
    ORDER BY gross_amount DESC
  `).all(...params);
}

function getMonthlyCommissionReport(db, year) {
  const y = String(year || new Date().getFullYear());
  const rows = db.prepare(`
    SELECT
      substr(txn_date, 1, 7) AS month,
      COUNT(*) AS txn_count,
      ROUND(COALESCE(SUM(total_bags), 0), 2) AS total_bags,
      ROUND(COALESCE(SUM(gross_amount), 0), 2) AS gross_sales,
      ROUND(COALESCE(SUM(total_commission), 0), 2) AS commission_earned,
      ROUND(COALESCE(SUM(total_hamali), 0), 2) AS total_hamali,
      ROUND(COALESCE(SUM(total_transport), 0), 2) AS total_transport,
      ROUND(COALESCE(SUM(net_farmer_payable), 0), 2) AS net_farmer_payable
    FROM transactions
    WHERE substr(txn_date, 1, 4) = ?
    GROUP BY substr(txn_date, 1, 7)
    ORDER BY month ASC
  `).all(y);

  const months = [
    '01', '02', '03', '04', '05', '06',
    '07', '08', '09', '10', '11', '12',
  ];
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const byMonth = new Map(rows.map(r => [r.month, r]));

  return months.map((m, idx) => {
    const key = `${y}-${m}`;
    const r = byMonth.get(key);
    return {
      month_key: key,
      month_name: monthNames[idx],
      txn_count: r ? r.txn_count : 0,
      total_bags: r ? r.total_bags : 0,
      gross_sales: r ? r.gross_sales : 0,
      commission_earned: r ? r.commission_earned : 0,
      total_hamali: r ? r.total_hamali : 0,
      total_transport: r ? r.total_transport : 0,
      net_farmer_payable: r ? r.net_farmer_payable : 0,
    };
  });
}

function getFirmCashbook(db, { fromDate = '', toDate = '' } = {}) {
  const entries = [];

  const bpWhere = [];
  const bpParams = [];
  if (fromDate) { bpWhere.push('bp.payment_date >= ?'); bpParams.push(fromDate); }
  if (toDate) { bpWhere.push('bp.payment_date <= ?'); bpParams.push(toDate); }
  const bpSql = bpWhere.length ? `WHERE ${bpWhere.join(' AND ')}` : '';

  const bpRows = db.prepare(`
    SELECT bp.payment_date AS date, bp.reference_no AS ref, b.name AS party, bp.amount, bp.mode
    FROM buyer_payments bp
    JOIN buyers b ON b.id = bp.buyer_id
    ${bpSql}
  `).all(...bpParams);

  for (const bp of bpRows) {
    entries.push({
      date: bp.date,
      category: 'Buyer Receipt',
      ref: bp.ref || 'BP',
      description: `Received from ${bp.party} (${bp.mode})`,
      inflow: round2(bp.amount),
      outflow: 0,
    });
  }

  const fpWhere = [];
  const fpParams = [];
  if (fromDate) { fpWhere.push('fp.payment_date >= ?'); fpParams.push(fromDate); }
  if (toDate) { fpWhere.push('fp.payment_date <= ?'); fpParams.push(toDate); }
  const fpSql = fpWhere.length ? `WHERE ${fpWhere.join(' AND ')}` : '';

  const fpRows = db.prepare(`
    SELECT fp.payment_date AS date, fp.reference_no AS ref, f.name AS party, fp.amount, fp.payment_type, fp.mode
    FROM farmer_payments fp
    JOIN farmers f ON f.id = fp.farmer_id
    ${fpSql}
  `).all(...fpParams);

  for (const fp of fpRows) {
    entries.push({
      date: fp.date,
      category: fp.payment_type === 'advance' ? 'Farmer Advance' : 'Farmer Payment',
      ref: fp.ref || 'FP',
      description: `Paid to ${fp.party} (${fp.mode})`,
      inflow: 0,
      outflow: round2(fp.amount),
    });
  }

  entries.sort((a, b) => b.date.localeCompare(a.date));
  let totalIn = 0;
  let totalOut = 0;
  for (const e of entries) {
    totalIn = round2(totalIn + e.inflow);
    totalOut = round2(totalOut + e.outflow);
  }
  return {
    entries,
    total_inflow: totalIn,
    total_outflow: totalOut,
    net_cash: round2(totalIn - totalOut),
  };
}

function getActualProfitReport(db, { fromDate = '', toDate = '' } = {}) {
  const where = [];
  const params = [];
  if (fromDate) { where.push('t.txn_date >= ?'); params.push(fromDate); }
  if (toDate) { where.push('t.txn_date <= ?'); params.push(toDate); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT
      t.txn_date AS date,
      COUNT(DISTINCT t.id) AS txn_count,
      COALESCE(SUM(COALESCE(NULLIF(ti.buyer_amount, 0), ti.amount)), 0) AS buyer_sale_wo_comm,
      COALESCE(SUM(ti.amount), 0) AS farmer_gross
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    ${whereSql}
    GROUP BY t.txn_date
    ORDER BY t.txn_date DESC
  `).all(...params);

  let totBuyer = 0;
  let totFarmer = 0;
  let totFarmer92 = 0;
  let totProfit = 0;
  let totTxns = 0;

  const days = rows.map(r => {
    const buyerSale = round2(r.buyer_sale_wo_comm);
    const farmerGross = round2(r.farmer_gross);
    const farmer92 = round2(farmerGross * 0.92);
    const profit = round2(buyerSale - farmer92);

    totBuyer = round2(totBuyer + buyerSale);
    totFarmer = round2(totFarmer + farmerGross);
    totFarmer92 = round2(totFarmer92 + farmer92);
    totProfit = round2(totProfit + profit);
    totTxns += r.txn_count;

    return {
      date: r.date,
      txn_count: r.txn_count,
      buyer_sale_wo_comm: buyerSale,
      farmer_gross: farmerGross,
      farmer_92: farmer92,
      actual_profit: profit,
    };
  });

  return {
    days,
    summary: {
      total_txns: totTxns,
      total_buyer_sale_wo_comm: totBuyer,
      total_farmer_gross: totFarmer,
      total_farmer_92: totFarmer92,
      total_actual_profit: totProfit,
    },
  };
}

module.exports = {
  getDashboardStats,
  getFarmerDayReceipts,
  getBuyerDayReceipts,
  getFarmerCumulativeReport,
  getBuyerCumulativeReport,
  getVegetableSummaryReport,
  getMonthlyCommissionReport,
  getFirmCashbook,
  getActualProfitReport,
};
