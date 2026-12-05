const { round2, todayISO } = require('../utils');

function generateAawakNo(db, aawakDate) {
  const row = db.prepare('SELECT COALESCE(MAX(entry_seq), 0) AS max_seq FROM aawak_entries WHERE aawak_date = ?').get(aawakDate);
  const seq = (row ? row.max_seq : 0) + 1;
  const compact = aawakDate.replace(/-/g, '');
  return { aawakNo: `AWK-${compact}-${String(seq).padStart(3, '0')}`, entrySeq: seq };
}

function createAawakEntry(db, payload, userId) {
  const aawakDate = String(payload.aawak_date || todayISO()).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(aawakDate)) {
    throw new Error('Valid Aawak date (YYYY-MM-DD) is required.');
  }
  const driverName = String(payload.driver_name || '').trim();
  const vehicleNo = String(payload.vehicle_no || '').trim().toUpperCase();
  const rentPaidBy = String(payload.rent_paid_by || '').trim();
  const notes = String(payload.notes || '').trim();

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const validItems = rawItems.filter(it => it && (it.farmer_id || it.vegetable_id || Number(it.bags) > 0));
  if (validItems.length === 0) {
    throw new Error('Please enter at least one Aawak arrival row.');
  }

  const farmerIds = new Set(db.prepare('SELECT id FROM farmers').all().map(f => f.id));
  const vegIds = new Set(db.prepare('SELECT id FROM vegetables').all().map(v => v.id));

  let totalBags = 0;
  let totalRent = 0;
  const computed = validItems.map((it, idx) => {
    const fId = Number(it.farmer_id);
    const vId = Number(it.vegetable_id);
    if (!farmerIds.has(fId)) throw new Error(`Row ${idx + 1}: Please select a valid Farmer.`);
    if (!vegIds.has(vId)) throw new Error(`Row ${idx + 1}: Please select a valid Vegetable.`);
    const bags = round2(Number(it.bags) || 0);
    if (bags <= 0) throw new Error(`Row ${idx + 1}: Bags must be greater than 0.`);
    const rentPerBag = round2(Number(it.rent_per_bag) || 0);
    const totalAmt = it.total_amount !== undefined && it.total_amount !== '' && Number(it.total_amount) > 0
      ? round2(Number(it.total_amount))
      : round2(bags * rentPerBag);

    totalBags = round2(totalBags + bags);
    totalRent = round2(totalRent + totalAmt);
    return { sl_no: idx + 1, farmer_id: fId, vegetable_id: vId, bags, rent_per_bag: rentPerBag, total_amount: totalAmt };
  });

  db.exec('BEGIN IMMEDIATE');
  try {
    const { aawakNo, entrySeq } = generateAawakNo(db, aawakDate);
    const res = db.prepare(`
      INSERT INTO aawak_entries (aawak_no, aawak_date, entry_seq, driver_name, vehicle_no, total_bags, total_rent, rent_paid_by, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(aawakNo, aawakDate, entrySeq, driverName, vehicleNo, totalBags, totalRent, rentPaidBy, notes, userId || null);
    const aawakId = Number(res.lastInsertRowid);

    const ins = db.prepare(`
      INSERT INTO aawak_items (aawak_id, sl_no, farmer_id, vegetable_id, bags, rent_per_bag, total_amount)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const it of computed) {
      ins.run(aawakId, it.sl_no, it.farmer_id, it.vegetable_id, it.bags, it.rent_per_bag, it.total_amount);
    }

    // Auto-ensure Transporter Master exists for driverName & sync rent payment if paid
    if (driverName) {
      let existingTr = db.prepare('SELECT id, vehicle_no FROM transporters WHERE LOWER(TRIM(name)) = LOWER(?)').get(driverName);
      if (!existingTr) {
        const trRes = db.prepare('INSERT INTO transporters (name, vehicle_no) VALUES (?, ?)').run(driverName, vehicleNo);
        existingTr = { id: Number(trRes.lastInsertRowid) };
      } else if (vehicleNo && !existingTr.vehicle_no) {
        db.prepare('UPDATE transporters SET vehicle_no = ? WHERE id = ?').run(vehicleNo, existingTr.id);
      }
      if (rentPaidBy && totalRent > 0) {
        db.prepare(`
          INSERT INTO transporter_payments (payment_date, transporter_id, payment_type, amount, mode, reference_no, notes, handled_by, created_by)
          VALUES (?, ?, 'payment', ?, 'Cash', ?, 'Paid at Aawak Entry', ?, ?)
        `).run(aawakDate, existingTr.id, totalRent, aawakNo, rentPaidBy, userId || null);
      }
    }

    db.exec('COMMIT');
    return getAawakById(db, aawakId);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function getAawakById(db, aawakId) {
  const header = db.prepare('SELECT * FROM aawak_entries WHERE id = ?').get(aawakId);
  if (!header) return null;
  const items = db.prepare(`
    SELECT ai.*, f.name AS farmer_name, f.mobile_no AS farmer_mobile,
           v.name AS vegetable_name, v.unit AS vegetable_unit, v.rate_divisor,
           ROUND(COALESCE(sold.sold_bags, 0), 2) AS sold_bags,
           ROUND(COALESCE(adj.adj_bags, 0), 2) AS adjusted_bags,
           ROUND(ai.bags - COALESCE(sold.sold_bags, 0) - COALESCE(adj.adj_bags, 0), 2) AS pending_bags
    FROM aawak_items ai
    JOIN farmers f ON f.id = ai.farmer_id
    JOIN vegetables v ON v.id = ai.vegetable_id
    LEFT JOIN (
      SELECT aawak_item_id, SUM(bags) AS sold_bags FROM (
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
      SELECT aawak_item_id, SUM(bags) AS adj_bags
      FROM stock_adjustments
      WHERE aawak_item_id IS NOT NULL
      GROUP BY aawak_item_id
    ) adj ON adj.aawak_item_id = ai.id
    WHERE ai.aawak_id = ?
    ORDER BY ai.sl_no ASC
  `).all(aawakId);
  return { ...header, total_amount: header.total_rent, items };
}

function listAawakEntries(db, { fromDate = '', toDate = '', search = '' } = {}) {
  const where = [];
  const params = [];
  if (fromDate) { where.push('a.aawak_date >= ?'); params.push(fromDate); }
  if (toDate) { where.push('a.aawak_date <= ?'); params.push(toDate); }
  if (search) {
    where.push('(a.aawak_no LIKE ? OR a.driver_name LIKE ? OR a.vehicle_no LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db.prepare(`
    SELECT a.*, a.total_rent AS total_amount,
           (SELECT COUNT(*) FROM aawak_items ai WHERE ai.aawak_id = a.id) AS item_count,
           (SELECT GROUP_CONCAT(DISTINCT f.name) FROM aawak_items ai JOIN farmers f ON f.id = ai.farmer_id WHERE ai.aawak_id = a.id) AS farmers_list
    FROM aawak_entries a
    ${whereSql}
    ORDER BY a.aawak_date DESC, a.entry_seq DESC, a.id DESC
    LIMIT 250
  `).all(...params);
}

/**
 * Pending Stock of Farmers (Not Sold):
 * Returns lot-wise pending stock (Aawak items with remaining unsold bags)
 * AND farmer+vegetable summary pending stock.
 */
function getPendingStock(db, { farmerId = '', search = '' } = {}) {
  const where = [];
  const params = [];
  if (farmerId) { where.push('ai.farmer_id = ?'); params.push(Number(farmerId)); }
  if (search) {
    where.push('(f.name LIKE ? OR v.name LIKE ? OR ae.aawak_no LIKE ? OR ae.driver_name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const lots = db.prepare(`
    SELECT
      ai.id AS aawak_item_id,
      ae.id AS aawak_id,
      ae.aawak_no,
      ae.aawak_date,
      ae.driver_name,
      ae.vehicle_no,
      ai.farmer_id,
      f.name AS farmer_name,
      f.mobile_no AS farmer_mobile,
      ai.vegetable_id,
      v.name AS vegetable_name,
      v.unit AS vegetable_unit,
      v.rate_divisor,
      ai.bags AS arrived_bags,
      ai.rent_per_bag,
      ai.total_amount AS rent_total,
      COALESCE(sold.sold_bags, 0) AS sold_bags,
      COALESCE(adj.adj_bags, 0) AS adjusted_bags
    FROM aawak_items ai
    JOIN aawak_entries ae ON ae.id = ai.aawak_id
    JOIN farmers f ON f.id = ai.farmer_id
    JOIN vegetables v ON v.id = ai.vegetable_id
    LEFT JOIN (
      SELECT aawak_item_id, SUM(bags) AS sold_bags FROM (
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
      SELECT aawak_item_id, SUM(bags) AS adj_bags
      FROM stock_adjustments
      WHERE aawak_item_id IS NOT NULL
      GROUP BY aawak_item_id
    ) adj ON adj.aawak_item_id = ai.id
    ${whereSql}
    ORDER BY ae.aawak_date DESC, ae.entry_seq DESC, ai.sl_no ASC
  `).all(...params).map(r => ({
    ...r,
    arrived_bags: round2(r.arrived_bags),
    sold_bags: round2(r.sold_bags),
    adjusted_bags: round2(r.adjusted_bags),
    pending_bags: round2(r.arrived_bags - r.sold_bags - r.adjusted_bags),
  }));

  // Date-wise Farmer + Vegetable summary (never mixes quantities across different arrival dates)
  const summaryMap = new Map();
  for (const l of lots) {
    const key = `${l.aawak_date}::${l.farmer_id}::${l.vegetable_id}`;
    const prev = summaryMap.get(key) || {
      aawak_date: l.aawak_date,
      farmer_id: l.farmer_id,
      farmer_name: l.farmer_name,
      vegetable_id: l.vegetable_id,
      vegetable_name: l.vegetable_name,
      vegetable_unit: l.vegetable_unit,
      arrived_bags: 0,
      sold_bags: 0,
      adjusted_bags: 0,
      pending_bags: 0,
    };
    prev.arrived_bags = round2(prev.arrived_bags + l.arrived_bags);
    prev.sold_bags = round2(prev.sold_bags + l.sold_bags);
    prev.adjusted_bags = round2(prev.adjusted_bags + l.adjusted_bags);
    prev.pending_bags = round2(prev.arrived_bags - prev.sold_bags - prev.adjusted_bags);
    summaryMap.set(key, prev);
  }
  const summaryRows = Array.from(summaryMap.values())
    .filter(s => s.pending_bags > 0)
    .sort((a, b) => b.aawak_date.localeCompare(a.aawak_date) || a.farmer_name.localeCompare(b.farmer_name) || a.vegetable_name.localeCompare(b.vegetable_name));

  return {
    lots,
    pending_lots: lots.filter(l => l.pending_bags > 0),
    summary: summaryRows,
  };
}

function updateAawakEntry(db, aawakId, payload, userId = null) {
  const id = Number(aawakId);
  const existing = db.prepare('SELECT * FROM aawak_entries WHERE id = ?').get(id);
  if (!existing) throw new Error('Aawak entry not found.');

  const aawakDate = String(payload.aawak_date || existing.aawak_date).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(aawakDate)) {
    throw new Error('Valid Aawak date (YYYY-MM-DD) is required.');
  }
  const driverName = String(payload.driver_name ?? '').trim();
  const vehicleNo = String(payload.vehicle_no ?? '').trim().toUpperCase();
  const notes = String(payload.notes ?? '').trim();
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const validItems = rawItems.filter(it => it && (it.farmer_id || it.vegetable_id || Number(it.bags) > 0));
  if (validItems.length === 0) {
    throw new Error('Please enter at least one Aawak row.');
  }

  const farmerIds = new Set(db.prepare('SELECT id FROM farmers').all().map(f => f.id));
  const vegIds = new Set(db.prepare('SELECT id FROM vegetables').all().map(v => v.id));

  let totalBags = 0;
  let totalRent = 0;
  const computed = validItems.map((it, idx) => {
    const fId = Number(it.farmer_id);
    const vId = Number(it.vegetable_id);
    if (!farmerIds.has(fId)) throw new Error(`Row ${idx + 1}: Please select a valid Farmer.`);
    if (!vegIds.has(vId)) throw new Error(`Row ${idx + 1}: Please select a valid Vegetable.`);
    const bags = round2(Number(it.bags) || 0);
    if (bags <= 0) throw new Error(`Row ${idx + 1}: Bags must be greater than 0.`);
    const rentPerBag = round2(Number(it.rent_per_bag) || 0);
    const totalAmt = it.total_amount !== undefined && it.total_amount !== '' && Number(it.total_amount) > 0
      ? round2(Number(it.total_amount))
      : round2(bags * rentPerBag);

    totalBags = round2(totalBags + bags);
    totalRent = round2(totalRent + totalAmt);
    return {
      id: it.id ? Number(it.id) : null,
      sl_no: idx + 1,
      farmer_id: fId,
      vegetable_id: vId,
      bags,
      rent_per_bag: rentPerBag,
      total_amount: totalAmt,
    };
  });

  db.exec('BEGIN IMMEDIATE');
  try {
    let aawakNo = existing.aawak_no;
    let entrySeq = existing.entry_seq;
    if (aawakDate !== existing.aawak_date) {
      const gen = generateAawakNo(db, aawakDate);
      aawakNo = gen.aawakNo;
      entrySeq = gen.entrySeq;
    }

    db.prepare(`
      UPDATE aawak_entries
      SET aawak_no = ?, aawak_date = ?, entry_seq = ?, driver_name = ?, vehicle_no = ?,
          total_bags = ?, total_rent = ?, rent_paid_by = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(aawakNo, aawakDate, entrySeq, driverName, vehicleNo, totalBags, totalRent, String(payload.rent_paid_by ?? existing.rent_paid_by ?? '').trim(), notes, id);

    const existingIds = new Set(
      db.prepare('SELECT id FROM aawak_items WHERE aawak_id = ?').all(id).map(r => r.id)
    );
    const keepIds = new Set();

    const updItem = db.prepare(`
      UPDATE aawak_items SET sl_no = ?, farmer_id = ?, vegetable_id = ?, bags = ?, rent_per_bag = ?, total_amount = ?
      WHERE id = ? AND aawak_id = ?
    `);
    const insItem = db.prepare(`
      INSERT INTO aawak_items (aawak_id, sl_no, farmer_id, vegetable_id, bags, rent_per_bag, total_amount)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const it of computed) {
      if (it.id && existingIds.has(it.id)) {
        updItem.run(it.sl_no, it.farmer_id, it.vegetable_id, it.bags, it.rent_per_bag, it.total_amount, it.id, id);
        keepIds.add(it.id);
      } else {
        const insRes = insItem.run(id, it.sl_no, it.farmer_id, it.vegetable_id, it.bags, it.rent_per_bag, it.total_amount);
        keepIds.add(Number(insRes.lastInsertRowid));
      }
    }

    for (const oldId of existingIds) {
      if (!keepIds.has(oldId)) {
        db.prepare('DELETE FROM aawak_items WHERE id = ? AND aawak_id = ?').run(oldId, id);
      }
    }

    db.prepare("DELETE FROM transporter_payments WHERE reference_no = ? AND notes = 'Paid at Aawak Entry'").run(existing.aawak_no);
    if (aawakNo !== existing.aawak_no) {
      db.prepare("DELETE FROM transporter_payments WHERE reference_no = ? AND notes = 'Paid at Aawak Entry'").run(aawakNo);
    }
    const updRentPaidBy = String(payload.rent_paid_by ?? existing.rent_paid_by ?? '').trim();
    if (driverName) {
      let existingTr = db.prepare('SELECT id, vehicle_no FROM transporters WHERE LOWER(TRIM(name)) = LOWER(?)').get(driverName);
      if (!existingTr) {
        const trRes = db.prepare('INSERT INTO transporters (name, vehicle_no) VALUES (?, ?)').run(driverName, vehicleNo);
        existingTr = { id: Number(trRes.lastInsertRowid) };
      } else if (vehicleNo && !existingTr.vehicle_no) {
        db.prepare('UPDATE transporters SET vehicle_no = ? WHERE id = ?').run(vehicleNo, existingTr.id);
      }
      if (updRentPaidBy && totalRent > 0) {
        db.prepare(`
          INSERT INTO transporter_payments (payment_date, transporter_id, payment_type, amount, mode, reference_no, notes, handled_by, created_by)
          VALUES (?, ?, 'payment', ?, 'Cash', ?, 'Paid at Aawak Entry', ?, ?)
        `).run(aawakDate, existingTr.id, totalRent, aawakNo, updRentPaidBy, userId || null);
      }
    }

    db.exec('COMMIT');
    return getAawakById(db, id);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function createStockAdjustment(db, payload, userId) {
  const adjDate = String(payload.adj_date || todayISO()).trim();
  const aawakItemId = payload.aawak_item_id ? Number(payload.aawak_item_id) : null;
  let farmerId = Number(payload.farmer_id);
  let vegetableId = Number(payload.vegetable_id);

  if (aawakItemId) {
    const ai = db.prepare('SELECT farmer_id, vegetable_id FROM aawak_items WHERE id = ?').get(aawakItemId);
    if (!ai) throw new Error('Selected Aawak lot not found.');
    farmerId = ai.farmer_id;
    vegetableId = ai.vegetable_id;
  }
  if (!farmerId || !vegetableId) {
    throw new Error('Farmer and Vegetable are required.');
  }
  const bags = round2(Number(payload.bags) || 0);
  if (bags <= 0) throw new Error('Adjustment bags must be greater than 0.');
  const reason = String(payload.reason || 'Damaged').trim();
  const notes = String(payload.notes || '').trim();

  const info = db.prepare(`
    INSERT INTO stock_adjustments (adj_date, aawak_item_id, farmer_id, vegetable_id, bags, reason, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(adjDate, aawakItemId, farmerId, vegetableId, bags, reason, notes, userId || null);

  return db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(info.lastInsertRowid);
}

function updateStockAdjustment(db, adjId, payload) {
  const id = Number(adjId);
  const existing = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(id);
  if (!existing) throw new Error('Stock adjustment not found.');
  const adjDate = String(payload.adj_date || existing.adj_date).trim();
  const bags = payload.bags !== undefined ? round2(Number(payload.bags) || 0) : existing.bags;
  if (bags < 0) throw new Error('Adjustment bags cannot be negative.');
  if (bags === 0) {
    db.prepare('DELETE FROM stock_adjustments WHERE id = ?').run(id);
    return { deleted: true, id };
  }
  const reason = payload.reason !== undefined ? String(payload.reason).trim() : existing.reason;
  const notes = payload.notes !== undefined ? String(payload.notes).trim() : existing.notes;
  db.prepare(`
    UPDATE stock_adjustments SET adj_date = ?, bags = ?, reason = ?, notes = ? WHERE id = ?
  `).run(adjDate, bags, reason, notes, id);
  return db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(id);
}

function listStockAdjustments(db, { fromDate = '', toDate = '', search = '' } = {}) {
  const where = [];
  const params = [];
  if (fromDate) { where.push('sa.adj_date >= ?'); params.push(fromDate); }
  if (toDate) { where.push('sa.adj_date <= ?'); params.push(toDate); }
  if (search) {
    where.push('(f.name LIKE ? OR v.name LIKE ? OR ae.aawak_no LIKE ? OR sa.reason LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db.prepare(`
    SELECT sa.*, f.name AS farmer_name, f.mobile_no AS farmer_mobile, f.village AS farmer_village,
           v.name AS vegetable_name, ae.aawak_no
    FROM stock_adjustments sa
    JOIN farmers f ON f.id = sa.farmer_id
    JOIN vegetables v ON v.id = sa.vegetable_id
    LEFT JOIN aawak_items ai ON ai.id = sa.aawak_item_id
    LEFT JOIN aawak_entries ae ON ae.id = ai.aawak_id
    ${whereSql}
    ORDER BY sa.adj_date DESC, sa.id DESC
    LIMIT 300
  `).all(...params);
}

module.exports = {
  generateAawakNo,
  createAawakEntry,
  updateAawakEntry,
  getAawakById,
  listAawakEntries,
  getPendingStock,
  createStockAdjustment,
  updateStockAdjustment,
  listStockAdjustments,
};
