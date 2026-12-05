const crypto = require('node:crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function parseCsvRows(csvText) {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map(h => h.toLowerCase().replace(/\s+/g, '_'));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] !== undefined ? cols[idx] : '';
    });
    rows.push(obj);
  }
  return rows;
}

function toCsv(headers, rows) {
  const escapeCell = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const r of rows) {
    lines.push(headers.map(h => escapeCell(r[h])).join(','));
  }
  return lines.join('\r\n');
}

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localTimestamp(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  const ss = String(dateObj.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function parseQtyExpression(raw) {
  if (typeof raw === 'number') {
    const q = round2(raw);
    return { qty: Number.isFinite(q) ? q : 0, qtyExpr: '' };
  }
  const s = String(raw || '').trim().replace(/×/g, '*').replace(/\s+/g, '');
  if (!s) return { qty: 0, qtyExpr: '' };
  const hasOp = s.includes('+') || s.includes('*');
  if (hasOp) {
    const addParts = s.split('+').filter(Boolean);
    if (addParts.length === 0) return { qty: 0, qtyExpr: '' };
    let sum = 0;
    const cleanAddParts = [];
    for (const part of addParts) {
      const mulParts = part.split('*').filter(Boolean);
      if (mulParts.length === 0) return { qty: 0, qtyExpr: '' };
      let prod = 1;
      const cleanMul = [];
      for (const m of mulParts) {
        const n = Number(m);
        if (!Number.isFinite(n) || n < 0) return { qty: 0, qtyExpr: '' };
        prod *= n;
        cleanMul.push(String(n));
      }
      sum += prod;
      cleanAddParts.push(cleanMul.join('*'));
    }
    return {
      qty: round2(sum),
      qtyExpr: cleanAddParts.join('+'),
    };
  }
  const n = Number(s);
  return { qty: Number.isFinite(n) ? round2(n) : 0, qtyExpr: '' };
}

module.exports = {
  hashPassword,
  verifyPassword,
  round2,
  parseCsvRows,
  toCsv,
  todayISO,
  localTimestamp,
  parseQtyExpression,
};
