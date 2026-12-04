const { round2 } = require('../utils');

/**
 * Computes Farmer Account Ledgers dynamically from opening_balance,
 * transaction_items, transaction_farmer_deductions, and farmer_payments.
 */
function getFarmerLedgers(db, { search = '', activeOnly = false } = {}) {
  const where = [];
  const params = [];
  if (activeOnly) {
    where.push('f.active = 1');
  }
  if (search) {
    where.push('(f.name LIKE ? OR f.mobile_no LIKE ? OR f.village LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT
      f.id,
      f.name,
      f.mobile_no,
      f.village,
      f.opening_balance,
      f.active,
      COALESCE(sales.gross_sales, 0) AS gross_sales,
      COALESCE(ded.total_hamali, 0) AS total_hamali,
      COALESCE(ded.total_transport, 0) AS total_transport,
      COALESCE(pay.advances, 0) AS advances,
      COALESCE(pay.payment_paid, 0) AS payment_paid
    FROM farmers f
    LEFT JOIN (
      SELECT farmer_id, SUM(amount) AS gross_sales
      FROM transaction_items
      GROUP BY farmer_id
    ) sales ON sales.farmer_id = f.id
    LEFT JOIN (
      SELECT farmer_id, SUM(hamali_amount) AS total_hamali, SUM(transport_amount) AS total_transport
      FROM transaction_farmer_deductions
      GROUP BY farmer_id
    ) ded ON ded.farmer_id = f.id
    LEFT JOIN (
      SELECT
        farmer_id,
        SUM(CASE WHEN payment_type = 'advance' THEN amount ELSE 0 END) AS advances,
        SUM(CASE WHEN payment_type = 'payment' THEN amount ELSE 0 END) AS payment_paid
      FROM farmer_payments
      GROUP BY farmer_id
    ) pay ON pay.farmer_id = f.id
    ${whereSql}
    ORDER BY f.name COLLATE NOCASE ASC
  `).all(...params);

  return rows.map(r => {
    const netPurchaseValue = round2(r.gross_sales - r.total_hamali - r.total_transport);
    const closingBalance = round2(r.opening_balance + netPurchaseValue - r.advances - r.payment_paid);
    return {
      ...r,
      opening_balance: round2(r.opening_balance),
      gross_sales: round2(r.gross_sales),
      total_hamali: round2(r.total_hamali),
      total_transport: round2(r.total_transport),
      net_purchase_value: netPurchaseValue,
      advances: round2(r.advances),
      payment_paid: round2(r.payment_paid),
      closing_balance: closingBalance,
    };
  });
}

/**
 * Farmer Ledger Statement (1 row per Date):
 * Date, Opening Bal, Gross Purchase, Hamali, Transport, Net Payable, Paid / Adv (-), Balance
 * Also builds Particulars with vegetable item details (shown in view mode, hidden in print).
 * STRICT PRIVACY: No Buyer names or details are included.
 */
function getFarmerStatement(db, farmerId, { fromDate = '', toDate = '' } = {}) {
  const farmer = db.prepare('SELECT * FROM farmers WHERE id = ?').get(farmerId);
  if (!farmer) return null;

  let broughtForward = round2(farmer.opening_balance);
  const byDate = new Map();

  function ensureDate(dt) {
    if (!byDate.has(dt)) {
      byDate.set(dt, {
        date: dt,
        gross_purchase: 0,
        hamali: 0,
        transport: 0,
        net_payable: 0,
        paid_adv: 0,
        particulars: [],
      });
    }
    return byDate.get(dt);
  }

  const itemRows = db.prepare(`
    SELECT
      t.txn_date,
      v.name AS vegetable_name,
      v.unit AS vegetable_unit,
      ti.bags,
      ti.qty,
      ti.rate,
      ti.rate_divisor,
      ti.amount
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN vegetables v ON v.id = ti.vegetable_id
    WHERE ti.farmer_id = ?
    ORDER BY t.txn_date ASC, t.entry_seq ASC, ti.sl_no ASC
  `).all(farmerId);

  for (const r of itemRows) {
    if (fromDate && r.txn_date < fromDate) {
      broughtForward = round2(broughtForward + r.amount);
      continue;
    }
    if (toDate && r.txn_date > toDate) continue;
    const g = ensureDate(r.txn_date);
    g.gross_purchase = round2(g.gross_purchase + r.amount);
    const rateUnit = r.rate_divisor === 10 ? '/10Kg' : (r.rate_divisor > 1 ? `/${r.rate_divisor}Kg` : '');
    g.particulars.push(`${r.vegetable_name} (${r.bags} bags, ${r.qty} ${r.vegetable_unit} @ ₹${round2(r.rate)}${rateUnit} = ₹${round2(r.amount)})`);
  }

  const dedRows = db.prepare(`
    SELECT t.txn_date, tfd.hamali_amount, tfd.transport_amount
    FROM transaction_farmer_deductions tfd
    JOIN transactions t ON t.id = tfd.transaction_id
    WHERE tfd.farmer_id = ?
  `).all(farmerId);

  for (const d of dedRows) {
    if (fromDate && d.txn_date < fromDate) {
      broughtForward = round2(broughtForward - d.hamali_amount - d.transport_amount);
      continue;
    }
    if (toDate && d.txn_date > toDate) continue;
    const g = ensureDate(d.txn_date);
    g.hamali = round2(g.hamali + d.hamali_amount);
    g.transport = round2(g.transport + d.transport_amount);
  }

  const payRows = db.prepare(`
    SELECT payment_date, payment_type, amount, mode, notes
    FROM farmer_payments
    WHERE farmer_id = ?
    ORDER BY payment_date ASC, id ASC
  `).all(farmerId);

  for (const p of payRows) {
    if (fromDate && p.payment_date < fromDate) {
      broughtForward = round2(broughtForward - p.amount);
      continue;
    }
    if (toDate && p.payment_date > toDate) continue;
    const g = ensureDate(p.payment_date);
    g.paid_adv = round2(g.paid_adv + p.amount);
    g.particulars.push(`${p.payment_type === 'advance' ? 'Advance' : 'Paid'} ₹${round2(p.amount)} (${p.mode})${p.notes ? ' - ' + p.notes : ''}`);
  }

  const dates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  let running = broughtForward;
  const entries = dates.map(dt => {
    const g = byDate.get(dt);
    const openingBal = running;
    const netPayable = round2(g.gross_purchase - g.hamali - g.transport);
    const closingBal = round2(openingBal + netPayable - g.paid_adv);
    running = closingBal;
    return {
      date: dt,
      opening_bal: openingBal,
      gross_purchase: g.gross_purchase,
      hamali: g.hamali,
      transport: g.transport,
      net_payable: netPayable,
      paid_adv: g.paid_adv,
      balance: closingBal,
      description: g.particulars.join('; '),
    };
  });

  return {
    farmer,
    brought_forward: broughtForward,
    closing_balance: running,
    entries,
  };
}

/**
 * Buyer Account Ledger:
 * Bill amounts INCLUDE commission.
 * Closing Balance = Opening Balance + Sale (With Commission) - Amount Received.
 */
function getBuyerLedgers(db, { search = '', activeOnly = false } = {}) {
  const where = [];
  const params = [];
  if (activeOnly) {
    where.push('b.active = 1');
  }
  if (search) {
    where.push('(b.name LIKE ? OR b.mobile_no LIKE ? OR b.address LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT
      b.id,
      b.name,
      b.mobile_no,
      b.address,
      b.opening_balance,
      b.active,
      COALESCE(tx.credit_amount, 0) AS credit_amount,
      COALESCE(tx.total_commission_cash, 0) AS total_commission_cash,
      COALESCE(pay.amount_received, 0) AS amount_received
    FROM buyers b
    LEFT JOIN (
      SELECT
        COALESCE(ti.buyer_id, t.buyer_id) AS buyer_id,
        SUM(COALESCE(NULLIF(ti.buyer_amount, 0), ti.amount)) AS credit_amount,
        SUM(ti.commission_amount) AS total_commission_cash
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      GROUP BY COALESCE(ti.buyer_id, t.buyer_id)
    ) tx ON tx.buyer_id = b.id
    LEFT JOIN (
      SELECT buyer_id, SUM(amount) AS amount_received
      FROM buyer_payments
      GROUP BY buyer_id
    ) pay ON pay.buyer_id = b.id
    ${whereSql}
    ORDER BY b.name COLLATE NOCASE ASC
  `).all(...params);

  return rows.map(r => {
    const saleWithoutComm = round2(r.credit_amount);
    const totalComm = round2(r.total_commission_cash);
    const saleWithComm = round2(saleWithoutComm + totalComm);
    const closingBalance = round2(r.opening_balance + saleWithComm - r.amount_received);
    return {
      ...r,
      opening_balance: round2(r.opening_balance),
      credit_amount: saleWithComm,
      receipt_without_commission: saleWithoutComm,
      total_commission_cash: totalComm,
      sale_with_commission: saleWithComm,
      amount_received: round2(r.amount_received),
      closing_balance: closingBalance,
    };
  });
}

/**
 * Buyer Ledger Statement (1 row per Date):
 * Date, Opening Bal, Sale (w/o Comm), Commission, Sale (With Comm), Amount Received, Closing Balance
 * Also builds Particulars with vegetable item details (shown in view mode, hidden in print).
 * STRICT PRIVACY: No Farmer names or details are included.
 */
function getBuyerStatement(db, buyerId, { fromDate = '', toDate = '' } = {}) {
  const buyer = db.prepare('SELECT * FROM buyers WHERE id = ?').get(buyerId);
  if (!buyer) return null;

  let broughtForward = round2(buyer.opening_balance);
  const byDate = new Map();

  function ensureDate(dt) {
    if (!byDate.has(dt)) {
      byDate.set(dt, {
        date: dt,
        sale_wo_comm: 0,
        commission: 0,
        sale_with_comm: 0,
        amount_received: 0,
        particulars: [],
      });
    }
    return byDate.get(dt);
  }

  const itemRows = db.prepare(`
    SELECT
      t.txn_date,
      v.name AS vegetable_name,
      v.unit AS vegetable_unit,
      ti.bags,
      ti.qty,
      COALESCE(NULLIF(ti.buyer_rate, 0), ti.rate) AS rate,
      ti.rate_divisor,
      COALESCE(NULLIF(ti.buyer_amount, 0), ti.amount) AS amount,
      ti.commission_amount
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN vegetables v ON v.id = ti.vegetable_id
    WHERE COALESCE(ti.buyer_id, t.buyer_id) = ?
    ORDER BY t.txn_date ASC, t.entry_seq ASC, ti.sl_no ASC
  `).all(buyerId);

  for (const r of itemRows) {
    const withComm = round2(r.amount + r.commission_amount);
    if (fromDate && r.txn_date < fromDate) {
      broughtForward = round2(broughtForward + withComm);
      continue;
    }
    if (toDate && r.txn_date > toDate) continue;
    const g = ensureDate(r.txn_date);
    g.sale_wo_comm = round2(g.sale_wo_comm + r.amount);
    g.commission = round2(g.commission + r.commission_amount);
    g.sale_with_comm = round2(g.sale_with_comm + withComm);
    const rateUnit = r.rate_divisor === 10 ? '/10Kg' : (r.rate_divisor > 1 ? `/${r.rate_divisor}Kg` : '');
    g.particulars.push(`${r.vegetable_name} (${r.bags} bags, ${r.qty} ${r.vegetable_unit} @ ₹${round2(r.rate)}${rateUnit} = ₹${round2(r.amount)})`);
  }

  const payRows = db.prepare(`
    SELECT payment_date, amount, mode, notes
    FROM buyer_payments
    WHERE buyer_id = ?
    ORDER BY payment_date ASC, id ASC
  `).all(buyerId);

  for (const p of payRows) {
    if (fromDate && p.payment_date < fromDate) {
      broughtForward = round2(broughtForward - p.amount);
      continue;
    }
    if (toDate && p.payment_date > toDate) continue;
    const g = ensureDate(p.payment_date);
    g.amount_received = round2(g.amount_received + p.amount);
    g.particulars.push(`Received ₹${round2(p.amount)} (${p.mode})${p.notes ? ' - ' + p.notes : ''}`);
  }

  const dates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  let running = broughtForward;
  const entries = dates.map(dt => {
    const g = byDate.get(dt);
    const openingBal = running;
    const closingBal = round2(openingBal + g.sale_with_comm - g.amount_received);
    running = closingBal;
    return {
      date: dt,
      opening_bal: openingBal,
      sale_wo_comm: g.sale_wo_comm,
      commission: g.commission,
      sale_with_comm: g.sale_with_comm,
      amount_received: g.amount_received,
      closing_balance: closingBal,
      description: g.particulars.join('; '),
    };
  });

  return {
    buyer,
    brought_forward: broughtForward,
    closing_balance: running,
    entries,
  };
}

module.exports = {
  getFarmerLedgers,
  getFarmerStatement,
  getBuyerLedgers,
  getBuyerStatement,
};
