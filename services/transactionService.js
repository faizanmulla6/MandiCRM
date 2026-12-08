const { round2, parseQtyExpression } = require('../utils');

function getHamaliRuleMap(db) {
  const rows = db.prepare('SELECT * FROM hamali_rates WHERE active = 1').all();
  let defaultRule = { charge_type: 'per_bag', rate: 0 };
  const byVeg = new Map();
  for (const r of rows) {
    if (r.vegetable_id === null) {
      defaultRule = r;
    } else {
      byVeg.set(r.vegetable_id, r);
    }
  }
  return { defaultRule, byVeg };
}

function calcHamaliForRow(rule, bags, qty) {
  if (!rule || !rule.rate) return 0;
  const r = Number(rule.rate) || 0;
  switch (rule.charge_type) {
    case 'per_bag':
      return round2((Number(bags) || 0) * r);
    case 'per_qty':
      return round2((Number(qty) || 0) * r);
    case 'per_10kg':
      return round2(((Number(qty) || 0) / 10) * r);
    case 'fixed':
      return round2(r);
    default:
      return round2((Number(bags) || 0) * r);
  }
}

function generateTxnNo(db, txnDate) {
  const row = db.prepare('SELECT COALESCE(MAX(entry_seq), 0) AS max_seq FROM transactions WHERE txn_date = ?').get(txnDate);
  const seq = (row ? row.max_seq : 0) + 1;
  const compactDate = txnDate.replace(/-/g, '');
  const txnNo = `TXN-${compactDate}-${String(seq).padStart(3, '0')}`;
  return { txnNo, entrySeq: seq };
}

function syncCashBusinessPayments(db, txnNo, txnDate, items, userId, cashHandledBy = '') {
  db.prepare("DELETE FROM buyer_payments WHERE reference_no = ? AND notes = 'Auto-received (Cash Business)'").run(txnNo);
  const cashBuyers = db.prepare("SELECT id FROM buyers WHERE LOWER(name) = 'cash business'").all();
  if (cashBuyers.length === 0) return;
  const cashBuyerIds = new Set(cashBuyers.map(b => b.id));

  let defaultPerson = String(cashHandledBy || '').trim();
  if (!defaultPerson && userId) {
    const u = db.prepare('SELECT full_name, username FROM users WHERE id = ?').get(userId);
    if (u) defaultPerson = u.full_name || u.username || '';
  }

  // Group Cash Business amounts by (buyer_id, staff_name) so per-row staff tracking goes to each staff's ledger
  const byStaff = new Map();
  for (const it of items) {
    if (cashBuyerIds.has(Number(it.buyer_id))) {
      const staff = String(it.staff_name || '').trim() || defaultPerson;
      const key = `${it.buyer_id}::${staff.toLowerCase()}`;
      const prev = byStaff.get(key) || { buyer_id: Number(it.buyer_id), staff_name: staff, total: 0 };
      prev.total = round2(prev.total + Number(it.total_amount));
      byStaff.set(key, prev);
    }
  }

  const ins = db.prepare(`
    INSERT INTO buyer_payments (payment_date, buyer_id, amount, mode, reference_no, notes, handled_by, created_by)
    VALUES (?, ?, ?, 'Cash', ?, 'Auto-received (Cash Business)', ?, ?)
  `);
  for (const entry of byStaff.values()) {
    if (entry.total > 0) {
      ins.run(txnDate, entry.buyer_id, entry.total, txnNo, entry.staff_name, userId || null);
    }
  }
}

function prepareTransactionData(db, payload) {
  const txnDate = String(payload.txn_date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txnDate)) {
    throw new Error('Valid transaction date (YYYY-MM-DD) is required.');
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const validItems = rawItems.filter(it => it && (it.farmer_id || it.vegetable_id || Number(it.qty) > 0 || Number(it.rate) > 0 || Number(it.buyer_rate) > 0));
  if (validItems.length === 0) {
    throw new Error('Please enter at least one transaction row.');
  }

  const firm = db.prepare('SELECT default_commission_pct FROM firm_settings WHERE id = 1').get();
  const defaultComm = payload.commission_pct !== undefined && payload.commission_pct !== '' && payload.commission_pct !== null
    ? Math.max(0, Number(payload.commission_pct))
    : (firm && firm.default_commission_pct !== undefined && firm.default_commission_pct !== null ? Math.max(0, Number(firm.default_commission_pct)) : 8.0);

  const vegRows = db.prepare('SELECT * FROM vegetables').all();
  const vegMap = new Map(vegRows.map(v => [v.id, v]));
  const farmerIds = new Set(db.prepare('SELECT id FROM farmers').all().map(f => f.id));
  const buyerIds = new Set(db.prepare('SELECT id FROM buyers').all().map(b => b.id));
  const { defaultRule, byVeg } = getHamaliRuleMap(db);

  const computedItems = [];
  const farmerHamaliAuto = new Map();

  let totalBags = 0;
  let totalQty = 0;
  let farmerGrossAmount = 0;
  let buyerGrossAmount = 0;
  let totalCommission = 0;
  let grandTotal = 0;
  let headerBuyerId = payload.buyer_id ? Number(payload.buyer_id) : null;

  const ensurePendingMaster = (table, col, val, extraSql = '') => {
    const row = db.prepare(`SELECT id FROM ${table} WHERE LOWER(TRIM(${col})) = LOWER(?) LIMIT 1`).get(val);
    if (row) return row.id;
    const info = extraSql
      ? db.prepare(`INSERT INTO ${table} (${col}, ${extraSql.split('=')[0].trim()}) VALUES (?, ${extraSql.split('=')[1].trim()})`).run(val)
      : db.prepare(`INSERT INTO ${table} (${col}) VALUES (?)`).run(val);
    return Number(info.lastInsertRowid);
  };

  validItems.forEach((it, idx) => {
    let farmerId = Number(it.farmer_id);
    let buyerId = Number(it.buyer_id || headerBuyerId);
    let vegetableId = Number(it.vegetable_id);

    if (!farmerIds.has(farmerId)) {
      farmerId = ensurePendingMaster('farmers', 'name', 'Pending Farmer');
      farmerIds.add(farmerId);
    }
    if (!buyerIds.has(buyerId)) {
      buyerId = ensurePendingMaster('buyers', 'name', 'Pending Buyer');
      buyerIds.add(buyerId);
    }
    if (!headerBuyerId) headerBuyerId = buyerId;

    let veg = vegMap.get(vegetableId);
    if (!veg) {
      vegetableId = ensurePendingMaster('vegetables', 'name', 'Pending Vegetable', "unit = 'Qty'");
      veg = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(vegetableId);
      vegMap.set(vegetableId, veg);
    }

    const bags = round2(Number(it.bags) || 0);
    const effUnit = it.unit && ['Qty', 'Kg', 'Khandit', 'Dozen', 'Lump'].includes(it.unit) ? it.unit : veg.unit;
    const defaultDivisor = effUnit === 'Kg' ? 10 : 1;
    const divisor = (it.rate_divisor !== undefined && it.rate_divisor !== '' && Number(it.rate_divisor) > 0)
      ? Number(it.rate_divisor)
      : (effUnit === veg.unit ? (Number(veg.rate_divisor) || defaultDivisor) : defaultDivisor);

    const parsedQty = parseQtyExpression(it.qty_expr || it.qty);
    let qty = parsedQty.qty;
    let qtyExpr = parsedQty.qtyExpr;
    if (qty <= 0 && (effUnit === 'Qty' || effUnit === 'Khandit' || effUnit === 'Lump') && bags > 0) {
      qty = bags;
      qtyExpr = '';
    }
    const rate = round2(Number(it.rate) || 0);
    const hasBuyerRate = it.buyer_rate !== undefined && it.buyer_rate !== null && it.buyer_rate !== '' && Number(it.buyer_rate) > 0;
    const buyerRate = hasBuyerRate ? round2(Number(it.buyer_rate)) : null;

    if (qty < 0) {
      throw new Error(`Row ${idx + 1}: Quantity cannot be negative.`);
    }
    if (rate < 0 || (buyerRate !== null && buyerRate < 0)) {
      throw new Error(`Row ${idx + 1}: Rate cannot be negative.`);
    }

    // Farmer uses main rate; Buyer uses buyer_rate if entered, else main rate
    const amount = round2((qty / divisor) * rate);
    const effBuyerRate = buyerRate !== null ? buyerRate : rate;
    const buyerAmount = round2((qty / divisor) * effBuyerRate);

    const commPct = it.commission_pct !== undefined && it.commission_pct !== '' && it.commission_pct !== null
      ? Math.max(0, Number(it.commission_pct))
      : defaultComm;
    const commAmt = commPct === 0 ? 0 : round2(buyerAmount * (commPct / 100));
    const totalAmt = round2(buyerAmount + commAmt);

    const rule = byVeg.get(vegetableId) || defaultRule;
    const hamaliAmt = it.hamali_amount !== undefined && it.hamali_amount !== '' && it.hamali_amount !== null
      ? round2(Number(it.hamali_amount))
      : calcHamaliForRow(rule, bags, qty);

    totalBags = round2(totalBags + bags);
    totalQty = round2(totalQty + qty);
    farmerGrossAmount = round2(farmerGrossAmount + amount);
    buyerGrossAmount = round2(buyerGrossAmount + buyerAmount);
    totalCommission = round2(totalCommission + commAmt);
    grandTotal = round2(grandTotal + totalAmt);

    farmerHamaliAuto.set(farmerId, round2((farmerHamaliAuto.get(farmerId) || 0) + hamaliAmt));

    computedItems.push({
      sl_no: idx + 1,
      farmer_id: farmerId,
      buyer_id: buyerId,
      aawak_item_id: it.aawak_item_id ? Number(it.aawak_item_id) : null,
      vegetable_id: vegetableId,
      bags,
      qty,
      qty_expr: qtyExpr,
      rate,
      buyer_rate: buyerRate,
      unit: effUnit,
      rate_divisor: divisor,
      amount,
      buyer_amount: buyerAmount,
      commission_pct: commPct,
      commission_amount: commAmt,
      total_amount: totalAmt,
      hamali_rate: rule ? Number(rule.rate) || 0 : 0,
      hamali_amount: hamaliAmt,
      staff_name: String(it.staff_name || '').trim(),
      stock_type: ['shillak', 'fresh'].includes(String(it.stock_type || '').toLowerCase()) ? String(it.stock_type).toLowerCase() : '',
    });
  });

  const dedInputMap = new Map();
  if (Array.isArray(payload.farmer_deductions)) {
    for (const d of payload.farmer_deductions) {
      if (d && d.farmer_id) {
        dedInputMap.set(Number(d.farmer_id), d);
      }
    }
  }

  const farmerDeductions = [];
  let totalHamali = 0;
  let totalTransport = 0;

  for (const [farmerId, autoHamali] of farmerHamaliAuto.entries()) {
    const override = dedInputMap.get(farmerId);
    const hamaliAmt = override && override.hamali_amount !== undefined && override.hamali_amount !== ''
      ? round2(Number(override.hamali_amount))
      : autoHamali;
    const transportAmt = override && override.transport_amount !== undefined && override.transport_amount !== ''
      ? round2(Number(override.transport_amount))
      : 0;
    const advanceAmt = override && override.advance_amount !== undefined && override.advance_amount !== ''
      ? Math.max(0, round2(Number(override.advance_amount)))
      : 0;
    const advancePaidBy = override && override.advance_paid_by ? String(override.advance_paid_by).trim() : '';
    const notes = override && override.notes ? String(override.notes) : '';

    totalHamali = round2(totalHamali + hamaliAmt);
    totalTransport = round2(totalTransport + transportAmt);
    farmerDeductions.push({
      farmer_id: farmerId,
      hamali_amount: hamaliAmt,
      transport_amount: transportAmt,
      advance_amount: advanceAmt,
      advance_paid_by: advancePaidBy,
      notes,
    });
  }

  const netFarmerPayable = round2(farmerGrossAmount - totalHamali - totalTransport);

  return {
    txnDate,
    buyerId: computedItems[0].buyer_id,
    commissionPct: defaultComm,
    totalBags,
    totalQty,
    grossAmount: buyerGrossAmount,
    totalCommission,
    grandTotal,
    totalHamali,
    totalTransport,
    netFarmerPayable,
    notes: String(payload.notes || ''),
    items: computedItems,
    farmerDeductions,
  };
}

function autoLinkAawakItems(db, items, txnDate = '') {
  const lots = db.prepare(`
    SELECT ai.id, ai.farmer_id, ai.vegetable_id, ae.aawak_date,
           ROUND(ai.bags - COALESCE(sold.s, 0) - COALESCE(adj.a, 0), 2) AS pending_bags
    FROM aawak_items ai
    JOIN aawak_entries ae ON ae.id = ai.aawak_id
    LEFT JOIN (
      SELECT aawak_item_id, SUM(bags) AS s FROM (
        SELECT aawak_item_id, bags FROM transaction_aawak_allocations
        UNION ALL
        SELECT ti.aawak_item_id, ti.bags
        FROM transaction_items ti
        WHERE ti.aawak_item_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM transaction_aawak_allocations taa WHERE taa.transaction_item_id = ti.id)
      )
      GROUP BY aawak_item_id
    ) sold ON sold.aawak_item_id = ai.id
    LEFT JOIN (
      SELECT aawak_item_id, SUM(bags) AS a FROM stock_adjustments WHERE aawak_item_id IS NOT NULL GROUP BY aawak_item_id
    ) adj ON adj.aawak_item_id = ai.id
    WHERE (ai.bags - COALESCE(sold.s, 0) - COALESCE(adj.a, 0)) > 0
    ORDER BY ae.aawak_date ASC, ae.entry_seq ASC, ai.id ASC
  `).all();

  const byKey = new Map();
  const byId = new Map();
  for (const l of lots) {
    const k = `${l.farmer_id}::${l.vegetable_id}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(l);
    byId.set(l.id, l);
  }

  const prioritizeCandidates = (candidates, stockType) => {
    if (!txnDate || !stockType) return candidates;
    if (stockType === 'shillak') {
      // Shillak (old stock): prioritize arrival dates strictly before txnDate, then fallback
      return [
        ...candidates.filter(c => String(c.aawak_date || '') < txnDate),
        ...candidates.filter(c => String(c.aawak_date || '') >= txnDate),
      ];
    }
    if (stockType === 'fresh') {
      // Fresh stock: prioritize arrival dates on/after txnDate, then fallback to older stock
      return [
        ...candidates.filter(c => String(c.aawak_date || '') >= txnDate),
        ...candidates.filter(c => String(c.aawak_date || '') < txnDate),
      ];
    }
    return candidates;
  };

  const allocateFromCandidates = (it, candidates, startRemaining) => {
    let remaining = startRemaining;
    const ordered = prioritizeCandidates(candidates, it.stock_type);
    for (const c of ordered) {
      if (remaining <= 0) break;
      if (c.pending_bags > 0) {
        const take = round2(Math.min(remaining, c.pending_bags));
        if (take > 0) {
          if (!it.aawak_item_id) it.aawak_item_id = c.id;
          it._aawak_allocations.push({ aawak_item_id: c.id, bags: take });
          c.pending_bags = round2(c.pending_bags - take);
          remaining = round2(remaining - take);
        }
      }
    }
    return remaining;
  };

  // Pass 1: Respect explicit aawak_item_id selections first (e.g. loaded via Load Pending Aawak)
  for (const it of items) {
    it._aawak_allocations = [];
    if (it.aawak_item_id) {
      let remaining = round2(Number(it.bags) || 0);
      const explicitLot = byId.get(it.aawak_item_id);
      if (explicitLot && explicitLot.pending_bags > 0 && remaining > 0) {
        const take = round2(Math.min(remaining, explicitLot.pending_bags));
        it._aawak_allocations.push({ aawak_item_id: explicitLot.id, bags: take });
        explicitLot.pending_bags = round2(explicitLot.pending_bags - take);
        remaining = round2(remaining - take);
      }
      if (remaining > 0) {
        const candidates = byKey.get(`${it.farmer_id}::${it.vegetable_id}`) || [];
        allocateFromCandidates(it, candidates, remaining);
      }
    }
  }

  // Pass 2: Priority-ordered auto-match for items without explicit aawak_item_id (Shillak -> old stock, Fresh -> today's stock, Default -> FIFO)
  for (const it of items) {
    if (!it.aawak_item_id && (Number(it.bags) || 0) > 0) {
      const candidates = byKey.get(`${it.farmer_id}::${it.vegetable_id}`) || [];
      allocateFromCandidates(it, candidates, round2(Number(it.bags) || 0));
    }
  }
}

function syncTransactionFarmerAdvances(db, txnNo, txnDate, farmerDeductions, userId, oldTxnNo = null) {
  db.prepare("DELETE FROM farmer_payments WHERE reference_no = ? AND notes = 'Advance at Transaction Entry'").run(txnNo);
  if (oldTxnNo && oldTxnNo !== txnNo) {
    db.prepare("DELETE FROM farmer_payments WHERE reference_no = ? AND notes = 'Advance at Transaction Entry'").run(oldTxnNo);
  }
  const insAdv = db.prepare(`
    INSERT INTO farmer_payments (payment_date, farmer_id, payment_type, amount, mode, reference_no, notes, handled_by, created_by)
    VALUES (?, ?, 'advance', ?, 'Cash', ?, 'Advance at Transaction Entry', ?, ?)
  `);
  for (const d of farmerDeductions) {
    if (Number(d.advance_amount) > 0) {
      insAdv.run(txnDate, d.farmer_id, round2(d.advance_amount), txnNo, String(d.advance_paid_by || '').trim(), userId || null);
    }
  }
}

function saveItemAllocations(db, txnId, txnItemId, item) {
  const allocs = Array.isArray(item._aawak_allocations) && item._aawak_allocations.length
    ? item._aawak_allocations
    : (item.aawak_item_id && Number(item.bags) > 0 ? [{ aawak_item_id: item.aawak_item_id, bags: round2(Number(item.bags)) }] : []);
  if (!allocs.length) return;
  const insAlloc = db.prepare(`
    INSERT INTO transaction_aawak_allocations (transaction_id, transaction_item_id, aawak_item_id, bags)
    VALUES (?, ?, ?, ?)
  `);
  for (const a of allocs) {
    if (a.aawak_item_id && a.bags > 0) {
      insAlloc.run(txnId, txnItemId, a.aawak_item_id, round2(a.bags));
    }
  }
}

function createTransaction(db, payload, userId) {
  const data = prepareTransactionData(db, payload);
  db.exec('BEGIN IMMEDIATE');
  try {
    const { txnNo, entrySeq } = generateTxnNo(db, data.txnDate);
    const res = db.prepare(`
      INSERT INTO transactions (
        txn_no, txn_date, entry_seq, buyer_id, commission_pct,
        total_bags, total_qty, gross_amount, total_commission, grand_total,
        total_hamali, total_transport, net_farmer_payable, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txnNo, data.txnDate, entrySeq, data.buyerId, data.commissionPct,
      data.totalBags, data.totalQty, data.grossAmount, data.totalCommission, data.grandTotal,
      data.totalHamali, data.totalTransport, data.netFarmerPayable, data.notes, userId || null
    );
    const txnId = Number(res.lastInsertRowid);

    autoLinkAawakItems(db, data.items, data.txnDate);

    const insItem = db.prepare(`
      INSERT INTO transaction_items (
        transaction_id, sl_no, farmer_id, buyer_id, aawak_item_id, vegetable_id,
        bags, qty, qty_expr, rate, buyer_rate, unit, rate_divisor, amount, buyer_amount,
        commission_pct, commission_amount, total_amount,
        hamali_rate, hamali_amount, staff_name, stock_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const it of data.items) {
      const itemRes = insItem.run(
        txnId, it.sl_no, it.farmer_id, it.buyer_id, it.aawak_item_id, it.vegetable_id,
        it.bags, it.qty, it.qty_expr, it.rate, it.buyer_rate, it.unit, it.rate_divisor, it.amount, it.buyer_amount,
        it.commission_pct, it.commission_amount, it.total_amount,
        it.hamali_rate, it.hamali_amount, it.staff_name, it.stock_type || ''
      );
      saveItemAllocations(db, txnId, Number(itemRes.lastInsertRowid), it);
    }

    const insDed = db.prepare(`
      INSERT INTO transaction_farmer_deductions (transaction_id, farmer_id, hamali_amount, transport_amount, advance_amount, advance_paid_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const d of data.farmerDeductions) {
      insDed.run(txnId, d.farmer_id, d.hamali_amount, d.transport_amount, d.advance_amount, d.advance_paid_by, d.notes);
    }

    syncCashBusinessPayments(db, txnNo, data.txnDate, data.items, userId, payload.cash_handled_by || '');
    syncTransactionFarmerAdvances(db, txnNo, data.txnDate, data.farmerDeductions, userId);

    db.exec('COMMIT');
    return getTransactionById(db, txnId);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function updateTransaction(db, txnId, payload, userId = null) {
  const existing = db.prepare('SELECT id, txn_no, txn_date, entry_seq, buyer_id FROM transactions WHERE id = ?').get(txnId);
  if (!existing) {
    throw new Error('Transaction not found.');
  }
  const data = prepareTransactionData(db, payload);

  db.exec('BEGIN IMMEDIATE');
  try {
    let txnNo = existing.txn_no;
    let entrySeq = existing.entry_seq;
    if (data.txnDate !== existing.txn_date) {
      const gen = generateTxnNo(db, data.txnDate);
      txnNo = gen.txnNo;
      entrySeq = gen.entrySeq;
    }

    db.prepare(`
      UPDATE transactions SET
        txn_no = ?, txn_date = ?, entry_seq = ?, buyer_id = ?, commission_pct = ?,
        total_bags = ?, total_qty = ?, gross_amount = ?, total_commission = ?, grand_total = ?,
        total_hamali = ?, total_transport = ?, net_farmer_payable = ?, notes = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      txnNo, data.txnDate, entrySeq, data.buyerId, data.commissionPct,
      data.totalBags, data.totalQty, data.grossAmount, data.totalCommission, data.grandTotal,
      data.totalHamali, data.totalTransport, data.netFarmerPayable, data.notes, txnId
    );

    db.prepare('DELETE FROM transaction_items WHERE transaction_id = ?').run(txnId);
    db.prepare('DELETE FROM transaction_farmer_deductions WHERE transaction_id = ?').run(txnId);

    autoLinkAawakItems(db, data.items, data.txnDate);

    const insItem = db.prepare(`
      INSERT INTO transaction_items (
        transaction_id, sl_no, farmer_id, buyer_id, aawak_item_id, vegetable_id,
        bags, qty, qty_expr, rate, buyer_rate, unit, rate_divisor, amount, buyer_amount,
        commission_pct, commission_amount, total_amount,
        hamali_rate, hamali_amount, staff_name, stock_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const it of data.items) {
      const itemRes = insItem.run(
        txnId, it.sl_no, it.farmer_id, it.buyer_id, it.aawak_item_id, it.vegetable_id,
        it.bags, it.qty, it.qty_expr, it.rate, it.buyer_rate, it.unit, it.rate_divisor, it.amount, it.buyer_amount,
        it.commission_pct, it.commission_amount, it.total_amount,
        it.hamali_rate, it.hamali_amount, it.staff_name, it.stock_type || ''
      );
      saveItemAllocations(db, txnId, Number(itemRes.lastInsertRowid), it);
    }

    const insDed = db.prepare(`
      INSERT INTO transaction_farmer_deductions (transaction_id, farmer_id, hamali_amount, transport_amount, advance_amount, advance_paid_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const d of data.farmerDeductions) {
      insDed.run(txnId, d.farmer_id, d.hamali_amount, d.transport_amount, d.advance_amount, d.advance_paid_by, d.notes);
    }

    if (txnNo !== existing.txn_no) {
      db.prepare("DELETE FROM buyer_payments WHERE reference_no = ? AND notes = 'Auto-received (Cash Business)'").run(existing.txn_no);
    }
    syncCashBusinessPayments(db, txnNo, data.txnDate, data.items, userId, payload.cash_handled_by || '');
    syncTransactionFarmerAdvances(db, txnNo, data.txnDate, data.farmerDeductions, userId, existing.txn_no);

    db.exec('COMMIT');
    return getTransactionById(db, txnId);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function getTransactionById(db, txnId) {
  const txn = db.prepare(`
    SELECT t.*, b.name AS buyer_name, b.mobile_no AS buyer_mobile, b.address AS buyer_address,
           b.opening_balance AS buyer_opening_balance
    FROM transactions t
    JOIN buyers b ON b.id = t.buyer_id
    WHERE t.id = ?
  `).get(txnId);
  if (!txn) return null;

  const items = db.prepare(`
    SELECT ti.*, f.name AS farmer_name, f.mobile_no AS farmer_mobile,
           COALESCE(ti.buyer_id, t.buyer_id) AS buyer_id,
           b.name AS buyer_name,
           v.name AS vegetable_name,
           COALESCE(NULLIF(ti.unit, ''), v.unit) AS vegetable_unit
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN farmers f ON f.id = ti.farmer_id
    JOIN buyers b ON b.id = COALESCE(ti.buyer_id, t.buyer_id)
    JOIN vegetables v ON v.id = ti.vegetable_id
    WHERE ti.transaction_id = ?
    ORDER BY ti.sl_no ASC
  `).all(txnId);

  const allocRows = db.prepare(`
    SELECT transaction_item_id, aawak_item_id, bags
    FROM transaction_aawak_allocations
    WHERE transaction_id = ?
  `).all(txnId);
  const allocMap = new Map();
  for (const al of allocRows) {
    if (!allocMap.has(al.transaction_item_id)) allocMap.set(al.transaction_item_id, []);
    allocMap.get(al.transaction_item_id).push({ aawak_item_id: al.aawak_item_id, bags: round2(al.bags) });
  }
  for (const it of items) {
    const list = allocMap.get(it.id) || (it.aawak_item_id ? [{ aawak_item_id: it.aawak_item_id, bags: round2(it.bags) }] : []);
    it.aawak_allocations = list;
  }

  const farmerDeductions = db.prepare(`
    SELECT tfd.*, f.name AS farmer_name
    FROM transaction_farmer_deductions tfd
    JOIN farmers f ON f.id = tfd.farmer_id
    WHERE tfd.transaction_id = ?
    ORDER BY f.name COLLATE NOCASE ASC
  `).all(txnId);

  const priorSales = db.prepare(`
    SELECT COALESCE(SUM(ti.total_amount), 0) AS s, MAX(t.txn_date) AS last_date
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    WHERE COALESCE(ti.buyer_id, t.buyer_id) = ? AND t.txn_date < ?
  `).get(txn.buyer_id, txn.txn_date);
  const totalReceipts = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS r FROM buyer_payments WHERE buyer_id = ? AND payment_date <= ?
  `).get(txn.buyer_id, txn.txn_date);

  const opBalance = round2((txn.buyer_opening_balance || 0) + (priorSales?.s || 0));
  const receiptsAmt = round2(totalReceipts?.r || 0);
  const netBalance = round2(opBalance + txn.grand_total - receiptsAmt);

  const distinctBuyers = Array.from(new Set(items.map(i => i.buyer_name)));
  const buyerDisplay = distinctBuyers.length > 1 ? distinctBuyers.join(', ') : txn.buyer_name;
  const cashPayRow = db.prepare("SELECT handled_by FROM buyer_payments WHERE reference_no = ? AND notes = 'Auto-received (Cash Business)' LIMIT 1").get(txn.txn_no);

  return {
    ...txn,
    cash_handled_by: cashPayRow ? cashPayRow.handled_by : '',
    buyer_display: buyerDisplay,
    buyer_op_balance: opBalance,
    buyer_receipts: receiptsAmt,
    buyer_last_tr_date: priorSales?.last_date || '',
    buyer_net_balance: netBalance,
    items,
    farmer_deductions: farmerDeductions,
  };
}

module.exports = {
  getHamaliRuleMap,
  calcHamaliForRow,
  generateTxnNo,
  createTransaction,
  updateTransaction,
  getTransactionById,
};
